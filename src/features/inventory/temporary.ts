import type {
  AdjustmentReason,
  DemoDatabase,
  DemoUser,
  ID,
  StockCount,
  StockCountLine,
  StockMovement,
  StockOperation,
  Warehouse,
} from "@/types/domain";
import { stockCountSchema, type StockCountInput } from "@/lib/validation/schemas";
import { type Action, type ActionContext, DomainError, addAudit, employeeName, guard, iso, nextNumber, ok, roundMoney, roundQty } from "@/lib/domain/core";
import { applyMovements, canUseTemporaryWarehouse, isTemporaryWarehouse, stockFromIndex, stockIndexOf, type MovementDraft, type StockIndex } from "@/lib/domain/inventory";
import { parseInput } from "@/lib/domain/parse";
import { ADJUSTMENT_REASON } from "@/config/labels";
import { inPeriod, type PeriodKey } from "@/lib/utils/dates";

/**
 * Magazzini temporanei (furgoni, squadre, magazzini di cantiere): elenco, rabbocco, rientro, conta di fine
 * giornata e riepilogo degli ammanchi. Stesse regole del server (20261210000016_magazzini_temporanei.sql).
 * Nessuna di queste funzioni scrive movimenti fuori da `applyMovements`: la giacenza resta derivata dal registro.
 */

const byId = (a: ID, b: ID) => (a < b ? -1 : a > b ? 1 : 0);

// ---------------------------------------------------------------------------
// Magazzino di cantiere creato al primo affidamento (come _site_warehouse)
// ---------------------------------------------------------------------------

/**
 * Magazzino di cantiere aperto per il cantiere; se manca lo crea con responsabile il capocantiere del cantiere.
 * Stesso codice del server: `CANT-{codice cantiere}`, con un suffisso numerico se già usato.
 */
export function ensureSiteWarehouse(db: DemoDatabase, siteId: ID, ctx: ActionContext): { db: DemoDatabase; id: ID; created: boolean } {
  const open = db.warehouses.find((w) => w.kind === "cantiere" && w.active && w.siteId === siteId);
  if (open) return { db, id: open.id, created: false };
  const site = db.sites.find((s) => s.id === siteId && !s.deletedAt);
  if (!site) throw new DomainError("Cantiere non valido.");
  if (site.status === "archiviato") throw new DomainError("Il cantiere è archiviato: non puoi aprire un magazzino.");
  if (!site.foremanId) throw new DomainError(`${site.name} non ha un capocantiere: crea il magazzino di cantiere indicando il responsabile.`);
  const base = `CANT-${site.code}`;
  let code = base.slice(0, 20);
  for (let n = 2; db.warehouses.some((w) => w.code === code); n++) code = `${base.slice(0, 17)}-${n}`;
  const warehouse: Warehouse = {
    id: ctx.newId(),
    name: `Magazzino ${site.name}`.slice(0, 80),
    code,
    address: site.address,
    isMain: false,
    kind: "cantiere",
    active: true,
    closedAt: null,
    createdAt: iso(ctx.now),
    responsibleEmployeeId: site.foremanId,
    plate: null,
    siteId: site.id,
    equipmentId: null,
  };
  let next: DemoDatabase = { ...db, warehouses: [...db.warehouses, warehouse] };
  next = addAudit(next, ctx, { action: "magazzino.creato", entityType: "warehouse", entityId: warehouse.id, summary: `Creato automaticamente il magazzino di cantiere ${code}` });
  return { db: next, id: warehouse.id, created: true };
}

// ---------------------------------------------------------------------------
// Elenco e giacenza
// ---------------------------------------------------------------------------

/** Magazzini temporanei che l'utente può vedere (stessa regola di can_access_warehouse). */
export function visibleTemporaryWarehouses(db: DemoDatabase, user: DemoUser, includeClosed = false): Warehouse[] {
  return db.warehouses
    .filter((w) => isTemporaryWarehouse(w) && (includeClosed || w.active) && canUseTemporaryWarehouse(db, user, w))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, "it"));
}

export interface ResidualLine {
  productId: ID;
  quantity: number;
}

