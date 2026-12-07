import type { ID, Product } from "@/types/domain";
import {
  consumptionSchema,
  manualMovementSchema,
  productSchema,
  type ConsumptionInput,
  type ManualMovementInput,
  type ProductInput,
} from "@/lib/validation/schemas";
import {
  type Action,
  DomainError,
  addAudit,
  assertCan,
  assertSiteAccess,
  findOrThrow,
  guard,
  iso,
  ok,
  replaceById,
  roundQty,
} from "@/lib/domain/core";
import { applyMovements, siteMaterialSummary, type MovementDraft } from "@/lib/domain/inventory";
import { parseInput } from "@/lib/domain/parse";
import { MOVEMENT_TYPE } from "@/config/labels";
import { formatQty } from "@/lib/utils/format";

export const createProduct: Action<ProductInput, ID> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "inventory.manage");
    const v = parseInput(productSchema, input);
    if (db.products.some((p) => p.sku.toUpperCase() === v.sku.toUpperCase())) throw new DomainError(`Il codice articolo ${v.sku} è già in catalogo.`);
    const product: Product = { id: ctx.newId(), ...v, sku: v.sku.toUpperCase(), createdAt: iso(ctx.now), updatedAt: iso(ctx.now) };
    let next = { ...db, products: [...db.products, product] };
    next = addAudit(next, ctx, { action: "prodotto.creato", entityType: "product", entityId: product.id, summary: `Creato il prodotto ${product.sku} – ${product.name}` });
    return ok(next, product.id);
  });

export const updateProduct: Action<{ id: ID; values: ProductInput }> = (db, { id, values }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "inventory.manage");
    const v = parseInput(productSchema, values);
    const current = findOrThrow(db.products, id, "Prodotto");
    if (db.products.some((p) => p.id !== id && p.sku.toUpperCase() === v.sku.toUpperCase())) throw new DomainError(`Il codice articolo ${v.sku} è già in catalogo.`);
    if (v.unit !== current.unit && db.movements.some((m) => m.productId === id)) {
      throw new DomainError("L'unità di misura non può cambiare: esistono movimenti registrati.");
    }
    let next = { ...db, products: replaceById(db.products, { ...current, ...v, sku: v.sku.toUpperCase(), updatedAt: iso(ctx.now) }) };
    next = addAudit(next, ctx, { action: "prodotto.modificato", entityType: "product", entityId: id, summary: `Aggiornato il prodotto ${v.sku}` });
    return ok(next, undefined);
  });

