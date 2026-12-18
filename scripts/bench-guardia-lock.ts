/**
 * Costo della guardia 0028 (lock «mov:<org>» verificato per ogni movimento).
 *
 * Import iniziale di 300 articoli nuovi (300 movimenti in una sola chiamata a import_initial_inventory_v2),
 * su database PGlite nuovi: con tutte le migrazioni e senza la 0028. Mediana di N esecuzioni (EDIL_BENCH_RUNS, default 5).
 * Solo dati inventati. Uso:  npx tsx scripts/bench-guardia-lock.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { SUPABASE_DEFAULT_GRANTS, createSupabaseLikeDb, migrationFiles, readMigration } from "./lib/pglite-supabase";

const ADMIN_AUTH = "a0000000-0000-4000-8000-000000000001";
const ADMIN_PROFILE = "de000000-0001-4000-8000-000000000001";
const WH_DEPOSITO = "de000000-0005-4000-8000-000000000002";
const N = 300;
const RUNS = Number(process.env.EDIL_BENCH_RUNS ?? 5);

function payload() {
  const skus = Array.from({ length: N }, (_, i) => `BENCH-${String(i + 1).padStart(3, "0")}`);
  return {
    warehouse_id: WH_DEPOSITO,
    operation_key: `import:inventario:${WH_DEPOSITO}`,
    articles: skus.map((sku, i) => ({ sku, name: `Articolo di prova ${i + 1}`, unit: "pz", min_stock: 0, unit_cost: 1, supplier_id: null,
      category: "Prova prestazioni", subcategory: "", location_path: [] })),
    lines: skus.map((sku) => ({ sku, quantity: "10" })),
  };
}

async function once(withGuard: boolean): Promise<number> {
  const db = await createSupabaseLikeDb();
  await db.exec(SUPABASE_DEFAULT_GRANTS);
  for (const f of migrationFiles()) {
    if (!withGuard && f.startsWith("20261219000028")) continue;
    await db.exec(readMigration(f));
  }
  await db.exec(readFileSync(join(process.cwd(), "supabase", "seed.sql"), "utf8"));
  await db.query("insert into auth.users (id) values ($1)", [ADMIN_AUTH]);
  await db.query("update profiles set user_id = $1 where id = $2", [ADMIN_AUTH, ADMIN_PROFILE]);
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [ADMIN_AUTH]);
  await db.exec("set role authenticated");
  const body = JSON.stringify(payload());
  const t0 = performance.now();
  await db.query("select public.import_initial_inventory_v2($1::jsonb)", [body]);
  const ms = performance.now() - t0;
  await db.exec("reset role");
  const n = Number((await db.query<{ n: number }>("select count(*)::int n from stock_movements where to_warehouse_id = $1 and reason like '%'", [WH_DEPOSITO])).rows[0].n);
  const g = (await db.query<{ n: number }>("select count(*)::int n from pg_trigger where tgname = 'stock_movements_00_lock'")).rows[0].n;
  if (g !== (withGuard ? 1 : 0) || n < N) throw new Error(`preparazione inattesa: guardia=${g}, movimenti=${n}`);
  await db.close();
  return ms;
}

const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

async function main() {
  const res: Record<string, number[]> = { senza: [], con: [] };
  for (let i = 0; i < RUNS; i++) {
    // Alternati, per non favorire una variante con la cache calda.
    res.senza.push(await once(false));
    res.con.push(await once(true));
  }
  const a = median(res.senza);
  const b = median(res.con);
  console.log(`Import iniziale di ${N} righe (PGlite, ${RUNS} esecuzioni per variante)`);
  console.log(`  senza guardia 0028: mediana ${a.toFixed(0)} ms  [${res.senza.map((x) => x.toFixed(0)).join(", ")}]`);
  console.log(`  con guardia 0028:   mediana ${b.toFixed(0)} ms  [${res.con.map((x) => x.toFixed(0)).join(", ")}]`);
  console.log(`  differenza: ${(b - a).toFixed(0)} ms (${(((b - a) / a) * 100).toFixed(1)}%), ${((b - a) / N).toFixed(3)} ms per movimento`);
}

main().catch((e) => {
  console.error("Misura interrotta:", (e as Error).message);
  process.exit(1);
});
