import type { DemoDatabase, ID, ProductLocation, Warehouse, WarehouseLocation } from "@/types/domain";
import {
  locationSchema,
  productLocationSchema,
  warehouseSchema,
  type LocationInput,
  type ProductLocationInput,
  type WarehouseInput,
} from "@/lib/validation/schemas";
import { type Action, DomainError, addAudit, assertCan, findOrThrow, guard, iso, ok, replaceById } from "@/lib/domain/core";
import { isPermanentWarehouse, stockIndexOf } from "@/lib/domain/inventory";
import { parseInput } from "@/lib/domain/parse";
import { WAREHOUSE_KIND } from "@/config/labels";
import { availabilityOf, knownEmployee } from "@/lib/domain/people";

/**
 * Anagrafica dei magazzini e delle ubicazioni (solo titolare, permesso `warehouses.manage`).
 * Nessuna di queste azioni crea movimenti: la giacenza resta derivata dai soli movimenti.
 */

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase("it-IT") === b.trim().toLocaleLowerCase("it-IT");

/** Responsabile del magazzino: anche di altri cantieri, dall'elenco dei nomi (l'attività la verifica il server). */
function assertActiveEmployee(db: DemoDatabase, id: ID) {
  const known = knownEmployee(db, id);
  if (!known) throw new DomainError("Responsabile non trovato: scegli una persona dall'elenco.");
  if (known.employee && availabilityOf(known.employee) === "non_attivo") throw new DomainError(`${known.name} non è attivo: scegli un altro responsabile.`);
}

function activeWarehouse(db: DemoDatabase, id: ID): Warehouse {
  const w = findOrThrow(db.warehouses, id, "Magazzino");
  if (!w.active) throw new DomainError(`${w.name} è chiuso: non puoi modificarlo.`);
  return w;
}

