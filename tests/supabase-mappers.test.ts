import { describe, expect, it } from "vitest";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { COLUMNS, fromRows, READ_TABLES } from "@/repositories/supabase/mappers";
import type { DemoDatabase } from "@/types/domain";
import { seedToReadRows } from "./helpers/supabase-rows";

const NOW = new Date("2026-12-10T09:00:00.000Z");
const LOADED_AT = "2026-12-10T10:00:00.000Z";

const byId = <T extends { id: string }>(list: T[]) => [...list].sort((a, b) => a.id.localeCompare(b.id));

/** Normalizza le sole differenze documentate tra dominio locale e lettura dal database. */
function normalize(db: DemoDatabase): DemoDatabase {
  return {
    ...db,
    seededAt: LOADED_AT,
    // `document_counters` non è leggibile da `authenticated`: la numerazione la assegna il server.
    counters: {},
    // Gli id dell'audit sono assegnati dal database (bigint) nell'ordine di inserimento.
    auditLogs: db.auditLogs.map((a, i) => ({ ...a, id: String(i + 1) })),
    movements: byId(db.movements),
  };
}

describe("Mapper Supabase: righe SQL ↔ dominio", () => {
  it("andata e ritorno: seed → righe SQL → dominio restituisce lo stesso DemoDatabase (titolare con i costi)", () => {
    const seed = createDemoDatabase(NOW);
    const { rows, costs } = seedToReadRows(seed);
    const back = fromRows(rows, { loadedAt: LOADED_AT, costs });
    expect({ ...back, movements: byId(back.movements) }).toEqual(normalize(seed));
  });

  it("nessuna lettura usa * né le colonne dei costi", () => {
    for (const t of READ_TABLES) {
      const cols = COLUMNS[t].split(",").map((c) => c.trim());
      expect(cols, t).not.toContain("*");
      expect(cols.every((c) => /^[a-z_]+$/.test(c)), t).toBe(true);
    }
    expect(COLUMNS.products).not.toMatch(/unit_cost/);
    expect(COLUMNS.stock_movements).not.toMatch(/unit_cost/);
    expect(COLUMNS.employees).not.toMatch(/hourly_cost/);
  });

  it("senza le funzioni dei costi (capocantiere, operaio) i costi sono assenti (null), non zero", () => {
    const { rows } = seedToReadRows(createDemoDatabase(NOW));
    const db = fromRows(rows, { loadedAt: LOADED_AT, costs: null });
    expect(db.products.length).toBeGreaterThan(0);
    expect(db.products.every((p) => p.unitCost === null)).toBe(true);
    expect(db.movements.every((m) => m.unitCost === null)).toBe(true);
    expect(db.employees.every((e) => e.hourlyCost === null)).toBe(true);
  });

  it("le collezioni senza tabella restano vuote e le giacenze arrivano da stock_levels()", () => {
    const { rows } = seedToReadRows(createDemoDatabase(NOW));
    const stockLevels = [{ productId: "p", warehouseId: "w", quantity: 3 }];
    const db = fromRows(rows, { loadedAt: LOADED_AT, stockLevels });
    expect(db.workEntries).toEqual([]);
    expect(db.stockLevels).toEqual(stockLevels);
  });
});
