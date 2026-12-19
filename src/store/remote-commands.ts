/**
 * Scritture verso Supabase (pacchetto 4a): lista bianca dei comandi e payload delle RPC.
 *
 * Ogni comando collega un'azione di dominio (usata in locale SOLO per validare, con gli stessi messaggi della
 * demo) alla scrittura sul server. Regole dei payload:
 * - chiavi di idempotenza: si invia solo l'UUID di `useOperationKey`; il prefisso (`op:`, `manual:`, `consumo:`,
 *   `request:…`, `order:…`) lo aggiunge il server;
 * - i movimenti non inviano mai costi, autore o data: li decide il server. Il costo unitario si invia solo
 *   dalla scheda articolo del titolare (`products.unit_cost`, il costo anagrafico);
 * - gli id nuovi (articolo, rapportino, righe) sono generati dal client: un reinvio non crea doppioni.
 *
 * Pacchetto 7c: lavori degli operai (register/update/review_work_entry, solo online) e rapportino con
 * `save_daily_report_with_work` (in coda, ripiego su `save_daily_report` se la funzione manca).
 *
 * Anagrafiche (0021 cantieri, personale e account; 0024 fornitori, mezzi e attrezzature): solo online, con la chiave
 * del modulo.
 *
 * Tutto ciò che non è qui resta «Disponibile a breve» in modalità Supabase: nessun salvataggio locale silenzioso.
 */
import type { DemoDatabase, DemoUser, ID } from "@/types/domain";
import type { StockOperationResult as StockOperationResultT } from "@/features/inventory/operations";
import type { Action } from "@/lib/domain/core";
import type { ReadTable } from "@/repositories/supabase/mappers";
import type { ManualMovementInput, StockCountInput, StockOperationInput, WarehouseInput } from "@/lib/validation/schemas";
import { createProduct, updateProduct, registerConsumption, registerManualMovement } from "@/features/inventory/service";
import {
  closeWarehouse,
  createLocation,
  createWarehouse,
  renameLocation,
  renameWarehouse,
  setLocationActive,
  deleteLocation,
  moveLocation,
  setProductLocation,
  setWarehouseResponsible,
  addWarehouseMember,
  removeWarehouseMember,
} from "@/features/inventory/warehouses";
import { registerStockCount, type StockCountResult } from "@/features/inventory/temporary";
import { registerStockOperation } from "@/features/inventory/operations";
import { createProductCategory, renameProductCategory, setProductCategoryActive } from "@/features/inventory/categories";
import { importInitialInventory, importPayload, type InitialInventoryResult } from "@/features/inventory/import-csv";
import { receiveOrder } from "@/features/procurement/orders";
import {
  cancelDdt,
  issueDdt,
  receiveOrderWithDdt,
  registerIncomingDdt,
  returnToSupplier,
  saveDdtDraft,
  setDdtAttachment,
  setDdtCreditNote,
  updateCompanyProfile,
  type DdtFormFields,
  type DdtResult,
} from "@/features/ddt/service";
import {
  issueOperationDdt,
  registerOperationClientDdt,
  registerOperationWithDdt,
  saveOperationDdt,
  type ClientDdtFields,
} from "@/features/ddt/operations";
import { deliverRequest } from "@/features/procurement/requests";
import { assignAndConsume, type AssignConsumeResult } from "@/features/inventory/operations";
import { regularizeReportReturn } from "@/features/reports/service";
import type { AssignConsumeInput } from "@/lib/validation/schemas";
import { saveReportDraft, submitReport } from "@/features/reports/service";
import { cancelAssignment, registerAssignment, type AssignmentResult } from "@/features/equipment/assignments";
import { createSite, updateSite, updateSiteStatus } from "@/features/sites/service";
import { assignEmployee, createEmployee, updateEmployee } from "@/features/employees/service";
import { createEquipment, createSupplier, setEquipmentActive, setSupplierActive, updateEquipment, updateSupplier } from "@/features/misc/service";
import { normalizeIban } from "@/lib/validation/fiscal";
import { linkAccount, normalizeEmail, setProfileActive, setProfileRole } from "@/features/employees/accounts";
import type { EmployeeInput, EquipmentInput, SiteInput, SupplierInput } from "@/lib/validation/schemas";
import { confirmWorkEntry, registerWork, requestWorkEntryCorrection, updateWorkEntry } from "@/features/worker/service";
import { MOVEMENT_TYPE, STOCK_OPERATION_KIND } from "@/config/labels";
import { formatDate, formatQty } from "@/lib/utils/format";
import { QUEUED_COMMANDS, type QueuedCommandName, type QueuedSendResult } from "@/store/outbox/commands";
import type { OutboxArea } from "@/store/outbox/types";
import { uuid } from "@/lib/utils/id";

/** Tabelle scritte direttamente (insert/update consentiti dalle policy RLS); tutto il resto passa dalle RPC. */
export type WritableTable = "products";

/** Scritture sul server. Ogni errore è una `RemoteWriteError` (rete o server). */
export interface RemoteWriter {
  rpc(name: string, args: Record<string, unknown>): Promise<unknown>;
  insert(table: WritableTable, row: Record<string, unknown>): Promise<void>;
  update(table: WritableTable, id: string, patch: Record<string, unknown>): Promise<void>;
}

export interface RemoteSendContext<I, T> {
  input: I;
  /** Esito dell'azione locale (solo validazione): stato simulato e valore, con gli id generati dal client. */
  local: { db: DemoDatabase; value: T };
  /** Stato prima dell'azione (quello letto dal server). */
  before: DemoDatabase;
  user: DemoUser;
}

export interface RemoteSendResult<T> {
  value: T;
  /** Il server ha riconosciuto un reinvio (stessa chiave, stesso contenuto): nulla di nuovo registrato. */
  duplicate?: boolean;
}

/** Operazione pronta per la coda offline: comando del registro, payload e testo per le liste. */
export interface QueuedCall {
  command: QueuedCommandName;
  payload: Record<string, unknown>;
  summary: string;
  area: OutboxArea;
  /** Voci collegate (id del rapportino). */
  group: string | null;
}

/**
 * Comando che passa dalla coda offline (pacchetto 4b). Il payload si costruisce alla registrazione, dal
 * risultato dell'azione locale: dopo una chiusura della pagina lo stato simulato non esiste più.
 */
export interface QueueSpec<I, T> {
  /** Chiave di idempotenza dell'input (moduli con `useOperationKey`); assente = generata dalla coda. */
  key(input: I): string | undefined;
  build(ctx: RemoteSendContext<I, T> & { operationKey: string; clientRecordedAt: string }): QueuedCall;
  /** Valore per il modulo: dalla risposta del server, o (`null`) dall'azione locale se l'invio è rimasto in coda. */
  value(ctx: RemoteSendContext<I, T>, result: QueuedSendResult | null): T;
}

export interface RemoteCommand<I, T> {
  /** Nome per i log, per la chiave di «una scrittura alla volta» e per le voci della coda. */
  name: string;
  send(writer: RemoteWriter, ctx: RemoteSendContext<I, T>): Promise<RemoteSendResult<T>>;
  /**
   * Tabelle da rileggere dopo la conferma. Movimenti nuovi, giacenze, audit e notifiche si rileggono sempre
   * (aggiornamento rapido): qui solo le altre.
   */
  reload: readonly ReadTable[];
  /** Presente se il comando passa dalla coda offline. */
  queue?: QueueSpec<I, T>;
}

// ---------------------------------------------------------------------------
// Payload (funzioni pure, testate in tests/remote-commands.test.ts)
// ---------------------------------------------------------------------------

const orNull = (v: string | null | undefined) => (v ? v : null);

/** Articolo per insert/update su `products`. `unit_cost` solo se noto (il titolare lo vede e lo modifica). */
export function productRow(db: DemoDatabase, id: ID): Record<string, unknown> {
  const p = db.products.find((x) => x.id === id);
  if (!p) throw new Error("Articolo non trovato dopo la validazione");
  const row: Record<string, unknown> = {
    sku: p.sku,
    name: p.name,
    category: p.category,
    category_id: orNull(p.categoryId),
    subcategory_id: orNull(p.subcategoryId),
    description: p.description,
    unit: p.unit,
    min_stock: p.minStock,
    supplier_id: orNull(p.supplierId),
    location: p.location,
    active: p.active,
  };
  if (typeof p.unitCost === "number" && Number.isFinite(p.unitCost)) row.unit_cost = p.unitCost;
  return row;
}

