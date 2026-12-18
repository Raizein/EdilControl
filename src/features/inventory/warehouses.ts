import type { DemoDatabase, DemoUser, ID, Product, ProductLocation, Warehouse, WarehouseLocation, WarehouseRename } from "@/types/domain";
import {
  deleteLocationSchema,
  locationSchema,
  moveLocationSchema,
  productLocationSchema,
  renameLocationSchema,
  renameWarehouseSchema,
  warehouseSchema,
  type DeleteLocationInput,
  type LocationInput,
  type MoveLocationInput,
  type ProductLocationInput,
  type RenameInput,
  type RenameWarehouseInput,
  type SetActiveInput,
  type WarehouseInput,
} from "@/lib/validation/schemas";
import { type Action, DomainError, addAudit, assertCan, findOrThrow, guard, iso, ok, replaceById } from "@/lib/domain/core";
import { isPermanentWarehouse, stockIndexOf } from "@/lib/domain/inventory";
import { parseInput } from "@/lib/domain/parse";
import { visibleSiteIds } from "@/lib/permissions";
import { WAREHOUSE_KIND } from "@/config/labels";
import { availabilityOf, knownEmployee } from "@/lib/domain/people";
import { LOCATION_SEPARATOR, MAX_LOCATION_DEPTH, locationBranch, locationChildren, locationChain, locationDepth, locationHeight, locationNodePath } from "@/features/inventory/locations";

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
      if (eq.active === false) throw new DomainError(`${eq.name} non è attivo: riattivalo prima di collegarlo a un furgone.`);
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
    if (w.kind === "principale") throw new DomainError(`${w.name} è il magazzino principale e non si può chiudere: da lì parte tutto il materiale.`);
    // 0019: almeno un magazzino fisso resta sempre attivo (come close_warehouse, sotto il lock dei movimenti).
    if (isPermanentWarehouse(w) && !db.warehouses.some((x) => x.id !== w.id && x.active && isPermanentWarehouse(x))) {
      throw new DomainError(`${w.name} è l'ultimo magazzino fisso attivo e non si può chiudere: ne serve almeno uno. Crea prima un altro magazzino fisso.`);
    }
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
 * Chi gestisce i membri di un furgone o di una squadra (0030, come `_can_manage_members`): il titolare su tutti;
 * il capocantiere solo su furgoni e squadre che stanno su un suo cantiere. Mai magazzini fissi o di cantiere.
 */
export function canManageWarehouseMembers(db: DemoDatabase, user: { role: DemoUser["role"]; employeeId: ID | null }, w: Warehouse): boolean {
  if (user.role === "admin") return true;
  if (user.role !== "capocantiere" || (w.kind !== "furgone" && w.kind !== "squadra") || !w.siteId) return false;
  const sites = visibleSiteIds(db, user as DemoUser);
  return sites === null || sites.has(w.siteId);
}

function assertMembersEditable(db: DemoDatabase, user: DemoUser, w: Warehouse) {
  if (!canManageWarehouseMembers(db, user, w)) {
    throw new DomainError(`Non puoi gestire i membri di ${w.name}: solo furgoni e squadre dei tuoi cantieri.`);
  }
}

/** Aggiunge un membro a un furgone o a una squadra. Chi è già membro: nessuna modifica (`duplicate`). */
export const addWarehouseMember: Action<{ id: ID; employeeId: ID }, { duplicate: boolean }> = (db, { id, employeeId }, ctx) =>
  guard(() => {
    const w = findOrThrow(db.warehouses, id, "Magazzino non trovato.");
    assertMembersEditable(db, ctx.user, w);
    if (w.kind !== "furgone" && w.kind !== "squadra") throw new DomainError(`${w.name} non è un furgone né una squadra: i membri si indicano solo lì.`);
    if (!w.active) throw new DomainError(`${w.name} è chiuso: non puoi modificarlo.`);
    const person = knownEmployee(db, employeeId);
    if (!person?.employee) throw new DomainError("Persona non trovata: scegli dall'elenco.");
    if (availabilityOf(person.employee) === "non_attivo") throw new DomainError(`${person.name} non è attivo: non può far parte di ${w.name}.`);
    if (w.responsibleEmployeeId === employeeId) throw new DomainError(`${person.name} è già il responsabile di ${w.name}.`);
    const members = w.memberEmployeeIds ?? [];
    if (members.includes(employeeId)) return ok(db, { duplicate: true as boolean });
    let next: DemoDatabase = { ...db, warehouses: replaceById(db.warehouses, { ...w, memberEmployeeIds: [...members, employeeId].sort() }) };
    next = addAudit(next, ctx, { action: "magazzino.membro_aggiunto", entityType: "warehouse", entityId: w.id, summary: `${person.name} aggiunto a ${w.name}` });
    return ok(next, { duplicate: false });
  });

