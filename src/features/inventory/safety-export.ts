import { brand } from "@/config/brand";
import type { DemoDatabase, ID, StockMovement } from "@/types/domain";
import { MOVEMENT_TYPE, STOCK_OPERATION_KIND, UNIT } from "@/config/labels";
import { buildStockIndex, stockIndexOf } from "@/lib/domain/inventory";
import { toCsv, type CsvValue } from "@/lib/utils/csv";
import { readZipStore, zipStore } from "@/lib/utils/zip";

/**
 * Esportazione di sicurezza (solo titolare): giacenze, registro dei movimenti e anagrafiche in CSV dentro un solo ZIP,
 * con un file di controllo (righe, somme, SHA-256) e la verifica di completezza PRIMA di offrire il download.
 *
 * Funzioni pure, tranne l'SHA-256 (Web Crypto, disponibile nel browser e in Node). Il file è per il titolare: contiene
 * costi e nomi, non è cifrato.
 */

export const SAFETY_EXPORT_VERSION = "1";

/** Conteggi letti dal server con una richiesta separata (solo modalità Supabase). */
export interface ServerCounts {
  movements: number;
  operations: number;
}

export interface SafetyFile {
  name: string;
  text: string;
}

export interface SafetyExport {
  /** Nome dello ZIP e contenuto. */
  filename: string;
  zip: Uint8Array;
  files: SafetyFile[];
  /** Righe del controllo (file, righe, somma, SHA-256). */
  control: { file: string; rows: number; sum: number | null; sha256: string }[];
  /** Motivi per cui l'esportazione NON è completa: con almeno uno non si offre il download. */
  problems: string[];
}

const ISO_DAY = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const EPS = 1e-6;

