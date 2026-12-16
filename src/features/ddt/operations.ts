/**
 * DDT dalle operazioni di magazzino (0026), versione demo e regole condivise con l'app.
 *
 * Stesse regole delle funzioni server (`supabase/migrations/20261218000026_ddt_operazioni.sql`):
 * - quali operazioni generano un DDT e con quale causale, mittente, destinatario, luogo e rif. commessa
 *   (`operationDdtInfo`, come `_ddt_op_info`);
 * - il DDT da operazione NON muove il magazzino: righe solo degli articoli dell'operazione, quantità non oltre;
 * - un solo DDT attivo (bozza o emesso) per operazione; l'annullato libera l'operazione;
 * - operazione di un giorno precedente: emissione solo con conferma esplicita (registrata nell'audit);
 * - carico cliente: DDT del cliente in entrata (numero, data, allegato), mittente = cliente;
 * - operazione + DDT nella stessa transazione (`registerOperationWithDdt`).
 * In modalità Supabase queste azioni girano solo come validazione: scrive il server (`remote-commands.ts`).
 */
import type { DdtDocument, DdtLine, DdtParty, DemoDatabase, ID, Site, StockOperation, StockOperationKind, Warehouse } from "@/types/domain";
import { type Action, type ActionContext, DomainError, addAudit, assertCan, findOrThrow, guard, iso, ok } from "@/lib/domain/core";
import { registerStockOperation } from "@/features/inventory/operations";
import type { StockOperationInput } from "@/lib/validation/schemas";
import { INITIAL_INVENTORY_REF } from "@/config/labels";
import { companyParty, ddtList, formatDocDate, normSupplierNumber, normText, romeDate, taxIdFrom } from "@/features/ddt/format";
import { cleanFields, ddtHash, ddtPut, ddtRecord, ddtReplay, ddtResult, newDdtBase, partiesError, takeDdtNumber, type DdtFormFields, type DdtResult } from "@/features/ddt/service";

/** Motivo rapido della rettifica in diminuzione usata, per ora, come reso al cliente. */
export const CLIENT_RETURN_REASON = "Reso al cliente";

/** Avviso per il DDT generato dopo la partenza (operazione di un giorno precedente). */
export const LATE_DDT_WARNING = "Il DDT deve accompagnare la merce: generarlo dopo la partenza può non essere regolare.";

export interface OperationDdtLine {
  productId: ID;
  code: string;
  description: string;
  unit: string;
  /** Quantità dell'operazione: massimo per il DDT. */
  quantity: number;
}

export interface OperationDdtInfo {
  eligible: boolean;
  /** Perché non genera un DDT (vuoto se lo genera). */
  reason: string;
  direction: "uscita" | "entrata";
  causale: string;
  sender: DdtParty;
  recipient: DdtParty;
  carrier: string;
  transportBy: string;
  siteId: ID | null;
  jobRef: string;
  operationDate: string;
  /** Operazione di un giorno precedente a oggi (Roma): serve la conferma all'emissione. */
  late: boolean;
  lines: OperationDdtLine[];
}

