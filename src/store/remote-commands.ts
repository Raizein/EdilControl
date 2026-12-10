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
 * Tutto ciò che non è qui resta «Disponibile a breve» in modalità Supabase: nessun salvataggio locale silenzioso.
 */
import type { DemoDatabase, DemoUser, ID } from "@/types/domain";
import type { Action } from "@/lib/domain/core";
import type { ReadTable } from "@/repositories/supabase/mappers";
import type { ManualMovementInput, StockOperationInput } from "@/lib/validation/schemas";
import { createProduct, updateProduct, registerConsumption, registerManualMovement } from "@/features/inventory/service";
import { createLocation, setProductLocation } from "@/features/inventory/warehouses";
import { registerStockOperation } from "@/features/inventory/operations";
import { receiveOrder } from "@/features/procurement/orders";
import { deliverRequest } from "@/features/procurement/requests";
import { saveReportDraft, submitReport } from "@/features/reports/service";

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

export interface RemoteCommand<I, T> {
  /** Nome per i log e per la chiave di «una scrittura alla volta». */
  name: string;
  send(writer: RemoteWriter, ctx: RemoteSendContext<I, T>): Promise<RemoteSendResult<T>>;
  /**
   * Tabelle da rileggere dopo la conferma. Movimenti nuovi, giacenze, audit e notifiche si rileggono sempre
   * (aggiornamento rapido): qui solo le altre.
   */
  reload: readonly ReadTable[];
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
      warehouse_id: m.source === "magazzino" ? orNull(m.warehouseId) : null,
    })),
  };
}

const positiveLines = (lines: { itemId: ID; quantity: number }[]) =>
  lines.filter((l) => l.quantity > 0).map((l) => ({ item_id: l.itemId, quantity: l.quantity }));

// ---------------------------------------------------------------------------
// Comandi
// ---------------------------------------------------------------------------

const REPORT_TABLES = ["daily_reports", "daily_report_incidents", "daily_report_workers", "daily_report_works", "daily_report_materials"] as const;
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

const productLocationSet: CommandFor<typeof setProductLocation> = {
  name: "locations.product",
  reload: ["product_locations"],
  async send(w, { input }) {
    await w.rpc("set_product_location", { p_product: input.productId, p_warehouse: input.warehouseId, p_location: orNull(input.locationId) });
    return { value: undefined };
  },
};

const stockOperation: CommandFor<typeof registerStockOperation> = {
  name: "stock.operation",
  reload: ["stock_operations"],
  async send(w, { input }) {
    const res = (await w.rpc("register_stock_operation", { p_operation: stockOperationPayload(input.values, input.operationKey) })) as {
      id: string;
      number: string;
      duplicate: boolean;
    };
    return { value: { operationId: res.id, number: res.number, duplicate: res.duplicate }, duplicate: res.duplicate };
  },
};

const manualMovement: CommandFor<typeof registerManualMovement> = {
  name: "stock.manual",
  reload: ["stock_operations"],
  async send(w, { input }) {
    const call = manualMovementCall(input.values, input.operationKey);
    const res = await w.rpc(call.rpc, call.args);
    const duplicate = call.rpc === "register_stock_operation" && Boolean((res as { duplicate?: boolean } | null)?.duplicate);
    return { value: { duplicate }, duplicate };
  },
};

const consumption: CommandFor<typeof registerConsumption> = {
  name: "stock.consumption",
  reload: [],
  async send(w, { input }) {
    const v = input.values;
    await w.rpc("register_stock_movement", {
      p_movement: {
        mode: "consumo",
        type: "scarico_cantiere",
        product_id: v.productId,
        quantity: v.quantity,
        from_warehouse_id: v.warehouseId,
        site_id: v.siteId,
        reason: v.note.trim() || "Materiale utilizzato in cantiere",
        operation_key: input.operationKey,
      },
    });
    return { value: { duplicate: false } };
  },
};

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

const reportSave: CommandFor<typeof saveReportDraft> = {
  name: "reports.save",
  reload: REPORT_TABLES,
  async send(w, { local }) {
    await w.rpc("save_daily_report", { p: dailyReportPayload(local.db, local.value.id) });
    // Le foto non passano da qui (archivio non ancora disponibile con il database): nulla da rimuovere.
    return { value: { id: local.value.id, removedPhotoIds: [] } };
  },
};

const reportSubmit: CommandFor<typeof submitReport> = {
  name: "reports.submit",
  reload: REPORT_TABLES,
  async send(w, { input }) {
    // Il server scarica le righe «magazzino» non ancora movimentate; le righe già scaricate non cambiano
    // (save_daily_report le blocca), quindi non esistono rettifiche dei consumi.
    const n = await w.rpc("submit_daily_report", { p_report: input.id });
    return { value: { movements: Number(n) || 0, corrections: 0 } };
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
  [setProductLocation, productLocationSet],
  [registerStockOperation, stockOperation],
  [registerManualMovement, manualMovement],
  [registerConsumption, consumption],
  [receiveOrder, orderReceive],
  [deliverRequest, requestDeliver],
  [saveReportDraft, reportSave],
  [submitReport, reportSubmit],
]);

export function remoteCommandFor<I, T>(action: Action<I, T>): RemoteCommand<I, T> | null {
  return (REMOTE_COMMANDS.get(action as AnyAction) as RemoteCommand<I, T> | undefined) ?? null;
}
