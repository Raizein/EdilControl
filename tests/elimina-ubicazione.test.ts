/**
 * Modale «Elimina ubicazione»: conteggi (N = tutte le discendenti, selezionata esclusa), testi singolare/plurale,
 * etichetta del pulsante, destinazioni valide, impatto cambiato e tutto-o-niente. Le stesse regole le verifica
 * il server in db:verify (migrazione 0033).
 */
import { describe, expect, it } from "vitest";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import type { Action, ActionContext } from "@/lib/domain/core";
import type { DemoDatabase, ID } from "@/types/domain";
import { createLocation, deleteLocation, locationDeletePreview, setLocationActive, setProductLocation } from "@/features/inventory/warehouses";
import { locationBranch, locationOptions } from "@/features/inventory/locations";
import { articlesText, branchWarning, deleteButtonLabel, linkedArticlesLabel, stockedArticlesLabel, subLocationsText } from "@/features/inventory/delete-location-copy";
import { stockIndexOf } from "@/lib/domain/inventory";

const NOW = new Date("2026-12-18T08:00:00Z");
const base = createDemoDatabase(NOW);
const admin = base.users.find((u) => u.role === "admin")!;
const main = base.warehouses.find((w) => w.active && w.kind === "principale")!;
let seq = 0;
const ctx = (): ActionContext => ({ user: admin, now: NOW, newId: () => `el-${++seq}` });
function must<I, T>(db: DemoDatabase, action: Action<I, T>, input: I) {
  const r = action(db, input, ctx());
  if (!r.ok) throw new Error(r.error);
  return { db: r.db, value: r.value };
}
function fails<I, T>(db: DemoDatabase, action: Action<I, T>, input: I): string {
  const r = action(db, input, ctx());
  if (r.ok) throw new Error("doveva fallire");
  return r.error;
}
const key = () => `ubicazione:elimina:test-${++seq}`;
const del = (db: DemoDatabase, id: ID, extra: { subs: number; arts: number; articles?: "move" | "unlink" | null; targetId?: ID | null; confirm?: boolean }) =>
  ({ id, operationKey: key(), confirmBranch: extra.confirm ?? extra.subs > 0, articles: extra.articles ?? null, targetId: extra.targetId ?? null, expectedSublocations: extra.subs, expectedArticles: extra.arts });

/** «Zona prova» › «Q2» › «q1», più «Q3» (senza figli) e «Dest prova» al primo livello (nomi che il seed non usa). */
function tree() {
  let db = base;
  const add = (parentId: ID | null, name: string) => {
    const r = must(db, createLocation, { warehouseId: main.id, parentId, name });
    db = r.db;
    return r.value;
  };
  const area = add(null, "Zona prova");
  const b2 = add(area, "Q2");
  const a1 = add(b2, "q1");
  const b3 = add(area, "Q3");
  const dest = add(null, "Dest prova");
  return { get db() { return db; }, area, b2, a1, b3, dest, add };
}
const withStock = (db: DemoDatabase) => db.products.find((p) => (stockIndexOf(db).get(p.id)?.get(main.id) ?? 0) > 0)!;

