/**
 * Adattatore Supabase (modalità con accesso reale, `NEXT_PUBLIC_DEMO_MODE=false`).
 *
 * Lettura: `SupabaseDataRepository` legge tutte le tabelle visibili all'utente (RLS filtra organizzazione,
 * cantieri e magazzini) con elenchi espliciti di colonne (`COLUMNS` in `mappers.ts`) e le converte nel modello
 * di dominio. Nulla viene salvato nel browser: le righe restano solo in memoria.
 *
 * Scritture: non passano da un "salvataggio a documento" ma da RPC transazionali (o insert/update consentiti
 * dalle policy RLS) tramite `writer()`, che verificano permessi, organizzazione e giacenze sul server. Le usa
 * `AppStore.dispatchRemote` solo per i comandi in lista bianca (`src/store/remote-commands.ts`).
 */
import { can } from "@/lib/permissions";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BlobRepository, DataRepository, LoadResult } from "@/repositories/interfaces";
import type { Database, Json } from "@/types/database";
import type { AppRole, DemoDatabase, StockLevel } from "@/types/domain";
import type { RemoteWriter, WritableTable } from "@/store/remote-commands";
import { RemoteWriteError, isNetworkError } from "@/repositories/supabase/server-errors";
import {
  COLUMNS,
  ORDER_BY,
  READ_TABLES,
  fromRows,
  type CostRows,
  type PeopleRow,
  type ReadRow,
  type ReadRows,
  type ReadTable,
} from "@/repositories/supabase/mappers";

type Client = SupabaseClient<Database>;

export class SupabaseNotWiredError extends Error {
  constructor(what: string) {
    super(`${what}: in questa versione i dati del database sono in sola lettura.`);
    this.name = "SupabaseNotWiredError";
  }
}

/** Righe per pagina: il limite predefinito di PostgREST (`max-rows`) è 1000. */
export const PAGE_SIZE = 1000;

/** Errore di lettura dal database, con un messaggio per l'utente. */
export class SupabaseLoadError extends Error {
  constructor(what: string, cause: unknown) {
    const detail = cause && typeof cause === "object" && "message" in cause ? String((cause as { message: unknown }).message) : "";
    super(`Lettura di «${what}» non riuscita${detail ? ` (${detail})` : ""}`, { cause });
    this.name = "SupabaseLoadError";
  }
}

type PageResult = PromiseLike<{ data: unknown[] | null; error: unknown }>;

/** Legge tutte le pagine di una lettura ordinata, finché una pagina ha meno di `PAGE_SIZE` righe. */
export async function fetchAllPages<T>(what: string, page: (from: number, to: number) => PageResult): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw new SupabaseLoadError(what, error);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE_SIZE) return out;
  }
}

/** Lettura in corso: tabelle per il dominio più i cursori per gli aggiornamenti incrementali. */
export interface SupabaseCursor {
  /** Ultimo `stock_movements.seq` letto. */
  lastSeq: number;
  /** Ultimo `audit_logs.id` letto. */
  lastAuditId: number;
  /** Ultima notifica letta (ordine `created_at`, `id`). */
  lastNotification: { createdAt: string; id: string } | null;
  /** Firma dei cantieri e magazzini visibili: se cambia, movimenti e notifiche si rileggono per intero. */
  scope: string;
}

/** Tabelle che crescono senza essere modificate: lette in modo incrementale. */
const INCREMENTAL_TABLES = ["stock_movements", "audit_logs", "notifications"] as const satisfies readonly ReadTable[];
type IncrementalTable = (typeof INCREMENTAL_TABLES)[number];
/** Tutte le altre: rilette per intero (anagrafiche, cantieri, rapportini, richieste, ordini…). */
export const FULL_TABLES = READ_TABLES.filter((t): t is Exclude<ReadTable, IncrementalTable> => !(INCREMENTAL_TABLES as readonly string[]).includes(t));

export type RefreshKind = "rapido" | "completo";

export class SupabaseDataRepository implements DataRepository {
  readonly kind = "supabase" as const;
  private rows: ReadRows | null = null;
  private costs: CostRows | null = null;
  private returnDestinations: { id: string; name: string; kind: string }[] | null = null;
  private stockLevels: StockLevel[] = [];
  private people: PeopleRow[] | null = null;
  private cursor: SupabaseCursor | null = null;

