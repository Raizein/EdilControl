import type { DemoDatabase, ID, WarehouseLocation } from "@/types/domain";
import { isPermanentWarehouse } from "@/lib/domain/inventory";

/**
 * Percorsi delle ubicazioni («Magazzino Centrale › Scaffale B › Colonna 2»). Funzioni tolleranti: un magazzino o
 * un'ubicazione non visibile per il ruolo (RLS) non produce errori, semplicemente non compare.
 */

type LocDb = Pick<DemoDatabase, "warehouses" | "locations" | "productLocations">;

/** Ubicazione assegnata all'articolo nel magazzino, scomposta in livello 1 e livello 2. */
export function productLocationLevels(db: LocDb, productId: ID, warehouseId: ID): { location: WarehouseLocation | null; sublocation: WarehouseLocation | null } {
  const pl = db.productLocations.find((x) => x.productId === productId && x.warehouseId === warehouseId);
  const node = pl ? db.locations.find((l) => l.id === pl.locationId) : undefined;
  if (!node) return { location: null, sublocation: null };
  if (!node.parentId) return { location: node, sublocation: null };
  const parent = db.locations.find((l) => l.id === node.parentId) ?? null;
  return { location: parent, sublocation: node };
}

/** «Scaffale B › Colonna 2» (senza il magazzino) oppure `null`. */
export function locationLabel(db: LocDb, productId: ID, warehouseId: ID): string | null {
  const { location, sublocation } = productLocationLevels(db, productId, warehouseId);
  const parts = [location?.name, sublocation?.name].filter(Boolean);
  return parts.length ? parts.join(" › ") : null;
}

/** «Centrale › Scaffale B › Colonna 2» oppure `null` se non c'è un'ubicazione visibile. */
export function locationPath(db: LocDb, productId: ID, warehouseId: ID): string | null {
  const w = db.warehouses.find((x) => x.id === warehouseId);
  const label = locationLabel(db, productId, warehouseId);
  if (!w || !label) return null;
  return `${w.name} › ${label}`;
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
    .sort((a, b) => a.name.localeCompare(b.name, "it", { numeric: true }));
}
