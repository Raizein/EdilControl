/**
 * Scrive docs/modelli/*.csv dalle stesse costanti che l'app usa per «Scarica modello» (BOM UTF-8, `;`, CRLF).
 * Un test (tests/documentazione-avvio.test.ts) controlla che i file coincidano: se cambi le costanti, rilancia
 *   npx tsx scripts/genera-modelli-csv.ts
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ARTICLE_TEMPLATE_HEADERS, ARTICLE_TEMPLATE_ROWS, INVENTORY_TEMPLATE_HEADERS, INVENTORY_TEMPLATE_ROWS } from "../src/features/inventory/import-csv";
import { toCsv } from "../src/lib/utils/csv";

const dir = join(__dirname, "..", "docs", "modelli");
writeFileSync(join(dir, "modello-articoli.csv"), "﻿" + toCsv(ARTICLE_TEMPLATE_HEADERS, ARTICLE_TEMPLATE_ROWS));
writeFileSync(join(dir, "modello-inventario.csv"), "﻿" + toCsv(INVENTORY_TEMPLATE_HEADERS, INVENTORY_TEMPLATE_ROWS));
console.log("Modelli scritti in docs/modelli/");
