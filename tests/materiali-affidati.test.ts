import { describe, expect, it } from "vitest";
import type { DemoDatabase, DemoUser } from "@/types/domain";
import type { Action, ActionContext } from "@/lib/domain/core";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { stockIndexOf, stockFromIndex } from "@/lib/domain/inventory";
import { materialSources, overAvailable, sourceOptions, workScope, type MaterialSource } from "@/lib/domain/allowed-sources";
import { EMP, SITE, USER, WH, p } from "@/lib/seed/ids";
import { entrustToSite } from "./helpers/entrust";
import { registerStockOperation } from "@/features/inventory/operations";

/** Pacchetto «Materiali affidati nel rapportino» (0022): elenco filtrato e quantità massima. Dati inventati. */

const NOW = new Date("2026-12-03T10:00:00");
let counter = 0;
function harness() {
  let db: DemoDatabase = createDemoDatabase(NOW);
  const ctx = (userId: string): ActionContext => ({ user: db.users.find((u) => u.id === userId) as DemoUser, now: NOW, newId: () => `ma-${++counter}` });
  return {
    get db() {
      return db;
    },
    run<I, T>(action: Action<I, T>, input: I, userId: string = USER.admin) {
      const res = action(db, input, ctx(userId));
      if (res.ok) db = res.db;
      return res;
    },
  };
}

const src = (o: Partial<MaterialSource>): MaterialSource => ({
  warehouseId: "wh-f",
  warehouseName: "Furgone FUR-01",
  warehouseKind: "furgone",
  plate: "AB123CD",
  responsibleEmployeeId: "e1",
  responsibleName: "Persona di prova",
  productId: "p1",
  available: 4,
  isMember: false,
  ...o,
});

describe("sourceOptions: solo materiale affidato con giacenza > 0", () => {
  const products = [
    { id: "p1", active: true },
    { id: "p2", active: true },
    { id: "p3", active: false },
  ];
  it("esclude giacenza 0 o negativa e articoli disattivati; etichetta «affidato a te», mai «in magazzino»", () => {
    const opts = sourceOptions(
      [src({}), src({ productId: "p2", available: 0 }), src({ productId: "p3" }), src({ productId: "p2", warehouseId: "wh-c", warehouseKind: "cantiere", warehouseName: "Cantiere", plate: null, available: -1 })],
      products,
      (_id, q) => `${q} pz`,
    );
    expect(opts.map((o) => o.value)).toEqual(["wh-f:p1"]);
    expect(opts[0].detail).toBe("affidato a te: 4 pz (Furgone FUR-01 (AB123CD))");
    expect(opts.every((o) => !/in magazzino/i.test(o.detail))).toBe(true);
  });
  it("magazzino del cantiere: «nel magazzino del cantiere: N»", () => {
    const [o] = sourceOptions([src({ warehouseKind: "cantiere", warehouseName: "Cantiere X", plate: null, available: 2 })], products, (_id, q) => `${q} pz`);
    expect(o.detail).toBe("nel magazzino del cantiere: 2 pz");
  });
  it("nessuna sorgente → elenco vuoto (stato «Nessun materiale affidato»)", () => {
    expect(sourceOptions([], products)).toEqual([]);
  });
});

describe("overAvailable: quantità massima = disponibile", () => {
  const sources = [src({ available: 4 })];
  it("entro il disponibile: nessun errore; oltre (anche sommando le righe) → errore con il disponibile", () => {
    expect(overAvailable([{ productId: "p1", warehouseId: "wh-f", quantity: 4 }], sources)).toEqual([]);
    expect(overAvailable([{ productId: "p1", warehouseId: "wh-f", quantity: 3 }, { productId: "p1", warehouseId: "wh-f", quantity: 2 }], sources)).toEqual([
      { warehouseId: "wh-f", productId: "p1", requested: 5, available: 4 },
    ]);
  });
  it("articolo a 0 (non nelle sorgenti): 2 pz rifiutati", () => {
    expect(overAvailable([{ productId: "p9", warehouseId: "wh-f", quantity: 2 }], sources)).toEqual([{ warehouseId: "wh-f", productId: "p9", requested: 2, available: 0 }]);
  });
  it("righe già scaricate: conta solo l'aumento", () => {
    // 3 già scaricati (non più nella giacenza), restano 4: si possono indicare fino a 7 in totale.
    expect(overAvailable([{ productId: "p1", warehouseId: "wh-f", quantity: 7 }], sources, () => 3)).toEqual([]);
    expect(overAvailable([{ productId: "p1", warehouseId: "wh-f", quantity: 8 }], sources, () => 3)).toHaveLength(1);
  });
});

describe("demo: elenco del lavoro di Giuseppe (contesto «lavoro»)", () => {
  it("solo il magazzino del suo cantiere e i furgoni/squadre di cui è responsabile, mai un magazzino fisso, mai giacenza 0", () => {
    const h = harness();
    const siteWh = entrustToSite(h, SITE.villa, p(1), 5);
    const giuseppe = h.db.users.find((u) => u.id === USER.giuseppe)!;
    const sources = materialSources(h.db, workScope(giuseppe, SITE.villa));
    const index = stockIndexOf(h.db);
    expect(sources.length).toBeGreaterThan(0);
    expect(sources.some((s) => s.warehouseId === siteWh && s.productId === p(1) && s.available === 5)).toBe(true);
    for (const s of sources) {
      const w = h.db.warehouses.find((x) => x.id === s.warehouseId)!;
      expect(w.id).not.toBe(WH.central);
      expect(s.available).toBeGreaterThan(0);
      expect(s.available).toBe(stockFromIndex(index, s.productId, s.warehouseId));
      expect(w.kind === "cantiere" ? w.siteId === SITE.villa : w.responsibleEmployeeId === EMP.giuseppe).toBe(true);
    }
    // Il catalogo intero NON è l'elenco: ci sono articoli attivi senza giacenza affidata.
    const listed = new Set(sourceOptions(sources, h.db.products).map((o) => o.productId));
    expect(h.db.products.filter((x) => x.active).some((x) => !listed.has(x.id))).toBe(true);
  });
  it("furgone con giacenza: incluso se Giuseppe ne è responsabile, escluso se è di un'altra persona", () => {
    const h = harness();
    const res = h.run(registerStockOperation, {
      values: { kind: "affidamento", fromWarehouseId: WH.central, toWarehouseId: WH.furgone, siteId: null, supplierId: null, employeeId: null, adjustment: null, note: "", reason: "Affidamento di prova", documentRef: "", lines: [{ productId: p(1), quantity: 3 }] },
      operationKey: "affida-furgone-test",
    });
    expect(res.ok).toBe(true);
    const giuseppe = h.db.users.find((u) => u.id === USER.giuseppe)!;
    const mine = materialSources(h.db, workScope(giuseppe, SITE.villa));
    expect(mine.some((s) => s.warehouseId === WH.furgone && s.productId === p(1) && s.available === 3)).toBe(true);
    const other: DemoDatabase = { ...h.db, warehouses: h.db.warehouses.map((w) => (w.id === WH.furgone ? { ...w, responsibleEmployeeId: EMP.andrea } : w)) };
    expect(materialSources(other, workScope(giuseppe, SITE.villa)).some((s) => s.warehouseId === WH.furgone)).toBe(false);
  });
});