/** Movimento manuale dal modulo Magazzino (solo titolare / magazziniere). */
export const registerManualMovement: Action<{ values: ManualMovementInput; operationKey: string }, { duplicate: boolean }> = (
  db,
  { values, operationKey },
  ctx,
) =>
  guard(() => {
    assertCan(ctx.user, "inventory.manage");
    const v = parseInput(manualMovementSchema, values);
    const draft: MovementDraft = {
      productId: v.productId,
      quantity: v.quantity,
      type: v.type,
      reason: v.reason || MOVEMENT_TYPE[v.type].label,
      documentRef: v.documentRef,
      sourceType: "manuale",
      operationKey: `manual:${operationKey}`,
      siteId: null,
      supplierId: null,
    };
    switch (v.type) {
      case "carico_iniziale":
      case "acquisto":
        draft.toWarehouseId = v.toWarehouseId;
        draft.supplierId = v.type === "acquisto" ? v.supplierId : null;
        break;
      case "reso_cantiere": {
        // Non può rientrare più materiale di quello uscito verso il cantiere (scarichi − resi già registrati).
        const net = v.siteId ? siteMaterialSummary(db, v.siteId).find((r) => r.productId === v.productId)?.net ?? 0 : 0;
        if (v.siteId && roundQty(v.quantity) > net) {
          const product = findOrThrow(db.products, v.productId, "Prodotto");
          throw new DomainError(
            net > 0
              ? `Reso da cantiere: al cantiere risultano consegnati al netto ${formatQty(net, product.unit)}; non puoi farne rientrare di più.`
              : "Reso da cantiere: a questo cantiere non risulta consegnato questo materiale.",
          );
        }
        draft.toWarehouseId = v.toWarehouseId;
        draft.siteId = v.siteId;
        break;
      }
      case "scarico_cantiere":
        draft.fromWarehouseId = v.fromWarehouseId;
        draft.siteId = v.siteId;
        break;
      case "reso_fornitore":
        // Stessa regola del modulo: un reso senza fornitore non sarebbe tracciabile.
        if (!v.supplierId) throw new DomainError("Reso a fornitore: indica il fornitore a cui restituisci la merce.");
        draft.fromWarehouseId = v.fromWarehouseId;
        draft.supplierId = v.supplierId;
        break;
      case "trasferimento":
        draft.fromWarehouseId = v.fromWarehouseId;
        draft.toWarehouseId = v.toWarehouseId;
        break;
      case "rettifica":
        // Causale di almeno 3 caratteri, come nel modulo: la rettifica deve spiegare la differenza.
        if (v.reason.trim().length < 3) throw new DomainError("Rettifica: scrivi la causale (ad esempio «differenza da inventario fisico»).");
        if (v.adjustment === "aumento") draft.toWarehouseId = v.fromWarehouseId ?? v.toWarehouseId;
        else draft.fromWarehouseId = v.fromWarehouseId ?? v.toWarehouseId;
        draft.reason = v.reason;
        break;
    }
    const res = applyMovements(db, [draft], ctx);
    if (!res.ok) return res;
    if (res.value.created.length === 0) return ok(db, { duplicate: true as boolean }, { duplicate: true });
    const product = findOrThrow(db.products, v.productId, "Prodotto");
    const next = addAudit(res.db, ctx, {
      action: "magazzino.movimento",
      entityType: "warehouse_movement",
      entityId: res.value.created[0].id,
      summary: `${MOVEMENT_TYPE[v.type].label}: ${formatQty(v.quantity, product.unit)} di ${product.name}`,
    });
    return ok(next, { duplicate: false });
  });

/**
 * Scarico diretto di materiale utilizzato in cantiere (titolare e capocantiere).
 * L'operaio non scarica: dichiara i materiali in "Registra lavoro" e il magazzino si aggiorna
 * una volta sola, all'invio del rapportino che usa la registrazione (niente doppio scarico).
 */
export const registerConsumption: Action<{ values: ConsumptionInput; operationKey: string }, { duplicate: boolean }> = (
  db,
  { values, operationKey },
  ctx,
) =>
  guard(() => {
    assertCan(ctx.user, "inventory.unload");
    const v = parseInput(consumptionSchema, values);
    assertSiteAccess(db, ctx.user, v.siteId);
    const res = applyMovements(
      db,
      [
        {
          productId: v.productId,
          quantity: v.quantity,
          type: "scarico_cantiere",
          fromWarehouseId: v.warehouseId,
          siteId: v.siteId,
          reason: v.note.trim() || "Materiale utilizzato in cantiere",
          sourceType: "consumo",
          operationKey: `consumo:${operationKey}`,
        },
      ],
      ctx,
    );
    if (!res.ok) return res;
    if (res.value.created.length === 0) return ok(db, { duplicate: true as boolean }, { duplicate: true });
    const product = findOrThrow(db.products, v.productId, "Prodotto");
    const site = findOrThrow(db.sites, v.siteId, "Cantiere");
    const next = addAudit(res.db, ctx, {
      action: "magazzino.consumo",
      entityType: "warehouse_movement",
      entityId: res.value.created[0].id,
      summary: `Consumo di ${formatQty(v.quantity, product.unit)} di ${product.name} su ${site.name}`,
    });
    return ok(next, { duplicate: false });
  });