/** Giacenza attuale del magazzino, articolo per articolo (solo le quantità diverse da zero), per nome articolo. */
export function residualLines(db: Pick<DemoDatabase, "products">, index: StockIndex, warehouseId: ID): ResidualLine[] {
  const out: ResidualLine[] = [];
  for (const [productId, byWh] of index) {
    const q = roundQty(byWh.get(warehouseId) ?? 0);
    if (q !== 0) out.push({ productId, quantity: q });
  }
  const name = (id: ID) => db.products.find((p) => p.id === id)?.name ?? "";
  return out.sort((a, b) => name(a.productId).localeCompare(name(b.productId), "it"));
}

export interface TemporaryRow {
  warehouse: Warehouse;
  responsible: string;
  siteName: string | null;
  /** Articoli con giacenza diversa da zero. */
  articles: number;
  lastMovementAt: string | null;
}

/** Righe della pagina «Furgoni e squadre»: `movements` sono quelli visibili all'utente. */
export function temporaryWarehouseRows(db: DemoDatabase, warehouses: Warehouse[], index: StockIndex, movements: StockMovement[]): TemporaryRow[] {
  const last = new Map<ID, string>();
  for (const m of movements) {
    for (const id of [m.fromWarehouseId, m.toWarehouseId]) {
      if (!id) continue;
      const prev = last.get(id);
      if (!prev || prev < m.occurredAt) last.set(id, m.occurredAt);
    }
  }
  return warehouses.map((w) => ({
    warehouse: w,
    responsible: employeeName(db, w.responsibleEmployeeId),
    siteName: w.siteId ? (db.sites.find((s) => s.id === w.siteId)?.name ?? null) : null,
    articles: residualLines(db, index, w.id).length,
    lastMovementAt: last.get(w.id) ?? null,
  }));
}

// ---------------------------------------------------------------------------
// Rabbocco «porta a» e rientro
// ---------------------------------------------------------------------------

export interface TopUpRow {
  productId: ID;
  residual: number;
  target: number;
  /** Quantità da affidare: obiettivo − residuo, se positiva. */
  toAssign: number;
  /** Il residuo supera già l'obiettivo: nessun affidamento (per togliere la merce si usa il rientro). */
  excess: number;
}

/**
 * Rabbocco: per ogni articolo con un obiettivo, affida la differenza tra obiettivo e residuo (residuo 3,
 * obiettivo 10 → affida 7). Gli articoli già sopra l'obiettivo non entrano nell'affidamento.
 */
export function topUpPlan(residuals: ResidualLine[], targets: { productId: ID; target: number }[]): { rows: TopUpRow[]; lines: { productId: ID; quantity: number }[] } {
  const residualOf = new Map(residuals.map((r) => [r.productId, r.quantity]));
  const rows = targets
    .filter((t) => Number.isFinite(t.target) && t.target >= 0)
    .map((t) => {
      const residual = residualOf.get(t.productId) ?? 0;
      const diff = roundQty(t.target - residual);
      return { productId: t.productId, residual, target: t.target, toAssign: Math.max(0, diff), excess: Math.max(0, -diff) };
    });
  return { rows, lines: rows.filter((r) => r.toAssign > 0).map((r) => ({ productId: r.productId, quantity: r.toAssign })) };
}

/**
 * Rientro: tutto il residuo, oppure per ogni articolo la quantità indicata (0 = non rientra). Una quantità oltre
 * il residuo è un errore; il residuo negativo (dati incoerenti) non si propone.
 */
export function returnPlan(residuals: ResidualLine[], quantities?: Record<ID, number>): { lines: { productId: ID; quantity: number }[]; errors: { productId: ID; message: string }[] } {
  const lines: { productId: ID; quantity: number }[] = [];
  const errors: { productId: ID; message: string }[] = [];
  for (const r of residuals) {
    if (r.quantity <= 0) continue;
    const q = quantities ? (quantities[r.productId] ?? 0) : r.quantity;
    if (!Number.isFinite(q) || q < 0) errors.push({ productId: r.productId, message: "Quantità non valida" });
    else if (q > r.quantity) errors.push({ productId: r.productId, message: `Al massimo ${r.quantity}` });
    else if (q > 0) lines.push({ productId: r.productId, quantity: roundQty(q) });
  }
  return { lines, errors };
}

// ---------------------------------------------------------------------------
// Conta di fine giornata
// ---------------------------------------------------------------------------

/** Chiave della conta sul server: conta:{uuid}; le rettifiche conta:{uuid}:{motivo}, le righe …:line:{n}. */
export function countHeaderKey(countKey: string): string {
  return `conta:${countKey.toLowerCase()}`;
}

