import { describe, expect, it } from "vitest";
import type { DemoDatabase, DemoUser } from "@/types/domain";
import type { ActionContext } from "@/lib/domain/core";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { lowStockProducts, permanentStock, stockFromIndex, stockIndexOf } from "@/lib/domain/inventory";
import {
  addLine,
  allowedOperationKinds,
  changeLineProduct,
  lineAvailability,
  operationWarehouseOptions,
  removeLine,
  setLineQuantity,
  supplierDocumentRef,
  withdrawalWarehouse,
  type DraftLine,
} from "@/features/inventory/operation-lines";
import { registerStockOperation } from "@/features/inventory/operations";
import { locationPath, productLocationPaths } from "@/features/inventory/locations";
import { categoryPath, createProductCategory } from "@/features/inventory/categories";
import { migrateStoredDatabase } from "@/repositories/local/local-storage-repository";
import { USER, WH, p } from "@/lib/seed/ids";

const NOW = new Date("2026-12-10T10:00:00");
const cement = p(1); // CEM-001: 125 sacchi nel Centrale
const mortar = p(2); // CEM-002
let n = 0;
const ctx = (db: DemoDatabase, userId: string): ActionContext => ({
  user: db.users.find((u) => u.id === userId) as DemoUser,
  now: NOW,
  newId: () => `t-${++n}`,
});

describe("Operazione a righe: logica del modulo", () => {
  it("un articolo ripetuto si somma alla riga esistente", () => {
    let lines: DraftLine[] = [];
    lines = addLine(lines, cement, 3, "a").lines;
    lines = addLine(lines, mortar, 2, "b").lines;
    const again = addLine(lines, cement, 4, "c");
    expect(again.merged).toBe(true);
    expect(again.lines).toHaveLength(2);
    expect(again.lines.find((l) => l.productId === cement)?.quantity).toBe(7);
    // Riga aggiunta senza quantità: resta la quantità esistente.
    expect(addLine(again.lines, cement, Number.NaN, "d").lines.find((l) => l.productId === cement)?.quantity).toBe(7);
  });

  it("cambiare l'articolo di una riga in uno già presente unisce le righe", () => {
    const lines: DraftLine[] = [
      { key: "a", productId: cement, quantity: 2 },
      { key: "b", productId: mortar, quantity: 5 },
    ];
    const res = changeLineProduct(lines, "b", cement);
    expect(res.merged).toBe(true);
    expect(res.lines).toEqual([{ key: "a", productId: cement, quantity: 7 }]);
    expect(removeLine(lines, "a")).toEqual([{ key: "b", productId: mortar, quantity: 5 }]);
    expect(setLineQuantity(lines, "a", 9)[0].quantity).toBe(9);
  });

  it("disponibilità per riga nel magazzino di origine", () => {
    const db = createDemoDatabase(NOW);
    const index = stockIndexOf(db);
    const available = stockFromIndex(index, cement, WH.central);
    const lines: DraftLine[] = [
      { key: "a", productId: cement, quantity: available },
      { key: "b", productId: mortar, quantity: stockFromIndex(index, mortar, WH.central) + 1 },
    ];
    const av = lineAvailability(index, WH.central, lines)!;
    expect(av.get("a")).toEqual({ available, requested: available, short: false });
    expect(av.get("b")?.short).toBe(true);
    // Operazioni che non prelevano: nessuna disponibilità da mostrare.
    expect(lineAvailability(index, withdrawalWarehouse("carico", WH.central, null), lines)).toBeNull();
    expect(withdrawalWarehouse("rettifica", WH.central, "aumento")).toBeNull();
    expect(withdrawalWarehouse("rettifica", WH.central, "diminuzione")).toBe(WH.central);
  });

  it("righe unite registrate in una sola operazione, con le giacenze giuste", () => {
    const db = createDemoDatabase(NOW);
    const before = stockFromIndex(stockIndexOf(db), cement, WH.central);
    let lines: DraftLine[] = [];
    lines = addLine(lines, cement, 2, "a").lines;
    lines = addLine(lines, mortar, 1, "b").lines;
    lines = addLine(lines, cement, 3, "c").lines;
    const res = registerStockOperation(db, {
      operationKey: "11111111-2222-4333-8444-555555555555",
      values: {
        kind: "trasferimento", fromWarehouseId: WH.central, toWarehouseId: WH.bergamo, siteId: null, supplierId: null, employeeId: null,
        adjustment: null, note: "", reason: "", documentRef: "", lines: lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
      },
    }, ctx(db, USER.admin));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const op = res.db.stockOperations.find((o) => o.id === res.value.operationId)!;
    expect(res.db.movements.filter((m) => m.operationId === op.id)).toHaveLength(2);
    expect(stockFromIndex(stockIndexOf(res.db), cement, WH.central)).toBe(before - 5);
  });

  it("magazzini ammessi per tipo e ruolo; un magazzino non visibile non compare e non dà errori", () => {
    const db = createDemoDatabase(NOW);
    const admin = db.users.find((u) => u.id === USER.admin)!;
    const luca = db.users.find((u) => u.id === USER.luca)!;
    const giuseppe = db.users.find((u) => u.id === USER.giuseppe)!;
    expect(allowedOperationKinds(admin)).toContain("rettifica");
    expect(allowedOperationKinds(luca).sort()).toEqual(["consumo", "reso_cantiere", "rientro"]);
    expect(allowedOperationKinds(giuseppe)).toEqual(["consumo"]);

    const aff = operationWarehouseOptions(db, admin, "affidamento");
    expect(aff.from?.map((w) => w.id)).toEqual([WH.central, WH.bergamo]);
    expect(aff.to?.map((w) => w.id)).toEqual([WH.furgone]);
    expect(operationWarehouseOptions(db, admin, "carico").from).toBeNull();
    // L'operaio responsabile del furgone consuma dal furgone.
    expect(operationWarehouseOptions(db, giuseppe, "consumo").from?.map((w) => w.id)).toEqual([WH.furgone]);

    // Database di un capocantiere senza il furgone (filtrato da can_access_warehouse): nessun errore.
    const visible: DemoDatabase = { ...db, warehouses: db.warehouses.filter((w) => w.id !== WH.furgone) };
    expect(() => operationWarehouseOptions(visible, luca, "rientro")).not.toThrow();
    expect(operationWarehouseOptions(visible, luca, "rientro").from).toEqual([]);
    expect(locationPath(visible, cement, WH.furgone)).toBeNull();
  });

  it("DDT del fornitore nel riferimento dell'operazione", () => {
    expect(supplierDocumentRef("123/A", "2026-12-05")).toBe("DDT 123/A del 05/12/2026");
    expect(supplierDocumentRef("", "")).toBe("");
  });
});