/** Dati dell'operazione che servono alle proposte (anche per un'operazione non ancora registrata). */
export interface OperationLike {
  kind: StockOperationKind;
  fromWarehouseId: ID | null;
  toWarehouseId: ID | null;
  siteId: ID | null;
  supplierId: ID | null;
  reason: string;
  documentRef: string;
  occurredAt: string;
  lines: { productId: ID; quantity: number }[];
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const empty = (): DdtParty => ({ name: "", address: "", vat: "", place: "" });

export function siteAddress(s: Site | undefined | null): string {
  if (!s) return "";
  return [s.address, s.city].map((x) => x?.trim()).filter(Boolean).join(", ").slice(0, 250);
}

/** Testo del rif. commessa accanto al cantiere (che in stampa dà codice e nome): il committente (come `_ddt_site_job_ref`). */
export function siteJobRef(s: Site | undefined | null): string {
  if (!s || !s.client.trim()) return "";
  return `Committente: ${s.client.trim()}`.slice(0, 150);
}

/** Committente del cantiere come parte del DDT (reso al cliente, mittente del carico cliente). */
export function siteClientParty(s: Site | undefined | null): DdtParty {
  if (!s) return empty();
  return { name: s.client.trim().slice(0, 150), address: siteAddress(s), vat: "", place: siteAddress(s) };
}

export function isClientReturn(op: Pick<OperationLike, "kind" | "fromWarehouseId" | "toWarehouseId" | "reason">): boolean {
  return op.kind === "rettifica" && !!op.fromWarehouseId && !op.toWarehouseId && op.reason.trim().toLowerCase().startsWith(CLIENT_RETURN_REASON.toLowerCase());
}

/**
 * Operazioni per cui l'app propone il DDT: solo quelle con una parte esterna all'azienda (reso a fornitore,
 * carico cliente, rettifica «Reso al cliente»). Per gli spostamenti interni (affidamento, trasferimento, rientro,
 * consumo) vale il documento di assegnazione del Registro assegnazioni; il DDT interno è una domanda aperta per
 * il commercialista. Regola SOLO dell'interfaccia: il database (0026) consente ancora al titolare di generare il
 * DDT anche per gli spostamenti interni.
 */
export function ddtShownForOperation(op: Pick<OperationLike, "kind" | "fromWarehouseId" | "toWarehouseId" | "reason" | "documentRef">): boolean {
  if (op.kind === "reso_fornitore") return true;
  if (op.kind === "carico") return op.documentRef !== INITIAL_INVENTORY_REF;
  return isClientReturn(op);
}

function vehicle(w: Warehouse | undefined): string {
  if (!w) return "";
  return [w.name, w.plate ? `targa ${w.plate}` : ""].filter(Boolean).join(" – ").slice(0, 250);
}

/** Righe dell'operazione per articolo (quantità sommate), con codice, descrizione e unità dell'articolo. */
function opLines(db: DemoDatabase, lines: { productId: ID; quantity: number }[]): OperationDdtLine[] {
  const sum = new Map<ID, number>();
  for (const l of lines) sum.set(l.productId, r3((sum.get(l.productId) ?? 0) + l.quantity));
  return [...sum]
    .map(([productId, quantity]) => {
      const p = db.products.find((x) => x.id === productId);
      return { productId, code: (p?.sku ?? "").slice(0, 60), description: (p?.name ?? "Articolo").slice(0, 300), unit: (p?.unit ?? "").slice(0, 20), quantity };
    })
    .sort((a, b) => a.description.localeCompare(b.description, "it"));
}

/** Proposte per il DDT di un'operazione (stessa regola di `_ddt_op_info`). */
export function operationDdtDefaults(db: DemoDatabase, op: OperationLike, now: Date): OperationDdtInfo {
  const wf = db.warehouses.find((w) => w.id === op.fromWarehouseId);
  const wt = db.warehouses.find((w) => w.id === op.toWarehouseId);
  const site = db.sites.find((s) => s.id === (op.siteId ?? wt?.siteId ?? wf?.siteId));
  const sup = db.suppliers.find((s) => s.id === op.supplierId);
  const comp = companyParty(db.organization);
  const atSite: DdtParty = { ...comp, place: siteAddress(site) };
  let direction: "uscita" | "entrata" = "uscita";
  let causale = "";
  let sender: DdtParty = comp;
  let recipient: DdtParty = { ...comp, place: "" };
  let carrier = "";
  let why: string | null = null;

  switch (op.kind) {
    case "reso_fornitore":
      causale = "Reso a fornitore";
      recipient = { name: sup?.name ?? "", address: [sup?.address, sup?.city].map((x) => x?.trim()).filter(Boolean).join(", ").slice(0, 250), vat: taxIdFrom(sup?.vatNumber), place: "" };
      break;
    case "affidamento":
      // Nuova operazione verso un cantiere senza magazzino: il server lo crea (magazzino di cantiere).
      if (wt?.kind === "cantiere" || (!wt && op.siteId)) {
        causale = "Consegna a cantiere/commessa";
        recipient = atSite;
      } else {
        causale = "Trasferimento a furgone/squadra";
        carrier = vehicle(wt);
      }
      break;
    case "trasferimento":
      causale = "Trasferimento tra magazzini";
      recipient = { ...comp, place: (wt?.address ?? "").trim().slice(0, 250) };
      sender = { ...comp, place: ((wf?.address ?? "").trim() || comp.place).slice(0, 250) };
      break;
    case "rientro":
    case "reso_cantiere":
      causale = op.kind === "rientro" && wf?.kind !== "cantiere" ? "Rientro in magazzino" : "Rientro da cantiere";
      sender = site ? atSite : { ...comp, place: "" };
      recipient = { ...comp, place: ((wt?.address ?? "").trim() || comp.place).slice(0, 250) };
      break;
    case "consumo":
      if (wf?.kind === "furgone" || wf?.kind === "squadra") {
        causale = "Consegna a cantiere/commessa";
        recipient = atSite;
        carrier = vehicle(wf);
      } else {
        why = "consumo dal magazzino di cantiere: la merce è già in cantiere, non viaggia";
      }
      break;
    case "carico":
      if (op.documentRef === INITIAL_INVENTORY_REF) why = "l'inventario iniziale non ha DDT";
      else {
        direction = "entrata";
        sender = empty();
        recipient = comp;
      }
      break;
    case "rettifica":
      if (isClientReturn(op)) {
        causale = CLIENT_RETURN_REASON;
        recipient = empty();
      } else why = `una rettifica genera il DDT solo con il motivo «${CLIENT_RETURN_REASON}»`;
      break;
    case "acquisto":
      why = "l'acquisto ha il DDT del fornitore, che si registra dal ricevimento dell'ordine";
      break;
    default:
      why = "questa operazione non genera un DDT";
  }
  const operationDate = romeDate(new Date(op.occurredAt));
  return {
    eligible: why === null,
    reason: why ?? "",
    direction,
    causale,
    sender,
    recipient,
    carrier,
    transportBy: direction === "uscita" && why === null ? "Mittente" : "",
    siteId: site?.id ?? null,
    jobRef: siteJobRef(site),
    operationDate,
    late: operationDate < romeDate(now),
    lines: opLines(db, op.lines),
  };
}

/** Operazione registrata → dati per le proposte (righe dai movimenti). */
export function operationLikeOf(db: DemoDatabase, op: StockOperation): OperationLike {
  return {
    kind: op.kind, fromWarehouseId: op.fromWarehouseId, toWarehouseId: op.toWarehouseId, siteId: op.siteId, supplierId: op.supplierId,
    reason: op.reason, documentRef: op.documentRef, occurredAt: op.occurredAt,
    lines: db.movements.filter((m) => m.operationId === op.id).map((m) => ({ productId: m.productId, quantity: m.quantity })),
  };
}

/** DDT attivo (bozza o emesso) di un'operazione, se c'è. */
export function activeDdtOfOperation(db: Pick<DemoDatabase, "ddtDocuments">, operationId: ID): DdtDocument | null {
  return ddtList(db).find((d) => d.operationId === operationId && d.status !== "annullato") ?? null;
}

/** Carichi cliente senza DDT del cliente (escluso l'inventario iniziale): «DDT del cliente non registrato». */
export function clientLoadsWithoutDdt(db: DemoDatabase): StockOperation[] {
  return db.stockOperations.filter((o) => o.kind === "carico" && o.documentRef !== INITIAL_INVENTORY_REF && !activeDdtOfOperation(db, o.id));
}

/**
 * Articoli della commessa (come `ddt_site_products`): richiesti (richieste approvate o consegnate) e consegnati
 * (affidamenti al magazzino del cantiere, consumi da furgone o squadra). Proposte per le righe del DDT.
 */
export function siteProducts(db: DemoDatabase, siteId: ID, query = "") {
  const q = normText(query);
  const siteWh = new Set(db.warehouses.filter((w) => w.siteId === siteId).map((w) => w.id));
  const req = new Map<ID, number>();
  for (const r of db.materialRequests) {
    if (r.siteId !== siteId || !["approvata", "in_ordine", "parzialmente_consegnata", "consegnata"].includes(r.status)) continue;
    for (const i of r.items) req.set(i.productId, r3((req.get(i.productId) ?? 0) + (i.quantityApproved ?? i.quantityRequested)));
  }
  const del = new Map<ID, number>();
  for (const m of db.movements) {
    const toSite = m.toWarehouseId && siteWh.has(m.toWarehouseId);
    const used = m.type === "scarico_cantiere" && m.siteId === siteId && !(m.fromWarehouseId && siteWh.has(m.fromWarehouseId));
    if (toSite || used) del.set(m.productId, r3((del.get(m.productId) ?? 0) + m.quantity));
  }
  return db.products
    .filter((p) => req.has(p.id) || del.has(p.id))
    .filter((p) => !q || normText(p.name).includes(q) || normText(p.sku).includes(q))
    .map((p) => ({ productId: p.id, code: p.sku, description: p.name, unit: p.unit, requested: req.get(p.id) ?? 0, delivered: del.get(p.id) ?? 0 }))
    .sort((a, b) => a.description.localeCompare(b.description, "it"))
    .slice(0, 50);
}

// ---------------------------------------------------------------------------
// Validazione righe e creazione
// ---------------------------------------------------------------------------

export interface OperationDdtLineInput {
  productId: ID;
  quantity: number;
}

/** Righe del DDT: solo articoli dell'operazione, una volta, quantità > 0 e non oltre (come `_ddt_op_lines`). */
export function checkOperationLines(info: OperationDdtInfo, number: string, lines: OperationDdtLineInput[]) {
  const seen = new Set<ID>();
  const out = lines.map((l) => {
    if (seen.has(l.productId)) throw new DomainError("Un articolo compare due volte: unisci le righe in una sola.");
    seen.add(l.productId);
    const ref = info.lines.find((x) => x.productId === l.productId);
    if (!ref) throw new DomainError("Articolo non presente nell'operazione: il DDT riporta solo la merce dell'operazione.");
    if (!(l.quantity > 0) || r3(l.quantity) !== l.quantity) throw new DomainError(`${ref.description}: la quantità deve essere maggiore di zero, al massimo 3 decimali.`);
    if (l.quantity > ref.quantity) {
      throw new DomainError(`${ref.description}: al massimo ${String(ref.quantity).replace(".", ",")} ${ref.unit} (quantità dell'operazione ${number}).`);
    }
    return { productId: ref.productId, code: ref.code, description: ref.description, quantity: l.quantity, unit: ref.unit };
  });
  if (out.length === 0) throw new DomainError("Aggiungi almeno una riga.");
  return out;
}

export interface SaveOperationDdtInput extends DdtFormFields {
  id: ID;
  operationId: ID;
  lines: OperationDdtLineInput[];
  operationKey: string;
}

export interface ClientDdtFields {
  ddtNumber: string;
  ddtDate: string;
  attachmentPath: string | null;
  sender: DdtParty;
  siteId: ID | null;
  jobRef: string;
  notes: string;
}

function opOf(db: DemoDatabase, id: ID): StockOperation {
  return findOrThrow(db.stockOperations, id, "Operazione");
}

function draftFor(db: DemoDatabase, ctx: ActionContext, id: ID, op: StockOperation, input: DdtFormFields & { lines?: OperationDdtLineInput[] }): DemoDatabase {
  const info = operationDdtDefaults(db, operationLikeOf(db, op), ctx.now);
  if (!info.eligible) throw new DomainError(`${op.number}: ${info.reason}.`);
  if (info.direction === "entrata") throw new DomainError("Per il carico cliente si registra il DDT del cliente (numero, data, allegato).");
  const f = cleanFields(db, input);
  const lines = checkOperationLines(info, op.number, input.lines ?? info.lines.map((l) => ({ productId: l.productId, quantity: l.quantity })));
  const active = activeDdtOfOperation(db, op.id);
  if (active && active.id !== id) throw new DomainError(`L'operazione ${op.number} ha già un DDT: aprilo dal registro o annullalo prima di generarne un altro.`);
  const existing = ddtList(db).find((d) => d.id === id);
  if (existing && (existing.status !== "bozza" || existing.kind !== "operazione" || existing.operationId !== op.id)) {
    throw new DomainError("Il DDT è già emesso o annullato, o è di un'altra operazione: non si modifica.");
  }
  const doc: DdtDocument = {
    ...(existing ?? {
      ...newDdtBase(ctx, id), direction: "uscita" as const, kind: "operazione" as const, status: "bozza" as const,
      supplierId: op.supplierId, warehouseId: op.fromWarehouseId ?? op.toWarehouseId, operationId: op.id,
    }),
    ...f,
    draftLines: lines,
    updatedAt: iso(ctx.now),
  };
  return ddtPut(db, doc);
}

function issueFor(db: DemoDatabase, ctx: ActionContext, id: ID, confirmLate: boolean): DemoDatabase {
  const d = findOrThrow(ddtList(db), id, "DDT");
  if (d.status !== "bozza") throw new DomainError("Il DDT è già emesso o annullato.");
  if (d.kind !== "operazione" || !d.operationId) throw new DomainError("Questo DDT non è di un'operazione di magazzino.");
  const op = opOf(db, d.operationId);
  const info = operationDdtDefaults(db, operationLikeOf(db, op), ctx.now);
  const pe = partiesError(d);
  if (pe) throw new DomainError(pe);
  if (!d.causale.trim()) throw new DomainError("Indica la causale del trasporto.");
  checkOperationLines(info, op.number, d.draftLines.map((l) => ({ productId: l.productId!, quantity: l.quantity })));
  if (info.late && !confirmLate) throw new DomainError(`${LATE_DDT_WARNING} Conferma per procedere.`);
  const [counted, n] = takeDdtNumber(db, ctx.now, d.series);
  const lines: DdtLine[] = d.draftLines.map((l, i) => ({ id: ctx.newId(), position: i + 1, ...l, originalLineId: null, deliveryItemId: null }));
  const next = ddtPut(counted, { ...d, status: "emesso", year: n.year, number: n.number, docDate: n.date, issuedAt: iso(ctx.now), issuedBy: ctx.user.id, draftLines: [], lines, updatedAt: iso(ctx.now) });
  return addAudit(next, ctx, {
    action: "ddt.emesso", entityType: "ddt", entityId: d.id,
    summary: `DDT ${n.number} del ${formatDocDate(n.date)} emesso dall'operazione ${op.number} (il magazzino era già aggiornato)${info.late ? " · generato dopo la partenza, confermato" : ""}`,
  });
}

function clientFor(db: DemoDatabase, ctx: ActionContext, op: StockOperation, input: ClientDdtFields): [DemoDatabase, ID] {
  const info = operationDdtDefaults(db, operationLikeOf(db, op), ctx.now);
  if (!info.eligible) throw new DomainError(`${op.number}: ${info.reason}.`);
  if (info.direction !== "entrata") throw new DomainError("Il DDT del cliente si registra solo per il carico cliente.");
  const number = input.ddtNumber.trim();
  if (!number) throw new DomainError("Indica il numero del DDT del cliente.");
  if (number.length > 40) throw new DomainError("Numero del DDT: al massimo 40 caratteri.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.ddtDate)) throw new DomainError("Indica la data del DDT del cliente.");
  if (input.ddtDate > romeDate(ctx.now)) throw new DomainError("La data del DDT del cliente non può essere nel futuro.");
  if (input.attachmentPath && !new RegExp(`^${db.organization.id}/ddt/\\d{4}/[0-9a-f-]{36}\\.(pdf|jpg|jpeg|png|webp)$`, "i").test(input.attachmentPath)) {
    throw new DomainError("Allegato non valido: carica di nuovo il file.");
  }
  const f = cleanFields(db, { ...emptyFields(), sender: input.sender, siteId: input.siteId, jobRef: input.jobRef, notes: input.notes });
  if (!f.sender.name) throw new DomainError("Indica il cliente (mittente del DDT).");
  if (activeDdtOfOperation(db, op.id)) throw new DomainError(`L'operazione ${op.number} ha già un DDT registrato.`);
  const year = Number(input.ddtDate.slice(0, 4));
  const dup = ddtList(db).find(
    (d) => d.direction === "entrata" && !d.supplierId && d.status !== "annullato" && d.year === year
      && normText(d.sender.name) === normText(f.sender.name) && normSupplierNumber(d.supplierNumber) === normSupplierNumber(number),
  );
  if (dup) throw new DomainError(`Il DDT n. ${dup.supplierNumber} del ${formatDocDate(dup.docDate)} di ${dup.sender.name} è già registrato.`);
  const id = ctx.newId();
  const lines: DdtLine[] = info.lines.map((l, i) => ({ id: ctx.newId(), position: i + 1, productId: l.productId, code: l.code, description: l.description, quantity: l.quantity, unit: l.unit, originalLineId: null, deliveryItemId: null }));
  const doc: DdtDocument = {
    ...newDdtBase(ctx, id), direction: "entrata", kind: "entrata", status: "emesso", year, supplierNumber: number, docDate: input.ddtDate,
    sender: f.sender, recipient: companyParty(db.organization), notes: f.notes, siteId: f.siteId, jobRef: f.jobRef,
    warehouseId: op.toWarehouseId, operationId: op.id, attachmentPath: input.attachmentPath || null, lines, issuedAt: iso(ctx.now), issuedBy: ctx.user.id,
  };
  const next = addAudit(ddtPut(db, doc), ctx, {
    action: "ddt.registrato", entityType: "ddt", entityId: id, summary: `DDT del cliente n. ${number} del ${formatDocDate(input.ddtDate)} registrato per il carico ${op.number}`,
  });
  return [next, id];
}

export function emptyFields(): DdtFormFields {
  return {
    sender: empty(), recipient: empty(), causale: "", transportBy: "", carrier: "", goodsAppearance: "", packages: null, weightKg: null, port: "",
    transportStartDate: null, transportStartTime: null, notes: "", siteId: null, jobRef: "",
  };
}

// ---------------------------------------------------------------------------
// Azioni (solo titolare)
// ---------------------------------------------------------------------------

/** Bozza (nuova o esistente) del DDT di un'operazione già registrata. */
export const saveOperationDdt: Action<SaveOperationDdtInput, DdtResult> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "ddt.manage");
    const hash = ddtHash(input);
    const prev = ddtReplay(db, input.operationKey, "ddt_op_draft", hash);
    if (prev) return ok(db, ddtResult(db, prev, true), { duplicate: true });
    let next = draftFor(db, ctx, input.id, opOf(db, input.operationId), input);
    next = ddtRecord(next, input.operationKey, "ddt_op_draft", hash, input.id);
    next = addAudit(next, ctx, { action: "ddt.bozza", entityType: "ddt", entityId: input.id, summary: "Bozza di DDT da operazione di magazzino salvata" });
    return ok(next, ddtResult(next, input.id, false));
  });