/** Toglie un membro. Chi non è membro: nessuna modifica (`duplicate`). */
export const removeWarehouseMember: Action<{ id: ID; employeeId: ID }, { duplicate: boolean }> = (db, { id, employeeId }, ctx) =>
  guard(() => {
    const w = findOrThrow(db.warehouses, id, "Magazzino non trovato.");
    assertMembersEditable(db, ctx.user, w);
    const members = w.memberEmployeeIds ?? [];
    if (!members.includes(employeeId)) return ok(db, { duplicate: true as boolean });
    const rest = members.filter((m) => m !== employeeId);
    const { memberEmployeeIds: _drop, ...base } = w;
    void _drop;
    let next: DemoDatabase = { ...db, warehouses: replaceById(db.warehouses, rest.length ? { ...base, memberEmployeeIds: rest } : base) };
    next = addAudit(next, ctx, { action: "magazzino.membro_rimosso", entityType: "warehouse", entityId: w.id, summary: `${knownEmployee(db, employeeId)?.name ?? "Persona"} tolto da ${w.name}` });
    return ok(next, { duplicate: false });
  });

/**
 * Crea un'ubicazione. Fino a 6 livelli sotto il magazzino (0023): il padre è un'ubicazione attiva dello stesso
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
      if (locationDepth(db, parent.id) >= MAX_LOCATION_DEPTH) throw new DomainError(`Puoi creare al massimo ${MAX_LOCATION_DEPTH} livelli di ubicazione (es. «Scaffale 1» › «Piano 2» › «Posizione C»).`);
      if (!parent.active) throw new DomainError(`L'ubicazione «${parent.name}» non è attiva.`);
    }
    const name = v.name.trim();
    const sibling = db.locations.find((l) => l.warehouseId === w.id && l.parentId === v.parentId && sameName(l.name, name));
    if (sibling) throw new DomainError(`Esiste già l'ubicazione «${sibling.name}» allo stesso livello.`);
    const location: WarehouseLocation = { id: ctx.newId(), warehouseId: w.id, parentId: v.parentId, name, active: true, createdAt: iso(ctx.now) };
    let next: DemoDatabase = { ...db, locations: [...db.locations, location] };
    next = addAudit(next, ctx, { action: "ubicazione.creata", entityType: "warehouse_location", entityId: location.id, summary: `Creata l'ubicazione ${locationNodePath(next, location.id) ?? name} in ${w.name}` });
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

/**
 * 0019: rinomina un magazzino FISSO (nome e indirizzo; tipo, codice, targa e responsabile non cambiano).
 * Lascia una riga nello storico dei nomi (come il trigger su `warehouses`): i documenti delle operazioni
 * già registrate continuano a mostrare il nome che il magazzino aveva allora (`warehouseNameAt`).
 */
export const renameWarehouse: Action<RenameWarehouseInput, { changed: boolean }> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "warehouses.manage");
    const v = parseInput(renameWarehouseSchema, input);
    const w = findOrThrow(db.warehouses, v.id, "Magazzino");
    if (!isPermanentWarehouse(w)) throw new DomainError(`${w.name} è un magazzino temporaneo: si gestisce da «Furgoni e squadre».`);
    if (!w.active) throw new DomainError(`${w.name} è chiuso: non puoi modificarlo.`);
    const name = v.name.trim();
    const address = v.address.trim();
    if (db.warehouses.some((x) => x.active && x.id !== w.id && sameName(x.name, name))) throw new DomainError(`Esiste già un magazzino aperto con il nome «${name}».`);
    if (w.name === name && w.address === address) return ok(db, { changed: false as boolean });
    const rename: WarehouseRename = { id: ctx.newId(), warehouseId: w.id, oldName: w.name, oldAddress: w.address, newName: name, newAddress: address, changedAt: iso(ctx.now) };
    let next: DemoDatabase = { ...db, warehouses: replaceById(db.warehouses, { ...w, name, address }), warehouseRenames: [...db.warehouseRenames, rename] };
    next = addAudit(next, ctx, { action: "magazzino.rinominato", entityType: "warehouse", entityId: w.id, summary: `Magazzino ${w.code}: «${w.name}» → «${name}»` });
    return ok(next, { changed: true as boolean });
  });