/** `register_stock_operation`: testata e righe dal modulo, chiave = solo UUID. */
export function stockOperationPayload(values: StockOperationInput, operationKey: string): Record<string, unknown> {
  return {
    kind: values.kind,
    operation_key: operationKey,
    from_warehouse_id: orNull(values.fromWarehouseId),
    to_warehouse_id: orNull(values.toWarehouseId),
    site_id: orNull(values.siteId),
    supplier_id: orNull(values.supplierId),
    employee_id: orNull(values.employeeId),
    adjustment: values.kind === "rettifica" ? values.adjustment : null,
    reason: values.reason,
    note: values.note,
    document_ref: values.documentRef,
    lines: values.lines.map((l) => ({ product_id: l.productId, quantity: l.quantity })),
  };
}

const MANUAL_TO_OPERATION = {
  carico_iniziale: "carico",
  acquisto: "acquisto",
  trasferimento: "trasferimento",
  rettifica: "rettifica",
  reso_fornitore: "reso_fornitore",
  reso_cantiere: "reso_cantiere",
} as const satisfies Record<Exclude<ManualMovementInput["type"], "scarico_cantiere">, StockOperationInput["kind"]>;

export type ManualMovementCall =
  | { rpc: "register_stock_movement"; args: { p_movement: Record<string, unknown> } }
  | { rpc: "register_stock_operation"; args: { p_operation: Record<string, unknown> } };

/**
 * Movimento manuale del titolare. Lo scarico da un magazzino fisso verso un cantiere è un movimento singolo
 * (`register_stock_movement`, modalità `manuale`); tutti gli altri tipi sono operazioni di una riga.
 */
export function manualMovementCall(v: ManualMovementInput, operationKey: string): ManualMovementCall {
  if (v.type === "scarico_cantiere") {
    return {
      rpc: "register_stock_movement",
      args: {
        p_movement: {
          mode: "manuale",
          type: "scarico_cantiere",
          product_id: v.productId,
          quantity: v.quantity,
          from_warehouse_id: orNull(v.fromWarehouseId),
          site_id: orNull(v.siteId),
          reason: v.reason,
          document_ref: v.documentRef,
          operation_key: operationKey,
        },
      },
    };
  }
  const kind = MANUAL_TO_OPERATION[v.type];
  const single = v.fromWarehouseId ?? v.toWarehouseId;
  const from = kind === "trasferimento" || kind === "reso_fornitore" ? v.fromWarehouseId : null;
  const to = kind === "carico" || kind === "acquisto" || kind === "trasferimento" || kind === "reso_cantiere" ? v.toWarehouseId : null;
  return {
    rpc: "register_stock_operation",
    args: {
      p_operation: stockOperationPayload(
        {
          kind,
          // La rettifica si registra su un solo magazzino: il verso lo dice `adjustment`.
          fromWarehouseId: kind === "rettifica" ? single : from,
          toWarehouseId: kind === "rettifica" ? null : to,
          siteId: kind === "reso_cantiere" ? v.siteId : null,
          supplierId: kind === "acquisto" || kind === "reso_fornitore" ? v.supplierId : null,
          employeeId: null,
          adjustment: kind === "rettifica" ? v.adjustment : null,
          reason: v.reason,
          note: "",
          documentRef: v.documentRef,
          lines: [{ productId: v.productId, quantity: v.quantity }],
        },
        operationKey,
      ),
    },
  };
}

/** Rapportino in bozza per `save_daily_report`: testata e righe dallo stato validato. Foto e lavori collegati esclusi. */
export function dailyReportPayload(db: DemoDatabase, id: ID): Record<string, unknown> {
  const r = db.dailyReports.find((x) => x.id === id);
  if (!r) throw new Error("Rapportino non trovato dopo la validazione");
  return {
    id: r.id,
    site_id: r.siteId,
    date: r.date,
    weather: r.weather,
    temperature: r.temperature,
    problems: r.problems,
    delays: r.delays,
    notes: r.notes,
    incident: { occurred: r.incident.occurred, description: r.incident.description },
    workers: r.workers.map((w) => ({ employee_id: w.employeeId, hours: w.hours })),
    works: r.works.map((w) => ({ id: w.id, description: w.description, activity_id: orNull(w.activityId), quantity: w.quantity, unit: w.unit })),
    materials: r.materials.map((m) => ({
      id: m.id,
      product_id: m.productId,
      quantity: m.quantity,
      source: m.source,
      warehouse_id: m.source === "magazzino" || m.source === "affidato" ? orNull(m.warehouseId) : null,
      employee_id: m.source === "affidato" ? orNull(m.employeeId) : null,
    })),
  };
}

const positiveLines = (lines: { itemId: ID; quantity: number }[]) =>
  lines.filter((l) => l.quantity > 0).map((l) => ({ item_id: l.itemId, quantity: l.quantity }));

// ---------------------------------------------------------------------------
// Comandi
// ---------------------------------------------------------------------------

const REPORT_TABLES = ["daily_reports", "daily_report_incidents", "daily_report_workers", "daily_report_works", "daily_report_materials", "work_entries", "work_entry_events"] as const;
const WORK_TABLES = ["work_entries", "work_entry_events", "activities"] as const;
const ORDER_TABLES = ["purchase_orders", "purchase_order_items", "purchase_order_deliveries", "purchase_order_delivery_lines", "procurement_events"] as const;
const REQUEST_TABLES = ["material_requests", "material_request_items", "material_request_deliveries", "material_request_delivery_lines", "procurement_events"] as const;

type CommandFor<A> = A extends Action<infer I, infer T> ? RemoteCommand<I, T> : never;

const productCreate: CommandFor<typeof createProduct> = {
  name: "products.create",
  reload: ["products"],
  async send(w, { local }) {
    await w.insert("products", { id: local.value, organization_id: local.db.organization.id, ...productRow(local.db, local.value) });
    return { value: local.value };
  },
};

const productUpdate: CommandFor<typeof updateProduct> = {
  name: "products.update",
  reload: ["products"],
  async send(w, { input, local }) {
    // Disattivazione compresa: `active = false` dalla stessa scheda (gli articoli non si cancellano).
    await w.update("products", input.id, productRow(local.db, input.id));
    return { value: undefined };
  },
};

const locationCreate: CommandFor<typeof createLocation> = {
  name: "locations.create",
  reload: ["warehouse_locations"],
  async send(w, { input, local }) {
    const id = await w.rpc("create_location", { p_warehouse: input.warehouseId, p_parent: orNull(input.parentId), p_name: input.name.trim() });
    return { value: typeof id === "string" ? id : local.value };
  },
};

/** Payload di `create_warehouse`: codice in maiuscolo, targa normalizzata dal server (come plateSchema). */
export function warehousePayload(v: WarehouseInput): Record<string, unknown> {
  return {
    name: v.name.trim(),
    code: v.code.trim().toUpperCase(),
    address: v.address.trim(),
    kind: v.kind,
    responsible_employee_id: orNull(v.responsibleEmployeeId),
    plate: v.kind === "furgone" ? orNull(v.plate) : null,
    site_id: v.kind === "principale" || v.kind === "deposito" ? null : orNull(v.siteId),
    equipment_id: v.kind === "furgone" ? orNull(v.equipmentId) : null,
  };
}

/** Anagrafica dei magazzini: online (operazioni del titolare, non in coda), come le ubicazioni. */
const warehouseCreate: CommandFor<typeof createWarehouse> = {
  name: "warehouses.create",
  reload: ["warehouses"],
  async send(w, { input, local }) {
    const id = await w.rpc("create_warehouse", { p_warehouse: warehousePayload(input) });
    return { value: typeof id === "string" ? id : local.value };
  },
};

const warehouseClose: CommandFor<typeof closeWarehouse> = {
  name: "warehouses.close",
  reload: ["warehouses"],
  async send(w, { input }) {
    const already = await w.rpc("close_warehouse", { p_warehouse: input.id });
    return { value: { duplicate: already === true }, duplicate: already === true };
  },
};

