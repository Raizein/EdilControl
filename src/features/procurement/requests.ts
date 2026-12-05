import type { DemoDatabase, ID, MaterialRequest, PurchaseOrder } from "@/types/domain";
import { requestSchema, type RequestInput } from "@/lib/validation/schemas";
import {
  type Action,
  DomainError,
  addAudit,
  addNotification,
  assertCan,
  assertSiteAccess,
  findOrThrow,
  guard,
  iso,
  nextNumber,
  ok,
  replaceById,
  roundQty,
  userName,
} from "@/lib/domain/core";
import { applyMovements } from "@/lib/domain/inventory";
import { parseInput } from "@/lib/domain/parse";
import { toISODate } from "@/lib/utils/dates";
import { PRIORITY } from "@/config/labels";

const event = (ctx: { now: Date; user: { id: ID } }, label: string) => ({ at: iso(ctx.now), userId: ctx.user.id, label });

export const createRequest: Action<RequestInput, ID> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "requests.create");
    const v = parseInput(requestSchema, input);
    assertSiteAccess(db, ctx.user, v.siteId);
    const site = findOrThrow(db.sites, v.siteId, "Cantiere");
    if (site.status === "archiviato" || site.status === "completato") throw new DomainError("Il cantiere è completato o archiviato: non puoi richiedere materiali.");
    for (const it of v.items) findOrThrow(db.products, it.productId, "Prodotto");
    const [numbered, number] = nextNumber(db, "req", "RIC", ctx.now);
    let next = numbered;
    const request: MaterialRequest = {
      id: ctx.newId(),
      number,
      siteId: v.siteId,
      requesterId: ctx.user.id,
      requestDate: toISODate(ctx.now),
      neededBy: v.neededBy,
      priority: v.priority,
      status: "in_attesa",
      items: v.items.map((it) => ({ id: ctx.newId(), productId: it.productId, quantityRequested: it.quantityRequested, quantityApproved: null, quantityDelivered: 0, note: it.note })),
      notes: v.notes,
      rejectionReason: "",
      purchaseOrderId: null,
      deliveries: [],
      history: [event(ctx, "Richiesta creata")],
      createdAt: iso(ctx.now),
      updatedAt: iso(ctx.now),
    };
    next = { ...next, materialRequests: [...next.materialRequests, request] };
    next = addNotification(next, ctx, {
      type: "richiesta_materiali",
      title: `Nuova richiesta ${number}`,
      message: `${site.name} · priorità ${PRIORITY[v.priority].label.toLowerCase()} · da ${userName(db, ctx.user.id)}`,
      href: `/richieste/${request.id}`,
      audience: ["admin"],
      siteId: v.siteId,
    });
    next = addAudit(next, ctx, { action: "richiesta.creata", entityType: "material_request", entityId: request.id, summary: `Creata la richiesta ${number}` });
    return ok(next, request.id);
  });

/**
 * Modifica una richiesta ancora in attesa (richiedente o titolare). Il cantiere non cambia;
 * le righe mantengono il proprio id quando il prodotto resta lo stesso. Nessun movimento.
 */
