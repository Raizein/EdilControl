/**
 * Pacchetto «Partenza»: controlli prima dell'import dell'inventario iniziale, su file FINTI (tests/fixtures).
 * Nessun dato reale. L'import vero su database vuoto è provato in `npm run db:verify:clean`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import {
  ARTICLE_TEMPLATE_HEADERS,
  ARTICLE_TEMPLATE_ROWS,
  INVENTORY_TEMPLATE_HEADERS,
  INVENTORY_TEMPLATE_ROWS,
  MAX_IMPORT_ROWS,
  buildImportInput,
  decodeCsvBytes,
  errorRows,
  importPayload,
  newLocations,
  parseCsv,
  validateArticles,
  validateInventory,
} from "@/features/inventory/import-csv";
import { toCsv } from "@/lib/utils/csv";
import { isPermanentWarehouse } from "@/lib/domain/inventory";

const NOW = new Date("2026-12-10T08:00:00Z");
const base = createDemoDatabase(NOW);
// Progetto «pulito»: nessun articolo, nessun movimento (come dopo le migrazioni e il file di avvio).
const db = { ...base, products: [], movements: [], suppliers: [], stockLevels: [] };
const warehouse = base.warehouses.find((w) => w.active && isPermanentWarehouse(w) && w.isMain)!;
const fixture = (name: string) => parseCsv(decodeCsvBytes(readFileSync(join(__dirname, "fixtures", name))).text, ";");

describe("File finto corretto", () => {
  const articles = validateArticles(db, fixture("inventario-finto-articoli-ok.csv"), warehouse);
  const inventory = validateInventory(db, fixture("inventario-finto-quantita-ok.csv"), warehouse, articles.rows);

  it("nessun errore: 5 articoli nuovi, una quantità a zero saltata", () => {
    expect(articles.fileError).toBeNull();
    expect(articles.rows.map((r) => r.status)).toEqual(["nuovo", "nuovo", "nuovo", "nuovo", "nuovo"]);
    expect(inventory.rows.map((r) => r.status)).toEqual(["ok", "ok", "ok", "ok", "zero"]);
    expect(inventory.rows[1].quantity).toBe(1250.5);
  });

  it("le ubicazioni nuove si elencano senza doppioni (maiuscole diverse = la stessa)", () => {
    // 0023: ogni livello nuovo compare una volta, con gli articoli che finiscono lì o più in basso.
    expect(newLocations(articles.rows)).toEqual([
      { path: "Piazzale", depth: 1, articles: 1 },
      { path: "Scaffale A", depth: 1, articles: 2 },
      { path: "Scaffale A › Ripiano 1", depth: 2, articles: 1 },
      { path: "scaffale a › Ripiano 2", depth: 2, articles: 1 },
      { path: "Scaffale B", depth: 1, articles: 2 },
      { path: "Scaffale B › Ripiano 1", depth: 2, articles: 1 },
    ]);
  });

  it("il payload ha una riga per quantità positiva e il magazzino scelto", () => {
    const input = buildImportInput(warehouse, articles.rows, inventory.rows);
    const payload = importPayload(input) as { warehouse_id: string; operation_key: string; articles: unknown[]; lines: { sku: string; quantity: string }[] };
    expect(payload.warehouse_id).toBe(warehouse.id);
    expect(payload.operation_key).toBe(`import:inventario:${warehouse.id}`);
    expect(payload.articles).toHaveLength(5);
    expect(payload.lines).toEqual([
      { sku: "ESE-101", quantity: "240" }, { sku: "ESE-102", quantity: "1250.5" },
      { sku: "ESE-103", quantity: "37" }, { sku: "ESE-104", quantity: "48" },
    ]);
  });
});

describe("File finto con errori: messaggi in italiano, riga per riga", () => {
  const articles = validateArticles(db, fixture("inventario-finto-articoli-errori.csv"), warehouse);
  const inventory = validateInventory(db, fixture("inventario-finto-quantita-errori.csv"), warehouse, articles.rows);
  const art = (line: number) => articles.rows.find((r) => r.line === line)!;
  const inv = (line: number) => inventory.rows.find((r) => r.line === line)!;

  it("articoli: ogni errore alla riga giusta", () => {
    expect(art(2).status).toBe("nuovo");
    expect(art(3).errors.join(" ")).toMatch(/Codice ESE-201 ripetuto \(riga 2\)/);
    expect(art(4).errors.join(" ")).toMatch(/Codice «ese-203».*lettere maiuscole/);
    expect(art(5).errors.join(" ")).toMatch(/Manca la descrizione/);
    expect(art(6).errors.join(" ")).toMatch(/Unità «XYZ» non riconosciuta/);
    expect(art(7).errors.join(" ")).toMatch(/Costo: il valore «1\.234» è ambiguo/);
    expect(art(8).errors.join(" ")).toMatch(/Ubicazione: manca il livello 1 prima del livello 2/);
    expect(art(9).errors.join(" ")).toMatch(/Magazzino «ALTRO»/);
    expect(art(10).errors.join(" ")).toMatch(/Ubicazione «Scafale A» è quasi uguale a «Scaffale A» \(riga 2\)/);
    for (const line of [3, 4, 5, 6, 7, 8, 9, 10]) expect(art(line).status).toBe("errore");
    for (const line of [11, 12, 13, 14, 15]) expect(art(line).status).toBe("nuovo");
  });

  it("quantità: duplicati, sconosciuti, negative, ambigue, non numeriche, mancanti, decimali sui pezzi", () => {
    expect(inv(2).status).toBe("ok");
    expect(inv(3).errors.join(" ")).toMatch(/Codice ESE-201 ripetuto \(riga 2\)/);
    expect(inv(4).errors.join(" ")).toMatch(/Codice ESE-299 non è in anagrafica/);
    expect(inv(5).errors.join(" ")).toMatch(/non può essere negativa/);
    expect(inv(6).errors.join(" ")).toMatch(/Quantità: il valore «1\.234» è ambiguo/);
    expect(inv(7).errors.join(" ")).toMatch(/Quantità «abc» non è un numero/);
    expect(inv(8).errors.join(" ")).toMatch(/Manca la quantità/);
    expect(inv(9).status).toBe("errore");
    expect(inv(9).errors.join(" ")).not.toBe("");
  });

  it("con anche un solo errore l'import non parte", () => {
    expect(() => buildImportInput(warehouse, articles.rows, inventory.rows)).toThrow(/errori/);
  });

  it("il file degli errori ha file, riga, codice e messaggio e si legge con lo stesso parser", () => {
    const rows = errorRows([{ file: "articoli.csv", rows: articles.rows }, { file: "inventario.csv", rows: inventory.rows }]);
    expect(rows.length).toBeGreaterThanOrEqual(15);
    expect(rows[0]).toEqual(["articoli.csv", "3", "ESE-201", expect.stringContaining("ripetuto")]);
    const back = parseCsv(toCsv(["file", "riga", "codice", "errore"], rows), ";");
    expect(back).toHaveLength(rows.length + 1);
    expect(back[1]).toEqual(rows[0]);
  });
});

describe("Controlli sul file intero", () => {
  const header = ["codice", "magazzino", "quantità"];
  it(`oltre ${MAX_IMPORT_ROWS} righe: errore in italiano prima dell'invio`, () => {
    const table = [header, ...Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => [`ESE-${i}`, "", "1"])];
    const res = validateInventory(db, table, warehouse, []);
    expect(res.rows).toHaveLength(0);
    expect(res.fileError).toBe(`Il file ha ${MAX_IMPORT_ROWS + 1} righe: al massimo ${MAX_IMPORT_ROWS} per file. Dividilo in più file.`);
    const exact = validateInventory(db, [header, ...Array.from({ length: MAX_IMPORT_ROWS }, (_, i) => [`ESE-${i}`, "", "1"])], warehouse, []);
    expect(exact.fileError).toBeNull();
  });

  it("colonne mancanti e file vuoto", () => {
    expect(validateArticles(db, [["codice", "descrizione"]], warehouse).fileError).toBe("Mancano le colonne: unità (o UM).");
    expect(validateInventory(db, [], warehouse).fileError).toBe("Il file è vuoto.");
  });

  it("un articolo con movimenti già presenti nel magazzino non si importa due volte", () => {
    const product = base.products[0];
    const move = base.movements.find((m) => m.productId === product.id && (m.toWarehouseId === warehouse.id || m.fromWarehouseId === warehouse.id));
    if (!move) return;
    const res = validateInventory(base, [header, [product.sku, "", "5"]], warehouse);
    expect(res.rows[0].errors.join(" ")).toMatch(/l'inventario iniziale non si ripete, usa una rettifica/);
  });

  it("il file salvato da Excel in Windows-1252 si legge con gli accenti", () => {
    const bytes = new Uint8Array([...Buffer.from("codice;magazzino;quantit", "latin1"), 0xe0, ...Buffer.from("\r\nESE-1;;3", "latin1")]);
    const { text, encoding } = decodeCsvBytes(bytes);
    expect(encoding).toBe("windows-1252");
    expect(parseCsv(text)[0][2]).toBe("quantità");
  });
});

describe("Modelli scaricabili", () => {
  it("i modelli si rileggono senza errori con le stesse regole", () => {
    const articles = validateArticles(db, parseCsv(toCsv(ARTICLE_TEMPLATE_HEADERS, ARTICLE_TEMPLATE_ROWS), ";"), warehouse);
    expect(articles.rows.every((r) => r.status === "nuovo")).toBe(true);
    const inventory = validateInventory(db, parseCsv(toCsv(INVENTORY_TEMPLATE_HEADERS, INVENTORY_TEMPLATE_ROWS), ";"), warehouse, articles.rows);
    expect(inventory.rows.every((r) => r.status === "ok")).toBe(true);
  });
});