const warehouseResponsible: CommandFor<typeof setWarehouseResponsible> = {
  name: "warehouses.responsible",
  reload: ["warehouses", "audit_logs"],
  async send(w, { input }) {
    await w.rpc("set_warehouse_responsible", { p_warehouse: input.id, p_employee: orNull(input.employeeId) });
    return { value: undefined };
  },
};

const warehouseMemberAdd: CommandFor<typeof addWarehouseMember> = {
  name: "warehouses.member_add",
  reload: ["warehouses", "warehouse_members", "audit_logs"],
  async send(w, { input }) {
    const r = (await w.rpc("add_warehouse_member", { p_warehouse: input.id, p_employee: input.employeeId })) as { duplicate?: boolean } | null;
    return { value: { duplicate: r?.duplicate === true }, duplicate: r?.duplicate === true };
  },
};

const warehouseMemberRemove: CommandFor<typeof removeWarehouseMember> = {
  name: "warehouses.member_remove",
  reload: ["warehouses", "warehouse_members", "audit_logs"],
  async send(w, { input }) {
    const r = (await w.rpc("remove_warehouse_member", { p_warehouse: input.id, p_employee: input.employeeId })) as { duplicate?: boolean } | null;
    return { value: { duplicate: r?.duplicate === true }, duplicate: r?.duplicate === true };
  },
};

const productLocationSet: CommandFor<typeof setProductLocation> = {
  name: "locations.product",
  reload: ["product_locations"],
  async send(w, { input }) {
    await w.rpc("set_product_location", { p_product: input.productId, p_warehouse: input.warehouseId, p_location: orNull(input.locationId) });
    return { value: undefined };
  },
};

const categoryCreate: CommandFor<typeof createProductCategory> = {
  name: "categories.create",
  reload: ["product_categories"],
  async send(w, { input, local }) {
    const id = await w.rpc("create_product_category", { p_parent: orNull(input.parentId), p_name: input.name.trim() });
    return { value: typeof id === "string" ? id : local.value };
  },
};

// 0019 — Impostazioni › Magazzino: rinomina e disattivazione. Solo online (non in coda): sono decisioni del
// titolare da ufficio, il server ricontrolla ruolo, nomi tra fratelli e stato del padre.

/** Payload di `rename_warehouse`: solo nome e indirizzo (tipo, codice, targa e responsabile non cambiano). */
export function renameWarehousePayload(v: { id: string; name: string; address: string }): Record<string, unknown> {
  return { p_warehouse: v.id, p_name: v.name.trim(), p_address: v.address.trim() };
}

const warehouseRename: CommandFor<typeof renameWarehouse> = {
  name: "warehouses.rename",
  reload: ["warehouses", "warehouse_renames"],
  async send(w, { input }) {
    const changed = await w.rpc("rename_warehouse", renameWarehousePayload(input));
    return { value: { changed: changed === true } };
  },
};

const locationRename: CommandFor<typeof renameLocation> = {
  name: "locations.rename",
  reload: ["warehouse_locations"],
  async send(w, { input }) {
    const changed = await w.rpc("rename_location", { p_location: input.id, p_name: input.name.trim() });
    return { value: { changed: changed === true } };
  },
};

const locationActive: CommandFor<typeof setLocationActive> = {
  name: "locations.active",
  reload: ["warehouse_locations"],
  async send(w, { input, local }) {
    const changed = await w.rpc("set_location_active", { p_location: input.id, p_active: input.active });
    return { value: { changed: changed === true, children: local.value.children } };
  },
};

/** 0023: eliminazione (online, idempotente sulla chiave). */
export function deleteLocationPayload(input: Parameters<typeof deleteLocation>[1]): Record<string, unknown> {
  return {
    operation_key: input.operationKey,
    location_id: input.id,
    confirm_branch: input.confirmBranch,
    articles: input.articles ?? null,
    target_location_id: input.articles === "move" ? orNull(input.targetId) : null,
    expected_sublocations: input.expectedSublocations,
    expected_articles: input.expectedArticles,
  };
}

const locationDelete: CommandFor<typeof deleteLocation> = {
  name: "locations.delete",
  reload: ["warehouse_locations", "product_locations"],
  async send(w, { input, local }) {
    const res = (await w.rpc("delete_location", { p: deleteLocationPayload(input) })) as
      | { deleted?: number; path?: string; articles?: number; duplicate?: boolean }
      | null;
    const value = {
      deleted: Number(res?.deleted ?? local.value.deleted),
      path: res?.path ?? local.value.path,
      articles: Number(res?.articles ?? local.value.articles),
      duplicate: Boolean(res?.duplicate),
    };
    return { value, duplicate: value.duplicate };
  },
};

const locationMove: CommandFor<typeof moveLocation> = {
  name: "locations.move",
  reload: ["warehouse_locations"],
  async send(w, { input, local }) {
    const res = (await w.rpc("move_location", { p: { operation_key: input.operationKey, location_id: input.id, parent_id: orNull(input.parentId) } })) as
      | { changed?: boolean; old_path?: string; new_path?: string; duplicate?: boolean }
      | null;
    const value = { changed: res?.changed ?? local.value.changed, oldPath: res?.old_path ?? local.value.oldPath, newPath: res?.new_path ?? local.value.newPath };
    return { value, duplicate: Boolean(res?.duplicate) };
  },
};

const categoryRename: CommandFor<typeof renameProductCategory> = {
  name: "categories.rename",
  reload: ["product_categories"],
  async send(w, { input }) {
    const changed = await w.rpc("rename_product_category", { p_category: input.id, p_name: input.name.trim() });
    return { value: { changed: changed === true } };
  },
};

const categoryActive: CommandFor<typeof setProductCategoryActive> = {
  name: "categories.active",
  reload: ["product_categories"],
  async send(w, { input, local }) {
    const changed = await w.rpc("set_product_category_active", { p_category: input.id, p_active: input.active });
    return { value: { changed: changed === true, children: local.value.children } };
  },
};

/** Inventario iniziale: online (operazione del titolare da ufficio), tutto o niente sul server. */
const inventoryImport: CommandFor<typeof importInitialInventory> = {
  name: "inventory.import",
  reload: ["products", "product_categories", "warehouse_locations", "product_locations", "stock_operations"],
  async send(w, { input }) {
    const res = (await w.rpc("import_initial_inventory_v2", { p_payload: importPayload(input) })) as
      | { id: string | null; number: string | null; duplicate: boolean; created_products: number }
      | null;
    const value: InitialInventoryResult = {
      operationId: res?.id ?? null,
      number: res?.number ?? null,
      duplicate: Boolean(res?.duplicate),
      createdProducts: Number(res?.created_products) || 0,
    };
    return { value, duplicate: value.duplicate };
  },
};

/**
 * Comando dalla coda offline: `send` (usato solo se l'archivio della coda non è disponibile) passa dallo stesso
 * registro `QUEUED_COMMANDS` con lo stesso payload.
 */
function queued<I, T>(name: string, reload: readonly ReadTable[], spec: QueueSpec<I, T>): RemoteCommand<I, T> {
  return {
    name,
    reload,
    queue: spec,
    async send(w, ctx) {
      const operationKey = spec.key(ctx.input) ?? uuid();
      const call = spec.build({ ...ctx, operationKey, clientRecordedAt: new Date().toISOString() });
      const result = await QUEUED_COMMANDS[call.command](w, call.payload);
      return { value: spec.value(ctx, result), duplicate: result.duplicate };
    },
  };
}

const productName = (db: DemoDatabase, id: ID) => db.products.find((p) => p.id === id)?.name ?? "Articolo";
const qtyOf = (db: DemoDatabase, id: ID, q: number) => {
  const p = db.products.find((x) => x.id === id);
  return p ? formatQty(q, p.unit) : String(q);
};
const siteName = (db: DemoDatabase, id: ID | null | undefined) => (id ? (db.sites.find((s) => s.id === id)?.name ?? "Cantiere") : "");
const withRecordedAt = (payload: Record<string, unknown>, at: string) => ({ ...payload, client_recorded_at: at });

