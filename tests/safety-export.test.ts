import { describe, expect, it } from "vitest";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { buildSafetyExport, stockMismatches } from "@/features/inventory/safety-export";
import { buildStockIndex } from "@/lib/domain/inventory";
import { parseCsv } from "@/features/inventory/import-csv";
import { readZipStore } from "@/lib/utils/zip";
import { can } from "@/lib/permissions";
import type { DemoDatabase, StockMovement } from "@/types/domain";

const NOW = new Date("2026-12-12T10:00:00Z");
const base = createDemoDatabase(NOW);
const dec = (b: Uint8Array) => new TextDecoder().decode(b).replace(/^﻿/, "");
const table = (files: Map<string, string>, name: string) => parseCsv(files.get(name)!, ";");
const unzip = (zip: Uint8Array) => new Map(readZipStore(zip).map((e) => [e.name, dec(e.data)]));
const hex = async (bytes: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource))].map((b) => b.toString(16).padStart(2, "0")).join("");

describe("Esportazione di sicurezza", () => {
  it("dal seed demo: tutte le righe, giacenze coerenti, ZIP e controllo", async () => {
    const res = await buildSafetyExport(base, { now: NOW });
    expect(res.problems).toEqual([]);
    expect(res.filename).toBe("edilcontrol-sicurezza-2026-12-12.zip");
    const files = unzip(res.zip);
    expect([...files.keys()].sort()).toEqual(["LEGGIMI.txt", "articoli.csv", "controllo.csv", "giacenze.csv", "magazzini-e-ubicazioni.csv", "movimenti.csv", "operazioni.csv"]);
    expect(table(files, "movimenti.csv")).toHaveLength(base.movements.length + 1);
    expect(table(files, "operazioni.csv")).toHaveLength(base.stockOperations.length + 1);
    expect(table(files, "articoli.csv")).toHaveLength(base.products.length + 1);
    // Ogni movimento del database è nel file, con il suo id.
    const ids = new Set(table(files, "movimenti.csv").slice(1).map((r) => r[0]));
    expect(base.movements.every((m) => ids.has(m.id))).toBe(true);
  });

  it("la giacenza per articolo e magazzino del file è quella dei movimenti", async () => {
    const files = unzip((await buildSafetyExport(base, { now: NOW })).zip);
    const index = buildStockIndex(base.movements);
    const wh = new Map(base.warehouses.map((w) => [w.code, w.id]));
    const product = new Map(base.products.map((p) => [p.sku, p.id]));
    let rows = 0;
    for (const r of table(files, "giacenze.csv").slice(1)) {
      rows++;
      const qty = Number(r[5].replace(",", "."));
      expect(index.get(product.get(r[0])!)?.get(wh.get(r[3])!)).toBeCloseTo(qty, 6);
    }
    let nonZero = 0;
    for (const byWh of index.values()) for (const q of byWh.values()) if (q !== 0) nonZero++;
    expect(rows).toBe(nonZero);
  });

  it("controllo.csv: righe e SHA-256 dei byte esatti dei file nello ZIP", async () => {
    const res = await buildSafetyExport(base, { now: NOW });
    const entries = new Map(readZipStore(res.zip).map((e) => [e.name, e.data]));
    const control = table(unzip(res.zip), "controllo.csv").slice(1);
    expect(control.map((r) => r[0])).toEqual(["giacenze.csv", "movimenti.csv", "operazioni.csv", "articoli.csv", "magazzini-e-ubicazioni.csv", "LEGGIMI.txt"]);
    for (const [file, rows, , sha] of control) {
      expect(await hex(entries.get(file)!)).toBe(sha);
      if (file === "movimenti.csv") expect(Number(rows)).toBe(base.movements.length);
    }
  });

  it("oltre 2500 movimenti (più pagine di lettura): nessuna riga persa", async () => {
    const p = base.products[0];
    const w = base.warehouses.find((x) => x.isMain)!;
    const extra: StockMovement[] = Array.from({ length: 2600 }, (_, i) => ({
      id: `big-${String(i).padStart(5, "0")}`, productId: p.id, quantity: 1 + (i % 3), type: "carico_iniziale", occurredAt: `2026-01-01T00:${String(Math.floor(i / 60) % 60).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}Z`,
      userId: base.users[0].id, fromWarehouseId: null, toWarehouseId: w.id, siteId: null, supplierId: null, reason: "Prova; con \"virgolette\"\ne a capo", documentRef: "", unitCost: 1.5,
      sourceType: "manuale", sourceId: null, operationKey: `big:${i}`, operationId: null, employeeId: null, createdAt: "2026-01-01T00:00:00Z",
    }));
    const db: DemoDatabase = { ...base, movements: [...base.movements, ...extra] };
    const res = await buildSafetyExport(db, { now: NOW, server: { movements: db.movements.length, operations: db.stockOperations.length } });
    expect(res.problems).toEqual([]);
    const rows = table(unzip(res.zip), "movimenti.csv");
    expect(rows).toHaveLength(db.movements.length + 1);
    expect(rows.every((r) => r.length === rows[0].length)).toBe(true);
    expect(rows.filter((r) => r[0].startsWith("big-"))).toHaveLength(2600);
    const sum = res.control.find((c) => c.file === "movimenti.csv")!.sum!;
    expect(sum).toBeCloseTo(db.movements.reduce((s, m) => s + m.quantity, 0), 4);
  });

  it("completezza: con meno movimenti letti del server, o giacenze diverse, NON si offre il file", async () => {
    const short = await buildSafetyExport(base, { now: NOW, server: { movements: base.movements.length + 3, operations: base.stockOperations.length } });
    expect(short.problems.join(" ")).toMatch(/Movimenti: il server ne ha \d+, ne sono stati letti \d+/);
    const ops = await buildSafetyExport(base, { now: NOW, server: { movements: base.movements.length, operations: base.stockOperations.length - 1 } });
    expect(ops.problems.join(" ")).toMatch(/Operazioni di magazzino: il server ne ha/);
    const p = base.products[0];
    const w = base.warehouses.find((x) => x.isMain)!;
    const drifted: DemoDatabase = { ...base, stockLevels: [{ productId: p.id, warehouseId: w.id, quantity: 999999 }] };
    expect(stockMismatches(drifted).length).toBeGreaterThan(0);
    expect((await buildSafetyExport(drifted, { now: NOW })).problems.join(" ")).toMatch(/giacenze non coincidono/);
    expect((await buildSafetyExport(base, { now: NOW, server: { movements: base.movements.length, operations: base.stockOperations.length } })).problems).toEqual([]);
  });

  it("solo il titolare ha il pulsante", () => {
    const roles = ["admin", "capocantiere", "operaio"] as const;
    expect(roles.map((role) => can(role, "settings.manage"))).toEqual([true, false, false]);
  });
});