/** Emissione del DDT di un'operazione (nessun movimento). Operazione di un giorno precedente: conferma esplicita. */
export const issueOperationDdt: Action<{ id: ID; confirmLate: boolean; operationKey: string }, DdtResult> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "ddt.manage");
    const hash = ddtHash(input);
    const prev = ddtReplay(db, input.operationKey, "ddt_op_issue", hash);
    if (prev) return ok(db, ddtResult(db, prev, true), { duplicate: true });
    let next = issueFor(db, ctx, input.id, input.confirmLate === true);
    next = ddtRecord(next, input.operationKey, "ddt_op_issue", hash, input.id);
    return ok(next, ddtResult(next, input.id, false));
  });

/** DDT del cliente per un carico cliente già registrato. */
export const registerOperationClientDdt: Action<ClientDdtFields & { operationId: ID; operationKey: string }, DdtResult> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "ddt.manage");
    const hash = ddtHash(input);
    const prev = ddtReplay(db, input.operationKey, "ddt_op_client", hash);
    if (prev) return ok(db, ddtResult(db, prev, true), { duplicate: true });
    const [withDdt, id] = clientFor(db, ctx, opOf(db, input.operationId), input);
    const next = ddtRecord(withDdt, input.operationKey, "ddt_op_client", hash, id);
    return ok(next, ddtResult(next, id, false));
  });