const stockOperation = queued<{ values: StockOperationInput; operationKey: string }, StockOperationResultT>("stock.operation", ["stock_operations"], {
  key: (input) => input.operationKey,
  build: ({ input, before, clientRecordedAt }) => {
    const v = input.values;
    const lines = v.lines.length === 1 ? `${qtyOf(before, v.lines[0].productId, v.lines[0].quantity)} ${productName(before, v.lines[0].productId)}` : `${v.lines.length} articoli`;
    return {
      command: "register_stock_operation",
      payload: withRecordedAt(stockOperationPayload(v, input.operationKey), clientRecordedAt),
      summary: `${STOCK_OPERATION_KIND[v.kind].label} · ${lines}${v.siteId ? ` → ${siteName(before, v.siteId)}` : ""}`,
      area: "magazzino",
      group: null,
    };
  },
  value: ({ local }, res) => {
    const data = (res?.data ?? null) as { id?: string; number?: string; duplicate?: boolean } | null;
    return data?.id ? { operationId: data.id, number: data.number ?? local.value.number, duplicate: data.duplicate === true } : { ...local.value, duplicate: false };
  },
});

/** Conta di fine giornata: payload di `register_stock_count` (chiave conta:{uuid} aggiunta dal server). */
export function stockCountPayload(v: StockCountInput, countKey: string): Record<string, unknown> {
  return {
    count_key: countKey,
    warehouse_id: v.warehouseId,
    lines: v.lines.map((l) => ({ product_id: l.productId, expected: l.expected, counted: l.counted, reason: l.counted !== l.expected ? l.reason : null })),
  };
}

const stockCount = queued<{ values: StockCountInput; countKey: string }, StockCountResult>("stock.count", ["stock_operations", "stock_counts"], {
  key: (input) => input.countKey,
  build: ({ input, before, clientRecordedAt }) => {
    const v = input.values;
    const wh = before.warehouses.find((x) => x.id === v.warehouseId)?.name ?? "Magazzino";
    const diffs = v.lines.filter((l) => l.counted !== l.expected).length;
    return {
      command: "register_stock_count",
      payload: withRecordedAt(stockCountPayload(v, input.countKey), clientRecordedAt),
      summary: `Conta di fine giornata · ${wh} · ${v.lines.length} ${v.lines.length === 1 ? "articolo" : "articoli"}, ${diffs === 0 ? "nessuna differenza" : `${diffs} ${diffs === 1 ? "differenza" : "differenze"}`}`,
      area: "magazzino",
      group: null,
    };
  },
  value: ({ local }, res) => {
    const data = (res?.data ?? null) as { id?: string; number?: string; duplicate?: boolean; differences?: number; operations?: { id: string; number: string; reason: string }[] } | null;
    if (!data?.id) return { ...local.value, duplicate: false };
    return {
      countId: data.id,
      number: data.number ?? local.value.number,
      duplicate: data.duplicate === true,
      differences: Number(data.differences ?? local.value.differences) || 0,
      operations: (data.operations ?? []).map((o) => ({ id: o.id, number: o.number, reason: o.reason as StockCountResult["operations"][number]["reason"] })),
    };
  },
});

const manualMovement = queued<{ values: ManualMovementInput; operationKey: string }, { duplicate: boolean }>("stock.manual", ["stock_operations"], {
  key: (input) => input.operationKey,
  build: ({ input, before, clientRecordedAt }) => {
    const v = input.values;
    const call = manualMovementCall(v, input.operationKey);
    const payload = call.rpc === "register_stock_movement" ? call.args.p_movement : call.args.p_operation;
    return {
      command: call.rpc,
      payload: withRecordedAt(payload, clientRecordedAt),
      summary: `${MOVEMENT_TYPE[v.type].label} · ${qtyOf(before, v.productId, v.quantity)} ${productName(before, v.productId)}${v.siteId ? ` → ${siteName(before, v.siteId)}` : ""}`,
      area: "magazzino",
      group: null,
    };
  },
  value: (_ctx, res) => ({ duplicate: res?.duplicate ?? false }),
});

/** Consumo in cantiere: payload di `register_stock_movement` (modalità `consumo`). */
export function consumptionPayload(v: { productId: ID; quantity: number; warehouseId: ID; siteId: ID; note: string; employeeId?: ID | null }, operationKey: string): Record<string, unknown> {
  return {
    ...(v.employeeId ? { employee_id: v.employeeId } : {}),
    mode: "consumo",
    type: "scarico_cantiere",
    product_id: v.productId,
    quantity: v.quantity,
    from_warehouse_id: v.warehouseId,
    site_id: v.siteId,
    reason: v.note.trim() || "Materiale utilizzato in cantiere",
    operation_key: operationKey,
  };
}

const consumption = queued<{ values: Parameters<typeof consumptionPayload>[0]; operationKey: string }, { duplicate: boolean }>("stock.consumption", [], {
  key: (input) => input.operationKey,
  build: ({ input, before, clientRecordedAt }) => {
    const v = input.values;
    return {
      command: "register_stock_movement",
      payload: withRecordedAt(consumptionPayload(v, input.operationKey), clientRecordedAt),
      summary: `Consumo · ${qtyOf(before, v.productId, v.quantity)} ${productName(before, v.productId)} → ${siteName(before, v.siteId)}`,
      area: "magazzino",
      group: null,
    };
  },
  value: (_ctx, res) => ({ duplicate: res?.duplicate ?? false }),
});

const orderReceive: CommandFor<typeof receiveOrder> = {
  name: "orders.receive",
  reload: ORDER_TABLES,
  async send(w, { input }) {
    const n = await w.rpc("receive_purchase_order", {
      p_order: input.id,
      p_warehouse: input.warehouseId,
      p_ddt: input.ddtNumber.trim(),
      p_lines: positiveLines(input.lines),
      p_note: input.note,
      p_operation_key: input.operationKey,
    });
    return { value: { movements: Number(n) || 0, duplicate: false } };
  },
};

const requestDeliver: CommandFor<typeof deliverRequest> = {
  name: "requests.deliver",
  reload: REQUEST_TABLES,
  async send(w, { input }) {
    const n = await w.rpc("deliver_material_request", {
      p_request: input.id,
      p_warehouse: input.warehouseId,
      p_lines: positiveLines(input.lines),
      p_note: input.note,
      p_operation_key: input.operationKey,
    });
    return { value: { movements: Number(n) || 0, duplicate: false } };
  },
};

type SaveInput = Parameters<typeof saveReportDraft>[1];
type SubmitInput = Parameters<typeof submitReport>[1];

const reportLabel = (db: DemoDatabase, id: ID) => {
  const r = db.dailyReports.find((x) => x.id === id);
  return r ? `${siteName(db, r.siteId)} del ${formatDate(r.date)}` : "";
};

/**
 * Payload di `save_daily_report_with_work` (0018): il rapportino, gli id dei lavori da collegare (ordinati, senza
 * doppioni) e la chiave del salvataggio. Si costruisce UNA volta, all'accodamento: il reinvio dalla coda manda gli
 * stessi byte con la stessa chiave, così il server risponde «duplicato» invece di salvare due volte.
 */
export function reportSavePayload(db: DemoDatabase, id: ID, operationKey: string): Record<string, unknown> {
  const r = db.dailyReports.find((x) => x.id === id);
  const ids = [...new Set(r?.workEntryIds ?? [])].sort();
  return { p: dailyReportPayload(db, id), work_entry_ids: ids, operation_key: operationKey };
}

export type ReportSaveResult = { id: ID; removedPhotoIds: ID[]; workNotLinked?: boolean };

const reportSave = queued<SaveInput, ReportSaveResult>("reports.save", REPORT_TABLES, {
  key: () => undefined,
  build: ({ local, operationKey }) => ({
    command: "save_daily_report_with_work",
    payload: reportSavePayload(local.db, local.value.id, operationKey),
    summary: `Rapportino ${reportLabel(local.db, local.value.id)} · bozza`,
    area: "rapportini",
    group: local.value.id,
  }),
  // Le foto non passano da qui (archivio non ancora disponibile con il database): nulla da rimuovere.
  value: ({ local }, res) => {
    const data = (res?.data ?? null) as { fallback?: boolean } | null;
    const wanted = local.db.dailyReports.find((r) => r.id === local.value.id)?.workEntryIds?.length ?? 0;
    // Ripiego: rapportino salvato, lavori non collegati. Lo si dichiara solo se c'erano lavori da collegare.
    return { id: local.value.id, removedPhotoIds: [], ...(data?.fallback && wanted > 0 ? { workNotLinked: true } : {}) };
  },
});

