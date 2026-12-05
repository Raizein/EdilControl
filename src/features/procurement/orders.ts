import type { DemoDatabase, ID, OrderStatus, PurchaseOrder } from "@/types/domain";
import { orderSchema, type OrderInput } from "@/lib/validation/schemas";
import {
  type Action,
  DomainError,
  addAudit,
  assertCan,
  findOrThrow,
  guard,
  iso,
  nextNumber,
  ok,
  replaceById,
  roundQty,
} from "@/lib/domain/core";
import { applyMovements } from "@/lib/domain/inventory";
import { parseInput } from "@/lib/domain/parse";
import { ORDER_STATUS } from "@/config/labels";

const event = (ctx: { now: Date; user: { id: ID } }, label: string) => ({ at: iso(ctx.now), userId: ctx.user.id, label });

export function orderTotal(order: PurchaseOrder): number {
  return order.items.reduce((s, it) => s + it.quantity * it.unitPrice, 0);
}

export function orderOpenValue(order: PurchaseOrder): number {
  if (!["inviato", "confermato", "parzialmente_consegnato"].includes(order.status)) return 0;
  return order.items.reduce((s, it) => s + Math.max(0, it.quantity - it.quantityReceived) * it.unitPrice, 0);
}

export const createOrder: Action<OrderInput, ID> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "orders.manage");
    const v = parseInput(orderSchema, input);
    findOrThrow(db.suppliers, v.supplierId, "Fornitore");
    for (const it of v.items) findOrThrow(db.products, it.productId, "Prodotto");
    if (v.expectedDate < v.orderDate) throw new DomainError("La consegna prevista non può essere precedente alla data dell'ordine.");
    const [numbered, number] = nextNumber(db, "ord", "ORD", ctx.now);
    let next = numbered;
    const order: PurchaseOrder = {
      id: ctx.newId(),
      number,
      supplierId: v.supplierId,
      siteId: v.siteId,
      requestId: null,
      orderDate: v.orderDate,
      expectedDate: v.expectedDate,
      status: "bozza",
      items: v.items.map((it) => ({ id: ctx.newId(), ...it, quantityReceived: 0 })),
      notes: v.notes,
      deliveries: [],
      history: [event(ctx, "Ordine creato")],
      createdBy: ctx.user.id,
      createdAt: iso(ctx.now),
      updatedAt: iso(ctx.now),
    };
    next = { ...next, purchaseOrders: [...next.purchaseOrders, order] };
    next = addAudit(next, ctx, { action: "ordine.creato", entityType: "purchase_order", entityId: order.id, summary: `Creato l'ordine ${number}` });
    return ok(next, order.id);
  });

export const updateOrder: Action<{ id: ID; values: OrderInput }> = (db, { id, values }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "orders.manage");
    const v = parseInput(orderSchema, values);
    const current = findOrThrow(db.purchaseOrders, id, "Ordine");
    if (current.status !== "bozza") throw new DomainError("Solo gli ordini in bozza sono modificabili.");
    const updated: PurchaseOrder = {
      ...current,
      ...v,
      items: v.items.map((it, i) => ({ id: current.items[i]?.id ?? ctx.newId(), ...it, quantityReceived: 0 })),
      updatedAt: iso(ctx.now),
      history: [...current.history, event(ctx, "Ordine modificato")],
    };
    let next = { ...db, purchaseOrders: replaceById(db.purchaseOrders, updated) };
    next = addAudit(next, ctx, { action: "ordine.modificato", entityType: "purchase_order", entityId: id, summary: `Aggiornato l'ordine ${current.number}` });
    return ok(next, undefined);
  });

const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  bozza: ["inviato", "annullato"],
  inviato: ["confermato", "annullato"],
  confermato: ["annullato"],
  parzialmente_consegnato: [],
  consegnato: [],
  annullato: [],
};

/** Cambio stato manuale. "Inviato" è solo uno stato: la demo NON invia ordini reali. */
export const setOrderStatus: Action<{ id: ID; status: OrderStatus }> = (db, { id, status }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "orders.manage");
    const order = findOrThrow(db.purchaseOrders, id, "Ordine");
    if (!TRANSITIONS[order.status].includes(status)) {
      throw new DomainError(`Non puoi passare l'ordine da «${ORDER_STATUS[order.status].label}» a «${ORDER_STATUS[status].label}».`);
    }
    if (status === "annullato" && order.deliveries.length > 0) throw new DomainError("Impossibile annullare: l'ordine ha già consegne registrate.");
    const label =
      status === "inviato"
        ? "Ordine segnato come inviato (demo: nessun invio reale)"
        : status === "confermato"
          ? "Conferma ricevuta dal fornitore"
          : "Ordine annullato";
    let next: DemoDatabase = {
      ...db,
      purchaseOrders: replaceById(db.purchaseOrders, { ...order, status, updatedAt: iso(ctx.now), history: [...order.history, event(ctx, label)] }),
    };
    if (status === "annullato" && order.requestId) {
      const req = db.materialRequests.find((r) => r.id === order.requestId);
      if (req && req.purchaseOrderId === order.id) {
        next = {
          ...next,
          materialRequests: replaceById(next.materialRequests, {
            ...req,
            purchaseOrderId: null,
            status: req.status === "in_ordine" ? "approvata" : req.status,
            history: [...req.history, event(ctx, `Ordine ${order.number} annullato`)],
            updatedAt: iso(ctx.now),
          }),
        };
      }
    }
    next = addAudit(next, ctx, { action: "ordine.stato", entityType: "purchase_order", entityId: id, summary: `${order.number}: ${ORDER_STATUS[status].label}` });
    return ok(next, undefined);
  });

