import type {
  DemoDatabase,
  ID,
  MovementSourceType,
  MovementType,
  Product,
  StockMovement,
} from "@/types/domain";
import { MOVEMENT_TYPE, UNIT } from "@/config/labels";
import { formatQty } from "@/lib/utils/format";
import {
  type ActionContext,
  type ActionResult,
  DomainError,
  addNotification,
  iso,
  ok,
  roundQty,
} from "./core";

/**
 * REGOLA CONTABILE: la giacenza è sempre derivata dai movimenti.
 * giacenza(prodotto, magazzino) = Σ quantità in entrata − Σ quantità in uscita.
 */
export type StockIndex = Map<ID, Map<ID, number>>;

export function buildStockIndex(movements: StockMovement[]): StockIndex {
  const index: StockIndex = new Map();
  const bump = (productId: ID, warehouseId: ID, delta: number) => {
    let byWh = index.get(productId);
    if (!byWh) {
      byWh = new Map();
      index.set(productId, byWh);
    }
    byWh.set(warehouseId, roundQty((byWh.get(warehouseId) ?? 0) + delta));
  };
  for (const m of movements) {
    if (m.toWarehouseId) bump(m.productId, m.toWarehouseId, m.quantity);
    if (m.fromWarehouseId) bump(m.productId, m.fromWarehouseId, -m.quantity);
  }
  return index;
}

export function stockFromIndex(index: StockIndex, productId: ID, warehouseId?: ID | null): number {
  const byWh = index.get(productId);
  if (!byWh) return 0;
  if (warehouseId) return byWh.get(warehouseId) ?? 0;
  let total = 0;
  for (const q of byWh.values()) total += q;
  return roundQty(total);
}

export function getStock(db: DemoDatabase, productId: ID, warehouseId?: ID | null): number {
  return stockFromIndex(buildStockIndex(db.movements), productId, warehouseId);
}

export function inventoryValue(db: DemoDatabase, index = buildStockIndex(db.movements)): number {
  return db.products.reduce((sum, p) => sum + stockFromIndex(index, p.id) * p.unitCost, 0);
}

export function lowStockProducts(db: DemoDatabase, index = buildStockIndex(db.movements)) {
  return db.products
    .filter((p) => p.active)
    .map((p) => ({ product: p, stock: stockFromIndex(index, p.id) }))
    .filter((x) => x.stock < x.product.minStock)
    .sort((a, b) => a.stock / (a.product.minStock || 1) - b.stock / (b.product.minStock || 1));
}

/** Direzione del movimento rispetto al magazzino: +1 entrata, −1 uscita, 0 neutro (trasferimento sul totale). */
export function movementSign(m: Pick<StockMovement, "fromWarehouseId" | "toWarehouseId">): -1 | 0 | 1 {
  if (m.fromWarehouseId && m.toWarehouseId) return 0;
  if (m.toWarehouseId) return 1;
  return -1;
}

export interface MovementDraft {
  productId: ID;
  quantity: number;
  type: MovementType;
  fromWarehouseId?: ID | null;
  toWarehouseId?: ID | null;
  siteId?: ID | null;
  supplierId?: ID | null;
  reason: string;
  documentRef?: string;
  unitCost?: number;
  sourceType: MovementSourceType;
  sourceId?: ID | null;
  operationKey: string;
  occurredAt?: string;
}

/** Verifica la coerenza strutturale del movimento in base al tipo. */
export function validateDraftStructure(db: DemoDatabase, d: MovementDraft): void {
  const product = db.products.find((p) => p.id === d.productId);
  if (!product) throw new DomainError("Prodotto non trovato.");
  if (!product.active) throw new DomainError(`Il prodotto ${product.name} non è attivo.`);
  if (!Number.isFinite(d.quantity) || d.quantity <= 0) {
    throw new DomainError("La quantità deve essere un numero maggiore di zero.");
  }
  if (UNIT[product.unit].decimals === 0 && !Number.isInteger(d.quantity)) {
    throw new DomainError(`La quantità per ${product.name} deve essere un numero intero (${UNIT[product.unit].label}).`);
  }
  if (!d.operationKey) throw new DomainError("Errore interno: operazione non registrata. Riprova.");

  const from = d.fromWarehouseId ?? null;
  const to = d.toWarehouseId ?? null;
  const whExists = (id: ID | null) => !id || db.warehouses.some((w) => w.id === id);
  if (!whExists(from) || !whExists(to)) throw new DomainError("Magazzino non valido: scegline uno dall'elenco.");

  const needSite = d.type === "scarico_cantiere" || d.type === "reso_cantiere";
  if (needSite) {
    const site = db.sites.find((s) => s.id === d.siteId && !s.deletedAt);
    if (!site) throw new DomainError("Seleziona un cantiere valido.");
    if (site.status === "archiviato") throw new DomainError("Il cantiere è archiviato: non puoi registrare movimenti di magazzino.");
  }

  const label = MOVEMENT_TYPE[d.type].label;
  switch (d.type) {
    case "carico_iniziale":
    case "acquisto":
    case "reso_cantiere":
      if (!to || from) throw new DomainError(`${label}: indica solo il magazzino di destinazione.`);
      break;
    case "scarico_cantiere":
    case "reso_fornitore":
      if (!from || to) throw new DomainError(`${label}: indica solo il magazzino di origine.`);
      break;
    case "trasferimento":
      if (!from || !to) throw new DomainError("Trasferimento: indica il magazzino di origine e quello di destinazione.");
      if (from === to) throw new DomainError("Trasferimento: origine e destinazione devono essere diverse.");
      break;
    case "rettifica":
      if ((from && to) || (!from && !to)) {
        throw new DomainError("Rettifica: indica il magazzino e se la quantità aumenta o diminuisce.");
      }
      if (!d.reason.trim()) throw new DomainError("Rettifica: scrivi la causale.");
      break;
  }
}

