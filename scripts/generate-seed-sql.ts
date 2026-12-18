/**
 * Genera `supabase/seed.sql` dagli stessi dati dimostrativi usati dalla demo
 * (src/lib/seed/demo-seed.ts), così database reale e demo restano coerenti.
 *
 * Uso:  npm run db:seed-sql
 *
 * Note:
 * - i profili dimostrativi vengono creati SENZA account (user_id NULL): non
 *   possono accedere. Per entrare, creare gli utenti in Supabase Auth e
 *   collegarli con `update profiles set user_id = '<uuid auth>' where email = ...`;
 * - le date sono relative al momento della generazione;
 * - i file (foto, documenti) non sono inclusi: solo i metadati;
 * - la conversione dominio → righe è in src/repositories/supabase/mappers.ts (la stessa usata dall'app).
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createDemoDatabase } from "../src/lib/seed/demo-seed";
import type { DemoDatabase } from "../src/types/domain";
import { toRows } from "../src/repositories/supabase/mappers";

type Row = Record<string, unknown>;

class Json {
  constructor(public value: unknown) {}
}

function lit(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (v instanceof Json) return `${quote(JSON.stringify(v.value))}::jsonb`;
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error(`Numero non valido: ${v}`);
    return String(v);
  }
  if (Array.isArray(v)) return v.length ? `array[${v.map(lit).join(", ")}]::text[]` : "'{}'::text[]";
  if (typeof v === "string") return quote(v);
  throw new Error(`Tipo non supportato: ${typeof v}`);
}

function quote(s: string): string {
  return `'${s.replace(/'/g, "''")}'`;
}

function insert(table: string, rows: Row[]): string {
  if (rows.length === 0) return `-- ${table}: nessuna riga\n`;
  const cols = Object.keys(rows[0]);
  const values = rows.map((r) => `  (${cols.map((c) => lit(r[c])).join(", ")})`).join(",\n");
  return `insert into public.${table} (${cols.join(", ")}) values\n${values};\n`;
}

function build(db: DemoDatabase): string {
  const rows = toRows(db);
  const out: string[] = [];
  const add = (s: string) => out.push(s);

  add(`-- =============================================================================
-- EDILCONTROL — dati dimostrativi (generato da scripts/generate-seed-sql.ts)
-- Generato il ${new Date().toISOString()} · schema demo v${db.schemaVersion}
-- DATI FITTIZI: impresa, persone, partite IVA e importi sono inventati.
-- =============================================================================
begin;
-- Disattiva l'audit automatico durante il caricamento del seed
select set_config('edilcontrol.seeding', 'on', true);
`);

  add(insert("organizations", rows.organizations));
  add(insert("employees", rows.employees));
  add(insert("profiles", rows.profiles));
  add(insert("sites", rows.sites));
  for (const e of rows.employeeSites) {
    add(`update public.employees set site_id = ${lit(e.site_id)} where id = ${lit(e.id)};\n`);
  }
  add(insert("site_assignments", rows.site_assignments));
  // Mezzi prima dei magazzini: un furgone è collegato al suo veicolo.
  add(insert("equipment", rows.equipment));
  // Magazzini v3: permanenti e temporanei (furgone FUR-01 con targa, responsabile e mezzo).
  add(insert("warehouses", rows.warehouses));
  add(insert("warehouse_locations", rows.warehouse_locations));
  add(insert("suppliers", rows.suppliers));
  add(insert("product_categories", rows.product_categories));
  add(insert("products", rows.products));
  add(insert("product_locations", rows.product_locations));
  add(insert("stock_counts", rows.stock_counts));
  add(insert("stock_operations", rows.stock_operations));
  add(insert("activities", rows.activities));
  // 0028: ogni movimento si registra tenendo il lock «mov:<org>» (fino al commit del seed).
  for (const o of rows.organizations) {
    add(`select pg_advisory_xact_lock(hashtext('mov:' || ${lit(o.id)}));\n`);
  }
  add(insert("stock_movements", rows.stock_movements));
  add(insert("daily_reports", rows.daily_reports));
  add(insert("daily_report_incidents", rows.daily_report_incidents));
  add(insert("daily_report_workers", rows.daily_report_workers));
  add(insert("daily_report_works", rows.daily_report_works));
  add(insert("daily_report_materials", rows.daily_report_materials));
  add(insert("site_issues", rows.site_issues));
  add(insert("photos", rows.photos));
  add(insert("purchase_orders", rows.purchase_orders));
  add(insert("purchase_order_items", rows.purchase_order_items));
  add(insert("purchase_order_deliveries", rows.purchase_order_deliveries));
  add(insert("purchase_order_delivery_lines", rows.purchase_order_delivery_lines));
  add(insert("material_requests", rows.material_requests));
  for (const o of rows.orderRequests) {
    add(`update public.purchase_orders set request_id = ${lit(o.request_id)} where id = ${lit(o.id)};\n`);
  }
  add(insert("material_request_items", rows.material_request_items));
  add(insert("material_request_deliveries", rows.material_request_deliveries));
  add(insert("material_request_delivery_lines", rows.material_request_delivery_lines));
  add(insert("procurement_events", rows.procurement_events));
  add(insert("equipment_assignments", rows.equipment_assignments));
  add(insert("documents", rows.documents));
  add(insert("expenses", rows.expenses));
  add(insert("notifications", rows.notifications));
  add(insert("notification_reads", rows.notification_reads));
  add(insert("audit_logs", rows.audit_logs));
  add(insert("document_counters", rows.document_counters));

  add("select set_config('edilcontrol.seeding', 'off', true);\ncommit;\n");
  return out.join("\n");
}

const target = resolve(process.cwd(), process.argv[2] ?? "supabase/seed.sql");
mkdirSync(dirname(target), { recursive: true });
const sql = build(createDemoDatabase(new Date()));
writeFileSync(target, sql, "utf8");
console.log(`Seed SQL scritto in ${target} (${(sql.length / 1024).toFixed(1)} KB)`);