describe("Conteggi del modale", () => {
  it("B2 con la sotto-ubicazione a1 (dati del seed): 1 selezionata, 1 sotto-ubicazione, livello 2", () => {
    const b2 = base.locations.find((l) => l.name === "B2" && base.locations.find((p) => p.id === l.parentId)?.name === "Area esterna B")!;
    const withA1 = must(base, createLocation, { warehouseId: b2.warehouseId, parentId: b2.id, name: "a1" }).db;
    const pv = locationDeletePreview(withA1, b2.id);
    expect(pv).toMatchObject({ level: 2, sublocations: 1, locations: 2, path: "Area esterna B › B2" });
    expect(pv.fullPath.slice(1)).toEqual(["Area esterna B", "B2"]);
    expect(pv.descendants.map((d) => d.name)).toEqual(["a1"]);
    expect(deleteButtonLabel(pv.sublocations)).toBe("Elimina ubicazione e 1 sotto-ubicazione");
  });

  it("discendenti su più livelli: N le conta tutte, la selezionata mai; ordine di gerarchia", () => {
    const t = tree();
    const x1 = t.add(t.a1, "x1");
    t.add(x1, "y1");
    t.add(t.a1, "x0");
    const db = must(t.db, createLocation, { warehouseId: main.id, parentId: t.b2, name: "q0" }).db;
    const pv = locationDeletePreview(db, t.b2);
    expect(pv.sublocations).toBe(5); // q0, q1, x0, x1, y1
    expect(pv.sublocations).toBe(locationBranch(db, t.b2).length - 1);
    expect(pv.descendants.map((d) => d.name)).toEqual(["q0", "q1", "x0", "x1", "y1"]);
    expect(pv.descendants.map((d) => d.rel)).toEqual([1, 1, 2, 2, 3]);
    expect(pv.descendants.map((d) => d.id)).not.toContain(t.b2);
    // Ogni voce segue la propria ubicazione superiore.
    const pos = new Map(pv.descendants.map((d, i) => [d.id, i]));
    for (const d of pv.descendants) if (d.parentId !== t.b2) expect(pos.get(d.parentId!)!).toBeLessThan(pos.get(d.id)!);
  });

  it("senza figli: N = 0; senza articoli: nessun articolo collegato", () => {
    const { db, b3 } = tree();
    const pv = locationDeletePreview(db, b3);
    expect(pv).toMatchObject({ sublocations: 0, locations: 1, articles: [], articlesWithStock: 0 });
  });

  it("articoli su selezionata e discendenti: una volta sola ciascuno; con giacenza contati a parte", () => {
    const { db: d0, b2, a1 } = tree();
    const p1 = withStock(d0);
    const p2 = d0.products.find((p) => p.id !== p1.id && p.active)!;
    let db = must(d0, setProductLocation, { productId: p1.id, warehouseId: main.id, locationId: a1 }).db;
    db = must(db, setProductLocation, { productId: p2.id, warehouseId: main.id, locationId: b2 }).db;
    // Stesso articolo ripetuto (non dovrebbe esistere, ma non va mai contato due volte).
    db = { ...db, productLocations: [...db.productLocations, { ...db.productLocations.find((x) => x.productId === p1.id)! }] };
    const pv = locationDeletePreview(db, b2);
    expect(pv.articles).toHaveLength(2);
    expect(pv.articlesWithStock).toBe(pv.articles.filter((a) => a.stock !== 0).length);
    expect(pv.articlesWithStock).toBeGreaterThanOrEqual(1);
  });
});

describe("Testi", () => {
  it("pulsante: «Elimina ubicazione» / «… e 1 sotto-ubicazione» / «… e N sotto-ubicazioni»", () => {
    expect(deleteButtonLabel(0)).toBe("Elimina ubicazione");
    expect(deleteButtonLabel(1)).toBe("Elimina ubicazione e 1 sotto-ubicazione");
    expect(deleteButtonLabel(4)).toBe("Elimina ubicazione e 4 sotto-ubicazioni");
  });
  it("avviso: nessuno con N = 0; nomi fino a 3; numero oltre", () => {
    expect(branchWarning([], "B2")).toBeNull();
    expect(branchWarning(["a1"], "B2")).toEqual({ title: "Verrà eliminata anche la sotto-ubicazione a1.", detail: "L'eliminazione riguarda B2 e la sua sotto-ubicazione." });
    expect(branchWarning(["a1", "a2"], "B2")?.title).toBe("Verranno eliminate anche le sotto-ubicazioni a1 e a2.");
    expect(branchWarning(["a1", "a2", "a3"], "B2")?.title).toBe("Verranno eliminate anche le sotto-ubicazioni a1, a2 e a3.");
    expect(branchWarning(["a1", "a2", "a3", "a4"], "B2")?.title).toBe("Verranno eliminate anche 4 sotto-ubicazioni.");
  });
  it("singolare e plurale", () => {
    expect(subLocationsText(1)).toBe("1 sotto-ubicazione");
    expect(subLocationsText(2)).toBe("2 sotto-ubicazioni");
    expect(linkedArticlesLabel(1)).toBe("articolo collegato");
    expect(linkedArticlesLabel(0)).toBe("articoli collegati");
    expect(stockedArticlesLabel(1)).toBe("articolo con giacenza");
    expect(stockedArticlesLabel(2)).toBe("articoli con giacenza");
    expect(articlesText(1)).toBe("1 articolo");
    expect(articlesText(3)).toBe("3 articoli");
  });
});