// ---------------------------------------------------------------------------
// Lavori degli operai (0018): solo online, con la chiave del modulo (stessa chiave = nessun doppione)
// ---------------------------------------------------------------------------

type WorkContent = { hours: number; progress: number; description: string; notes?: string; warehouseId: ID | null; materials: { productId: ID; quantity: number }[] };

/** Contenuto di un lavoro per `register_work_entry` / `update_work_entry`. Le foto restano fuori (archivio non collegato). */
export function workContentPayload(v: WorkContent): Record<string, unknown> {
  const materials = v.materials.filter((m) => m.productId).map((m) => ({ product_id: m.productId, quantity: m.quantity }));
  return {
    hours: v.hours,
    progress: v.progress,
    description: v.description.trim(),
    notes: (v.notes ?? "").trim(),
    warehouse_id: materials.length ? orNull(v.warehouseId) : null,
    materials,
    photo_ids: [],
  };
}

const workRegister: CommandFor<typeof registerWork> = {
  name: "work.register",
  reload: WORK_TABLES,
  async send(w, { input }) {
    const res = (await w.rpc("register_work_entry", { p: { ...workContentPayload(input), activity_id: input.activityId, operation_key: input.operationKey } })) as
      | { id: string; number: string; duplicate: boolean }
      | null;
    return { value: { id: res?.id ?? "", number: res?.number ?? "", duplicate: Boolean(res?.duplicate), photos: 0 }, duplicate: Boolean(res?.duplicate) };
  },
};

const workUpdate: CommandFor<typeof updateWorkEntry> = {
  name: "work.update",
  reload: WORK_TABLES,
  async send(w, { input }) {
    if (!input.operationKey) throw new Error("Chiave della correzione mancante");
    const res = (await w.rpc("update_work_entry", { p: { ...workContentPayload(input), id: input.id, operation_key: input.operationKey } })) as { duplicate?: boolean } | null;
    return { value: { removedPhotoIds: [] }, duplicate: Boolean(res?.duplicate) };
  },
};

// ---------------------------------------------------------------------------
// Registro assegnazioni di mezzi e attrezzature (0020): solo online, chiave del modulo
// ---------------------------------------------------------------------------

const ASSIGNMENT_TABLES = ["equipment", "equipment_assignment_log"] as const satisfies readonly ReadTable[];

function assignmentValue(res: unknown): AssignmentResult {
  const r = (res ?? null) as { id?: string; number?: string; duplicate?: boolean } | null;
  return { id: r?.id ?? "", number: r?.number ?? "", duplicate: Boolean(r?.duplicate) };
}

/** Payload di `register_assignment`. */
export function assignmentPayload(v: Parameters<typeof registerAssignment>[1]): Record<string, unknown> {
  return {
    equipment_id: v.equipmentId,
    responsible_id: orNull(v.responsibleId),
    vehicle_id: orNull(v.vehicleId),
    site_id: orNull(v.siteId),
    note: (v.note ?? "").trim(),
    operation_key: v.operationKey,
  };
}

const assignmentRegister: CommandFor<typeof registerAssignment> = {
  name: "equipment.assign",
  reload: ASSIGNMENT_TABLES,
  async send(w, { input }) {
    const value = assignmentValue(await w.rpc("register_assignment", { p: assignmentPayload(input) }));
    return { value, duplicate: value.duplicate };
  },
};

const assignmentCancel: CommandFor<typeof cancelAssignment> = {
  name: "equipment.assign.cancel",
  reload: ASSIGNMENT_TABLES,
  async send(w, { input }) {
    const value = assignmentValue(await w.rpc("cancel_assignment", { p: { id: input.id, note: (input.note ?? "").trim(), operation_key: input.operationKey } }));
    return { value, duplicate: value.duplicate };
  },
};

// ---------------------------------------------------------------------------
// Anagrafiche (0021): cantieri, personale, account. Solo online, chiave del modulo.
// ---------------------------------------------------------------------------

const SITE_TABLES = ["sites", "employees", "site_assignments"] as const satisfies readonly ReadTable[];
const PEOPLE_TABLES = ["employees", "site_assignments", "profiles"] as const satisfies readonly ReadTable[];

function requireKey(key: string | undefined): string {
  if (!key) throw new Error("Chiave dell'operazione mancante");
  return key;
}
function registryValue(res: unknown): { id: string; duplicate: boolean } {
  const r = (res ?? null) as { id?: string; duplicate?: boolean } | null;
  return { id: r?.id ?? "", duplicate: Boolean(r?.duplicate) };
}

/** Payload di `create_site` / `update_site`. Budget e importo li invia solo il titolare (unico che li gestisce). */
export function sitePayload(v: SiteInput, operationKey: string): Record<string, unknown> {
  return {
    operation_key: operationKey,
    code: v.code.trim().toUpperCase(),
    name: v.name.trim(),
    client: v.client.trim(),
    address: v.address.trim(),
    city: v.city.trim(),
    description: v.description.trim(),
    start_date: v.startDate,
    expected_end_date: v.expectedEndDate,
    budget: v.budget,
    contract_value: v.contractValue,
    foreman_id: orNull(v.foremanId),
    worker_ids: [...v.workerIds].sort(),
    status: v.status,
    progress: Math.round(v.progress),
    notes: v.notes.trim(),
  };
}

/** Payload di `create_employee` / `update_employee`. */
export function employeePayload(v: EmployeeInput, operationKey: string): Record<string, unknown> {
  return {
    operation_key: operationKey,
    first_name: v.firstName.trim(),
    last_name: v.lastName.trim(),
    job_title: v.jobTitle.trim(),
    phone: v.phone.trim(),
    email: normalizeEmail(v.email),
    site_id: orNull(v.siteId),
    status: v.status,
    hire_date: v.hireDate || null,
    skills: v.skills,
    hourly_cost: v.hourlyCost,
    notes: v.notes.trim(),
  };
}

const siteCreate: CommandFor<typeof createSite> = {
  name: "sites.create",
  reload: SITE_TABLES,
  async send(w, { input }) {
    const r = registryValue(await w.rpc("create_site", { p: sitePayload(input, requireKey(input.operationKey)) }));
    return { value: r.id, duplicate: r.duplicate };
  },
};

const siteUpdate: CommandFor<typeof updateSite> = {
  name: "sites.update",
  reload: SITE_TABLES,
  async send(w, { input }) {
    const r = registryValue(await w.rpc("update_site", { p: { ...sitePayload(input.values, requireKey(input.operationKey)), id: input.id } }));
    return { value: undefined, duplicate: r.duplicate };
  },
};

const siteStatus: CommandFor<typeof updateSiteStatus> = {
  name: "sites.status",
  reload: ["sites"],
  async send(w, { input }) {
    const r = registryValue(await w.rpc("set_site_status", {
      p: { operation_key: requireKey(input.operationKey), id: input.id, status: input.status, progress: Math.round(input.progress) },
    }));
    return { value: undefined, duplicate: r.duplicate };
  },
};

const employeeCreate: CommandFor<typeof createEmployee> = {
  name: "employees.create",
  reload: PEOPLE_TABLES,
  async send(w, { input }) {
    const r = registryValue(await w.rpc("create_employee", { p: employeePayload(input, requireKey(input.operationKey)) }));
    return { value: r.id, duplicate: r.duplicate };
  },
};

const employeeUpdate: CommandFor<typeof updateEmployee> = {
  name: "employees.update",
  reload: PEOPLE_TABLES,
  async send(w, { input }) {
    const r = registryValue(await w.rpc("update_employee", { p: { ...employeePayload(input.values, requireKey(input.operationKey)), id: input.id } }));
    return { value: undefined, duplicate: r.duplicate };
  },
};