/** Ubicazione di un magazzino aperto (le ubicazioni dei magazzini chiusi non si modificano). */
function editableLocation(db: DemoDatabase, id: ID) {
  const location = findOrThrow(db.locations, id, "Ubicazione");
  const w = findOrThrow(db.warehouses, location.warehouseId, "Magazzino");
  if (!w.active) throw new DomainError(`${w.name} è chiuso: non puoi modificarlo.`);
  return { location, warehouse: w };
}

/** 0019: rinomina un'ubicazione o sotto-ubicazione attiva; nome unico tra le ubicazioni con lo stesso padre. */
export const renameLocation: Action<RenameInput, { changed: boolean }> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "warehouses.manage");
    const v = parseInput(renameLocationSchema, input);
    const { location, warehouse } = editableLocation(db, v.id);
    if (!location.active) throw new DomainError(`L'ubicazione «${location.name}» è disattivata: riattivala prima di rinominarla.`);
    const name = v.name.trim();
    if (location.name === name) return ok(db, { changed: false as boolean });
    const sibling = db.locations.find((l) => l.id !== location.id && l.warehouseId === location.warehouseId && (l.parentId ?? null) === (location.parentId ?? null) && sameName(l.name, name));
    if (sibling) throw new DomainError(`Esiste già l'ubicazione «${sibling.name}» allo stesso livello.`);
    let next: DemoDatabase = { ...db, locations: replaceById(db.locations, { ...location, name }) };
    next = addAudit(next, ctx, { action: "ubicazione.rinominata", entityType: "warehouse_location", entityId: location.id, summary: `Ubicazione in ${warehouse.name}: «${location.name}» → «${name}»` });
    return ok(next, { changed: true as boolean });
  });

/** Sotto-ubicazioni attive (tutto il ramo, in ordine dall'alto): si disattivano con lei. */
export function activeSublocations(db: Pick<DemoDatabase, "locations">, id: ID): WarehouseLocation[] {
  return locationBranch(db, id).filter((x) => x.rel > 0 && x.location.active).map((x) => x.location);
}

/**
 * Riattivazione: le sotto-ubicazioni spente insieme a lei si riattivano con lei; `others` sono quelle spente in un
 * altro momento, che restano spente (l'app chiede conferma per riattivarle).
 */
export function reactivationPlan(db: Pick<DemoDatabase, "locations">, id: ID): { together: WarehouseLocation[]; others: WarehouseLocation[] } {
  const together = new Set<ID>();
  const others: WarehouseLocation[] = [];
  for (const { location: l, rel } of locationBranch(db, id)) {
    if (rel === 0 || l.active) continue;
    if (l.deactivatedWith === id) together.add(l.id);
    else others.push(l);
  }
  return { together: db.locations.filter((l) => together.has(l.id)), others };
}

/**
 * 0019 + 0023: disattiva o riattiva un'ubicazione. Disattivandola si spegne tutto il ramo attivo (annotando che
 * è stata lei); riattivandola si riaccendono solo le sotto-ubicazioni spente con lei. Una sotto-ubicazione si
 * riattiva solo con l'ubicazione superiore attiva.
 */
