import type { DemoDatabase, ID, OrderStatus, PurchaseOrder, PurchaseOrderItem } from "@/types/domain";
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
import { ORDER_AWAITING_RECEIPT, ORDER_CLOSABLE, applyMovements, orderItemResidual } from "@/lib/domain/inventory";
import { assertQuantity } from "@/lib/domain/quantity";
import { parseInput } from "@/lib/domain/parse";
import { ORDER_STATUS } from "@/config/labels";

const event = (ctx: { now: Date; user: { id: ID } }, label: string) => ({ at: iso(ctx.now), userId: ctx.user.id, label });

export function orderTotal(order: PurchaseOrder): number {
  return order.items.reduce((s, it) => s + it.quantity * it.unitPrice, 0);
}

export function orderOpenValue(order: PurchaseOrder): number {
  if (!ORDER_AWAITING_RECEIPT.includes(order.status)) return 0;
  // Il residuo esclude le quantità chiuse: quel materiale non arriverà più.
  return order.items.reduce((s, it) => s + orderItemResidual(it) * it.unitPrice, 0);
}

/** Controlla esistenza e precisione delle quantità ordinate, articolo per articolo. */
function assertOrderedItems(db: DemoDatabase, items: { productId: ID; quantity: number }[]): void {
  for (const it of items) assertQuantity(it.quantity, findOrThrow(db.products, it.productId, "Prodotto"), { what: "La quantità ordinata" });
}

/** «Consegnato» se tutto è arrivato, «Chiuso» se una parte è stata chiusa senza ricevimento; `null` se resta un residuo. */
function orderSettledStatus(items: PurchaseOrderItem[]): OrderStatus | null {
  if (items.some((it) => orderItemResidual(it) > 0)) return null;
  return items.some((it) => (it.quantityClosed ?? 0) > 0) ? "chiuso" : "consegnato";
}

export const createOrder: Action<OrderInput, ID> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "orders.manage");
    const v = parseInput(orderSchema, input);
    findOrThrow(db.suppliers, v.supplierId, "Fornitore");
    assertOrderedItems(db, v.items);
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
    assertOrderedItems(db, v.items);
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
  chiuso: [],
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
    if (!ORDER_AWAITING_RECEIPT.includes(order.status)) {
      throw new DomainError(
        order.status === "chiuso" || order.status === "consegnato"
          ? "L'ordine è già chiuso: non ci sono quantità da ricevere."
          : "L'ordine deve essere inviato o confermato per registrare una consegna.",
      );
    }
    if (!input.ddtNumber.trim()) throw new DomainError("Indica il numero del DDT.");
    const lines = input.lines.filter((l) => l.quantity > 0);
    if (lines.length === 0) throw new DomainError("Indica almeno una quantità ricevuta.");
    // Una riga ordine per volta: righe duplicate eluderebbero il controllo sul residuo e produrrebbero chiavi operazione uguali.
    if (new Set(lines.map((l) => l.itemId)).size !== lines.length) throw new DomainError("La stessa riga dell'ordine compare due volte: controlla le quantità ricevute.");
    for (const l of lines) {
      const item = order.items.find((it) => it.id === l.itemId);
      if (!item) throw new DomainError("Riga dell'ordine non trovata: ricarica la pagina e riprova.");
      assertQuantity(l.quantity, findOrThrow(db.products, item.productId, "Prodotto"), { what: "La quantità ricevuta" });
      if (roundQty(l.quantity) > orderItemResidual(item)) throw new DomainError("La quantità ricevuta supera il residuo ancora da ricevere.");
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
    const settled = orderSettledStatus(items);
    const complete = settled !== null;
    const updated: PurchaseOrder = {
      ...order,
      items,
      status: settled ?? "parzialmente_consegnato",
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
      history: [
        ...order.history,
        event(ctx, `${settled === "chiuso" ? "Consegna registrata, residuo esaurito: ordine chiuso" : complete ? "Consegna completata" : "Consegna parziale"} (DDT ${input.ddtNumber.trim()})`),
      ],
    };
    let next: DemoDatabase = { ...res.db, purchaseOrders: replaceById(res.db.purchaseOrders, updated) };
    next = addAudit(next, ctx, { action: "ordine.ricevuto", entityType: "purchase_order", entityId: order.id, summary: `Ricevuta merce per ${order.number} (${res.value.created.length} ${res.value.created.length === 1 ? "carico" : "carichi"})` });
    return ok(next, { movements: res.value.created.length, duplicate: false });
  });