  /**
   * @param role ruolo del profilo autenticato (letto sul server): decide solo se leggere i costi con le funzioni
   *   riservate al titolare. La sicurezza resta delle policy RLS e dei grant.
   */
  constructor(
    private readonly client: Client,
    private readonly role: AppRole,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private get isAdmin() {
    return this.role === "admin";
  }

  /** Lettura completa: tutte le tabelle visibili, le giacenze e (titolare) i costi, in parallelo. */
  async load(): Promise<LoadResult> {
    const [tables, incremental, stockLevels, costs, people, destinations] = await Promise.all([
      this.readTables(FULL_TABLES),
      this.readTables(INCREMENTAL_TABLES),
      this.readStockLevels(),
      this.isAdmin ? this.readAllCosts() : Promise.resolve(null),
      this.readPeople(),
      this.readReturnDestinations(),
    ]);
    this.rows = { ...tables, ...incremental } as ReadRows;
    this.stockLevels = stockLevels;
    this.costs = costs;
    this.people = people;
    this.returnDestinations = destinations;
    this.cursor = this.buildCursor(this.rows);
    return { status: "ok", db: this.compose() };
  }

  /**
   * Aggiornamento.
   * - `rapido` (ogni 30 s): solo movimenti nuovi (`seq` > ultimo), audit nuovi (`id` > ultimo), notifiche nuove
   *   (`created_at`, `id` > ultima) e giacenze da `stock_levels()`.
   * - `completo` (ogni 60 s o al ritorno sulla finestra): in più rilegge per intero le altre tabelle. Se cambiano
   *   i cantieri o i magazzini visibili, rilegge per intero anche movimenti e notifiche (la visibilità è cambiata).
   * - `extraTables` (dopo una scrittura confermata): con `rapido`, rilegge per intero anche queste tabelle.
   * In caso di errore lo stato precedente resta valido (nessun dato parziale).
   */
  async refresh(kind: RefreshKind, extraTables: readonly ReadTable[] = []): Promise<DemoDatabase> {
    if (!this.rows || !this.cursor) {
      const res = await this.load();
      if (res.status !== "ok") throw new Error("Lettura non riuscita");
      return res.db;
    }
    const cursor = this.cursor;
    const full = kind === "completo";
    // Dopo una scrittura: si rileggono anche le tabelle che la scrittura ha toccato (le incrementali lo sono già).
    const extra = FULL_TABLES.filter((t) => extraTables.includes(t));
    const [tables, productCosts, employeeCosts, employeePrivate, siteFinancials, equipmentCosts, people, supplierPrivate, minStock, destinations] = await Promise.all([
      full ? this.readTables(FULL_TABLES) : extra.length ? this.readTables(extra) : Promise.resolve(null),
      (full || extra.includes("products")) && this.isAdmin ? this.readProductCosts() : Promise.resolve(null),
      (full || extra.includes("employees")) && this.isAdmin ? this.readEmployeeCosts() : Promise.resolve(null),
      (full || extra.includes("employees")) && this.isAdmin ? this.readEmployeePrivate() : Promise.resolve(null),
      (full || extra.includes("sites")) && this.isAdmin ? this.readSiteFinancials() : Promise.resolve(null),
      (full || extra.includes("equipment")) && this.isAdmin ? this.readEquipmentCosts() : Promise.resolve(null),
      full || extra.includes("profiles") || extra.includes("employees") ? this.readPeople() : Promise.resolve(undefined),
      (full || extra.includes("suppliers")) && this.isAdmin ? this.readSupplierPrivate() : Promise.resolve(null),
      (full || extra.includes("products")) && this.isAdmin ? this.readProductMinStock() : Promise.resolve(null),
      full || extra.includes("warehouses") ? this.readReturnDestinations() : Promise.resolve(undefined),
    ]);
    if (people !== undefined) this.people = people;
    if (destinations !== undefined) this.returnDestinations = destinations;
    const nextRows = { ...this.rows, ...(tables ?? {}) } as ReadRows;
    const scopeChanged = full && scopeOf(nextRows) !== cursor.scope;

    const [movements, audit, notifications, stockLevels, movementCosts] = await Promise.all([
      scopeChanged ? this.readTable("stock_movements") : this.readNewMovements(cursor.lastSeq),
      this.readNewAudit(cursor.lastAuditId),
      scopeChanged ? this.readTable("notifications") : this.readNewNotifications(cursor.lastNotification),
      this.readStockLevels(),
      this.isAdmin ? this.readMovementCosts(scopeChanged ? 0 : cursor.lastSeq) : Promise.resolve(null),
    ]);
    nextRows.stock_movements = scopeChanged ? movements : mergeById(this.rows.stock_movements, movements);
    nextRows.audit_logs = mergeById(this.rows.audit_logs, audit);
    nextRows.notifications = scopeChanged ? notifications : mergeById(this.rows.notifications, notifications);

    if (this.isAdmin && this.costs) {
      this.costs = {
        products: productCosts ?? this.costs.products,
        minStock: minStock ?? this.costs.minStock,
        employees: employeeCosts ?? this.costs.employees,
        employeePrivate: employeePrivate ?? this.costs.employeePrivate,
        sites: siteFinancials ?? this.costs.sites,
        equipment: equipmentCosts ?? this.costs.equipment,
        supplierPrivate: supplierPrivate ?? this.costs.supplierPrivate,
        movements: scopeChanged ? (movementCosts ?? []) : mergeBy(this.costs.movements, movementCosts ?? [], (c) => c.movement_id),
      };
    }
    this.rows = nextRows;
    this.stockLevels = stockLevels;
    this.cursor = this.buildCursor(nextRows);
    return this.compose();
  }

  private compose(): DemoDatabase {
    if (!this.rows) throw new Error("Dati non caricati");
    return fromRows(this.rows, {
      loadedAt: this.now().toISOString(), costs: this.costs, stockLevels: this.stockLevels, people: this.people,
      returnDestinations: this.returnDestinations,
    });
  }

  private buildCursor(rows: ReadRows): SupabaseCursor {
    const lastSeq = rows.stock_movements.reduce((max, m) => Math.max(max, Number(m.seq)), 0);
    const lastAuditId = rows.audit_logs.reduce((max, a) => Math.max(max, Number(a.id)), 0);
    let lastNotification: SupabaseCursor["lastNotification"] = null;
    for (const n of rows.notifications) {
      const t = Date.parse(n.created_at);
      const cur = lastNotification ? Date.parse(lastNotification.createdAt) : -Infinity;
      if (!lastNotification || t > cur || (t === cur && n.id > lastNotification.id)) lastNotification = { createdAt: n.created_at, id: n.id };
    }
    return { lastSeq, lastAuditId, lastNotification, scope: scopeOf(rows) };
  }

  // -------------------------------------------------------------------------
  // Letture
  // -------------------------------------------------------------------------

  /** Query di una tabella con l'elenco esplicito di colonne (mai `*`). */
  private query(table: ReadTable) {
    // Il nome della tabella è dinamico: il tipo della riga lo dà `ReadRow<T>` nei chiamanti.
    return (this.client as unknown as SupabaseClient).from(table).select(COLUMNS[table]);
  }

  private ordered<Q extends { order: (c: string, o?: { ascending?: boolean }) => Q }>(q: Q, table: ReadTable): Q {
    let out = q;
    for (const c of ORDER_BY[table]) out = out.order(c, { ascending: true });
    return out;
  }

  readTable<T extends ReadTable>(table: T): Promise<ReadRow<T>[]> {
    // L'operaio non legge la tabella dei mezzi (privacy 0010): vede solo quelli che ha in carico, con my_equipment() (0020).
    if (table === "equipment" && this.role === "operaio") return this.readMyEquipment() as Promise<ReadRow<T>[]>;
    // DDT (0025): solo il titolare li legge (la RLS restituirebbe comunque zero righe): nessuna richiesta inutile.
    if ((table === "ddt_documents" || table === "ddt_lines" || table === "ddt_credit_notes") && !this.isAdmin) return Promise.resolve([]);
    return fetchAllPages<ReadRow<T>>(table, (from, to) => this.ordered(this.query(table), table).range(from, to));
  }

  /** Mezzi e attrezzature in carico all'operaio, nella forma delle righe di `equipment` (nessun dato economico). */
  private async readMyEquipment(): Promise<ReadRow<"equipment">[]> {
    const rows = await fetchAllPages("mezzi in carico", (from, to) => this.client.rpc("my_equipment").order("code").range(from, to));
    return (rows as { id: string; code: string; name: string; category: string; status: string; responsible_id: string | null; site_id: string | null; vehicle_id: string | null }[]).map((r) => ({
      id: r.id, code: r.code, name: r.name, category: r.category, status: r.status, site_id: r.site_id, vehicle_id: r.vehicle_id,
      responsible_id: r.responsible_id, purchase_date: null, next_maintenance: null, notes: "", active: true, created_at: "", updated_at: "",
    })) as unknown as ReadRow<"equipment">[];
  }

  private async readTables<T extends ReadTable>(tables: readonly T[]): Promise<{ [K in T]: ReadRow<K>[] }> {
    const results = await Promise.all(tables.map((t) => this.readTable(t)));
    return Object.fromEntries(tables.map((t, i) => [t, results[i]])) as { [K in T]: ReadRow<K>[] };
  }

  private readNewMovements(afterSeq: number): Promise<ReadRow<"stock_movements">[]> {
    return fetchAllPages("stock_movements", (from, to) =>
      this.query("stock_movements").gt("seq", afterSeq).order("seq", { ascending: true }).range(from, to),
    );
  }

  private readNewAudit(afterId: number): Promise<ReadRow<"audit_logs">[]> {
    return fetchAllPages("audit_logs", (from, to) =>
      this.query("audit_logs").gt("id", afterId).order("id", { ascending: true }).range(from, to),
    );
  }

  private readNewNotifications(after: SupabaseCursor["lastNotification"]): Promise<ReadRow<"notifications">[]> {
    if (!after) return this.readTable("notifications");
    const at = JSON.stringify(after.createdAt);
    const filter = `created_at.gt.${at},and(created_at.eq.${at},id.gt.${after.id})`;
    return fetchAllPages("notifications", (from, to) =>
      this.query("notifications").or(filter).order("created_at", { ascending: true }).order("id", { ascending: true }).range(from, to),
    );
  }

  private async readStockLevels(): Promise<StockLevel[]> {
    const rows = await fetchAllPages<{ product_id: string; warehouse_id: string; quantity: number }>("giacenze", (from, to) =>
      this.client.rpc("stock_levels").order("product_id").order("warehouse_id").range(from, to),
    );
    return rows.map((r) => ({ productId: r.product_id, warehouseId: r.warehouse_id, quantity: Number(r.quantity) }));
  }

  private readProductCosts() {
    return fetchAllPages<CostRows["products"][number]>("costi degli articoli", (from, to) =>
      this.client.rpc("product_costs").order("product_id").range(from, to),
    );
  }

  private readEmployeeCosts() {
    return fetchAllPages<CostRows["employees"][number]>("costi del personale", (from, to) =>
      this.client.rpc("employee_costs").order("employee_id").range(from, to),
    );
  }

  private readMovementCosts(afterSeq: number) {
    return fetchAllPages<CostRows["movements"][number]>("costi dei movimenti", (from, to) =>
      this.client.rpc("movement_costs", { p_after_seq: afterSeq }).order("seq").range(from, to),
    );
  }

  private readEmployeePrivate() {
    return fetchAllPages<CostRows["employeePrivate"][number]>("dati riservati del personale", (from, to) =>
      this.client.rpc("employee_private").order("employee_id").range(from, to),
    );
  }

  private readSiteFinancials() {
    return fetchAllPages<CostRows["sites"][number]>("dati economici dei cantieri", (from, to) =>
      this.client.rpc("site_financials").order("site_id").range(from, to),
    );
  }

  /** Condizioni di pagamento e IBAN dei fornitori: solo titolare (`supplier_private()`, 0024). */
  private readSupplierPrivate() {
    return fetchAllPages<NonNullable<CostRows["supplierPrivate"]>[number]>("dati riservati dei fornitori", (from, to) =>
      this.client.rpc("supplier_private").order("supplier_id").range(from, to),
    );
  }

  private readEquipmentCosts() {
    return fetchAllPages<CostRows["equipment"][number]>("costi dei mezzi", (from, to) =>
      this.client.rpc("equipment_costs").order("equipment_id").range(from, to),
    );
  }

  /**
   * Nomi dell'organizzazione (`people_directory()`, migrazione 0010). Se la funzione non esiste ancora sul server
   * (PGRST202, migrazione non applicata) l'app continua senza elenco dei nomi e lo segnala in console; ogni altro
   * errore fa fallire la lettura come per le tabelle.
   */
  private async readPeople(): Promise<PeopleRow[] | null> {
    try {
      return await fetchAllPages<PeopleRow>("elenco dei nomi", (from, to) =>
        this.client
          .rpc("people_directory")
          .order("profile_id", { ascending: true, nullsFirst: false })
          .order("employee_id", { ascending: true })
          .range(from, to),
      );
    } catch (e) {
      const code = e instanceof SupabaseLoadError ? (e.cause as { code?: unknown } | undefined)?.code : undefined;
      if (code !== "PGRST202") throw e;
      console.warn(
        "[EDILCONTROL] people_directory() non disponibile sul database (PGRST202): migrazione 0010 non applicata? " +
          "I nomi di colleghi e autori potrebbero comparire come «Utente sconosciuto».",
      );
      return null;
    }
  }

  /** Scorta minima (0031): solo il titolare. */
  private readProductMinStock() {
    return fetchAllPages<NonNullable<CostRows["minStock"]>[number]>("scorta minima", (from, to) =>
      this.client.rpc("product_min_stock").order("product_id").range(from, to),
    );
  }

  /**
   * Magazzini a cui rendere materiale, con solo id, nome e tipo (0031). Per il titolare non serve: vede i magazzini.
   * Se la funzione non è disponibile (database precedente alla 0031) l'elenco resta assente.
   */
  private async readReturnDestinations(): Promise<{ id: string; name: string; kind: string }[] | null> {
    if (this.isAdmin || !(can(this.role, "stock.reso_cantiere") || can(this.role, "stock.rientro"))) return null;
    try {
      const { data, error } = await (this.client as unknown as SupabaseClient).rpc("return_destinations");
      if (error) return null;
      return (data ?? []) as { id: string; name: string; kind: string }[];
    } catch {
      return null;
    }
  }

  private async readAllCosts(): Promise<CostRows> {
    const [products, employees, movements, sites, equipment, employeePrivate, supplierPrivate, minStock] = await Promise.all([
      this.readProductCosts(),
      this.readEmployeeCosts(),
      this.readMovementCosts(0),
      this.readSiteFinancials(),
      this.readEquipmentCosts(),
      this.readEmployeePrivate(),
      this.readSupplierPrivate(),
      this.readProductMinStock(),
    ]);
    return { products, employees, movements, sites, equipment, employeePrivate, supplierPrivate, minStock };
  }

  /**
   * Conteggi esatti letti dal server (solo lettura, senza scaricare righe): servono all'esportazione di sicurezza per
   * confrontare quanto è stato letto con quanto c'è davvero.
   */
  async serverCounts(): Promise<{ movements: number; operations: number }> {
    const count = async (table: "stock_movements" | "stock_operations") => {
      const { count: n, error } = await (this.client as unknown as SupabaseClient).from(table).select("id", { count: "exact", head: true });
      if (error || n === null) throw new Error(`Non riesco a contare le righe di ${table} sul server.`);
      return n;
    };
    const [movements, operations] = await Promise.all([count("stock_movements"), count("stock_operations")]);
    return { movements, operations };
  }

  /** Scritture verso il database (RPC e insert/update consentiti da RLS), usate da `AppStore.dispatchRemote`. */
  writer(): RemoteWriter {
    return new SupabaseWriter(this.client);
  }

  /** Non esiste un salvataggio a documento: le scritture passano da `writer()` (RPC transazionali). */
  async save(_db: DemoDatabase): Promise<void> {
    void _db;
    throw new SupabaseNotWiredError("Salvataggio");
  }

  /** Nulla da cancellare: nessun dato viene salvato nel browser. */
  async clear(): Promise<void> {
    this.rows = null;
    this.costs = null;
    this.stockLevels = [];
    this.cursor = null;
  }

  usageBytes(): number | null {
    return null;
  }
}

/** Cantieri e magazzini visibili: una variazione cambia l'insieme dei movimenti e delle notifiche leggibili. */
function scopeOf(rows: Pick<ReadRows, "sites" | "warehouses">): string {
  const ids = (list: { id: string }[]) => list.map((x) => x.id).sort().join(",");
  return `${ids(rows.sites)}|${ids(rows.warehouses)}`;
}

function mergeBy<T>(prev: T[], next: T[], key: (r: T) => string): T[] {
  if (next.length === 0) return prev;
  const seen = new Set(prev.map(key));
  return [...prev, ...next.filter((r) => !seen.has(key(r)))];
}

const mergeById = <T extends { id: string | number }>(prev: T[], next: T[]) => mergeBy(prev, next, (r) => String(r.id));

export { parseServerError, type ServerError, type ServerErrorCode } from "@/repositories/supabase/server-errors";

type PostgrestLikeError = { message?: string; code?: string } | null;
type PostgrestLikeResponse<T> = { data: T | null; error: PostgrestLikeError; status?: number };

/** Oltre questo tempo una scrittura senza risposta si considera non confermata (la coda la reinvia con la stessa chiave). */
export const WRITE_TIMEOUT_MS = 20_000;

/**
 * Scritture verso Supabase. Ogni errore diventa `RemoteWriteError`: `network` se la richiesta non ha avuto
 * risposta, `server` con il messaggio del database (EC_* in italiano). Gli insert e gli update non chiedono la
 * riga indietro (`return=minimal`): le colonne di costo non sono leggibili e la lettura arriva dal refresh.
 */
function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms);
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