/** SHA-256 dei byte ESATTI del file nello ZIP (BOM compreso), come lo calcolerebbe `sha256sum` sul file estratto. */
const BOM = "﻿";
const fileBytes = (text: string) => new TextEncoder().encode(BOM + text);
async function sha256(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", fileBytes(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Confronto delle giacenze del database (server o demo) con quelle ricalcolate da TUTTI i movimenti letti. */
export function stockMismatches(db: Pick<DemoDatabase, "movements" | "stockLevels">): string[] {
  const shown = stockIndexOf(db);
  const rebuilt = buildStockIndex(db.movements);
  const keys = new Set<string>();
  for (const [p, byWh] of shown) for (const w of byWh.keys()) keys.add(`${p}|${w}`);
  for (const [p, byWh] of rebuilt) for (const w of byWh.keys()) keys.add(`${p}|${w}`);
  const out: string[] = [];
  for (const k of [...keys].sort()) {
    const [p, w] = k.split("|");
    const a = shown.get(p)?.get(w) ?? 0;
    const b = rebuilt.get(p)?.get(w) ?? 0;
    if (Math.abs(a - b) > EPS) out.push(`articolo ${p.slice(0, 8)} in magazzino ${w.slice(0, 8)}: giacenza del database ${a}, dai movimenti letti ${b}`);
  }
  return out;
}

export async function buildSafetyExport(db: DemoDatabase, opts: { now: Date; server?: ServerCounts | null }): Promise<SafetyExport> {
  const problems: string[] = [];
  if (opts.server) {
    if (opts.server.movements !== db.movements.length) {
      problems.push(`Movimenti: il server ne ha ${opts.server.movements}, ne sono stati letti ${db.movements.length}.`);
    }
    if (opts.server.operations !== db.stockOperations.length) {
      problems.push(`Operazioni di magazzino: il server ne ha ${opts.server.operations}, ne sono state lette ${db.stockOperations.length}.`);
    }
  }
  const mism = stockMismatches(db);
  if (mism.length) problems.push(`Le giacenze non coincidono con i movimenti letti (${mism.length} casi), per esempio ${mism[0]}.`);

  const product = new Map(db.products.map((p) => [p.id, p]));
  const wh = new Map(db.warehouses.map((w) => [w.id, w]));
  const site = new Map(db.sites.map((s) => [s.id, s]));
  const supplier = new Map(db.suppliers.map((s) => [s.id, s]));
  const employee = new Map(db.employees.map((e) => [e.id, e]));
  const user = new Map(db.users.map((u) => [u.id, u]));
  const op = new Map(db.stockOperations.map((o) => [o.id, o]));
  const category = new Map(db.productCategories.map((c) => [c.id, c.name]));
  const locationPath = (id: ID | null): string => {
    const names: string[] = [];
    for (let cur = db.locations.find((l) => l.id === id); cur; cur = cur.parentId ? db.locations.find((l) => l.id === cur!.parentId) : undefined) names.unshift(cur.name);
    return names.join(" > ");
  };
  const whCode = (id: ID | null) => (id ? wh.get(id)?.code ?? id : "");

  // --- giacenze ---------------------------------------------------------------
  const index = stockIndexOf(db);
  const stockRows: CsvValue[][] = [];
  let stockSum = 0;
  for (const p of [...db.products].sort((a, b) => a.sku.localeCompare(b.sku))) {
    for (const w of [...db.warehouses].sort((a, b) => a.code.localeCompare(b.code))) {
      const q = index.get(p.id)?.get(w.id) ?? 0;
      if (q === 0) continue;
      stockSum += q;
      stockRows.push([p.sku, p.name, UNIT[p.unit].short, w.code, w.name, q, p.unitCost]);
    }
  }
  const giacenze = toCsv(["Codice", "Articolo", "Unità", "Codice magazzino", "Magazzino", "Giacenza", "Costo unitario"], stockRows);

  // --- movimenti (tutto il registro) ------------------------------------------
  const byOrder = (a: StockMovement, b: StockMovement) => a.occurredAt.localeCompare(b.occurredAt) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
  let moveSum = 0;
  const moveRows = [...db.movements].sort(byOrder).map((m): CsvValue[] => {
    const p = product.get(m.productId);
    moveSum += m.quantity;
    return [
      m.id, m.occurredAt, m.createdAt, m.operationId ? op.get(m.operationId)?.number ?? "" : "", MOVEMENT_TYPE[m.type]?.label ?? m.type,
      p?.sku ?? m.productId, p?.name ?? "", m.quantity, p ? UNIT[p.unit].short : "", whCode(m.fromWarehouseId), whCode(m.toWarehouseId),
      m.siteId ? site.get(m.siteId)?.code ?? "" : "", m.supplierId ? supplier.get(m.supplierId)?.name ?? "" : "",
      m.employeeId ? [employee.get(m.employeeId)?.firstName, employee.get(m.employeeId)?.lastName].filter(Boolean).join(" ") : "",
      m.reason, m.documentRef, user.get(m.userId)?.fullName ?? "", m.sourceType, m.operationKey, m.unitCost,
    ];
  });
  const movimenti = toCsv(
    ["Id", "Data operazione", "Registrato il", "Operazione", "Tipo", "Codice", "Articolo", "Quantità", "Unità", "Da magazzino", "A magazzino", "Cantiere", "Fornitore", "Dipendente", "Causale", "Documento", "Registrato da", "Origine", "Chiave", "Costo unitario"],
    moveRows,
  );

  // --- operazioni -------------------------------------------------------------
  const operazioni = toCsv(
    ["Id", "Numero", "Tipo", "Da magazzino", "A magazzino", "Cantiere", "Fornitore", "Dipendente", "Nota", "Motivo", "Documento", "Registrata da", "Chiave", "Data operazione"],
    [...db.stockOperations].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.number.localeCompare(b.number)).map((o) => [
      o.id, o.number, STOCK_OPERATION_KIND[o.kind]?.label ?? o.kind, whCode(o.fromWarehouseId), whCode(o.toWarehouseId),
      o.siteId ? site.get(o.siteId)?.code ?? "" : "", o.supplierId ? supplier.get(o.supplierId)?.name ?? "" : "",
      o.employeeId ? [employee.get(o.employeeId)?.firstName, employee.get(o.employeeId)?.lastName].filter(Boolean).join(" ") : "",
      o.note, o.reason, o.documentRef, user.get(o.userId)?.fullName ?? "", o.operationKey, o.occurredAt,
    ]),
  );

  // --- articoli, magazzini e ubicazioni -----------------------------------------
  const articoli = toCsv(
    ["Codice", "Articolo", "Categoria", "Sottocategoria", "Unità", "Scorta minima", "Costo unitario", "Fornitore", "Attivo", "Ubicazioni"],
    [...db.products].sort((a, b) => a.sku.localeCompare(b.sku)).map((p) => [
      p.sku, p.name, p.categoryId ? category.get(p.categoryId) ?? "" : "", p.subcategoryId ? category.get(p.subcategoryId) ?? "" : "",
      UNIT[p.unit].short, p.minStock, p.unitCost, p.supplierId ? supplier.get(p.supplierId)?.name ?? "" : "", p.active,
      db.productLocations.filter((l) => l.productId === p.id).map((l) => `${whCode(l.warehouseId)}: ${locationPath(l.locationId)}`).join(" | "),
    ]),
  );
  const magazzini = toCsv(
    ["Riga", "Codice magazzino", "Magazzino", "Tipo", "Attivo", "Ubicazione"],
    [
      ...[...db.warehouses].sort((a, b) => a.code.localeCompare(b.code)).map((w): CsvValue[] => ["magazzino", w.code, w.name, w.kind, w.active, ""]),
      ...[...db.locations].map((l): [string, CsvValue[]] => [`${whCode(l.warehouseId)}|${locationPath(l.id)}`, ["ubicazione", whCode(l.warehouseId), wh.get(l.warehouseId)?.name ?? "", "", l.active, locationPath(l.id)]]).sort((a, b) => a[0].localeCompare(b[0])).map((x) => x[1]),
    ],
  );

  const data: { file: string; text: string; rows: number; sum: number | null }[] = [
    { file: "giacenze.csv", text: giacenze, rows: stockRows.length, sum: stockSum },
    { file: "movimenti.csv", text: movimenti, rows: moveRows.length, sum: Math.round(moveSum * 1e6) / 1e6 },
    { file: "operazioni.csv", text: operazioni, rows: db.stockOperations.length, sum: null },
    { file: "articoli.csv", text: articoli, rows: db.products.length, sum: null },
    { file: "magazzini-e-ubicazioni.csv", text: magazzini, rows: db.warehouses.length + db.locations.length, sum: null },
  ];
  const readme = [
    `${brand.name} — esportazione di sicurezza`,
    `Generata il ${opts.now.toISOString()} (versione ${SAFETY_EXPORT_VERSION}).`,
    "",
    "File: CSV con separatore «;», virgola decimale, UTF-8 con intestazioni. Apribili con Excel.",
    "controllo.csv: righe, somma delle quantità e SHA-256 di ogni file. Per ricontrollare un file: sha256sum <file> (Linux/Mac) oppure",
    "Get-FileHash <file> (Windows PowerShell); il valore deve coincidere con quello di controllo.csv.",
    "movimenti.csv è il registro completo: non si modifica mai; le correzioni si fanno con una rettifica nell'app.",
    "Questo file contiene costi e nomi di persone: conservalo in un posto riservato. Non è cifrato.",
    "Non contiene foto né documenti caricati.",
    "",
    opts.server ? `Verifica col server: ${opts.server.movements} movimenti e ${opts.server.operations} operazioni, tutti letti.` : "Verifica col server: non applicabile (dati dimostrativi nel browser).",
  ].join("\r\n");

  const control: SafetyExport["control"] = [];
  for (const d of [...data, { file: "LEGGIMI.txt", text: readme, rows: 0, sum: null }]) {
    control.push({ file: d.file, rows: d.rows, sum: d.sum, sha256: await sha256(d.text) });
  }
  const controlCsv = toCsv(
    ["File", "Righe", "Somma quantità", "SHA-256"],
    control.map((c) => [c.file, c.rows, c.sum, c.sha256]),
  );
  const files: SafetyFile[] = [...data.map((d) => ({ name: d.file, text: d.text })), { name: "LEGGIMI.txt", text: readme }, { name: "controllo.csv", text: controlCsv }];

  // Il file si riapre prima del download: se non si rilegge identico, non è completo.
  const zip = zipStore(files.map((f) => ({ name: f.name, data: fileBytes(f.text) })), opts.now);
  try {
    const back = readZipStore(zip);
    if (back.length !== files.length) problems.push("Lo ZIP generato non contiene tutti i file.");
  } catch (e) {
    problems.push((e as Error).message);
  }
  return { filename: `${brand.filePrefix}-sicurezza-${ISO_DAY(opts.now)}.zip`, zip, files, control, problems };
}