/** Chi registra la conta: il titolare o il responsabile del magazzino. */
export function canCountWarehouse(user: DemoUser, w: Pick<Warehouse, "responsibleEmployeeId">): boolean {
  return user.role === "admin" || (!!user.employeeId && w.responsibleEmployeeId === user.employeeId);
}

export type CountDirection = "diminuzione" | "aumento" | null;

/** Verso della differenza contati − giacenza. */
export function countDirection(expected: number, counted: number): CountDirection {
  const d = roundQty(counted - expected);
  return d < 0 ? "diminuzione" : d > 0 ? "aumento" : null;
}

/** Motivi ammessi per una differenza: in calo ammanco, rotto, smarrito; in aumento solo eccedenza. */
export function reasonsFor(direction: CountDirection): AdjustmentReason[] {
  if (direction === "diminuzione") return ["ammanco", "rotto", "smarrito"];
  if (direction === "aumento") return ["eccedenza"];
  return [];
}

/** Errore della riga di conta (null se valida): motivo obbligatorio e coerente con il verso. */
export function countLineError(line: { expected: number; counted: number | null; reason: AdjustmentReason | null }): string | null {
  if (line.counted === null || !Number.isFinite(line.counted)) return "Indica quanti ne hai contati";
  if (line.counted < 0) return "La quantità non può essere negativa";
  const dir = countDirection(line.expected, line.counted);
  if (!dir) return null;
  if (!line.reason) return dir === "diminuzione" ? "Indica il motivo: ammanco, rotto o smarrito" : "Indica il motivo: eccedenza";
  if (!reasonsFor(dir).includes(line.reason)) {
    return dir === "diminuzione" ? "Ne mancano: il motivo è ammanco, rotto o smarrito" : "Ce ne sono in più: il motivo è eccedenza";
  }
  return null;
}

/** Righe normalizzate come sul server: ordinate per articolo, motivo solo dove c'è una differenza. */
function normalizeCountLines(lines: StockCountInput["lines"]): StockCountLine[] {
  return [...lines]
    .map((l) => {
      const expected = roundQty(l.expected);
      const counted = roundQty(l.counted);
      return { productId: l.productId, expected, counted, reason: counted !== expected ? l.reason : null };
    })
    .sort((a, b) => byId(a.productId, b.productId));
}

const sameLines = (a: StockCountLine[], b: StockCountLine[]) =>
  a.length === b.length && a.every((l, i) => l.productId === b[i].productId && l.expected === b[i].expected && l.counted === b[i].counted && l.reason === b[i].reason);

export interface StockCountResult {
  countId: ID;
  number: string;
  duplicate: boolean;
  differences: number;
  operations: { id: ID; number: string; reason: AdjustmentReason }[];
}

function countResult(db: DemoDatabase, count: StockCount, duplicate: boolean): StockCountResult {
  return {
    countId: count.id,
    number: count.number,
    duplicate,
    differences: count.lines.filter((l) => l.counted !== l.expected).length,
    operations: db.stockOperations
      .filter((o) => o.countId === count.id)
      .sort((a, b) => a.number.localeCompare(b.number))
      .map((o) => ({ id: o.id, number: o.number, reason: o.adjustmentReason as AdjustmentReason })),
  };
}

/**
 * Conta di fine giornata. Per ogni articolo si indica la giacenza vista e la quantità contata; le differenze
 * diventano rettifiche, una per motivo, con il responsabile del magazzino come persona. Atomica e idempotente
 * (`countKey`). Se la giacenza è cambiata da quando la conta è iniziata, nulla viene registrato.
 */