export class SupabaseWriter implements RemoteWriter {
  constructor(private readonly client: Client) {}

  private async run<T>(call: () => PromiseLike<PostgrestLikeResponse<T>>): Promise<T | null> {
    let res: PostgrestLikeResponse<T>;
    try {
      res = await call();
    } catch {
      throw new RemoteWriteError("network");
    }
    if (res.error) {
      const network = isNetworkError(res.error) || (res.status === 0 && !res.error.code);
      throw new RemoteWriteError(network ? "network" : "server", res.error, res.status);
    }
    return res.data;
  }

  rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
    return this.run(() => (this.client as unknown as SupabaseClient).rpc(name, args).abortSignal(timeoutSignal(WRITE_TIMEOUT_MS)));
  }

  async insert(table: WritableTable, row: Record<string, unknown>): Promise<void> {
    await this.run(() => (this.client as unknown as SupabaseClient).from(table).insert(row));
  }

  async update(table: WritableTable, id: string, patch: Record<string, unknown>): Promise<void> {
    await this.run(() => (this.client as unknown as SupabaseClient).from(table).update(patch).eq("id", id));
  }
}

/**
 * Comandi transazionali lato server. Firme tipizzate da `src/types/database.ts`
 * (generato dalle migrazioni). Ogni RPC solleva un errore se l'utente non ha i
 * permessi o se la giacenza andrebbe sotto zero (vedi `parseServerError`).
 *
 * Chiavi di idempotenza: si invia SOLO l'UUID di `useOperationKey`; il prefisso
 * (manual:, consumo:, op:, request:, order:) lo aggiunge il server. Costo
 * unitario, autore e data del movimento li decide il server: dal client conta
 * solo `client_recorded_at` (informativo).
 *
 * Costi: `products.unit_cost`, `stock_movements.unit_cost`, `employees.hourly_cost`,
 * `sites.budget`, `sites.contract_value` ed `equipment.daily_cost` non sono
 * leggibili dalle tabelle; il titolare li legge con `productCosts`, `movementCosts`,
 * `employeeCosts`, `siteFinancials` ed `equipmentCosts`. Le letture usano
 * elenchi espliciti di colonne, mai `select *`.
 */
