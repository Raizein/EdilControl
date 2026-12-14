import type { DemoDatabase, ID, WarehouseLocation } from "@/types/domain";
import { isPermanentWarehouse } from "@/lib/domain/inventory";

/**
 * Percorsi delle ubicazioni («Magazzino Centrale › Scaffale 1 › Piano 2 › Posizione C»). Fino a 6 livelli sotto il
 * magazzino (0023). Funzioni tolleranti: un magazzino o un'ubicazione non visibile per il ruolo (RLS) non produce
 * errori, semplicemente non compare.
 */

type LocDb = Pick<DemoDatabase, "warehouses" | "locations" | "productLocations">;

/** Livelli massimi sotto il magazzino (stesso valore del trigger della 0023). */
export const MAX_LOCATION_DEPTH = 6;
/** Separatore dei livelli nei percorsi mostrati. */
export const LOCATION_SEPARATOR = " › ";

const byName = (a: WarehouseLocation, b: WarehouseLocation) => a.name.localeCompare(b.name, "it", { numeric: true });

/** Catena dalla radice all'ubicazione (compresa). Vuota se l'ubicazione non è visibile; si ferma sui cicli. */
export function locationChain(db: Pick<DemoDatabase, "locations">, id: ID | null | undefined): WarehouseLocation[] {
  const chain: WarehouseLocation[] = [];
  const seen = new Set<ID>();
  let cur = id ? db.locations.find((l) => l.id === id) : undefined;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.unshift(cur);
    const parentId: ID | null = cur.parentId;
    cur = parentId ? db.locations.find((l) => l.id === parentId) : undefined;
  }
  return chain;
}

/** Livello dell'ubicazione (1 = primo livello sotto il magazzino); 0 se non visibile. */
export function locationDepth(db: Pick<DemoDatabase, "locations">, id: ID): number {
  return locationChain(db, id).length;
}

/** «Scaffale 1 › Piano 2 › Posizione C» (senza il magazzino) di un'ubicazione, oppure `null`. */
export function locationNodePath(db: Pick<DemoDatabase, "locations">, id: ID | null | undefined): string | null {
  const chain = locationChain(db, id);
  return chain.length ? chain.map((l) => l.name).join(LOCATION_SEPARATOR) : null;
}

/** Figlie dirette (attive e disattivate) di un'ubicazione, in ordine di nome. */
export function locationChildren(db: Pick<DemoDatabase, "locations">, id: ID): WarehouseLocation[] {
  return db.locations.filter((l) => l.parentId === id).sort(byName);
}

/** Ramo dell'ubicazione: lei e tutte le discendenti, dall'alto verso il basso (`rel` = livello relativo). */
export function locationBranch(db: Pick<DemoDatabase, "locations">, id: ID): { location: WarehouseLocation; rel: number }[] {
  const root = db.locations.find((l) => l.id === id);
  if (!root) return [];
  const out: { location: WarehouseLocation; rel: number }[] = [{ location: root, rel: 0 }];
  const seen = new Set<ID>([root.id]);
  for (let i = 0; i < out.length; i++) {
    for (const c of locationChildren(db, out[i].location.id)) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      out.push({ location: c, rel: out[i].rel + 1 });
    }
  }
  return out;
}

/** Altezza del ramo sotto l'ubicazione (0 = nessuna sotto-ubicazione). */
export function locationHeight(db: Pick<DemoDatabase, "locations">, id: ID): number {
  return locationBranch(db, id).reduce((m, x) => Math.max(m, x.rel), 0);
}

/** Ubicazione assegnata all'articolo nel magazzino (qualsiasi livello) oppure `null`. */
export function productLocationNode(db: LocDb, productId: ID, warehouseId: ID): WarehouseLocation | null {
  const pl = db.productLocations.find((x) => x.productId === productId && x.warehouseId === warehouseId);
  return (pl && db.locations.find((l) => l.id === pl.locationId)) ?? null;
}

