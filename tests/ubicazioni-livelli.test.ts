/**
 * 0023 — Ubicazioni a più livelli: albero e percorso, eliminazione (articoli collegati da spostare o scollegare,
 * ramo con conferma, giacenza che NON blocca), «Sposta sotto…» con controllo dei cicli, riattivazione del ramo,
 * import CSV a 3 e 4 livelli. Regole uguali alle RPC della migrazione 0023 (verificate in db:verify).
 */
import { describe, expect, it } from "vitest";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import type { Action, ActionContext } from "@/lib/domain/core";
import type { DemoDatabase, ID, Warehouse } from "@/types/domain";
import {
  createLocation,
  deleteLocation,
  linkedArticlesText,
  locationDeletePreview,
  moveLocation,
  reactivationPlan,
  setLocationActive,
  setProductLocation,
} from "@/features/inventory/warehouses";
import {
  MAX_LOCATION_DEPTH,
  locationBranch,
  locationChain,
  locationDepth,
  locationLabel,
  locationNodePath,
  locationOptions,
  locationPath,
  locationTree,
  productLocationLevels,
} from "@/features/inventory/locations";
import { buildImportInput, importInitialInventory, importPayload, newLocations, parseCsv, validateArticles, validateInventory } from "@/features/inventory/import-csv";
import { validateDatabaseIntegrity as checkIntegrity } from "@/lib/domain/integrity";
import { stockIndexOf } from "@/lib/domain/inventory";
import { deleteLocationPayload, remoteCommandFor } from "@/store/remote-commands";

const NOW = new Date("2026-12-16T08:00:00Z");
const base = createDemoDatabase(NOW);
const admin = base.users.find((u) => u.role === "admin")!;
const foreman = base.users.find((u) => u.role === "capocantiere")!;
const worker = base.users.find((u) => u.role === "operaio")!;
const main = base.warehouses.find((w) => w.active && w.kind === "principale")!;
const other = base.warehouses.find((w) => w.active && w.kind === "deposito")!;

let seq = 0;
const ctxOf = (user = admin): ActionContext => ({ user, now: NOW, newId: () => `ub-${++seq}` });
function must<I, T>(db: DemoDatabase, action: Action<I, T>, input: I, user = admin): { db: DemoDatabase; value: T } {
  const res = action(db, input, ctxOf(user));
  if (!res.ok) throw new Error(res.error);
  return { db: res.db, value: res.value };
}
function fails<I, T>(db: DemoDatabase, action: Action<I, T>, input: I, user = admin): string {
  const res = action(db, input, ctxOf(user));
  if (res.ok) throw new Error("doveva fallire");
  return res.error;
}
const key = () => `ubicazione:test:${++seq}`;

/** Centrale: «Scaffale 1» › «Piano 2» › «Posizione C» › «Cassetto 4», più «Destinazione». */
function withTree() {
  let db = base;
  const add = (parentId: ID | null, name: string, wh = main.id) => {
    const r = must(db, createLocation, { warehouseId: wh, parentId, name });
    db = r.db;
    return r.value;
  };
  const s1 = add(null, "Scaffale 1");
  const p2 = add(s1, "Piano 2");
  const pc = add(p2, "Posizione C");
  const c4 = add(pc, "Cassetto 4");
  const dest = add(null, "Destinazione");
  const far = add(null, "Altrove", other.id);
  return { db, s1, p2, pc, c4, dest, far, add: (p: ID | null, n: string, wh?: ID) => add(p, n, wh) };
}

/** Articolo con giacenza nel Centrale (dal seed). */
function stockedProduct(db: DemoDatabase) {
  const index = stockIndexOf(db);
  return db.products.find((p) => (index.get(p.id)?.get(main.id) ?? 0) > 0)!;
}