const employeeAssign: CommandFor<typeof assignEmployee> = {
  name: "employees.assign",
  reload: PEOPLE_TABLES,
  async send(w, { input }) {
    const r = registryValue(await w.rpc("assign_employee_site", {
      p: { operation_key: requireKey(input.operationKey), employee_id: input.employeeId, site_id: orNull(input.siteId), note: input.note.trim() },
    }));
    return { value: undefined, duplicate: r.duplicate };
  },
};

/** Payload di `link_account`: e-mail in minuscolo, conferma esplicita solo per il titolare. */
export function linkAccountPayload(v: Parameters<typeof linkAccount>[1]): Record<string, unknown> {
  return {
    operation_key: v.operationKey,
    employee_id: v.employeeId,
    email: normalizeEmail(v.email),
    role: v.role,
    confirm_admin: v.role === "admin" && v.confirmAdmin === true,
  };
}

const accountLink: CommandFor<typeof linkAccount> = {
  name: "accounts.link",
  reload: ["profiles"],
  async send(w, { input }) {
    const r = registryValue(await w.rpc("link_account", { p: linkAccountPayload(input) }));
    return { value: r.id, duplicate: r.duplicate };
  },
};

const accountRole: CommandFor<typeof setProfileRole> = {
  name: "accounts.role",
  reload: ["profiles"],
  async send(w, { input }) {
    const r = registryValue(await w.rpc("set_profile_role", {
      p: { operation_key: input.operationKey, profile_id: input.profileId, role: input.role, confirm_admin: input.role === "admin" && input.confirmAdmin === true },
    }));
    return { value: undefined, duplicate: r.duplicate };
  },
};

const accountActive: CommandFor<typeof setProfileActive> = {
  name: "accounts.active",
  reload: ["profiles"],
  async send(w, { input }) {
    const r = registryValue(await w.rpc("set_profile_active", { p: { operation_key: input.operationKey, profile_id: input.profileId, active: input.active } }));
    return { value: undefined, duplicate: r.duplicate };
  },
};

// ---------------------------------------------------------------------------
// Anagrafiche (0024): fornitori, mezzi e attrezzature. Solo online, chiave del modulo.
// ---------------------------------------------------------------------------

const SUPPLIER_TABLES = ["suppliers"] as const satisfies readonly ReadTable[];
const EQUIPMENT_TABLES = ["equipment"] as const satisfies readonly ReadTable[];

/**
 * Payload di `create_supplier` / `update_supplier`. Condizioni di pagamento e IBAN si inviano solo se leggibili
 * (titolare): un valore non letto (`null`) non si invia, così il server non lo azzera.
 */
export function supplierPayload(v: SupplierInput, operationKey: string, reserved: { paymentTerms: boolean; iban: boolean } = { paymentTerms: true, iban: true }): Record<string, unknown> {
  return {
    operation_key: operationKey,
    code: v.code.trim().toUpperCase(),
    name: v.name.trim(),
    contact_name: v.contactName.trim(),
    phone: v.phone.trim(),
    email: v.email.trim().toLowerCase(),
    address: v.address.trim(),
    city: v.city.trim(),
    vat_number: v.vatNumber.trim(),
    categories: [...new Set(v.categories)].sort(),
    ...(reserved.paymentTerms ? { payment_terms: v.paymentTerms.trim() } : {}),
    ...(reserved.iban ? { iban: normalizeIban(v.iban) } : {}),
    notes: v.notes.trim(),
  };
}

/** Payload di `create_equipment` / `update_equipment`: mai responsabile, commessa o mezzo (solo assegnazioni, 0020). */
export function equipmentPayload(v: EquipmentInput, operationKey: string): Record<string, unknown> {
  return {
    operation_key: operationKey,
    code: v.code.trim().toUpperCase(),
    name: v.name.trim(),
    category: v.category,
    status: v.status,
    purchase_date: v.purchaseDate || null,
    next_maintenance: v.nextMaintenance || null,
    daily_cost: v.dailyCost,
    notes: v.notes.trim(),
  };
}

const supplierCreate: CommandFor<typeof createSupplier> = {
  name: "suppliers.create",
  reload: SUPPLIER_TABLES,
  async send(w, { input }) {
    const r = registryValue(await w.rpc("create_supplier", { p: supplierPayload(input, requireKey(input.operationKey)) }));
    return { value: r.id, duplicate: r.duplicate };
  },
};

const supplierUpdate: CommandFor<typeof updateSupplier> = {
  name: "suppliers.update",
  reload: SUPPLIER_TABLES,
  async send(w, { input, before }) {
    const cur = before.suppliers.find((s) => s.id === input.id);
    const reserved = { paymentTerms: cur?.paymentTerms != null, iban: cur?.iban != null };
    const r = registryValue(await w.rpc("update_supplier", { p: { ...supplierPayload(input.values, requireKey(input.operationKey), reserved), id: input.id } }));
    return { value: undefined, duplicate: r.duplicate };
  },
};

const supplierActive: CommandFor<typeof setSupplierActive> = {
  name: "suppliers.active",
  reload: SUPPLIER_TABLES,
  async send(w, { input }) {
    const r = registryValue(await w.rpc("set_supplier_active", { p: { operation_key: requireKey(input.operationKey), id: input.id, active: input.active } }));
    return { value: undefined, duplicate: r.duplicate };
  },
};

const equipmentCreate: CommandFor<typeof createEquipment> = {
  name: "equipment.create",
  reload: EQUIPMENT_TABLES,
  async send(w, { input }) {
    const r = registryValue(await w.rpc("create_equipment", { p: equipmentPayload(input, requireKey(input.operationKey)) }));
    return { value: r.id, duplicate: r.duplicate };
  },
};

const equipmentUpdate: CommandFor<typeof updateEquipment> = {
  name: "equipment.update",
  reload: EQUIPMENT_TABLES,
  async send(w, { input }) {
    const r = registryValue(await w.rpc("update_equipment", { p: { ...equipmentPayload(input.values, requireKey(input.operationKey)), id: input.id } }));
    return { value: undefined, duplicate: r.duplicate };
  },
};

const equipmentActive: CommandFor<typeof setEquipmentActive> = {
  name: "equipment.active",
  reload: EQUIPMENT_TABLES,
  async send(w, { input }) {
    const r = registryValue(await w.rpc("set_equipment_active", { p: { operation_key: requireKey(input.operationKey), id: input.id, active: input.active } }));
    return { value: undefined, duplicate: r.duplicate };
  },
};

/** Payload di `review_work_entry`: conferma o richiesta di correzione. */
export function reviewPayload(id: ID, action: "conferma" | "correzione", note: string, operationKey: string): Record<string, unknown> {
  return { id, action, note: note.trim(), operation_key: operationKey };
}

const workConfirm: CommandFor<typeof confirmWorkEntry> = {
  name: "work.confirm",
  reload: WORK_TABLES,
  async send(w, { input }) {
    if (!input.operationKey) throw new Error("Chiave della conferma mancante");
    const res = (await w.rpc("review_work_entry", { p: reviewPayload(input.id, "conferma", input.note ?? "", input.operationKey) })) as { duplicate?: boolean } | null;
    return { value: undefined, duplicate: Boolean(res?.duplicate) };
  },
};

const workCorrection: CommandFor<typeof requestWorkEntryCorrection> = {
  name: "work.correction",
  reload: WORK_TABLES,
  async send(w, { input }) {
    if (!input.operationKey) throw new Error("Chiave della richiesta mancante");
    const res = (await w.rpc("review_work_entry", { p: reviewPayload(input.id, "correzione", input.reason, input.operationKey) })) as { duplicate?: boolean } | null;
    return { value: undefined, duplicate: Boolean(res?.duplicate) };
  },
};

const reportSubmit = queued<SubmitInput, { movements: number; corrections: number }>("reports.submit", REPORT_TABLES, {
  key: () => undefined,
  // Il server scarica le righe «magazzino» non ancora movimentate; le righe già scaricate non cambiano
  // (save_daily_report le blocca), quindi non esistono rettifiche dei consumi.
  build: ({ input, local, operationKey }) => ({
    command: "submit_daily_report",
    payload: { report_id: input.id, operation_key: operationKey },
    summary: `Invio rapportino ${reportLabel(local.db, input.id)}`,
    area: "rapportini",
    group: input.id,
  }),
  value: ({ local }, res) => {
    const data = (res?.data ?? null) as { movements?: number } | null;
    return { movements: res ? Number(data?.movements) || 0 : local.value.movements, corrections: 0 };
  },
});