describe("Scorta minima sui soli magazzini fissi", () => {
  it("il materiale affidato a un furgone non conta per la scorta", () => {
    let db = createDemoDatabase(NOW);
    const index = stockIndexOf(db);
    const fixed = permanentStock(db, index, cement);
    // Scorta minima scelta perché l'affidamento dal solo Centrale basti a scendere sotto.
    const minStock = fixed - stockFromIndex(index, cement, WH.central) + 10;
    db = { ...db, products: db.products.map((x) => (x.id === cement ? { ...x, minStock } : x)) };
    const product = db.products.find((x) => x.id === cement)!;
    // Affida dal Centrale quanto basta per lasciare nei fissi (scorta − 1): il totale resta uguale.
    const qty = fixed - (product.minStock - 1);
    expect(qty).toBeLessThanOrEqual(stockFromIndex(index, cement, WH.central));
    const res = registerStockOperation(db, {
      operationKey: "aaaaaaaa-2222-4333-8444-555555555555",
      values: {
        kind: "affidamento", fromWarehouseId: WH.central, toWarehouseId: WH.furgone, siteId: null, supplierId: null, employeeId: null,
        adjustment: null, note: "", reason: "", documentRef: "", lines: [{ productId: cement, quantity: qty }],
      },
    }, ctx(db, USER.admin));
    expect(res.ok ? "ok" : res.error).toBe("ok");
    if (!res.ok) return;
    db = res.db;
    const after = stockIndexOf(db);
    expect(stockFromIndex(after, cement)).toBe(stockFromIndex(index, cement));
    expect(permanentStock(db, after, cement)).toBe(product.minStock - 1);
    expect(lowStockProducts(db, after).some((x) => x.product.id === cement && x.stock === product.minStock - 1)).toBe(true);
  });
});

describe("Categorie e ubicazioni", () => {
  it("percorso dell'ubicazione e della categoria; categoria con lo stesso nome non duplicata", () => {
    const db = createDemoDatabase(NOW);
    expect(locationPath(db, cement, WH.central)).toBe("Magazzino Centrale › Scaffale A › A1");
    expect(productLocationPaths(db, cement)).toEqual(["Magazzino Centrale › Scaffale A › A1"]);
    const tube = db.products.find((x) => x.sku === "IDR-001")!;
    expect(categoryPath(db, tube)).toBe("COMPONENTI › TUBI");
    const res = createProductCategory(db, { parentId: null, name: "componenti" }, ctx(db, USER.admin));
    expect(res.ok && res.duplicate).toBe(true);
    const fresh = createProductCategory(db, { parentId: null, name: "PASSANTI a SIGILLO" }, ctx(db, USER.admin));
    expect(fresh.ok && fresh.db.productCategories.at(-1)?.name).toBe("PASSANTI a SIGILLO");
    const luca = createProductCategory(db, { parentId: null, name: "X" }, ctx(db, USER.luca));
    expect(luca.ok).toBe(false);
  });

  it("migrazione dei dati locali v3 → v4: categorie vuote, articoli senza categoria, nient'altro cambia", () => {
    const db = createDemoDatabase(NOW);
    const v3 = structuredClone(db) as unknown as Record<string, unknown>;
    v3.schemaVersion = 3;
    delete v3.productCategories;
    v3.products = (v3.products as Record<string, unknown>[]).map((x) => {
      const rest = { ...x };
      delete rest.categoryId;
      delete rest.subcategoryId;
      return rest;
    });
    const { db: migrated, migratedFrom } = migrateStoredDatabase(v3);
    expect(migratedFrom).toBe(3);
    expect(migrated.productCategories).toEqual([]);
    expect(migrated.products.every((x) => x.categoryId === null && x.subcategoryId === null)).toBe(true);
    expect(migrated.movements).toEqual(db.movements);
  });
});