export const updateRequest: Action<{ id: ID; values: RequestInput }> = (db, { id, values }, ctx) =>
  guard(() => {
    const req = findOrThrow(db.materialRequests, id, "Richiesta");
    if (ctx.user.role !== "admin" && req.requesterId !== ctx.user.id) throw new DomainError("Solo il richiedente o il titolare possono modificare la richiesta.");
    if (req.status !== "in_attesa") throw new DomainError("Si possono modificare solo le richieste in attesa di approvazione.");
    const v = parseInput(requestSchema, values);
    if (v.siteId !== req.siteId) throw new DomainError("Il cantiere di una richiesta non può essere cambiato: annullala e creane una nuova.");
    assertSiteAccess(db, ctx.user, v.siteId);
    for (const it of v.items) findOrThrow(db.products, it.productId, "Prodotto");
    const reused = new Set<ID>();
    const items = v.items.map((it) => {
      const prev = req.items.find((x) => x.productId === it.productId && !reused.has(x.id));
      if (prev) reused.add(prev.id);
      return { id: prev?.id ?? ctx.newId(), productId: it.productId, quantityRequested: roundQty(it.quantityRequested), quantityApproved: null, quantityDelivered: 0, note: it.note };
    });
    const updated: MaterialRequest = {
      ...req,
      neededBy: v.neededBy,
      priority: v.priority,
      notes: v.notes,
      items,
      updatedAt: iso(ctx.now),
      history: [...req.history, event(ctx, "Richiesta modificata")],
    };
    let next = { ...db, materialRequests: replaceById(db.materialRequests, updated) };
    next = addAudit(next, ctx, { action: "richiesta.modificata", entityType: "material_request", entityId: id, summary: `Modificata la richiesta ${req.number}` });
    return ok(next, undefined);
  });

/**
 * Approva la richiesta, eventualmente con quantità ridotte.
 * NON genera alcun movimento di magazzino: lo scarico avviene solo alla consegna.
 */
export const approveRequest: Action<{ id: ID; quantities: Record<ID, number> }> = (db, { id, quantities }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "requests.approve");
    const req = findOrThrow(db.materialRequests, id, "Richiesta");
    if (req.status !== "in_attesa") throw new DomainError("Solo le richieste in attesa possono essere approvate.");
    const items = req.items.map((it) => {
      const q = quantities[it.id] ?? it.quantityRequested;
      if (!Number.isFinite(q) || q < 0) throw new DomainError("Quantità approvata non valida.");
      if (q > it.quantityRequested) throw new DomainError("La quantità approvata non può superare quella richiesta.");
      return { ...it, quantityApproved: roundQty(q) };
    });
    if (items.every((it) => (it.quantityApproved ?? 0) === 0)) throw new DomainError("Nessuna quantità approvata: rifiuta la richiesta invece di approvarla.");
    const partial = items.some((it) => (it.quantityApproved ?? 0) < it.quantityRequested);
    const updated: MaterialRequest = {
      ...req,
      items,
      status: "approvata",
      updatedAt: iso(ctx.now),
      history: [...req.history, event(ctx, partial ? "Richiesta approvata con quantità ridotte" : "Richiesta approvata")],
    };
    let next = { ...db, materialRequests: replaceById(db.materialRequests, updated) };
    next = addNotification(next, ctx, {
      type: "richiesta_approvata",
      title: `Richiesta ${req.number} approvata`,
      message: partial ? "Approvata con quantità ridotte. In attesa di consegna." : "In attesa di consegna dal magazzino.",
      href: `/richieste/${req.id}`,
      audience: ["capocantiere"],
      siteId: req.siteId,
    });
    next = addAudit(next, ctx, { action: "richiesta.approvata", entityType: "material_request", entityId: id, summary: `Approvata la richiesta ${req.number}` });
    return ok(next, undefined);
  });

export const rejectRequest: Action<{ id: ID; reason: string }> = (db, { id, reason }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "requests.approve");
    if (reason.trim().length < 5) throw new DomainError("Indica una motivazione (almeno 5 caratteri).");
    const req = findOrThrow(db.materialRequests, id, "Richiesta");
    if (req.status !== "in_attesa") throw new DomainError("Solo le richieste in attesa possono essere rifiutate.");
    let next = {
      ...db,
      materialRequests: replaceById(db.materialRequests, {
        ...req,
        status: "rifiutata" as const,
        rejectionReason: reason.trim(),
        updatedAt: iso(ctx.now),
        history: [...req.history, event(ctx, "Richiesta rifiutata")],
      }),
    };
    next = addNotification(next, ctx, {
      type: "richiesta_rifiutata",
      title: `Richiesta ${req.number} rifiutata`,
      message: reason.trim(),
      href: `/richieste/${req.id}`,
      audience: ["capocantiere"],
      siteId: req.siteId,
    });
    next = addAudit(next, ctx, { action: "richiesta.rifiutata", entityType: "material_request", entityId: id, summary: `Rifiutata la richiesta ${req.number}` });
    return ok(next, undefined);
  });