/** Crea un magazzino permanente o temporaneo con le regole del suo tipo. */
export const createWarehouse: Action<WarehouseInput, ID> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "warehouses.manage");
    const v = parseInput(warehouseSchema, input);
    const code = v.code.toUpperCase();
    if (db.warehouses.some((w) => w.code.toUpperCase() === code)) throw new DomainError(`Il codice ${code} è già usato da un altro magazzino.`);
    if (db.warehouses.some((w) => w.active && sameName(w.name, v.name))) throw new DomainError(`Esiste già un magazzino aperto con il nome «${v.name.trim()}».`);

    const label = WAREHOUSE_KIND[v.kind].label;
    const permanent = isPermanentWarehouse(v);
    if (v.kind === "principale" && db.warehouses.some((w) => w.active && w.kind === "principale")) {
      throw new DomainError("Esiste già un magazzino principale: crea un deposito.");
    }

    // Responsabile: obbligatorio per i temporanei, facoltativo per i permanenti.
    if (!permanent && !v.responsibleEmployeeId) throw new DomainError(`${label}: indica il responsabile.`);
    if (v.responsibleEmployeeId) assertActiveEmployee(db, v.responsibleEmployeeId);

    // Targa e mezzo: solo per i furgoni.
    if (v.kind !== "furgone" && v.plate) throw new DomainError("La targa si indica solo per i furgoni.");
    if (v.kind !== "furgone" && v.equipmentId) throw new DomainError("Il collegamento a un mezzo si indica solo per i furgoni.");
    if (v.equipmentId) {
      const eq = findOrThrow(db.equipment, v.equipmentId, "Mezzo");
      if (eq.category !== "veicoli") throw new DomainError(`${eq.name} non è un veicolo: scegli un mezzo della categoria Veicoli.`);
      const linked = db.warehouses.find((w) => w.active && w.equipmentId === eq.id);
      if (linked) throw new DomainError(`${eq.name} è già collegato a ${linked.name}.`);
    }
    if (v.plate && db.warehouses.some((w) => w.active && w.plate === v.plate)) throw new DomainError(`La targa ${v.plate} è già usata da un altro furgone.`);
    // Un nuovo furgone nasce da un mezzo della categoria Veicoli e ha sempre la targa (come guard_new_van).
    if (v.kind === "furgone" && !v.equipmentId) throw new DomainError("Furgone: scegli il mezzo dall'elenco dei veicoli.");
    if (v.kind === "furgone" && !v.plate) throw new DomainError("Furgone: indica la targa.");

    // Cantiere: obbligatorio per il magazzino di cantiere (uno solo aperto per cantiere), facoltativo per furgone e squadra.
    if (permanent && v.siteId) throw new DomainError("Un magazzino fisso non è legato a un cantiere.");
    if (v.kind === "cantiere" && !v.siteId) throw new DomainError(`${label}: indica il cantiere.`);
    if (v.siteId) {
      const site = db.sites.find((s) => s.id === v.siteId && !s.deletedAt);
      if (!site) throw new DomainError("Seleziona un cantiere valido.");
      if (site.status === "archiviato") throw new DomainError("Il cantiere è archiviato: non puoi aprire un magazzino.");
      if (v.kind === "cantiere") {
        const open = db.warehouses.find((w) => w.active && w.kind === "cantiere" && w.siteId === site.id);
        if (open) throw new DomainError(`${site.name} ha già un magazzino di cantiere aperto (${open.name}).`);
      }
    }

    const warehouse: Warehouse = {
      id: ctx.newId(),
      name: v.name.trim(),
      code,
      address: v.address.trim(),
      isMain: v.kind === "principale",
      kind: v.kind,
      active: true,
      closedAt: null,
      createdAt: iso(ctx.now),
      responsibleEmployeeId: v.responsibleEmployeeId,
      plate: v.kind === "furgone" ? v.plate : null,
      siteId: permanent ? null : v.siteId,
      equipmentId: v.kind === "furgone" ? v.equipmentId : null,
    };
    let next: DemoDatabase = { ...db, warehouses: [...db.warehouses, warehouse] };
    next = addAudit(next, ctx, { action: "magazzino.creato", entityType: "warehouse", entityId: warehouse.id, summary: `Creato ${label.toLocaleLowerCase("it-IT")} ${warehouse.code} – ${warehouse.name}` });
    return ok(next, warehouse.id);
  });

/** Chiude un magazzino, solo se la giacenza di ogni articolo è zero. Il magazzino principale non si chiude. */
export const closeWarehouse: Action<{ id: ID }, { duplicate: boolean }> = (db, { id }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "warehouses.manage");
    const w = findOrThrow(db.warehouses, id, "Magazzino");
    if (!w.active) return ok(db, { duplicate: true as boolean }, { duplicate: true });
    if (w.kind === "principale") throw new DomainError("Il magazzino principale non si può chiudere.");
    const byProduct = stockIndexOf(db);
    let remaining = 0;
    for (const byWh of byProduct.values()) if ((byWh.get(w.id) ?? 0) !== 0) remaining += 1;
    if (remaining > 0) {
      throw new DomainError(
        `Non puoi chiudere ${w.name}: contiene ancora ${remaining} ${remaining === 1 ? "articolo" : "articoli"}. Registra prima un rientro${isPermanentWarehouse(w) ? " o un trasferimento" : ""} oppure una rettifica.`,
      );
    }
    const closed: Warehouse = { ...w, active: false, closedAt: iso(ctx.now) };
    let next: DemoDatabase = { ...db, warehouses: replaceById(db.warehouses, closed) };
    next = addAudit(next, ctx, { action: "magazzino.chiuso", entityType: "warehouse", entityId: w.id, summary: `Chiuso il magazzino ${w.code} – ${w.name}` });
    return ok(next, { duplicate: false });
  });