export const setLocationActive: Action<SetActiveInput, { changed: boolean; children: string[] }> = (db, { id, active }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "warehouses.manage");
    const { location, warehouse } = editableLocation(db, id);
    if (location.active === active) return ok(db, { changed: false as boolean, children: [] as string[] });
    const path = locationNodePath(db, location.id) ?? location.name;
    if (active) {
      const parent = location.parentId ? db.locations.find((l) => l.id === location.parentId) : undefined;
      if (parent && !parent.active) throw new DomainError(`L'ubicazione superiore «${parent.name}» è disattivata: riattivala prima.`);
      const { together } = reactivationPlan(db, location.id);
      const on = new Set([location.id, ...together.map((c) => c.id)]);
      let next: DemoDatabase = { ...db, locations: db.locations.map((l) => (on.has(l.id) ? { ...l, active: true, deactivatedWith: null } : l)) };
      const names = together.map((c) => locationNodePath(db, c.id) ?? c.name);
      next = addAudit(next, ctx, {
        action: "ubicazione.riattivata",
        entityType: "warehouse_location",
        entityId: location.id,
        summary: `Riattivata l'ubicazione «${path}» in ${warehouse.name}${names.length ? ` (e ${names.length} sotto-ubicazioni spente con lei)` : ""}`,
      });
      return ok(next, { changed: true as boolean, children: names });
    }
    const children = activeSublocations(db, location.id);
    const off = new Set(children.map((c) => c.id));
    let next: DemoDatabase = {
      ...db,
      locations: db.locations.map((l) =>
        l.id === location.id ? { ...l, active: false, deactivatedWith: null } : off.has(l.id) ? { ...l, active: false, deactivatedWith: location.id } : l,
      ),
    };
    const names = children.map((c) => locationNodePath(db, c.id) ?? c.name);
    next = addAudit(next, ctx, {
      action: "ubicazione.disattivata",
      entityType: "warehouse_location",
      entityId: location.id,
      summary: `Disattivata l'ubicazione «${path}» in ${warehouse.name}${names.length ? ` (e ${names.length} sotto-ubicazioni: ${names.join(", ")})` : ""}`,
    });
    return ok(next, { changed: true as boolean, children: names });
  });

/** Articolo collegato a un'ubicazione del ramo, con la giacenza nel magazzino (solo informativa). */
export interface LinkedArticle {
  productId: ID;
  sku: string;
  name: string;
  unit: Product["unit"];
  path: string;
  stock: number;
}

/** Sotto-ubicazione (a qualsiasi livello) del ramo da eliminare. `rel` = livello sotto la selezionata (1 = figlia diretta); l'elenco è in ordine di gerarchia (ogni voce segue la sua ubicazione superiore). */
export interface LocationDescendant {
  id: ID;
  parentId: ID | null;
  name: string;
  path: string;
  rel: number;
}

/** Riepilogo per la conferma di eliminazione (stesse informazioni di `location_delete_preview`). */
export interface LocationDeletePreview {
  /** Percorso senza il magazzino («Area esterna B › B2»). */
  path: string;
  /** Percorso con il magazzino come primo elemento. */
  fullPath: string[];
  warehouseName: string;
  /** Livello della selezionata (1 = primo livello sotto il magazzino). */
  level: number;
  /** Ubicazioni eliminate (lei compresa). */
  locations: number;
  /** N: tutte le discendenti, a ogni livello; la selezionata non è mai contata. */
  sublocations: number;
  sublocationPaths: string[];
  descendants: LocationDescendant[];
  /** Articoli collegati alla selezionata e alle discendenti, senza doppi conteggi (uno per articolo). */
  articles: LinkedArticle[];
  articlesWithStock: number;
}