export interface RegisterWithDdtInput {
  /** Operazione di magazzino (come `registerStockOperation`) con la sua chiave. */
  values: StockOperationInput;
  stockOperationKey: string;
  /** DDT in uscita: campi del modulo e righe (assenti = tutte); carico cliente: dati del DDT del cliente. */
  ddt: (DdtFormFields & { lines: OperationDdtLineInput[] }) | null;
  client: ClientDdtFields | null;
  issue: boolean;
  operationKey: string;
}

/** Nuova operazione di magazzino + DDT, tutto o niente (stessa transazione sul server). */
export const registerOperationWithDdt: Action<RegisterWithDdtInput, DdtResult & { operationNumber: string }> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "ddt.manage");
    const hash = ddtHash(input);
    const prev = ddtReplay(db, input.operationKey, "ddt_op_register", hash);
    if (prev) {
      const d = ddtList(db).find((x) => x.id === prev);
      const op = db.stockOperations.find((o) => o.id === d?.operationId);
      return ok(db, { ...ddtResult(db, prev, true), operationNumber: op?.number ?? "" }, { duplicate: true });
    }
    const reg = registerStockOperation(db, { values: input.values, operationKey: input.stockOperationKey }, ctx);
    if (!reg.ok) return reg;
    const op = opOf(reg.db, reg.value.operationId);
    let next: DemoDatabase;
    let id: ID;
    if (op.kind === "carico") {
      if (!input.client) throw new DomainError("Indica i dati del DDT del cliente.");
      [next, id] = clientFor(reg.db, ctx, op, input.client);
    } else {
      if (!input.ddt) throw new DomainError("Indica i dati del DDT.");
      id = ctx.newId();
      next = draftFor(reg.db, ctx, id, op, input.ddt);
      if (input.issue) next = issueFor(next, ctx, id, false);
    }
    next = ddtRecord(next, input.operationKey, "ddt_op_register", hash, id);
    next = addAudit(next, ctx, { action: "ddt.operazione", entityType: "ddt", entityId: id, summary: `Operazione ${op.number} registrata con il DDT` });
    return ok(next, { ...ddtResult(next, id, false), operationNumber: op.number });
  });