describe("Albero e percorso", () => {
  it("percorso completo a 4 livelli, profondità e ramo", () => {
    const { db, s1, pc, c4 } = withTree();
    expect(locationNodePath(db, c4)).toBe("Scaffale 1 › Piano 2 › Posizione C › Cassetto 4");
    expect(locationDepth(db, c4)).toBe(4);
    expect(locationChain(db, pc).map((l) => l.name)).toEqual(["Scaffale 1", "Piano 2", "Posizione C"]);
    expect(locationBranch(db, s1).map((b) => [b.location.name, b.rel])).toEqual([["Scaffale 1", 0], ["Piano 2", 1], ["Posizione C", 2], ["Cassetto 4", 3]]);
  });

  it("scheda articolo, lista ed export mostrano il percorso completo con il magazzino", () => {
    const { db, c4 } = withTree();
    const p = db.products[0];
    const placed = must(db, setProductLocation, { productId: p.id, warehouseId: main.id, locationId: c4 }).db;
    expect(locationLabel(placed, p.id, main.id)).toBe("Scaffale 1 › Piano 2 › Posizione C › Cassetto 4");
    expect(locationPath(placed, p.id, main.id)).toBe(`${main.name} › Scaffale 1 › Piano 2 › Posizione C › Cassetto 4`);
    // Compatibilità: primo e ultimo livello.
    expect(productLocationLevels(placed, p.id, main.id)).toMatchObject({ location: { name: "Scaffale 1" }, sublocation: { name: "Cassetto 4" } });
  });

  it("albero per le impostazioni e opzioni dei selettori in ordine di percorso", () => {
    const { db, s1 } = withTree();
    const tree = locationTree(db, main.id);
    const s = tree.find((n) => n.location.id === s1)!;
    expect(s.children[0].children[0].children[0]).toMatchObject({ depth: 4, path: "Scaffale 1 › Piano 2 › Posizione C › Cassetto 4" });
    const opts = locationOptions(db, main.id).map((o) => o.path);
    expect(opts).toEqual(expect.arrayContaining(["Scaffale 1 › Piano 2 › Posizione C", "Destinazione"]));
    expect(opts.indexOf("Scaffale 1")).toBeLessThan(opts.indexOf("Scaffale 1 › Piano 2"));
  });

  it("fino a 6 livelli; il settimo è rifiutato; integrità rispettata", () => {
    const t = withTree();
    let d = t.db;
    let parent = t.c4;
    for (const n of ["Scomparto 5", "Busta 6"]) {
      const r = must(d, createLocation, { warehouseId: main.id, parentId: parent, name: n });
      d = r.db;
      parent = r.value;
    }
    expect(locationDepth(d, parent)).toBe(MAX_LOCATION_DEPTH);
    expect(fails(d, createLocation, { warehouseId: main.id, parentId: parent, name: "Troppo" })).toMatch(/al massimo 6 livelli/);
    expect(checkIntegrity(d).filter((x) => /Ubicazione/.test(x))).toEqual([]);
  });
});