/** «Affida e consuma» (titolare): payload di `assign_and_consume` (chiave affcons:{uuid} aggiunta dal server). */
export function assignConsumePayload(v: AssignConsumeInput, operationKey: string): Record<string, unknown> {
  return {
    operation_key: operationKey,
    from_warehouse_id: v.fromWarehouseId,
    to_warehouse_id: orNull(v.toWarehouseId),
    site_id: v.siteId,
    employee_id: v.employeeId,
    reason: v.reason,
    note: v.note,
    document_ref: v.documentRef,
    lines: v.lines.map((l) => ({ product_id: l.productId, quantity: l.quantity })),
  };
}

const assignConsume = queued<{ values: AssignConsumeInput; operationKey: string }, AssignConsumeResult>("stock.assign_consume", ["stock_operations"], {
  key: (input) => input.operationKey,
  build: ({ input, before, clientRecordedAt }) => {
    const v = input.values;
    const lines = v.lines.length === 1 ? `${qtyOf(before, v.lines[0].productId, v.lines[0].quantity)} ${productName(before, v.lines[0].productId)}` : `${v.lines.length} articoli`;
    return {
      command: "assign_and_consume",
      payload: withRecordedAt(assignConsumePayload(v, input.operationKey), clientRecordedAt),
      summary: `Affida e consuma · ${lines} → ${siteName(before, v.siteId)}`,
      area: "magazzino",
      group: null,
    };
  },
  value: ({ local }, res) => {
    const d = (res?.data ?? null) as { affidamento?: { id: string; number: string }; consumo?: { id: string; number: string }; duplicate?: boolean } | null;
    return d?.affidamento && d.consumo ? { affidamento: d.affidamento, consumo: d.consumo, duplicate: d.duplicate === true } : { ...local.value, duplicate: false };
  },
});

/** «Regolarizza reso» (titolare): solo online, è una decisione dell'ufficio sul registro. */
const returnRegularize: CommandFor<typeof regularizeReportReturn> = {
  name: "reports.regularize_return",
  reload: [...REPORT_TABLES],
  async send(w, { input }) {
    const r = (await w.rpc("regularize_report_return", {
      p: { operation_key: input.operationKey, report_id: input.reportId, line_id: input.lineId, to_warehouse_id: input.toWarehouseId, quantity: input.quantity, reason: input.reason },
    })) as { movement_id: string; quantity: number; duplicate: boolean } | null;
    const value = { movementId: r?.movement_id ?? "", quantity: Number(r?.quantity) || input.quantity, duplicate: r?.duplicate === true };
    return { value, duplicate: value.duplicate };
  },
};

// ---------------------------------------------------------------------------
// DDT (0025): solo online, chiave del modulo. Numero, data e testi definitivi li decide il server.
// ---------------------------------------------------------------------------

const DDT_TABLES = ["ddt_documents", "ddt_lines", "ddt_credit_notes"] as const satisfies readonly ReadTable[];

function ddtValue(res: unknown): DdtResult {
  const r = (res ?? null) as { id?: string; number?: number | null; year?: number | null; doc_date?: string | null; duplicate?: boolean } | null;
  return { id: r?.id ?? "", number: r?.number ?? null, year: r?.year ?? null, docDate: r?.doc_date ?? null, duplicate: Boolean(r?.duplicate) };
}

const numOrNull = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Campi comuni del modulo DDT → colonne della 0025. */
export function ddtFormPayload(f: Omit<DdtFormFields, "causale"> & { causale?: string }): Record<string, unknown> {
  return {
    sender_name: f.sender.name.trim(), sender_address: f.sender.address.trim(), sender_vat: f.sender.vat.trim(), sender_place: f.sender.place.trim(),
    recipient_name: f.recipient.name.trim(), recipient_address: f.recipient.address.trim(), recipient_vat: f.recipient.vat.trim(),
    recipient_place: f.recipient.place.trim(),
    ...(f.causale !== undefined ? { causale: f.causale.trim() } : {}),
    transport_by: f.transportBy.trim(), carrier: f.carrier.trim(), goods_appearance: f.goodsAppearance.trim(),
    packages: numOrNull(f.packages), weight_kg: numOrNull(f.weightKg), port: f.port.trim(),
    transport_start_date: f.transportStartDate || null, transport_start_time: f.transportStartTime || null,
    notes: f.notes.trim(), site_id: orNull(f.siteId), job_ref: f.jobRef.trim(),
  };
}

export function companyProfilePayload(v: Parameters<typeof updateCompanyProfile>[1]): Record<string, unknown> {
  return {
    legal_name: v.legalName.trim(), vat_number: v.vatNumber.trim(), fiscal_code: v.fiscalCode.trim(), legal_address: v.legalAddress.trim(),
    operating_address: v.operatingAddress.trim(), phone: v.phone.trim(), email: v.email.trim(), logo_path: orNull(v.logoPath), operation_key: v.operationKey,
  };
}

export function receiveWithDdtPayload(v: Parameters<typeof receiveOrderWithDdt>[1]): Record<string, unknown> {
  return {
    order_id: v.id, warehouse_id: v.warehouseId, ddt_number: v.ddtNumber.trim(), ddt_date: v.ddtDate, attachment_path: orNull(v.attachmentPath),
    lines: positiveLines(v.lines), note: v.note, operation_key: v.operationKey,
  };
}

export function draftPayload(v: Parameters<typeof saveDdtDraft>[1]): Record<string, unknown> {
  return {
    id: v.id, ...ddtFormPayload(v),
    lines: v.lines.map((l) => ({ product_id: orNull(l.productId), code: l.code.trim(), description: l.description.trim(), quantity: l.quantity, unit: l.unit.trim() })),
    operation_key: v.operationKey,
  };
}

export function returnPayload(v: Parameters<typeof returnToSupplier>[1]): Record<string, unknown> {
  return {
    original_ddt_id: v.originalDdtId,
    lines: v.lines.filter((l) => l.quantity > 0).map((l) => ({ original_line_id: l.originalLineId, quantity: l.quantity })),
    // La causale del reso la fissa il server («Reso a fornitore»): non si invia.
    return_reason: v.returnReason, return_reason_text: v.returnReasonText.trim(), ...ddtFormPayload({ ...v, causale: undefined }), operation_key: v.operationKey,
  };
}

const ddtCommand = <A extends Action<never, DdtResult>>(name: string, rpc: string, reload: readonly ReadTable[], payload: (input: Parameters<A>[1]) => Record<string, unknown>): CommandFor<A> =>
  ({
    name,
    reload,
    async send(w: RemoteWriter, { input }: { input: Parameters<A>[1] }) {
      const value = ddtValue(await w.rpc(rpc, { p: payload(input) }));
      return { value, duplicate: value.duplicate };
    },
  }) as unknown as CommandFor<A>;

const companyUpdate: CommandFor<typeof updateCompanyProfile> = {
  name: "company.update",
  reload: ["organizations"],
  async send(w, { input }) {
    const r = registryValue(await w.rpc("update_company_profile", { p: companyProfilePayload(input) }));
    return { value: { duplicate: r.duplicate }, duplicate: r.duplicate };
  },
};

const orderReceiveDdt: CommandFor<typeof receiveOrderWithDdt> = {
  name: "orders.receive_ddt",
  reload: [...ORDER_TABLES, ...DDT_TABLES, "stock_operations"],
  async send(w, { input }) {
    const value = ddtValue(await w.rpc("receive_purchase_order_ddt", { p: receiveWithDdtPayload(input) }));
    return { value: { ...value, movements: value.duplicate ? 0 : positiveLines(input.lines).length }, duplicate: value.duplicate };
  },
};

