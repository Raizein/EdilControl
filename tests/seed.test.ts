import { describe, expect, it } from "vitest";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { buildStockIndex, lowStockProducts, stockFromIndex } from "@/lib/domain/inventory";
import { validateDatabaseIntegrity } from "@/lib/domain/integrity";

const NOW = new Date("2026-12-03T10:00:00");

describe("Dataset dimostrativo", () => {
  const db = createDemoDatabase(NOW);

  it("contiene i volumi minimi richiesti", () => {
    expect(db.sites.length).toBeGreaterThanOrEqual(4);
    expect(db.employees).toHaveLength(8);
    expect(db.suppliers).toHaveLength(4);
    expect(db.products.length).toBeGreaterThanOrEqual(15);
    expect(db.dailyReports.length).toBeGreaterThanOrEqual(8);
    expect(db.materialRequests.length).toBeGreaterThanOrEqual(6);
    expect(db.movements.length).toBeGreaterThanOrEqual(20);
    expect(db.activities.length).toBeGreaterThanOrEqual(12);
    expect(db.purchaseOrders.length).toBeGreaterThanOrEqual(4);
    expect(db.documents.length).toBeGreaterThanOrEqual(8);
  });

  it("è deterministico", () => {
    expect(createDemoDatabase(NOW)).toEqual(db);
  });

  it("non ha mai giacenze negative, nemmeno nello storico", () => {
    const sorted = [...db.movements].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
    for (let i = 1; i <= sorted.length; i++) {
      const index = buildStockIndex(sorted.slice(0, i));
      for (const [, byWh] of index) for (const q of byWh.values()) expect(q).toBeGreaterThanOrEqual(0);
    }
  });

  it("ha relazioni valide e numerazioni uniche", () => {
    expect(validateDatabaseIntegrity(db)).toEqual([]);
  });

  it("presenta prodotti sotto scorta coerenti con i movimenti", () => {
    const low = lowStockProducts(db).map((x) => x.product.sku).sort();
    expect(low).toEqual(["CEM-003", "DPI-002", "EDI-003", "PIT-001"]);
    const index = buildStockIndex(db.movements);
    const cement = db.products.find((p) => p.sku === "CEM-001")!;
    expect(stockFromIndex(index, cement.id)).toBe(165);
  });

  it("le righe materiali da magazzino dei rapportini inviati hanno un movimento", () => {
    for (const r of db.dailyReports) {
      for (const m of r.materials) {
        if (m.source === "magazzino" && r.status !== "bozza") expect(m.movementId).toBeTruthy();
        if (r.status === "bozza" || m.source === "cantiere") expect(m.movementId).toBeNull();
      }
    }
  });
});
