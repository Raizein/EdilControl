import { describe, expect, it } from "vitest";
import type { DemoDatabase, DemoUser, Warehouse } from "@/types/domain";
import type { ActionContext } from "@/lib/domain/core";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { stockFromIndex, stockIndexOf } from "@/lib/domain/inventory";
import {
  buildImportInput,
  decodeCsvBytes,
  importInitialInventory,
  importOperationKey,
  importPayload,
  parseCsv,
  parseDecimal,
  parseUnit,
  validateArticles,
  validateInventory,
} from "@/features/inventory/import-csv";
import { categoryPath } from "@/features/inventory/categories";
import { locationPath } from "@/features/inventory/locations";
import { USER, WH } from "@/lib/seed/ids";

// Solo dati inventati: codici ZZX-…, nomi di fantasia.
const NOW = new Date("2026-12-10T10:00:00");
let n = 0;
const ctx = (db: DemoDatabase, userId: string = USER.admin): ActionContext => ({
  user: db.users.find((u) => u.id === userId) as DemoUser,
  now: NOW,
  newId: () => `imp-${++n}`,
});

/** Demo con un deposito nuovo, senza movimenti. */
function withEmptyDeposit(): { db: DemoDatabase; wh: Warehouse } {
  const base = createDemoDatabase(NOW);
  const wh: Warehouse = {
    id: "wh-prova", name: "Deposito di prova", code: "DEP-PROVA", address: "", isMain: false, kind: "deposito", active: true,
    closedAt: null, createdAt: NOW.toISOString(), responsibleEmployeeId: null, plate: null, siteId: null, equipmentId: null,
  };
  return { db: { ...base, warehouses: [...base.warehouses, wh] }, wh };
}

const ARTICLES_ERP = [
  "um;Sottocategoria;Nome prodotto;CODICE;categoria",
  "PZ;RACCORDI;Raccordo di prova;ZZX-001;COMPONENTI",
  "MT;;Cavo di prova;ZZX-002;NUOVA CATEGORIA",
  "pz;;Articolo senza categoria;ZZX-003;",
].join("\n");
const INVENTORY = ["Codice;Quantità", "ZZX-001;12", "ZZX-002;1.234,5", "ZZX-003;0"].join("\n");

function preview(db: DemoDatabase, wh: Warehouse, articles = ARTICLES_ERP, inventory = INVENTORY) {
  const a = validateArticles(db, parseCsv(articles), wh);
  const i = validateInventory(db, parseCsv(inventory), wh, a.rows);
  return { a, i };
}

describe("Lettura del file", () => {
  it("Windows-1252 e UTF-8 con BOM", () => {
    const latin = new Uint8Array([0x4d, 0x61, 0x6c, 0x74, 0x61, 0x20, 0xe8]); // «Malta è»
    expect(decodeCsvBytes(latin)).toEqual({ text: "Malta è", encoding: "windows-1252" });
    const utf8 = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("Malta è")]);
    expect(decodeCsvBytes(utf8)).toEqual({ text: "Malta è", encoding: "utf-8" });
  });

  it("virgola decimale, separatore delle migliaia e virgolette", () => {
    expect(parseDecimal("1.234,5")).toBe(1234.5);
    expect(parseDecimal("12,5")).toBe(12.5);
    expect(parseDecimal("7.5")).toBe(7.5);
    expect(parseDecimal("1234")).toBe(1234);
    // «1.234» senza virgola: migliaia o decimali? Non si indovina.
    expect(parseDecimal("1.234")).toBeNaN();
    expect(parseDecimal("")).toBeNull();
    expect(parseDecimal("abc")).toBeNaN();
    expect(parseCsv('a;"b;c"\r\n\r\n"d ""e""";f\n')).toEqual([["a", "b;c"], ['d "e"', "f"]]);
  });

  it("unità dell'anagrafica ERP: PZ → pezzi, MT → metri, sconosciuta = errore di riga", () => {
    expect(parseUnit("PZ")).toBe("pz");
    expect(parseUnit("mt")).toBe("m");
    expect(parseUnit("XYZ")).toBeNull();
    const { db, wh } = withEmptyDeposit();
    const { a } = preview(db, wh, "Codice;Nome prodotto;UM\nZZX-009;Prova;XYZ");
    expect(a.rows[0].status).toBe("errore");
    expect(a.rows[0].errors.join(" ")).toContain("Unità «XYZ» non riconosciuta");
  });
});

describe("Verifica delle righe", () => {
  it("intestazioni ERP in ordine diverso e maiuscole miste", () => {
    const { db, wh } = withEmptyDeposit();
    const { a, i } = preview(db, wh);
    expect(a.fileError).toBeNull();
    expect(a.rows.map((r) => [r.sku, r.unit, r.category, r.subcategory, r.status])).toEqual([
      ["ZZX-001", "pz", "COMPONENTI", "RACCORDI", "nuovo"],
      ["ZZX-002", "m", "NUOVA CATEGORIA", "", "nuovo"],
      ["ZZX-003", "pz", "", "", "nuovo"],
    ]);
    expect(i.rows.map((r) => [r.sku, r.quantity, r.status])).toEqual([["ZZX-001", 12, "ok"], ["ZZX-002", 1234.5, "ok"], ["ZZX-003", 0, "zero"]]);
  });

  it("quantità ambigua «1.234» = errore di riga con il suggerimento", () => {
    const { db, wh } = withEmptyDeposit();
    const { i } = preview(db, wh, ARTICLES_ERP, "Codice;Quantità\nZZX-002;1.234");
    expect(i.rows[0].status).toBe("errore");
    expect(i.rows[0].errors[0]).toContain("scrivi 1234 senza punto");
  });

  it("codice mai modificato: minuscole = errore; articolo esistente non si tocca", () => {
    const { db, wh } = withEmptyDeposit();
    const existing = db.products[0];
    const { a } = preview(db, wh, `Codice;Nome prodotto;UM\nzzx-010;Prova;PZ\n${existing.sku};Altro nome;MT`);
    expect(a.rows[0].status).toBe("errore");
    expect(a.rows[0].errors[0]).toContain("il codice non viene modificato");
    expect(a.rows[1].status).toBe("esistente");
  });

  it("sottocategoria senza categoria = errore", () => {
    const { db, wh } = withEmptyDeposit();
    const { a } = preview(db, wh, "Codice;Nome prodotto;UM;Categoria;Sottocategoria\nZZX-011;Prova;PZ;;TUBI");
    expect(a.rows[0].errors).toContain("Sottocategoria senza categoria.");
  });
});