export function supabaseCommands(client: Client) {
  return {
    /** Movimento manuale (titolare) o consumo diretto (`mode: "consumo"`); affidamento e rientro: `registerStockOperation`. */
    registerStockMovement: (movement: Json) =>
      client.rpc("register_stock_movement", { p_movement: movement }),
    /** Operazione con più righe: tutte o nessuna; un reinvio identico restituisce `duplicate: true`. */
    registerStockOperation: (operation: Json) =>
      client.rpc("register_stock_operation", { p_operation: operation }),
    createWarehouse: (warehouse: Json) => client.rpc("create_warehouse", { p_warehouse: warehouse }),
    closeWarehouse: (warehouseId: string) => client.rpc("close_warehouse", { p_warehouse: warehouseId }),
    setWarehouseResponsible: (warehouseId: string, employeeId: string | null) =>
      client.rpc("set_warehouse_responsible", { p_warehouse: warehouseId, p_employee: employeeId as string }),
    createLocation: (warehouseId: string, parentId: string | null, name: string) =>
      client.rpc("create_location", { p_warehouse: warehouseId, p_parent: parentId as string, p_name: name }),
    setProductLocation: (productId: string, warehouseId: string, locationId: string | null) =>
      client.rpc("set_product_location", { p_product: productId, p_warehouse: warehouseId, p_location: locationId as string }),
    productCosts: () => client.rpc("product_costs"),
    /** Costi dei movimenti con `seq` maggiore di `afterSeq` (lettura incrementale). */
    movementCosts: (afterSeq = 0) => client.rpc("movement_costs", { p_after_seq: afterSeq }),
    employeeCosts: () => client.rpc("employee_costs"),
    siteFinancials: () => client.rpc("site_financials"),
    /** Nomi dell'organizzazione: solo profile_id, employee_id, display_name, role. */
    peopleDirectory: () => client.rpc("people_directory"),
    /** Stato, data di assunzione e note dei dipendenti: solo titolare. */
    employeePrivate: () => client.rpc("employee_private"),
    equipmentCosts: () => client.rpc("equipment_costs"),
    /** Condizioni di pagamento e IBAN dei fornitori: solo titolare (0024). */
    supplierPrivate: () => client.rpc("supplier_private"),
    submitDailyReport: (reportId: string) =>
      client.rpc("submit_daily_report", { p_report: reportId }),
    reviewDailyReport: (reportId: string, decision: "revisione" | "approva" | "respingi", reason = "") =>
      client.rpc("review_daily_report", { p_report: reportId, p_decision: decision, p_reason: reason }),
    updateSiteStatus: (siteId: string, status: string, progress: number) =>
      client.rpc("update_site_status", { p_site: siteId, p_status: status, p_progress: progress }),
    updateActivityProgress: (activityId: string, status: string, progress: number, addHours = 0) =>
      client.rpc("update_activity_progress", {
        p_activity: activityId,
        p_status: status,
        p_progress: progress,
        p_add_hours: addHours,
      }),
    deliverMaterialRequest: (args: {
      requestId: string;
      warehouseId: string;
      lines: { item_id: string; quantity: number }[];
      note: string;
      operationKey: string;
    }) =>
      client.rpc("deliver_material_request", {
        p_request: args.requestId,
        p_warehouse: args.warehouseId,
        p_lines: args.lines,
        p_note: args.note,
        p_operation_key: args.operationKey,
      }),
    receivePurchaseOrder: (args: {
      orderId: string;
      warehouseId: string;
      ddt: string;
      lines: { item_id: string; quantity: number }[];
      note: string;
      operationKey: string;
    }) =>
      client.rpc("receive_purchase_order", {
        p_order: args.orderId,
        p_warehouse: args.warehouseId,
        p_ddt: args.ddt,
        p_lines: args.lines,
        p_note: args.note,
        p_operation_key: args.operationKey,
      }),
    stockLevels: () => client.rpc("stock_levels"),
  };
}

/**
 * Archivio file su Supabase Storage (bucket privati `site-photos` e `documents`).
 * Il percorso deve iniziare con `{organization_id}/{site_id|generale}/`: le policy
 * di Storage lo verificano. I file si scaricano con URL firmati a scadenza breve.
 */
export class SupabaseBlobRepository implements BlobRepository {
  constructor(
    private readonly client: Client,
    private readonly bucket: "site-photos" | "documents",
  ) {}

  async put(path: string, blob: Blob): Promise<void> {
    const { error } = await this.client.storage.from(this.bucket).upload(path, blob, { upsert: false });
    if (error) throw error;
  }

  async get(path: string): Promise<Blob | null> {
    const { data, error } = await this.client.storage.from(this.bucket).download(path);
    if (error) return null;
    return data;
  }

  async delete(path: string): Promise<void> {
    const { error } = await this.client.storage.from(this.bucket).remove([path]);
    if (error) throw error;
  }

  async clear(): Promise<void> {
    throw new SupabaseNotWiredError("clear (Storage)");
  }

  async stats(): Promise<{ count: number; bytes: number }> {
    throw new SupabaseNotWiredError("stats (Storage)");
  }
}
