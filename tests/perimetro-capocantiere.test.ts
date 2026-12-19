import { describe, expect, it } from "vitest";
import type { DemoDatabase, DemoUser } from "@/types/domain";
import type { Action, ActionContext } from "@/lib/domain/core";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { registerStockOperation } from "@/features/inventory/operations";
import { operationWarehouseOptions } from "@/features/inventory/operation-lines";
import { isPermanentWarehouse, lowStockProducts, scopeDatabaseForUser, siteMaterialSummary, siteStockSummary, stockFromIndex, stockIndexOf } from "@/lib/domain/inventory";
import { createRequest } from "@/features/procurement/requests";
import { can } from "@/lib/permissions";
import { productFromRow } from "@/repositories/supabase/mappers";
import { answerIntent, allowedIntents } from "@/features/assistant/engine";
import type { StockOperationInput } from "@/lib/validation/schemas";
import { EMP, SITE, USER, WH } from "@/lib/seed/ids";

/**
 * Perimetro del capocantiere (0031): in demo le stesse regole del database. Il capocantiere non vede principale e
 * depositi né i loro movimenti; rende materiale scegliendo la destinazione solo per nome; non vede mai la scorta
 * minima. Titolare e operaio invariati.
 */
const NOW = new Date("2026-12-21T09:00:00.000Z");
let counter = 0;

function harness() {
  let db: DemoDatabase = createDemoDatabase(NOW);
  const user = (id: string) => db.users.find((u) => u.id === id) as DemoUser;
  const ctx = (userId: string): ActionContext => ({ user: user(userId), now: NOW, newId: () => `pc-test-${++counter}` });
  return {
    get db() {
      return db;
    },
    user,
    run<I, T>(action: Action<I, T>, input: I, userId: string) {
      const res = action(db, input, ctx(userId));
      if (res.ok) db = res.db;
      return res;
    },
    reso(to: string, productId: string, userId: string) {
      const values: StockOperationInput = {
        kind: "reso_cantiere", fromWarehouseId: null, toWarehouseId: to, siteId: SITE.villa, supplierId: null, employeeId: null,
        adjustment: null, note: "", reason: "", documentRef: "", lines: [{ productId, quantity: 1 }],
      };
      return this.run(registerStockOperation, { values, operationKey: `reso-${++counter}` }, userId);
    },
  };
}

const fixedIds = (db: DemoDatabase) => new Set(db.warehouses.filter(isPermanentWarehouse).map((w) => w.id));

describe("demo: cosa vede il capocantiere", () => {
  it("niente principale né depositi, né loro movimenti, operazioni, ubicazioni o conte", () => {
    const h = harness();
    const fixed = fixedIds(h.db);
    expect(fixed.size).toBeGreaterThan(1);
    const v = scopeDatabaseForUser(h.db, h.user(USER.luca));
    expect(v.warehouses.some((w) => fixed.has(w.id))).toBe(false);
    const touches = (m: { fromWarehouseId: string | null; toWarehouseId: string | null }) =>
      [m.fromWarehouseId, m.toWarehouseId].some((id) => id !== null && fixed.has(id));
    expect(v.movements.some(touches)).toBe(false);
    expect(v.stockOperations.some(touches)).toBe(false);
    expect(v.locations.some((l) => fixed.has(l.warehouseId))).toBe(false);
    expect(v.productLocations.some((l) => fixed.has(l.warehouseId))).toBe(false);
    expect(v.stockCounts.some((c) => fixed.has(c.warehouseId))).toBe(false);
    expect(v.warehouseRenames.some((r) => fixed.has(r.warehouseId))).toBe(false);
  });

  it("la scorta minima è azzerata: nessun prodotto sotto scorta, nessun avviso, nessun permesso", () => {
    const h = harness();
    expect(lowStockProducts(h.db).length).toBeGreaterThan(0);
    const v = scopeDatabaseForUser(h.db, h.user(USER.luca));
    expect(v.products.every((p) => p.minStock === 0)).toBe(true);
    expect(lowStockProducts(v)).toHaveLength(0);
    expect(v.notifications.some((n) => n.type === "scorta_bassa")).toBe(false);
    expect(can("capocantiere", "inventory.low_stock")).toBe(false);
    expect(can("operaio", "inventory.low_stock")).toBe(false);
    expect(can("admin", "inventory.low_stock")).toBe(true);
  });

  it("assistente: nessuna risposta sui prodotti sotto scorta per il capocantiere, sì per il titolare", () => {
    const h = harness();
    const v = scopeDatabaseForUser(h.db, h.user(USER.luca));
    expect(allowedIntents(v, h.user(USER.luca), NOW)).not.toContain("sotto_scorta");
    expect(answerIntent(v, h.user(USER.luca), "sotto_scorta", NOW)).toBeNull();
    expect(answerIntent(v, h.user(USER.luca), "magazzino", NOW)!.kpis.map((k) => k.label)).not.toContain("Sotto scorta");
    expect(answerIntent(h.db, h.user(USER.admin), "sotto_scorta", NOW)!.items.length).toBeGreaterThan(0);
  });

  it("il furgone di un suo cantiere mostra il materiale affidato dal magazzino centrale, senza vederne il movimento", () => {
    const h = harness();
    const furgone = h.db.warehouses.find((w) => w.id === WH.furgone)!;
    h.db.warehouses = h.db.warehouses.map((w) => (w.id === WH.furgone ? { ...furgone, siteId: SITE.villa } : w));
    const productId = h.db.products[0].id;
    const values: StockOperationInput = {
      kind: "affidamento", fromWarehouseId: WH.central, toWarehouseId: WH.furgone, siteId: SITE.villa, supplierId: null, employeeId: null,
      adjustment: null, note: "", reason: "", documentRef: "", lines: [{ productId, quantity: 3 }],
    };
    const res = h.run(registerStockOperation, { values, operationKey: `aff-${++counter}` }, USER.admin);
    expect(res.ok).toBe(true);
    const v = scopeDatabaseForUser(h.db, h.user(USER.luca));
    expect(v.movements.some((m) => m.fromWarehouseId === WH.central)).toBe(false);
    const index = stockIndexOf(v);
    expect(stockFromIndex(index, productId, WH.furgone)).toBe(stockFromIndex(stockIndexOf(h.db), productId, WH.furgone));
    expect(stockFromIndex(index, productId, WH.furgone)).toBeGreaterThanOrEqual(3);
    expect(stockFromIndex(index, productId, WH.central)).toBe(0);
  });

  it("titolare e operaio: dati invariati", () => {
    const h = harness();
    expect(scopeDatabaseForUser(h.db, h.user(USER.admin))).toBe(h.db);
    expect(scopeDatabaseForUser(h.db, h.user(USER.giuseppe))).toBe(h.db);
  });
});