export const registerStockCount: Action<{ values: StockCountInput; countKey: string }, StockCountResult> = (db, { values, countKey }, ctx) =>
  guard(() => {
    const v = parseInput(stockCountSchema, values);
    if (!countKey) throw new DomainError("Errore interno: conta non registrata. Riprova.");
    const w = db.warehouses.find((x) => x.id === v.warehouseId);
    if (!w) throw new DomainError("Magazzino non valido: scegline uno dall'elenco.");
    if (!canCountWarehouse(ctx.user, w)) throw new DomainError(`La conta di ${w.name} la registrano il titolare o il responsabile del magazzino.`);

    const lines = normalizeCountLines(v.lines);
    if (new Set(lines.map((l) => l.productId)).size !== lines.length) throw new DomainError("Conta: un articolo compare due volte.");

    const key = countHeaderKey(countKey);
    const existing = db.stockCounts.find((c) => c.countKey === key);
    if (existing) {
      if (existing.warehouseId !== w.id || !sameLines(existing.lines, lines)) {
        throw new DomainError("Questa conta risulta già registrata con dati diversi: nulla è stato modificato. Ricarica la pagina e controlla lo storico.");
      }
      return ok(db, countResult(db, existing, true), { duplicate: true });
    }
    if (!isTemporaryWarehouse(w)) throw new DomainError(`La conta di fine giornata si fa su furgoni, squadre e magazzini di cantiere, non su ${w.name}.`);
    if (!w.active) throw new DomainError(`${w.name} è chiuso.`);

    const index = stockIndexOf(db);
    for (const l of lines) {
      const product = db.products.find((p) => p.id === l.productId);
      if (!product) throw new DomainError("Articolo non trovato.");
      const current = stockFromIndex(index, l.productId, w.id);
      if (current !== l.expected) {
        throw new DomainError(`La giacenza di ${product.name} in ${w.name} è cambiata da quando hai iniziato la conta (ora ${current}, prima ${l.expected}): rifai la conta.`);
      }
      const error = countLineError(l);
      if (error) throw new DomainError(`${product.name}: ${error.toLocaleLowerCase("it-IT")}.`);
    }

    const [numbered, number] = nextNumber(db, "conte", "CONTA", ctx.now);
    let next = numbered;
    const count: StockCount = {
      id: ctx.newId(),
      number,
      warehouseId: w.id,
      employeeId: w.responsibleEmployeeId,
      userId: ctx.user.id,
      countKey: key,
      lines,
      occurredAt: iso(ctx.now),
      createdAt: iso(ctx.now),
    };

    // Una rettifica per motivo, nell'ordine fisso del server.
    const ops: StockOperation[] = [];
    const drafts: MovementDraft[] = [];
    for (const reason of Object.keys(ADJUSTMENT_REASON) as AdjustmentReason[]) {
      const group = lines.filter((l) => l.reason === reason);
      if (group.length === 0) continue;
      const decrease = ADJUSTMENT_REASON[reason].direction === "diminuzione";
      const label = `Conta ${number}: ${reason}`;
      let opNumber: string;
      [next, opNumber] = nextNumber(next, "operazioni", "MOV", ctx.now);
      const op: StockOperation = {
        id: ctx.newId(),
        number: opNumber,
        kind: "rettifica",
        fromWarehouseId: decrease ? w.id : null,
        toWarehouseId: decrease ? null : w.id,
        siteId: null,
        supplierId: null,
        employeeId: w.responsibleEmployeeId,
        plateSnapshot: w.kind === "furgone" ? w.plate : null,
        note: "",
        reason: label,
        documentRef: number,
        userId: ctx.user.id,
        operationKey: `${key}:${reason}`,
        occurredAt: count.occurredAt,
        createdAt: count.createdAt,
        countId: count.id,
        adjustmentReason: reason,
      };
      ops.push(op);
      group.forEach((l, i) =>
        drafts.push({
          productId: l.productId,
          quantity: roundQty(Math.abs(l.counted - l.expected)),
          type: "rettifica",
          fromWarehouseId: op.fromWarehouseId,
          toWarehouseId: op.toWarehouseId,
          employeeId: op.employeeId,
          operationId: op.id,
          reason: label,
          documentRef: opNumber,
          sourceType: "operazione",
          sourceId: op.id,
          operationKey: `${op.operationKey}:line:${i + 1}`,
          occurredAt: count.occurredAt,
        }),
      );
    }

    if (drafts.length > 0) {
      const res = applyMovements(next, drafts, ctx);
      if (!res.ok) return res;
      if (res.value.skipped.length > 0) throw new DomainError("Errore interno: righe della conta già presenti. Ricarica la pagina e controlla lo storico.");
      next = res.db;
    }
    next = { ...next, stockCounts: [...next.stockCounts, count], stockOperations: [...next.stockOperations, ...ops] };
    const differences = lines.filter((l) => l.counted !== l.expected).length;
    next = addAudit(next, ctx, {
      action: "magazzino.conta",
      entityType: "stock_count",
      entityId: count.id,
      summary: `Conta ${number} di ${w.name}: ${lines.length} articoli contati, ${differences} differenze`,
    });
    return ok(next, countResult(next, count, false));
  });