const ddtIncoming = ddtCommand<typeof registerIncomingDdt>("ddt.incoming", "register_incoming_ddt", DDT_TABLES, (v) => ({
  delivery_id: v.deliveryId, ddt_number: v.ddtNumber.trim(), ddt_date: v.ddtDate, attachment_path: orNull(v.attachmentPath), operation_key: v.operationKey,
}));
const ddtAttachment = ddtCommand<typeof setDdtAttachment>("ddt.attachment", "set_ddt_attachment", DDT_TABLES, (v) => ({
  id: v.id, attachment_path: v.attachmentPath, operation_key: v.operationKey,
}));
const ddtDraft = ddtCommand<typeof saveDdtDraft>("ddt.draft", "save_ddt_draft", DDT_TABLES, draftPayload);
const ddtIssue = ddtCommand<typeof issueDdt>("ddt.issue", "issue_ddt", DDT_TABLES, (v) => ({ id: v.id, confirm_no_stock: v.confirmNoStock === true, operation_key: v.operationKey }));
const ddtReturn = ddtCommand<typeof returnToSupplier>("ddt.return", "return_to_supplier", [...DDT_TABLES, "stock_operations"], returnPayload);
const ddtCancel = ddtCommand<typeof cancelDdt>("ddt.cancel", "cancel_ddt", [...DDT_TABLES, "stock_operations"], (v) => ({ id: v.id, reason: v.reason.trim(), operation_key: v.operationKey }));
const ddtCredit = ddtCommand<typeof setDdtCreditNote>("ddt.credit", "set_ddt_credit_note", DDT_TABLES, (v) => ({
  ddt_id: v.ddtId, status: v.status, number: v.number.trim(), date: v.date || null, amount: numOrNull(v.amount), note: v.note.trim(), operation_key: v.operationKey,
}));

// ---------------------------------------------------------------------------
// DDT dalle operazioni di magazzino (0026): solo online, chiave del modulo.
// ---------------------------------------------------------------------------

export function operationDdtPayload(v: Parameters<typeof saveOperationDdt>[1]): Record<string, unknown> {
  return {
    id: v.id, operation_id: v.operationId, ...ddtFormPayload(v),
    lines: v.lines.filter((l) => l.quantity > 0).map((l) => ({ product_id: l.productId, quantity: l.quantity })),
    operation_key: v.operationKey,
  };
}

/** Dati del DDT del cliente (carico cliente): mittente = cliente, il destinatario è l'azienda (lo fissa il server). */
export function clientDdtPayload(c: ClientDdtFields): Record<string, unknown> {
  return {
    ddt_number: c.ddtNumber.trim(), ddt_date: c.ddtDate, attachment_path: orNull(c.attachmentPath),
    sender_name: c.sender.name.trim(), sender_address: c.sender.address.trim(), sender_vat: c.sender.vat.trim(), sender_place: c.sender.place.trim(),
    site_id: orNull(c.siteId), job_ref: c.jobRef.trim(), notes: c.notes.trim(),
  };
}

export function registerWithDdtPayload(v: Parameters<typeof registerOperationWithDdt>[1]): Record<string, unknown> {
  const ddt = v.client
    ? clientDdtPayload(v.client)
    : v.ddt
      ? { ...ddtFormPayload(v.ddt), lines: v.ddt.lines.filter((l) => l.quantity > 0).map((l) => ({ product_id: l.productId, quantity: l.quantity })) }
      : {};
  return { operation: stockOperationPayload(v.values, v.stockOperationKey), ddt, issue: v.issue === true, operation_key: v.operationKey };
}

const ddtOpDraft = ddtCommand<typeof saveOperationDdt>("ddt.op_draft", "save_operation_ddt", DDT_TABLES, operationDdtPayload);
const ddtOpIssue = ddtCommand<typeof issueOperationDdt>("ddt.op_issue", "issue_operation_ddt", DDT_TABLES, (v) => ({
  id: v.id, confirm_late: v.confirmLate === true, operation_key: v.operationKey,
}));
const ddtOpClient = ddtCommand<typeof registerOperationClientDdt>("ddt.op_client", "register_operation_client_ddt", DDT_TABLES, (v) => ({
  operation_id: v.operationId, ...clientDdtPayload(v), operation_key: v.operationKey,
}));
const ddtOpRegister: CommandFor<typeof registerOperationWithDdt> = {
  name: "operations.register_ddt",
  reload: [...DDT_TABLES, "stock_operations"],
  async send(w, { input }) {
    const res = await w.rpc("register_stock_operation_with_ddt", { p: registerWithDdtPayload(input) });
    const value = ddtValue(res);
    const number = ((res ?? null) as { operation_number?: string } | null)?.operation_number ?? "";
    return { value: { ...value, operationNumber: number }, duplicate: value.duplicate };
  },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyAction = Action<any, any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyCommand = RemoteCommand<any, any>;

/** Lista bianca: azione di dominio → scrittura sul server. */
export const REMOTE_COMMANDS: ReadonlyMap<AnyAction, AnyCommand> = new Map<AnyAction, AnyCommand>([
  [createProduct, productCreate],
  [updateProduct, productUpdate],
  [createLocation, locationCreate],
  [createWarehouse, warehouseCreate],
  [closeWarehouse, warehouseClose],
  [setWarehouseResponsible, warehouseResponsible],
  [addWarehouseMember, warehouseMemberAdd],
  [removeWarehouseMember, warehouseMemberRemove],
  [registerStockCount, stockCount],
  [setProductLocation, productLocationSet],
  [createProductCategory, categoryCreate],
  [renameWarehouse, warehouseRename],
  [renameLocation, locationRename],
  [setLocationActive, locationActive],
  [deleteLocation, locationDelete],
  [moveLocation, locationMove],
  [renameProductCategory, categoryRename],
  [setProductCategoryActive, categoryActive],
  [importInitialInventory, inventoryImport],
  [registerStockOperation, stockOperation],
  [registerManualMovement, manualMovement],
  [registerConsumption, consumption],
  [receiveOrder, orderReceive],
  [deliverRequest, requestDeliver],
  [saveReportDraft, reportSave],
  [registerWork, workRegister],
  [registerAssignment, assignmentRegister],
  [cancelAssignment, assignmentCancel],
  [updateWorkEntry, workUpdate],
  [confirmWorkEntry, workConfirm],
  [requestWorkEntryCorrection, workCorrection],
  [submitReport, reportSubmit],
  [assignAndConsume, assignConsume],
  [regularizeReportReturn, returnRegularize],
  [createSite, siteCreate],
  [updateSite, siteUpdate],
  [updateSiteStatus, siteStatus],
  [createEmployee, employeeCreate],
  [updateEmployee, employeeUpdate],
  [assignEmployee, employeeAssign],
  [linkAccount, accountLink],
  [setProfileRole, accountRole],
  [setProfileActive, accountActive],
  [createSupplier, supplierCreate],
  [updateSupplier, supplierUpdate],
  [setSupplierActive, supplierActive],
  [createEquipment, equipmentCreate],
  [updateEquipment, equipmentUpdate],
  [setEquipmentActive, equipmentActive],
  [updateCompanyProfile, companyUpdate],
  [receiveOrderWithDdt, orderReceiveDdt],
  [registerIncomingDdt, ddtIncoming],
  [setDdtAttachment, ddtAttachment],
  [saveDdtDraft, ddtDraft],
  [issueDdt, ddtIssue],
  [returnToSupplier, ddtReturn],
  [cancelDdt, ddtCancel],
  [setDdtCreditNote, ddtCredit],
  [saveOperationDdt, ddtOpDraft],
  [issueOperationDdt, ddtOpIssue],
  [registerOperationClientDdt, ddtOpClient],
  [registerOperationWithDdt, ddtOpRegister],
]);

export function remoteCommandFor<I, T>(action: Action<I, T>): RemoteCommand<I, T> | null {
  return (REMOTE_COMMANDS.get(action as AnyAction) as RemoteCommand<I, T> | undefined) ?? null;
}

/** Comando di dominio dal nome (voci della coda): azione per la validazione delle voci successive e comando. */
export function remoteCommandByName(name: string): { action: AnyAction; command: AnyCommand } | null {
  for (const [action, command] of REMOTE_COMMANDS) if (command.name === name) return { action, command };
  return null;
}