export const cancelRequest: Action<{ id: ID }> = (db, { id }, ctx) =>
  guard(() => {
    const req = findOrThrow(db.materialRequests, id, "Richiesta");
    if (ctx.user.role !== "admin" && req.requesterId !== ctx.user.id) throw new DomainError("Solo il richiedente o il titolare possono annullare la richiesta.");
    if (req.deliveries.length > 0) throw new DomainError("Impossibile annullare: la richiesta ha già consegne registrate.");
    if (!["in_attesa", "approvata"].includes(req.status)) throw new DomainError("La richiesta non può più essere annullata.");
    let next = {
      ...db,
      materialRequests: replaceById(db.materialRequests, { ...req, status: "annullata" as const, updatedAt: iso(ctx.now), history: [...req.history, event(ctx, "Richiesta annullata")] }),
    };
    next = addAudit(next, ctx, { action: "richiesta.annullata", entityType: "material_request", entityId: id, summary: `Annullata la richiesta ${req.number}` });
    return ok(next, undefined);
  });

/**
 * Registra la consegna (o il prelievo) effettivo del materiale al cantiere.
 * Genera un movimento "Scarico per cantiere" per ogni riga consegnata.
 * Idempotente: `operationKey` identifica la consegna; un secondo invio non crea nuovi movimenti.
 */
export const deliverRequest: Action<
  { id: ID; warehouseId: ID; lines: { itemId: ID; quantity: number }[]; note: string; operationKey: string },
  { movements: number; duplicate: boolean }
> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "requests.deliver");
    const req = findOrThrow(db.materialRequests, input.id, "Richiesta");
    if (req.deliveries.some((d) => d.id === input.operationKey)) {
      return ok(db, { movements: 0, duplicate: true as boolean }, { duplicate: true });
    }
    if (!["approvata", "in_ordine", "parzialmente_consegnata"].includes(req.status)) {
      throw new DomainError("La richiesta deve essere approvata prima della consegna.");
    }
    const lines = input.lines.filter((l) => l.quantity > 0);
    if (lines.length === 0) throw new DomainError("Indica almeno una quantità da consegnare.");
    for (const l of lines) {
      const item = req.items.find((it) => it.id === l.itemId);
      if (!item) throw new DomainError("Riga della richiesta non trovata: ricarica la pagina e riprova.");
      const residual = roundQty((item.quantityApproved ?? 0) - item.quantityDelivered);
      if (l.quantity > residual) throw new DomainError("La quantità consegnata supera il residuo approvato.");
    }
    const res = applyMovements(
      db,
      lines.map((l) => {
        const item = req.items.find((it) => it.id === l.itemId)!;
        return {
          productId: item.productId,
          quantity: l.quantity,
          type: "scarico_cantiere" as const,
          fromWarehouseId: input.warehouseId,
          siteId: req.siteId,
          reason: `Consegna richiesta ${req.number}`,
          documentRef: req.number,
          sourceType: "richiesta" as const,
          sourceId: req.id,
          operationKey: `request:${req.id}:delivery:${input.operationKey}:${l.itemId}`,
        };
      }),
      ctx,
    );
    if (!res.ok) return res;
    const movements = [...res.value.created, ...res.value.skipped];
    const items = req.items.map((it) => {
      const l = lines.find((x) => x.itemId === it.id);
      return l ? { ...it, quantityDelivered: roundQty(it.quantityDelivered + l.quantity) } : it;
    });
    const complete = items.every((it) => it.quantityDelivered >= (it.quantityApproved ?? 0));
    const updated: MaterialRequest = {
      ...req,
      items,
      status: complete ? "consegnata" : "parzialmente_consegnata",
      updatedAt: iso(ctx.now),
      deliveries: [
        ...req.deliveries,
        {
          id: input.operationKey,
          date: iso(ctx.now),
          warehouseId: input.warehouseId,
          userId: ctx.user.id,
          note: input.note.trim(),
          lines: lines.map((l) => ({
            itemId: l.itemId,
            quantity: l.quantity,
            movementId: movements.find((m) => m.operationKey === `request:${req.id}:delivery:${input.operationKey}:${l.itemId}`)!.id,
          })),
        },
      ],
      history: [...req.history, event(ctx, complete ? "Consegna completata" : "Consegna parziale registrata")],
    };
    let next: DemoDatabase = { ...res.db, materialRequests: replaceById(res.db.materialRequests, updated) };
    next = addAudit(next, ctx, {
      action: "richiesta.consegna",
      entityType: "material_request",
      entityId: req.id,
      summary: `Registrata consegna per ${req.number} (${res.value.created.length} ${res.value.created.length === 1 ? "movimento" : "movimenti"})`,
    });
    return ok(next, { movements: res.value.created.length, duplicate: false });
  });