/**
 * Chiude il residuo di righe di un ordine ricevuto in parte (es. il fornitore non consegnerà il resto).
 * Non crea movimenti e non modifica quantità ordinate o ricevute: registra per riga la quantità chiusa, con
 * autore, data e motivo. Quando nessuna riga ha più un residuo l'ordine diventa «Chiuso» ed esce dal valore
 * aperto e dal materiale in arrivo. Idempotente tramite `operationKey`. Solo modello demo locale.
 */
export const closeOrderResidual: Action<{ id: ID; itemIds: ID[]; reason: string; operationKey: string }, { duplicate: boolean }> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "orders.manage");
    const order = findOrThrow(db.purchaseOrders, input.id, "Ordine");
    if (!input.operationKey) throw new DomainError("Errore interno: operazione non registrata. Riprova.");
    if ((order.closures ?? []).some((c) => c.id === input.operationKey)) return ok(db, { duplicate: true as boolean }, { duplicate: true });
    if (!ORDER_CLOSABLE.includes(order.status)) {
      throw new DomainError(
        order.deliveries.length === 0
          ? "Non è stato ricevuto nulla: invece di chiudere il residuo, annulla l'ordine."
          : "L'ordine non ha più residui da chiudere.",
      );
    }
    const reason = input.reason.trim();
    if (reason.length < 5) throw new DomainError("Indica il motivo della chiusura (almeno 5 caratteri).");
    if (reason.length > 300) throw new DomainError("Motivo della chiusura: massimo 300 caratteri.");
    if (input.itemIds.length === 0) throw new DomainError("Seleziona almeno una riga con un residuo da chiudere.");
    if (new Set(input.itemIds).size !== input.itemIds.length) throw new DomainError("La stessa riga compare due volte: ricarica la pagina e riprova.");
    const lines = input.itemIds.map((itemId) => {
      const item = order.items.find((it) => it.id === itemId);
      if (!item) throw new DomainError("Riga dell'ordine non trovata: ricarica la pagina e riprova.");
      const quantity = orderItemResidual(item);
      if (quantity <= 0) throw new DomainError("Una riga selezionata non ha più un residuo da chiudere: ricarica la pagina e riprova.");
      return { itemId, quantity };
    });
    const items = order.items.map((it) => {
      const l = lines.find((x) => x.itemId === it.id);
      return l ? { ...it, quantityClosed: roundQty((it.quantityClosed ?? 0) + l.quantity) } : it;
    });
    const settled = orderSettledStatus(items);
    const rows = `${lines.length} ${lines.length === 1 ? "riga" : "righe"}`;
    const updated: PurchaseOrder = {
      ...order,
      items,
      status: settled ?? order.status,
      closures: [...(order.closures ?? []), { id: input.operationKey, date: iso(ctx.now), userId: ctx.user.id, reason, lines }],
      updatedAt: iso(ctx.now),
      history: [...order.history, event(ctx, `Residuo chiuso su ${rows}${settled ? " · ordine chiuso" : ""}. Motivo: ${reason}`)],
    };
    let next: DemoDatabase = { ...db, purchaseOrders: replaceById(db.purchaseOrders, updated) };
    next = addAudit(next, ctx, { action: "ordine.residuo_chiuso", entityType: "purchase_order", entityId: order.id, summary: `Chiuso il residuo di ${order.number} (${rows})` });
    return ok(next, { duplicate: false as boolean });
  });