/** Cambia il responsabile di un magazzino. Per i temporanei il responsabile non può mancare. */
export const setWarehouseResponsible: Action<{ id: ID; employeeId: ID | null }> = (db, { id, employeeId }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "warehouses.manage");
    const w = activeWarehouse(db, id);
    if (!employeeId && !isPermanentWarehouse(w)) throw new DomainError(`${w.name} è un magazzino temporaneo: il responsabile è obbligatorio.`);
    if (employeeId) assertActiveEmployee(db, employeeId);
    if (w.responsibleEmployeeId === employeeId) return ok(db, undefined);
    let next: DemoDatabase = { ...db, warehouses: replaceById(db.warehouses, { ...w, responsibleEmployeeId: employeeId }) };
    const nameOf = (eid: ID | null) => (eid ? (knownEmployee(db, eid)?.name ?? "—") : "nessuno");
    next = addAudit(next, ctx, {
      action: "magazzino.responsabile",
      entityType: "warehouse",
      entityId: w.id,
      summary: `Responsabile di ${w.name}: ${nameOf(w.responsibleEmployeeId)} → ${nameOf(employeeId)}`,
    });
    return ok(next, undefined);
  });

/**
 * Crea un'ubicazione. Al massimo due livelli: il padre deve essere un'ubicazione di primo livello dello stesso
 * magazzino. Nome unico tra le ubicazioni con lo stesso padre (senza distinzione tra maiuscole e minuscole).
 */
export const createLocation: Action<LocationInput, ID> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "warehouses.manage");
    const v = parseInput(locationSchema, input);
    const w = activeWarehouse(db, v.warehouseId);
    if (v.parentId) {
      const parent = findOrThrow(db.locations, v.parentId, "Ubicazione");
      if (parent.warehouseId !== w.id) throw new DomainError("L'ubicazione superiore appartiene a un altro magazzino.");
      if (parent.parentId) throw new DomainError("Puoi creare al massimo due livelli di ubicazione (es. «Scaffale A» › «A1»).");
      if (!parent.active) throw new DomainError(`L'ubicazione «${parent.name}» non è attiva.`);
    }
    const name = v.name.trim();
    const sibling = db.locations.find((l) => l.warehouseId === w.id && l.parentId === v.parentId && sameName(l.name, name));
    if (sibling) throw new DomainError(`Esiste già l'ubicazione «${sibling.name}» allo stesso livello.`);
    const location: WarehouseLocation = { id: ctx.newId(), warehouseId: w.id, parentId: v.parentId, name, active: true, createdAt: iso(ctx.now) };
    let next: DemoDatabase = { ...db, locations: [...db.locations, location] };
    next = addAudit(next, ctx, { action: "ubicazione.creata", entityType: "warehouse_location", entityId: location.id, summary: `Creata l'ubicazione ${name} in ${w.name}` });
    return ok(next, location.id);
  });

/** Assegna (o toglie, con `locationId` vuoto) l'ubicazione di un articolo in un magazzino. Una sola per coppia. */
export const setProductLocation: Action<ProductLocationInput> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "warehouses.manage");
    const v = parseInput(productLocationSchema, input);
    const product = findOrThrow(db.products, v.productId, "Prodotto");
    const w = activeWarehouse(db, v.warehouseId);
    const others = db.productLocations.filter((pl) => !(pl.productId === product.id && pl.warehouseId === w.id));
    let summary: string;
    let productLocations: ProductLocation[];
    if (v.locationId) {
      const location = findOrThrow(db.locations, v.locationId, "Ubicazione");
      if (location.warehouseId !== w.id) throw new DomainError(`L'ubicazione «${location.name}» non è in ${w.name}.`);
      if (!location.active) throw new DomainError(`L'ubicazione «${location.name}» non è attiva.`);
      productLocations = [...others, { productId: product.id, warehouseId: w.id, locationId: location.id }];
      summary = `${product.sku} in ${w.name}: ubicazione ${location.name}`;
    } else {
      productLocations = others;
      summary = `${product.sku} in ${w.name}: ubicazione tolta`;
    }
    let next: DemoDatabase = { ...db, productLocations };
    next = addAudit(next, ctx, { action: "ubicazione.articolo", entityType: "product", entityId: product.id, summary });
    return ok(next, undefined);
  });