/** Crea un ordine al fornitore (bozza) per il residuo approvato della richiesta. */
export const createOrderFromRequest: Action<{ id: ID; supplierId: ID; expectedDate: string }, ID> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "orders.manage");
    const req = findOrThrow(db.materialRequests, input.id, "Richiesta");
    if (req.purchaseOrderId) throw new DomainError("Per questa richiesta esiste già un ordine.");
    if (!["approvata", "parzialmente_consegnata"].includes(req.status)) throw new DomainError("Per creare un ordine, la richiesta deve essere approvata.");
    findOrThrow(db.suppliers, input.supplierId, "Fornitore");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.expectedDate)) throw new DomainError("Data di consegna prevista: inserisci una data valida.");
    if (input.expectedDate < toISODate(ctx.now)) throw new DomainError("La consegna prevista non può essere precedente a oggi.");
    const items = req.items
      .map((it) => ({ it, residual: roundQty((it.quantityApproved ?? 0) - it.quantityDelivered) }))
      .filter((x) => x.residual > 0);
    if (items.length === 0) throw new DomainError("Non ci sono quantità residue da ordinare.");
    const [numbered, number] = nextNumber(db, "ord", "ORD", ctx.now);
    let next = numbered;
    const order: PurchaseOrder = {
      id: ctx.newId(),
      number,
      supplierId: input.supplierId,
      siteId: req.siteId,
      requestId: req.id,
      orderDate: toISODate(ctx.now),
      expectedDate: input.expectedDate,
      status: "bozza",
      items: items.map(({ it, residual }) => ({
        id: ctx.newId(),
        productId: it.productId,
        quantity: residual,
        unitPrice: db.products.find((p) => p.id === it.productId)?.unitCost ?? 0,
        quantityReceived: 0,
      })),
      notes: `Generato da richiesta ${req.number}.`,
      deliveries: [],
      history: [event(ctx, `Ordine creato dalla richiesta ${req.number}`)],
      createdBy: ctx.user.id,
      createdAt: iso(ctx.now),
      updatedAt: iso(ctx.now),
    };
    next = {
      ...next,
      purchaseOrders: [...next.purchaseOrders, order],
      materialRequests: replaceById(next.materialRequests, {
        ...req,
        status: req.status === "approvata" ? "in_ordine" : req.status,
        purchaseOrderId: order.id,
        updatedAt: iso(ctx.now),
        history: [...req.history, event(ctx, `Creato ordine al fornitore ${number}`)],
      }),
    };
    next = addAudit(next, ctx, { action: "ordine.creato", entityType: "purchase_order", entityId: order.id, summary: `Creato l'ordine ${number} dalla richiesta ${req.number}` });
    return ok(next, order.id);
  });