/**
 * Applica uno o più movimenti in modo ATOMICO e IDEMPOTENTE:
 * - i draft con `operationKey` già registrata vengono ignorati (nessun doppio scarico);
 * - se un qualunque movimento porterebbe una giacenza sotto zero, nessun movimento viene applicato;
 * - le giacenze sono verificate in sequenza, quindi più righe sullo stesso prodotto si sommano.
 */
export function applyMovements(
  db: DemoDatabase,
  drafts: MovementDraft[],
  ctx: ActionContext,
): ActionResult<{ created: StockMovement[]; skipped: StockMovement[] }> {
  const existingByKey = new Map(db.movements.map((m) => [m.operationKey, m]));
  const seenKeys = new Set<string>();
  const index = buildStockIndex(db.movements);
  const created: StockMovement[] = [];
  const skipped: StockMovement[] = [];
  const totalsBefore = new Map<ID, number>();

  for (const d of drafts) {
    const existing = existingByKey.get(d.operationKey);
    if (existing) {
      skipped.push(existing);
      continue;
    }
    if (seenKeys.has(d.operationKey)) throw new DomainError("Errore interno: operazione non registrata. Ricarica la pagina e ripeti l'operazione.");
    seenKeys.add(d.operationKey);

    validateDraftStructure(db, d);
    const product = db.products.find((p) => p.id === d.productId) as Product;
    if (!totalsBefore.has(product.id)) totalsBefore.set(product.id, stockFromIndex(index, product.id));

    const qty = roundQty(d.quantity);
    const from = d.fromWarehouseId ?? null;
    const to = d.toWarehouseId ?? null;

    if (from) {
      const available = stockFromIndex(index, product.id, from);
      if (roundQty(available - qty) < 0) {
        const wh = db.warehouses.find((w) => w.id === from)?.name ?? "magazzino";
        throw new DomainError(
          `Giacenza insufficiente per «${product.name}» in ${wh}: disponibili ${formatQty(available, product.unit)}, richiesti ${formatQty(qty, product.unit)}. Riduci la quantità o scegli un altro magazzino.`,
        );
      }
    }

    // Aggiorna l'indice per le righe successive
    let byWh = index.get(product.id);
    if (!byWh) {
      byWh = new Map();
      index.set(product.id, byWh);
    }
    if (from) byWh.set(from, roundQty((byWh.get(from) ?? 0) - qty));
    if (to) byWh.set(to, roundQty((byWh.get(to) ?? 0) + qty));

    created.push({
      id: ctx.newId(),
      productId: product.id,
      quantity: qty,
      type: d.type,
      occurredAt: d.occurredAt ?? iso(ctx.now),
      userId: ctx.user.id,
      fromWarehouseId: from,
      toWarehouseId: to,
      siteId: d.siteId ?? null,
      supplierId: d.supplierId ?? null,
      reason: d.reason.trim(),
      documentRef: d.documentRef?.trim() ?? "",
      unitCost: d.unitCost ?? product.unitCost,
      sourceType: d.sourceType,
      sourceId: d.sourceId ?? null,
      operationKey: d.operationKey,
      createdAt: iso(ctx.now),
    });
  }

  if (created.length === 0) {
    return ok(db, { created, skipped }, { duplicate: skipped.length > 0 });
  }

  let next: DemoDatabase = { ...db, movements: [...db.movements, ...created] };

  // Avviso scorta bassa quando la giacenza totale scende sotto la soglia minima
  for (const [productId, before] of totalsBefore) {
    const product = db.products.find((p) => p.id === productId);
    if (!product) continue;
    const after = stockFromIndex(index, productId);
    if (after < product.minStock && before >= product.minStock) {
      const trigger = created.find((m) => m.productId === productId);
      next = addNotification(next, ctx, {
        type: "scorta_bassa",
        title: `Sotto scorta: ${product.name}`,
        message: `Giacenza ${formatQty(after, product.unit)}, scorta minima ${formatQty(product.minStock, product.unit)}.`,
        href: `/magazzino/${product.id}`,
        audience: ["admin"],
        siteId: null,
        dedupeKey: `scorta_bassa:${productId}:${trigger?.id ?? ""}`,
      });
    }
  }

  return ok(next, { created, skipped });
}

/** Quantità netta di un prodotto assegnata a un cantiere (scarichi − resi). */
export function siteMaterialSummary(db: DemoDatabase, siteId: ID) {
  const map = new Map<ID, { productId: ID; issued: number; returned: number; value: number }>();
  for (const m of db.movements) {
    if (m.siteId !== siteId) continue;
    if (m.type !== "scarico_cantiere" && m.type !== "reso_cantiere") continue;
    const row = map.get(m.productId) ?? { productId: m.productId, issued: 0, returned: 0, value: 0 };
    if (m.type === "scarico_cantiere") {
      row.issued = roundQty(row.issued + m.quantity);
      row.value += m.quantity * m.unitCost;
    } else {
      row.returned = roundQty(row.returned + m.quantity);
      row.value -= m.quantity * m.unitCost;
    }
    map.set(m.productId, row);
  }
  return [...map.values()].map((r) => ({ ...r, net: roundQty(r.issued - r.returned) }));
}

/** Valore economico di un movimento ai fini dei consumi di cantiere (positivo = costo). */
export function consumptionValue(m: StockMovement): number {
  if (m.type === "scarico_cantiere") return m.quantity * m.unitCost;
  if (m.type === "reso_cantiere") return -m.quantity * m.unitCost;
  return 0;
}
