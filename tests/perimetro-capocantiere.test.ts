import { describe, expect, it } from "vitest";
import type { DemoDatabase, DemoUser } from "@/types/domain";
import type { Action, ActionContext } from "@/lib/domain/core";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { registerStockOperation } from "@/features/inventory/operations";
import { operationWarehouseOptions } from "@/features/inventory/operation-lines";
import { isPermanentWarehouse, lowStockProducts, scopeDatabaseForUser, siteMaterialSummary } from "@/lib/domain/inventory";
import { can } from "@/lib/permissions";
import { productFromRow } from "@/repositories/supabase/mappers";
import { answerIntent, allowedIntents } from "@/features/assistant/engine";
import type { StockOperationInput } from "@/lib/validation/schemas";
import { SITE, USER, WH } from "@/lib/seed/ids";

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