describe("Eliminazione (0023)", () => {
  it("solo il titolare: capocantiere e operaio rifiutati", () => {
    const { db, dest } = withTree();
    for (const u of [foreman, worker]) {
      expect(fails(db, deleteLocation, { id: dest, operationKey: key(), confirmBranch: false, articles: null, targetId: null , expectedSublocations: 0, expectedArticles: 0 }, u)).toBeTruthy();
      expect(fails(db, moveLocation, { id: dest, operationKey: key(), parentId: null }, u)).toBeTruthy();
    }
  });

  it("ramo con sotto-ubicazioni: senza conferma rifiutato, l'anteprima dice quante sono", () => {
    const { db, p2 } = withTree();
    const pv = locationDeletePreview(db, p2);
    expect(pv).toMatchObject({ path: "Scaffale 1 › Piano 2", locations: 3, sublocations: 2, articles: [] });
    expect(fails(db, deleteLocation, { id: p2, operationKey: key(), confirmBranch: false, articles: null, targetId: null , expectedSublocations: 2, expectedArticles: 0 })).toMatch(/ha 2 sotto-ubicazioni: conferma/);
    const ok = must(db, deleteLocation, { id: p2, operationKey: key(), confirmBranch: true, articles: null, targetId: null , expectedSublocations: 2, expectedArticles: 0 });
    expect(ok.value).toMatchObject({ deleted: 3, articles: 0 });
    expect(ok.db.locations.some((l) => l.name === "Cassetto 4")).toBe(false);
    expect(ok.db.auditLogs[0]).toMatchObject({ action: "ubicazione.eliminata" });
    expect(ok.db.auditLogs[0]!.summary).toContain("«Scaffale 1 › Piano 2»");
  });

  it("articoli collegati senza scelta: rifiuto con l'elenco (codice e nome, primi 10 e «e altri N»)", () => {
    const { db, pc, c4 } = withTree();
    let d = db;
    const products = db.products.filter((p) => p.active).slice(0, 12);
    products.forEach((p, i) => { d = must(d, setProductLocation, { productId: p.id, warehouseId: main.id, locationId: i % 2 ? pc : c4 }).db; });
    const pv = locationDeletePreview(d, pc);
    expect(pv.articles).toHaveLength(12);
    const msg = fails(d, deleteLocation, { id: pc, operationKey: key(), confirmBranch: true, articles: null, targetId: null , expectedSublocations: 1, expectedArticles: 12 });
    expect(msg).toMatch(/Ci sono 12 articoli collegati/);
    expect(msg).toContain(`${pv.articles[0].sku} ${pv.articles[0].name}`);
    expect(msg).toMatch(/e altri 2\. Scegli «Sposta questi articoli in…» o «Scollega gli articoli»/);
    expect(linkedArticlesText(pv.articles.slice(0, 3))).not.toMatch(/altri/);
  });

  it("con giacenza: si elimina dopo «Sposta in…»; l'anteprima indica la giacenza; movimenti invariati", () => {
    const { db, pc, dest } = withTree();
    const p = stockedProduct(db);
    const d = must(db, setProductLocation, { productId: p.id, warehouseId: main.id, locationId: pc }).db;
    const pv = locationDeletePreview(d, pc);
    expect(pv.articlesWithStock).toBe(1);
    expect(pv.articles[0].stock).toBeGreaterThan(0);
    const r = must(d, deleteLocation, { id: pc, operationKey: key(), confirmBranch: true, articles: "move", targetId: dest , expectedSublocations: 1, expectedArticles: 1 });
    expect(r.value).toMatchObject({ deleted: 2, articles: 1 });
    expect(r.db.productLocations.find((x) => x.productId === p.id && x.warehouseId === main.id)?.locationId).toBe(dest);
    expect(r.db.movements).toBe(d.movements);
    expect(r.db.auditLogs[0]!.summary).toMatch(/1 articoli spostati in «Destinazione»/);
  });

  it("«Scollega gli articoli»: l'articolo resta senza ubicazione in quel magazzino", () => {
    const { db, dest } = withTree();
    const p = stockedProduct(db);
    const d = must(db, setProductLocation, { productId: p.id, warehouseId: main.id, locationId: dest }).db;
    const r = must(d, deleteLocation, { id: dest, operationKey: key(), confirmBranch: false, articles: "unlink", targetId: null , expectedSublocations: 0, expectedArticles: 1 });
    expect(r.db.productLocations.some((x) => x.productId === p.id && x.warehouseId === main.id)).toBe(false);
    expect(locationPath(r.db, p.id, main.id)).toBeNull();
  });

  it("destinazione non valida: nel ramo, in un altro magazzino o mancante", () => {
    const { db, p2, c4, far } = withTree();
    const p = db.products[0];
    const d = must(db, setProductLocation, { productId: p.id, warehouseId: main.id, locationId: c4 }).db;
    const del = (targetId: ID | null) => fails(d, deleteLocation, { id: p2, operationKey: key(), confirmBranch: true, articles: "move", targetId, expectedSublocations: 2, expectedArticles: 1 });
    expect(del(c4)).toMatch(/fa parte del ramo/);
    expect(del(far)).toMatch(/altro magazzino/);
    expect(del(null)).toMatch(/Indica l'ubicazione/);
  });

  it("payload della RPC delete_location e comando nella lista bianca (online)", () => {
    expect(deleteLocationPayload({ id: "l", operationKey: "k-12345678", confirmBranch: true, articles: "move", targetId: "t", expectedSublocations: 2, expectedArticles: 3 }))
      .toEqual({ operation_key: "k-12345678", location_id: "l", confirm_branch: true, articles: "move", target_location_id: "t", expected_sublocations: 2, expected_articles: 3 });
    expect(deleteLocationPayload({ id: "l", operationKey: "k-12345678", confirmBranch: false, articles: "unlink", targetId: "t", expectedSublocations: 0, expectedArticles: 0 }).target_location_id).toBeNull();
    expect(remoteCommandFor(deleteLocation)?.name).toBe("locations.delete");
    expect(remoteCommandFor(moveLocation)?.name).toBe("locations.move");
    expect(remoteCommandFor(deleteLocation)?.queue).toBeUndefined();
  });
});

describe("Sposta sotto… (0023)", () => {
  it("cicli rifiutati: dentro se stessa o in una sua sotto-ubicazione", () => {
    const { db, s1, c4 } = withTree();
    expect(fails(db, moveLocation, { id: s1, operationKey: key(), parentId: s1 })).toMatch(/dentro se stessa/);
    expect(fails(db, moveLocation, { id: s1, operationKey: key(), parentId: c4 })).toMatch(/dentro se stessa/);
  });

  it("stesso magazzino e al massimo 6 livelli", () => {
    const { db, s1, far, c4 } = withTree();
    expect(fails(db, moveLocation, { id: s1, operationKey: key(), parentId: far })).toMatch(/stesso magazzino/);
    // Ramo di 4 livelli sotto un'ubicazione di livello 4 = 8: rifiutato.
    const t = must(db, createLocation, { warehouseId: main.id, parentId: null, name: "Ospite" });
    expect(fails(t.db, moveLocation, { id: s1, operationKey: key(), parentId: c4 })).toMatch(/dentro se stessa/);
    let d = t.db;
    let parent = t.value;
    for (const n of ["O2", "O3"]) {
      const r = must(d, createLocation, { warehouseId: main.id, parentId: parent, name: n });
      d = r.db;
      parent = r.value;
    }
    expect(fails(d, moveLocation, { id: s1, operationKey: key(), parentId: parent })).toMatch(/al massimo 6 livelli/i);
  });

  it("sposta il ramo intero: percorsi aggiornati ovunque, articoli ancora collegati, audit vecchio → nuovo", () => {
    const { db, p2, c4, dest } = withTree();
    const p = db.products[0];
    const d = must(db, setProductLocation, { productId: p.id, warehouseId: main.id, locationId: c4 }).db;
    const r = must(d, moveLocation, { id: p2, operationKey: key(), parentId: dest });
    expect(r.value).toEqual({ changed: true, oldPath: "Scaffale 1 › Piano 2", newPath: "Destinazione › Piano 2" });
    expect(locationLabel(r.db, p.id, main.id)).toBe("Destinazione › Piano 2 › Posizione C › Cassetto 4");
    expect(r.db.auditLogs[0]).toMatchObject({ action: "ubicazione.spostata" });
    expect(r.db.auditLogs[0]!.summary).toContain("«Scaffale 1 › Piano 2» → «Destinazione › Piano 2»");
    // Al primo livello; poi di nuovo uguale = nessuna modifica.
    const top = must(r.db, moveLocation, { id: p2, operationKey: key(), parentId: null });
    expect(top.value.newPath).toBe("Piano 2");
    const same = must(top.db, moveLocation, { id: p2, operationKey: key(), parentId: null });
    expect(same.value.changed).toBe(false);
    expect(same.db).toBe(top.db);
  });

  it("nome già presente nella destinazione: rifiutato", () => {
    const { db, p2, dest } = withTree();
    const t = must(db, createLocation, { warehouseId: main.id, parentId: dest, name: "piano 2" });
    expect(fails(t.db, moveLocation, { id: p2, operationKey: key(), parentId: dest })).toMatch(/esiste già/);
  });
});

describe("Disattivazione e riattivazione del ramo", () => {
  it("disattiva tutto il ramo; riattiva solo le sotto-ubicazioni spente insieme", () => {
    const { db, s1, p2, pc, c4 } = withTree();
    const c4Off = must(db, setLocationActive, { id: c4, active: false }).db;
    const off = must(c4Off, setLocationActive, { id: s1, active: false });
    expect(off.value.children).toEqual(["Scaffale 1 › Piano 2", "Scaffale 1 › Piano 2 › Posizione C"]);
    const plan = reactivationPlan(off.db, s1);
    expect(plan.together.map((l) => l.id).sort()).toEqual([p2, pc].sort());
    expect(plan.others.map((l) => l.id)).toEqual([c4]);
    const on = must(off.db, setLocationActive, { id: s1, active: true }).db;
    const st = (id: ID) => on.locations.find((l) => l.id === id)!.active;
    expect([st(s1), st(p2), st(pc), st(c4)]).toEqual([true, true, true, false]);
    // Riattivazione esplicita della voce rimasta spenta (conferma nell'app).
    const all = must(on, setLocationActive, { id: c4, active: true }).db;
    expect(all.locations.find((l) => l.id === c4)!.active).toBe(true);
  });
});

describe("Import CSV a più livelli", () => {
  const deposit = (): { db: DemoDatabase; wh: Warehouse } => {
    const wh: Warehouse = {
      id: "wh-23", name: "Deposito 23", code: "DEP-23", address: "", isMain: false, kind: "deposito", active: true,
      closedAt: null, createdAt: NOW.toISOString(), responsibleEmployeeId: null, plate: null, siteId: null, equipmentId: null,
    };
    return { db: { ...base, warehouses: [...base.warehouses, wh] }, wh };
  };
  const ctx = (db: DemoDatabase): ActionContext => ({ user: db.users.find((u) => u.role === "admin")!, now: NOW, newId: () => `imp23-${++seq}` });

  it("colonne «livello 1…4»: 3 e 4 livelli, anteprima con le ubicazioni nuove e import", () => {
    const { db, wh } = deposit();
    const csv = [
      "codice;descrizione;unità;livello 1;livello 2;livello 3;livello 4",
      "ZZ3-001;Tre livelli;PZ;Scaffale 1;Piano 2;Posizione C;",
      "ZZ3-002;Quattro livelli;PZ;Scaffale 1;Piano 2;Posizione C;Cassetto 4",
      "ZZ3-003;Nessuna;PZ;;;;",
    ].join("\n");
    const a = validateArticles(db, parseCsv(csv), wh);
    expect(a.rows.map((r) => r.errors)).toEqual([[], [], []]);
    expect(a.rows[1].locationPath).toEqual(["Scaffale 1", "Piano 2", "Posizione C", "Cassetto 4"]);
    expect(newLocations(a.rows, db, wh.id)).toEqual([
      { path: "Scaffale 1", depth: 1, articles: 2 },
      { path: "Scaffale 1 › Piano 2", depth: 2, articles: 2 },
      { path: "Scaffale 1 › Piano 2 › Posizione C", depth: 3, articles: 2 },
      { path: "Scaffale 1 › Piano 2 › Posizione C › Cassetto 4", depth: 4, articles: 1 },
    ]);
    const i = validateInventory(db, parseCsv("codice;quantità\nZZ3-001;0"), wh, a.rows);
    const input = buildImportInput(wh, a.rows, i.rows);
    expect((importPayload(input).articles as { location_path: string[] }[])[1].location_path).toEqual(["Scaffale 1", "Piano 2", "Posizione C", "Cassetto 4"]);
    const res = importInitialInventory(db, input, ctx(db));
    if (!res.ok) throw new Error(res.error);
    const by = (sku: string) => res.db.products.find((p) => p.sku === sku)!.id;
    expect(locationLabel(res.db, by("ZZ3-001"), wh.id)).toBe("Scaffale 1 › Piano 2 › Posizione C");
    expect(locationLabel(res.db, by("ZZ3-002"), wh.id)).toBe("Scaffale 1 › Piano 2 › Posizione C › Cassetto 4");
    expect(locationLabel(res.db, by("ZZ3-003"), wh.id)).toBeNull();
    expect(res.db.locations.filter((l) => l.warehouseId === wh.id)).toHaveLength(4);
  });

  it("colonna «percorso ubicazione» con «>» o «›»; le ubicazioni già esistenti non compaiono tra le nuove", () => {
    const { db, wh } = deposit();
    const pre = must(db, createLocation, { warehouseId: wh.id, parentId: null, name: "Scaffale 1" }).db;
    const csv = ["codice;descrizione;unità;percorso ubicazione", "ZZ3-011;Percorso;PZ;Scaffale 1 > Piano 2 > Posizione C", "ZZ3-012;Percorso bis;PZ;scaffale 1 › Piano 2"].join("\n");
    const a = validateArticles(pre, parseCsv(csv), wh);
    expect(a.rows[0].locationPath).toEqual(["Scaffale 1", "Piano 2", "Posizione C"]);
    expect(a.rows[1].locationPath).toEqual(["scaffale 1", "Piano 2"]);
    expect(newLocations(a.rows, pre, wh.id).map((x) => x.path)).toEqual(["Scaffale 1 › Piano 2", "Scaffale 1 › Piano 2 › Posizione C"]);
  });

  it("errori: livello mancante, livello vuoto nel percorso, più di 6 livelli, nome oltre 40 caratteri", () => {
    const { db, wh } = deposit();
    const csv = [
      "codice;descrizione;unità;livello 1;livello 2;livello 3;percorso ubicazione",
      "ZZ3-021;Buco;PZ;Scaffale 1;;Posizione C;",
      "ZZ3-022;Vuoto;PZ;;;;Scaffale 1 >  > C",
      "ZZ3-023;Sette;PZ;;;;1>2>3>4>5>6>7",
      `ZZ3-024;Lungo;PZ;${"x".repeat(41)};;;`,
    ].join("\n");
    const errs = validateArticles(db, parseCsv(csv), wh).rows.map((r) => r.errors.join(" "));
    expect(errs[0]).toMatch(/manca il livello 2 prima del livello 3/);
    expect(errs[1]).toMatch(/livello vuoto/);
    expect(errs[2]).toMatch(/al massimo 6 livelli/);
    expect(errs[3]).toMatch(/al massimo 40 caratteri/);
  });

  it("file vecchi con «ubicazione» e «sotto-ubicazione» restano validi (livello 1 e 2)", () => {
    const { db, wh } = deposit();
    const a = validateArticles(db, parseCsv("codice;descrizione;unità;ubicazione;sotto-ubicazione\nZZ3-031;Vecchio;PZ;Scaffale A;Ripiano 1"), wh);
    expect(a.rows[0]).toMatchObject({ errors: [], locationPath: ["Scaffale A", "Ripiano 1"] });
  });
});