describe("Import dell'inventario iniziale", () => {
  it("con anche un solo errore non si scrive nulla", () => {
    const { db, wh } = withEmptyDeposit();
    const { a, i } = preview(db, wh, `${ARTICLES_ERP}\nZZX-004;Prova;BOH`);
    expect(() => buildImportInput(wh, a.rows, i.rows)).toThrow(/errori/);
    // Anche chiamando l'azione con una riga non valida, il database resta com'era.
    const good = preview(db, wh);
    const input = buildImportInput(wh, good.a.rows, good.i.rows);
    const bad = { ...input, lines: [...input.lines, { sku: "ZZX-404", quantity: 1 }] };
    const res = importInitialInventory(db, bad, ctx(db));
    expect(res.ok).toBe(false);
    expect(db.products.some((p) => p.sku.startsWith("ZZX-"))).toBe(false);
  });

  it("crea articoli, categorie e ubicazioni mancanti; un secondo import sullo stesso magazzino è rifiutato", () => {
    const { db, wh } = withEmptyDeposit();
    const articles = "Codice;Nome prodotto;UM;Categoria;Sottocategoria;Ubicazione;Sotto-ubicazione\n"
      + "ZZX-001;Raccordo di prova;PZ;componenti;RACCORDI;Scaffale Z;Ripiano 9\n"
      + "ZZX-002;Cavo di prova;MT;NUOVA CATEGORIA;NUOVA SOTTO;;\n"
      + "ZZX-003;Articolo senza categoria;PZ;;;;";
    const { a, i } = preview(db, wh, articles);
    const input = buildImportInput(wh, a.rows, i.rows);
    expect(input.operationKey).toBe(importOperationKey(wh.id));
    expect(input.lines).toHaveLength(2); // la riga a quantità zero è saltata
    const res = importInitialInventory(db, input, ctx(db));
    if (!res.ok) throw new Error(res.error);
    expect(res.value.createdProducts).toBe(3);
    const next = res.db;
    const bySku = (sku: string) => next.products.find((p) => p.sku === sku)!;
    // «componenti» riusa la categoria COMPONENTI esistente.
    expect(categoryPath(next, bySku("ZZX-001"))).toBe("COMPONENTI › RACCORDI");
    expect(next.productCategories.filter((c) => c.name.toLowerCase() === "componenti")).toHaveLength(1);
    expect(categoryPath(next, bySku("ZZX-002"))).toBe("NUOVA CATEGORIA › NUOVA SOTTO");
    expect(bySku("ZZX-003").categoryId).toBeNull();
    expect(locationPath(next, bySku("ZZX-001").id, wh.id)).toBe("Deposito di prova › Scaffale Z › Ripiano 9");
    const index = stockIndexOf(next);
    expect(stockFromIndex(index, bySku("ZZX-002").id, wh.id)).toBe(1234.5);
    const op = next.stockOperations.find((o) => o.id === res.value.operationId)!;
    expect(op.operationKey).toBe(`import:inventario:${wh.id}`);
    expect(next.movements.filter((m) => m.operationId === op.id).every((m) => m.type === "carico_iniziale")).toBe(true);

    // Stessa chiave e stesso contenuto: risposta persa, nessuna nuova scrittura.
    const again = importInitialInventory(next, input, ctx(next));
    expect(again.ok && again.value.duplicate).toBe(true);
    expect(again.ok && again.db.movements.length).toBe(next.movements.length);
    // Contenuto diverso sullo stesso magazzino: rifiutato.
    const other = importInitialInventory(next, { ...input, lines: [{ sku: "ZZX-001", quantity: 5 }] }, ctx(next));
    expect(other.ok).toBe(false);
    // E la verifica del file lo segnala già in anteprima.
    const second = validateInventory(next, parseCsv("Codice;Quantità\nZZX-001;5"), wh);
    expect(second.rows[0].status).toBe("errore");
  });

  it("solo il titolare e solo in un magazzino fisso", () => {
    const { db, wh } = withEmptyDeposit();
    const { a, i } = preview(db, wh);
    const input = buildImportInput(wh, a.rows, i.rows);
    expect(importInitialInventory(db, input, ctx(db, USER.luca)).ok).toBe(false);
    const temp = { ...input, warehouseId: WH.furgone, operationKey: importOperationKey(WH.furgone) };
    expect(importInitialInventory(db, temp, ctx(db)).ok).toBe(false);
  });

  it("payload della RPC con quantità come testo", () => {
    const { db, wh } = withEmptyDeposit();
    const { a, i } = preview(db, wh);
    const payload = importPayload(buildImportInput(wh, a.rows, i.rows));
    expect(payload.operation_key).toBe(`import:inventario:${wh.id}`);
    expect(payload.lines).toEqual([{ sku: "ZZX-001", quantity: "12" }, { sku: "ZZX-002", quantity: "1234.5" }]);
  });
});