/**
 * Registra la merce ricevuta: crea un movimento di "Acquisto" (carico) per ogni riga.
 * Idempotente tramite `operationKey`.
 */
export const receiveOrder: Action<
  { id: ID; warehouseId: ID; ddtNumber: string; lines: { itemId: ID; quantity: number }[]; note: string; operationKey: string },
  { movements: number; duplicate: boolean }
> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "orders.manage");
    const order = findOrThrow(db.purchaseOrders, input.id, "Ordine");
    if (order.deliveries.some((d) => d.id === input.operationKey)) return ok(db, { movements: 0, duplicate: true as boolean }, { duplicate: true });
    if (!["inviato", "confermato", "parzialmente_consegnato"].includes(order.status)) {
      throw new DomainError("L'ordine deve essere inviato o confermato per registrare una consegna.");
    }
    if (!input.ddtNumber.trim()) throw new DomainError("Indica il numero del DDT.");
    const lines = input.lines.filter((l) => l.quantity > 0);
    if (lines.length === 0) throw new DomainError("Indica almeno una quantità ricevuta.");
    // Una riga ordine per volta: righe duplicate eluderebbero il controllo sul residuo e produrrebbero chiavi operazione uguali.
    if (new Set(lines.map((l) => l.itemId)).size !== lines.length) throw new DomainError("La stessa riga dell'ordine compare due volte: controlla le quantità ricevute.");
    for (const l of lines) {
      const item = order.items.find((it) => it.id === l.itemId);
      if (!item) throw new DomainError("Riga dell'ordine non trovata: ricarica la pagina e riprova.");
      if (l.quantity > roundQty(item.quantity - item.quantityReceived)) throw new DomainError("La quantità ricevuta supera il residuo dell'ordine.");
    }
    const res = applyMovements(
      db,
      lines.map((l) => {
        const item = order.items.find((it) => it.id === l.itemId)!;
        return {
          productId: item.productId,
          quantity: l.quantity,
          type: "acquisto" as const,
          toWarehouseId: input.warehouseId,
          supplierId: order.supplierId,
          unitCost: item.unitPrice,
          reason: `Ricevimento ordine ${order.number}`,
          documentRef: input.ddtNumber.trim(),
          sourceType: "ordine" as const,
          sourceId: order.id,
          operationKey: `order:${order.id}:delivery:${input.operationKey}:${l.itemId}`,
        };
      }),
      ctx,
    );
    if (!res.ok) return res;
    const movements = [...res.value.created, ...res.value.skipped];
    const items = order.items.map((it) => {
      const l = lines.find((x) => x.itemId === it.id);
      return l ? { ...it, quantityReceived: roundQty(it.quantityReceived + l.quantity) } : it;
    });
    const complete = items.every((it) => it.quantityReceived >= it.quantity);
    const updated: PurchaseOrder = {
      ...order,
      items,
      status: complete ? "consegnato" : "parzialmente_consegnato",
      updatedAt: iso(ctx.now),
      deliveries: [
        ...order.deliveries,
        {
          id: input.operationKey,
          date: iso(ctx.now),
          ddtNumber: input.ddtNumber.trim(),
          warehouseId: input.warehouseId,
          userId: ctx.user.id,
          note: input.note.trim(),
          lines: lines.map((l) => ({
            itemId: l.itemId,
            quantity: l.quantity,
            movementId: movements.find((m) => m.operationKey === `order:${order.id}:delivery:${input.operationKey}:${l.itemId}`)!.id,
          })),
        },
      ],
      history: [...order.history, event(ctx, `${complete ? "Consegna completata" : "Consegna parziale"} (DDT ${input.ddtNumber.trim()})`)],
    };
    let next: DemoDatabase = { ...res.db, purchaseOrders: replaceById(res.db.purchaseOrders, updated) };
    next = addAudit(next, ctx, { action: "ordine.ricevuto", entityType: "purchase_order", entityId: order.id, summary: `Ricevuta merce per ${order.number} (${res.value.created.length} ${res.value.created.length === 1 ? "carico" : "carichi"})` });
    return ok(next, { movements: res.value.created.length, duplicate: false });
  });