export function locationDeletePreview(db: DemoDatabase, id: ID): LocationDeletePreview {
  const location = findOrThrow(db.locations, id, "Ubicazione");
  const w = db.warehouses.find((x) => x.id === location.warehouseId);
  const branch = locationBranch(db, id);
  const ids = new Set(branch.map((b) => b.location.id));
  const index = stockIndexOf(db);
  const seen = new Set<ID>();
  const articles = db.productLocations
    .filter((pl) => ids.has(pl.locationId) && pl.warehouseId === location.warehouseId)
    .map((pl): LinkedArticle | null => {
      if (seen.has(pl.productId)) return null;
      const p = db.products.find((x) => x.id === pl.productId);
      if (!p) return null;
      seen.add(p.id);
      return { productId: p.id, sku: p.sku, name: p.name, unit: p.unit, path: locationNodePath(db, pl.locationId) ?? "", stock: index.get(p.id)?.get(location.warehouseId) ?? 0 };
    })
    .filter((x): x is LinkedArticle => x !== null)
    .sort((a, b) => a.sku.localeCompare(b.sku, "it"));
  const subs = branch.filter((b) => b.rel > 0);
  const path = locationNodePath(db, id) ?? location.name;
  const relOf = new Map(subs.map((b) => [b.location.id, b.rel]));
  const descendants: LocationDescendant[] = [];
  const walk = (parentId: ID) => {
    for (const c of locationChildren(db, parentId)) {
      if (!relOf.has(c.id)) continue;
      descendants.push({ id: c.id, parentId: c.parentId, name: c.name, path: locationNodePath(db, c.id) ?? c.name, rel: relOf.get(c.id)! });
      walk(c.id);
    }
  };
  walk(id);
  return {
    path,
    fullPath: [w?.name ?? "", ...path.split(LOCATION_SEPARATOR)].filter(Boolean),
    warehouseName: w?.name ?? "",
    level: locationDepth(db, id),
    locations: branch.length,
    sublocations: subs.length,
    sublocationPaths: descendants.map((d) => d.path),
    descendants,
    articles,
    articlesWithStock: articles.filter((a) => a.stock !== 0).length,
  };
}

/** «ESE-001 Valvola, ESE-002 Tubo… e altri N» (primi 10), come il messaggio del server. */
export function linkedArticlesText(articles: Pick<LinkedArticle, "sku" | "name">[], max = 10): string {
  const head = articles.slice(0, max).map((a) => `${a.sku} ${a.name}`).join(", ");
  return articles.length > max ? `${head} e altri ${articles.length - max}` : head;
}

export interface DeleteLocationResult {
  deleted: number;
  path: string;
  articles: number;
  duplicate: boolean;
}

/**
 * 0023: elimina un'ubicazione (solo titolare). Giacenza e movimenti non la bloccano: non registrano l'ubicazione.
 * Con sotto-ubicazioni serve `confirmBranch`; con articoli collegati bisogna scegliere se spostarli in un'altra
 * ubicazione attiva dello stesso magazzino o scollegarli. L'audit conserva percorsi e articoli.
 */
export const deleteLocation: Action<DeleteLocationInput, DeleteLocationResult> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "warehouses.manage");
    const v = parseInput(deleteLocationSchema, input);
    const { location, warehouse } = editableLocation(db, v.id);
    const preview = locationDeletePreview(db, location.id);
    // Impatto aggiornato: quello che l'utente ha visto deve essere ancora vero (come fa la RPC, 0033).
    if (preview.sublocations !== v.expectedSublocations || preview.articles.length !== v.expectedArticles) {
      throw new DomainError("L'ubicazione è cambiata da quando hai aperto la finestra (sotto-ubicazioni o articoli): chiudi e riapri per rivedere l'impatto.");
    }
    if (preview.sublocations > 0 && !v.confirmBranch) {
      throw new DomainError(`«${preview.path}» ha ${preview.sublocations} sotto-ubicazioni: conferma l'eliminazione dell'intero ramo.`);
    }
    const ids = new Set(locationBranch(db, location.id).map((b) => b.location.id));
    let productLocations = db.productLocations;
    let target: WarehouseLocation | null = null;
    if (preview.articles.length > 0) {
      if (!v.articles) {
        throw new DomainError(`Ci sono ${preview.articles.length} articoli collegati: ${linkedArticlesText(preview.articles)}. Scegli «Sposta questi articoli in…» o «Scollega gli articoli».`);
      }
      if (v.articles === "move") {
        if (!v.targetId) throw new DomainError("Indica l'ubicazione in cui spostare gli articoli.");
        target = findOrThrow(db.locations, v.targetId, "Ubicazione di destinazione");
        if (target.warehouseId !== location.warehouseId) throw new DomainError("L'ubicazione di destinazione è in un altro magazzino.");
        if (ids.has(target.id)) throw new DomainError("L'ubicazione di destinazione fa parte del ramo da eliminare.");
        if (!target.active) throw new DomainError(`L'ubicazione «${target.name}» non è attiva.`);
        const to = target.id;
        productLocations = db.productLocations.map((pl) => (ids.has(pl.locationId) ? { ...pl, locationId: to } : pl));
      } else {
        // STANDBY: «Scollega gli articoli» non è più nel modale (src/components/impostazioni/delete-location-dialog.tsx),
        // ma la funzione resta: la RPC `delete_location` ha lo stesso ramo `articles = 'unlink'`.
        productLocations = db.productLocations.filter((pl) => !ids.has(pl.locationId));
      }
    }
    const targetPath = target ? locationNodePath(db, target.id) : null;
    let next: DemoDatabase = { ...db, productLocations, locations: db.locations.filter((l) => !ids.has(l.id)) };
    const n = preview.articles.length;
    next = addAudit(next, ctx, {
      action: "ubicazione.eliminata",
      entityType: "warehouse_location",
      entityId: location.id,
      summary:
        `Eliminata l'ubicazione «${preview.path}» in ${warehouse.name}` +
        (preview.sublocations ? ` con ${preview.sublocations} sotto-ubicazioni` : "") +
        (n === 0 ? "" : v.articles === "move" ? `; ${n} articoli spostati in «${targetPath}»` : `; ${n} articoli scollegati`),
    });
    return ok(next, { deleted: preview.locations, path: preview.path, articles: n, duplicate: false as boolean });
  });