describe("reso dal cantiere", () => {
  it("la destinazione si sceglie solo per nome e tipo, senza giacenze o contenuti", () => {
    const h = harness();
    const luca = h.user(USER.luca);
    const v = scopeDatabaseForUser(h.db, luca);
    const opts = operationWarehouseOptions(v, luca, "reso_cantiere");
    const fixed = fixedIds(h.db);
    expect(opts.to!.map((w) => w.id).sort()).toEqual([...fixed].sort());
    for (const w of opts.to!) {
      expect(w.name.length).toBeGreaterThan(0);
      expect(w.address).toBe("");
      expect(w.responsibleEmployeeId).toBeNull();
      expect(v.warehouses.some((x) => x.id === w.id)).toBe(false);
    }
    expect(v.returnDestinations!.every((d) => Object.keys(d).sort().join() === "id,kind,name")).toBe(true);
    // Nessuna giacenza dei magazzini fissi nella vista del capocantiere.
    expect((v.stockLevels ?? []).some((l) => fixed.has(l.warehouseId))).toBe(false);
  });

  it("il reso verso il principale va a buon fine ed è registrato come reso dal suo cantiere", () => {
    const h = harness();
    const row = siteMaterialSummary(h.db, SITE.villa).find((r) => r.issued - r.returned >= 1)!;
    expect(row).toBeDefined();
    const res = h.reso(WH.central, row.productId, USER.luca);
    expect(res.ok).toBe(true);
    const m = h.db.movements[h.db.movements.length - 1];
    expect(m.type).toBe("reso_cantiere");
    expect(m.siteId).toBe(SITE.villa);
    expect(m.toWarehouseId).toBe(WH.central);
    // ...e il capocantiere continua a non vederlo.
    expect(scopeDatabaseForUser(h.db, h.user(USER.luca)).movements.some((x) => x.id === m.id)).toBe(false);
  });

  it("il reso verso un magazzino non ammesso (furgone) viene rifiutato", () => {
    const h = harness();
    const row = siteMaterialSummary(h.db, SITE.villa).find((r) => r.issued - r.returned >= 1)!;
    expect(h.reso(WH.furgone, row.productId, USER.luca).ok).toBe(false);
  });
});

describe("lettura da Supabase: scorta minima", () => {
  const row = {
    id: "p1", sku: "X", name: "Articolo", category: "altro", category_id: null, subcategory_id: null, description: "", unit: "pz",
    supplier_id: null, location: "", active: true, created_at: "", updated_at: "",
  } as unknown as Parameters<typeof productFromRow>[0];
  it("senza product_min_stock (non titolare) la scorta minima vale 0; con il valore del titolare la usa", () => {
    expect(productFromRow(row, null).minStock).toBe(0);
    expect(productFromRow(row, null, 12).minStock).toBe(12);
  });
});