/** Catena dell'ubicazione assegnata all'articolo, dalla radice (vuota se nessuna). */
export function productLocationChain(db: LocDb, productId: ID, warehouseId: ID): WarehouseLocation[] {
  return locationChain(db, productLocationNode(db, productId, warehouseId)?.id);
}

/**
 * Ubicazione assegnata all'articolo, scomposta in primo livello e ultimo livello (compatibilità con le schermate a
 * due livelli: con percorsi più lunghi `sublocation` è l'ubicazione assegnata).
 */
export function productLocationLevels(db: LocDb, productId: ID, warehouseId: ID): { location: WarehouseLocation | null; sublocation: WarehouseLocation | null } {
  const chain = productLocationChain(db, productId, warehouseId);
  if (chain.length === 0) return { location: null, sublocation: null };
  return { location: chain[0], sublocation: chain.length > 1 ? chain[chain.length - 1] : null };
}

/** «Scaffale 1 › Piano 2 › Posizione C» (senza il magazzino) oppure `null`. */
export function locationLabel(db: LocDb, productId: ID, warehouseId: ID): string | null {
  return locationNodePath(db, productLocationNode(db, productId, warehouseId)?.id);
}

/** «Centrale › Scaffale 1 › Piano 2 › Posizione C» oppure `null` se non c'è un'ubicazione visibile. */
export function locationPath(db: LocDb, productId: ID, warehouseId: ID): string | null {
  const w = db.warehouses.find((x) => x.id === warehouseId);
  const label = locationLabel(db, productId, warehouseId);
  if (!w || !label) return null;
  return `${w.name}${LOCATION_SEPARATOR}${label}`;
}

/** Tutti i percorsi dell'articolo nei magazzini fissi visibili (per lista e CSV). */
export function productLocationPaths(db: LocDb, productId: ID): string[] {
  return db.warehouses
    .filter((w) => isPermanentWarehouse(w))
    .map((w) => locationPath(db, productId, w.id))
    .filter((x): x is string => Boolean(x));
}

/** Ubicazioni attive di un magazzino: primo livello (parentId null) o figlie di `parentId`. */
export function locationsOf(db: Pick<DemoDatabase, "locations">, warehouseId: ID, parentId: ID | null): WarehouseLocation[] {
  return db.locations
    .filter((l) => l.warehouseId === warehouseId && (l.parentId ?? null) === parentId && l.active)
    .sort(byName);
}

/** Albero di un magazzino (tutte le ubicazioni visibili), per la pagina delle impostazioni. */
export interface LocationTreeNode {
  location: WarehouseLocation;
  depth: number;
  path: string;
  children: LocationTreeNode[];
}

export function locationTree(db: Pick<DemoDatabase, "locations">, warehouseId: ID): LocationTreeNode[] {
  const nodes = db.locations.filter((l) => l.warehouseId === warehouseId);
  const order = (a: WarehouseLocation, b: WarehouseLocation) => Number(b.active) - Number(a.active) || byName(a, b);
  const build = (parentId: ID | null, depth: number, prefix: string, seen: Set<ID>): LocationTreeNode[] =>
    nodes
      .filter((l) => (l.parentId ?? null) === parentId && !seen.has(l.id))
      .sort(order)
      .map((l) => {
        const path = prefix ? `${prefix}${LOCATION_SEPARATOR}${l.name}` : l.name;
        return { location: l, depth, path, children: build(l.id, depth + 1, path, new Set([...seen, l.id])) };
      });
  return build(null, 1, "", new Set());
}

/** Ubicazioni attive del magazzino con il percorso completo, in ordine di percorso (per i selettori). */
export function locationOptions(db: Pick<DemoDatabase, "locations">, warehouseId: ID, exclude: ReadonlySet<ID> = new Set()): { id: ID; path: string; depth: number }[] {
  const out: { id: ID; path: string; depth: number }[] = [];
  const walk = (list: LocationTreeNode[]) => {
    for (const n of list) {
      if (!n.location.active || exclude.has(n.location.id)) continue;
      out.push({ id: n.location.id, path: n.path, depth: n.depth });
      walk(n.children);
    }
  };
  walk(locationTree(db, warehouseId));
  return out;
}