export interface MoveLocationResult {
  changed: boolean;
  oldPath: string;
  newPath: string;
}

/**
 * 0023: «Sposta sotto…» un'ubicazione con tutto il suo ramo (stesso magazzino, niente cicli, al massimo 6
 * livelli, nome unico nella destinazione). Gli articoli restano collegati: cambia solo il percorso.
 */
export const moveLocation: Action<MoveLocationInput, MoveLocationResult> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "warehouses.manage");
    const v = parseInput(moveLocationSchema, input);
    const { location, warehouse } = editableLocation(db, v.id);
    if (!location.active) throw new DomainError(`L'ubicazione «${location.name}» è disattivata: riattivala prima di spostarla.`);
    const oldPath = locationNodePath(db, location.id) ?? location.name;
    const parentId = v.parentId || null;
    if (parentId) {
      const parent = findOrThrow(db.locations, parentId, "Ubicazione di destinazione");
      if (parent.warehouseId !== location.warehouseId) throw new DomainError("Puoi spostare un'ubicazione solo dentro lo stesso magazzino.");
      if (locationChain(db, parent.id).some((l) => l.id === location.id)) throw new DomainError("Non puoi spostare un'ubicazione dentro se stessa o in una sua sotto-ubicazione.");
      if (!parent.active) throw new DomainError(`L'ubicazione «${parent.name}» non è attiva.`);
      if (locationDepth(db, parent.id) + 1 + locationHeight(db, location.id) > MAX_LOCATION_DEPTH) {
        throw new DomainError(`Al massimo ${MAX_LOCATION_DEPTH} livelli di ubicazione sotto il magazzino: scegli una destinazione più in alto.`);
      }
    }
    if ((location.parentId ?? null) === parentId) return ok(db, { changed: false as boolean, oldPath, newPath: oldPath });
    const sibling = db.locations.find((l) => l.id !== location.id && l.warehouseId === location.warehouseId && (l.parentId ?? null) === parentId && sameName(l.name, location.name));
    if (sibling) throw new DomainError(`Nella destinazione esiste già un'ubicazione «${sibling.name}».`);
    const branch = new Set(locationBranch(db, location.id).map((b) => b.location.id));
    let next: DemoDatabase = {
      ...db,
      locations: db.locations.map((l) => {
        if (l.id === location.id) return { ...l, parentId };
        if (branch.has(l.id) && l.deactivatedWith && !branch.has(l.deactivatedWith)) return { ...l, deactivatedWith: null };
        return l;
      }),
    };
    const newPath = locationNodePath(next, location.id) ?? location.name;
    next = addAudit(next, ctx, {
      action: "ubicazione.spostata",
      entityType: "warehouse_location",
      entityId: location.id,
      summary: `Ubicazione in ${warehouse.name} spostata: «${oldPath}» → «${newPath}»`,
    });
    return ok(next, { changed: true as boolean, oldPath, newPath });
  });