// ---------------------------------------------------------------------------
// Ammanchi e rettifiche per responsabile (solo titolare)
// ---------------------------------------------------------------------------

export type ShortageBucket = AdjustmentReason | "altro";

export interface ShortageRow {
  employeeId: ID | null;
  name: string;
  counts: number;
  /** Per motivo: articoli (righe), quantità con segno (cali negativi) e valore al costo (null se non leggibile). */
  byReason: Record<ShortageBucket, { lines: number; quantity: number; value: number | null }>;
  /** Valore netto delle differenze (cali negativi, eccedenze positive). */
  netValue: number | null;
  operations: StockOperation[];
}

const emptyBuckets = (): ShortageRow["byReason"] => ({
  ammanco: { lines: 0, quantity: 0, value: 0 },
  rotto: { lines: 0, quantity: 0, value: 0 },
  smarrito: { lines: 0, quantity: 0, value: 0 },
  eccedenza: { lines: 0, quantity: 0, value: 0 },
  altro: { lines: 0, quantity: 0, value: 0 },
});

/**
 * Riepilogo delle rettifiche per persona responsabile nel periodo: quelle nate dalle conte (per motivo) e le
 * rettifiche manuali («altro»). Il valore usa il costo del movimento o dell'articolo: con `showMoney` falso è null.
 */
export function shortageSummary(db: DemoDatabase, period: PeriodKey, showMoney: boolean): ShortageRow[] {
  const rows = new Map<string, ShortageRow>();
  const movementsByOp = new Map<ID, StockMovement[]>();
  for (const m of db.movements) {
    if (!m.operationId) continue;
    const list = movementsByOp.get(m.operationId);
    if (list) list.push(m);
    else movementsByOp.set(m.operationId, [m]);
  }
  for (const op of db.stockOperations) {
    if (op.kind !== "rettifica" || !inPeriod(op.occurredAt, period)) continue;
    const rowKey = op.employeeId ?? "";
    let row = rows.get(rowKey);
    if (!row) {
      row = { employeeId: op.employeeId, name: op.employeeId ? employeeName(db, op.employeeId) : "Senza responsabile", counts: 0, byReason: emptyBuckets(), netValue: showMoney ? 0 : null, operations: [] };
      rows.set(rowKey, row);
    }
    row.operations.push(op);
    const bucket = row.byReason[op.adjustmentReason ?? "altro"];
    const sign = op.toWarehouseId ? 1 : -1;
    for (const m of movementsByOp.get(op.id) ?? []) {
      bucket.lines += 1;
      bucket.quantity = roundQty(bucket.quantity + sign * m.quantity);
      const cost = m.unitCost ?? db.products.find((p) => p.id === m.productId)?.unitCost ?? null;
      if (!showMoney || cost === null) {
        bucket.value = null;
      } else if (bucket.value !== null) {
        bucket.value = roundMoney(bucket.value + sign * m.quantity * cost);
        if (row.netValue !== null) row.netValue = roundMoney(row.netValue + sign * m.quantity * cost);
      }
    }
  }
  for (const row of rows.values()) {
    row.counts = new Set(row.operations.map((o) => o.countId).filter(Boolean)).size;
    if (!showMoney) for (const b of Object.values(row.byReason)) b.value = null;
    row.operations.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  }
  return [...rows.values()].sort((a, b) => (a.netValue ?? 0) - (b.netValue ?? 0) || a.name.localeCompare(b.name, "it"));
}

// ---------------------------------------------------------------------------
// Coda offline e conta
// ---------------------------------------------------------------------------

/**
 * Voci della coda non ancora confermate dal server che toccano il magazzino: la conta va fatta dopo il loro invio,
 * altrimenti la giacenza vista non è quella del server (che comunque rifiuta la conta).
 */
export function pendingForWarehouse(entries: { status: string; payload: Record<string, unknown> }[], warehouseId: ID): number {
  return entries.filter(
    (e) => e.status !== "rifiutata" && [e.payload.from_warehouse_id, e.payload.to_warehouse_id, e.payload.warehouse_id].includes(warehouseId),
  ).length;
}