describe("Destinazioni, impatto aggiornato, tutto o niente", () => {
  it("destinazioni valide: escluse selezionata e tutte le discendenti, altri magazzini e disattivate", () => {
    const { db, area, b2, a1, b3, dest } = tree();
    const ids = new Set(locationBranch(db, b2).map((b) => b.location.id));
    const opts = locationOptions(db, main.id, ids).map((o) => o.id);
    expect(opts).toEqual(expect.arrayContaining([area, b3, dest]));
    expect(opts).not.toContain(b2);
    expect(opts).not.toContain(a1);
    const off = must(db, setLocationActive, { id: dest, active: false }).db;
    expect(locationOptions(off, main.id, ids).map((o) => o.id)).not.toContain(dest);
  });

  it("senza destinazioni valide (nessun'altra ubicazione attiva) l'elenco è vuoto", () => {
    // Magazzino con una sola ubicazione: eliminandola non resta nessuna destinazione.
    const alone = { ...base, locations: base.locations.filter((l) => l.warehouseId !== main.id), productLocations: [] };
    const only = must(alone, createLocation, { warehouseId: main.id, parentId: null, name: "Unica" });
    const db = only.db;
    const ids = new Set(locationBranch(db, only.value).map((b) => b.location.id));
    expect(locationOptions(db, main.id, ids)).toEqual([]);
  });

  it("elimina B2 con a1 dopo «sposta»: articoli nella destinazione, giacenze e movimenti identici", () => {
    const { db: d0, b2, a1, dest } = tree();
    const p = withStock(d0);
    const db = must(d0, setProductLocation, { productId: p.id, warehouseId: main.id, locationId: a1 }).db;
    const before = stockIndexOf(db).get(p.id)?.get(main.id);
    const r = must(db, deleteLocation, del(db, b2, { subs: 1, arts: 1, articles: "move", targetId: dest }));
    expect(r.value).toMatchObject({ deleted: 2, articles: 1 });
    expect(r.db.locations.some((l) => l.id === b2 || l.id === a1)).toBe(false);
    expect(r.db.productLocations.find((x) => x.productId === p.id && x.warehouseId === main.id)?.locationId).toBe(dest);
    expect(r.db.movements).toBe(db.movements);
    expect(stockIndexOf(r.db).get(p.id)?.get(main.id)).toBe(before);
  });

  it("impatto cambiato: sotto-ubicazioni o articoli diversi da quelli mostrati → rifiuto, nulla modificato", () => {
    const { db: d0, b2, a1, dest } = tree();
    const p = d0.products[0];
    const db = must(d0, setProductLocation, { productId: p.id, warehouseId: main.id, locationId: a1 }).db;
    expect(fails(db, deleteLocation, del(db, b2, { subs: 0, arts: 1, articles: "move", targetId: dest, confirm: true }))).toMatch(/è cambiata/);
    expect(fails(db, deleteLocation, del(db, b2, { subs: 1, arts: 0, articles: "move", targetId: dest }))).toMatch(/è cambiata/);
    // Una sotto-ubicazione nata dopo l'apertura del modale.
    const grown = must(db, createLocation, { warehouseId: main.id, parentId: b2, name: "a2" }).db;
    expect(fails(grown, deleteLocation, del(grown, b2, { subs: 1, arts: 1, articles: "move", targetId: dest }))).toMatch(/è cambiata/);
    expect(grown.locations.some((l) => l.id === b2)).toBe(true);
  });

  it("destinazione non valida (nel ramo, disattivata): rifiuto, ubicazioni e articoli invariati", () => {
    const { db: d0, b2, a1, dest } = tree();
    const p = d0.products[0];
    const db = must(d0, setProductLocation, { productId: p.id, warehouseId: main.id, locationId: a1 }).db;
    expect(fails(db, deleteLocation, del(db, b2, { subs: 1, arts: 1, articles: "move", targetId: a1 }))).toMatch(/fa parte del ramo/);
    const off = must(db, setLocationActive, { id: dest, active: false }).db;
    expect(fails(off, deleteLocation, del(off, b2, { subs: 1, arts: 1, articles: "move", targetId: dest }))).toMatch(/non è attiva/);
  });

  it("«Scollega gli articoli» resta disponibile nell'azione (standby), anche se il modale non la offre", () => {
    const { db: d0, b3 } = tree();
    const p = d0.products[0];
    const db = must(d0, setProductLocation, { productId: p.id, warehouseId: main.id, locationId: b3 }).db;
    const r = must(db, deleteLocation, del(db, b3, { subs: 0, arts: 1, articles: "unlink" }));
    expect(r.db.productLocations.some((x) => x.productId === p.id && x.warehouseId === main.id)).toBe(false);
  });
});