describe("pagina cantiere e richiesta materiali del capocantiere", () => {
  const WH_SITE = "pc-wh-cantiere";
  const WH_FUR_MEMBER = "pc-wh-fur-membro";
  const WH_FUR_OTHER = "pc-wh-fur-altro";

  /** Magazzino di commessa su Villa + due furgoni su Villa (Luca membro di uno, non dell'altro) con giacenze. */
  function withSiteStock() {
    const h = harness();
    const base = h.db.warehouses.find((w) => w.id === WH.furgone)!;
    const mk = (id: string, kind: "cantiere" | "furgone", over: Partial<typeof base>) => ({ ...base, id, name: id, code: id, kind, siteId: SITE.villa, plate: null, equipmentId: null, responsibleEmployeeId: EMP.giuseppe, memberEmployeeIds: [], ...over });
    const [p1, p2, p3] = h.db.products.filter((p) => p.active);
    const lvl = (warehouseId: string, productId: string, quantity: number) => ({ productId, warehouseId, quantity });
    const db: DemoDatabase = {
      ...h.db,
      warehouses: [
        ...h.db.warehouses,
        mk(WH_SITE, "cantiere", {}),
        mk(WH_FUR_MEMBER, "furgone", { memberEmployeeIds: [EMP.luca] }),
        mk(WH_FUR_OTHER, "furgone", {}),
      ],
      stockLevels: [
        lvl(WH.central, p1.id, 100), lvl(WH.central, p3.id, 50), lvl(WH.bergamo, p1.id, 7),
        lvl(WH_SITE, p1.id, 4), lvl(WH_FUR_MEMBER, p1.id, 2), lvl(WH_FUR_MEMBER, p2.id, 3), lvl(WH_FUR_OTHER, p3.id, 9),
      ],
    };
    return { h, db, p1, p2, p3 };
  }

  it("pagina cantiere: il capocantiere vede ciò che è presente nel magazzino di commessa e nei furgoni di cui è membro", () => {
    const { h, db, p1, p2, p3 } = withSiteStock();
    const luca = h.user(USER.luca);
    const rows = siteStockSummary(scopeDatabaseForUser(db, luca), luca, SITE.villa);
    const byProduct = new Map(rows.map((r) => [r.productId, r]));
    // Prodotto non scaricato prima: compare comunque, perché presente nel cantiere.
    expect(byProduct.get(p1.id)!.total).toBe(6);
    expect(byProduct.get(p1.id)!.parts.map((x) => x.warehouseId).sort()).toEqual([WH_FUR_MEMBER, WH_SITE].sort());
    expect(byProduct.get(p2.id)!.total).toBe(3);
    // Furgone di un altro, principale e deposito: mai.
    expect(byProduct.has(p3.id)).toBe(false);
    expect(rows.some((r) => r.parts.some((x) => x.warehouseId === WH.central || x.warehouseId === WH.bergamo))).toBe(false);
  });

  it("pagina cantiere: il titolare vede tutti i magazzini del cantiere, mai il principale", () => {
    const { h, db, p3 } = withSiteStock();
    const admin = h.user(USER.admin);
    const rows = siteStockSummary(db, admin, SITE.villa);
    expect(rows.find((r) => r.productId === p3.id)!.total).toBe(9);
    expect(rows.some((r) => r.parts.some((x) => x.warehouseId === WH.central))).toBe(false);
  });

  it("richiesta: il capocantiere ha tutti gli articoli attivi ma nessuna giacenza di principale e depositi", () => {
    const { h, db } = withSiteStock();
    const v = scopeDatabaseForUser(db, h.user(USER.luca));
    expect(v.products.filter((p) => p.active).length).toBe(db.products.filter((p) => p.active).length);
    const index = stockIndexOf(v);
    // p1 ha 100 al principale e 7 al deposito: al capocantiere restano solo le sue 6 unità.
    const p1 = db.products.filter((p) => p.active)[0];
    expect(stockFromIndex(index, p1.id)).toBe(6);
    expect(v.stockLevels!.some((l) => l.warehouseId === WH.central || l.warehouseId === WH.bergamo)).toBe(false);
  });

  it("richiesta: il capocantiere la crea", () => {
    const { h } = withSiteStock();
    const p = h.db.products.find((x) => x.active)!;
    const res = h.run(createRequest, {
      siteId: SITE.villa, neededBy: "2026-12-30", priority: "media", notes: "", items: [{ productId: p.id, quantityRequested: 5, note: "" }],
    }, USER.luca);
    expect(res.ok).toBe(true);
    expect(h.db.materialRequests.some((r) => r.siteId === SITE.villa && r.requesterId === USER.luca)).toBe(true);
  });
});
