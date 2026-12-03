/**
 * Verifica automatica dello schema Supabase SENZA un progetto Supabase:
 * esegue migrazioni + seed in PGlite (PostgreSQL compilato in WebAssembly) con
 * schemi `auth` e `storage` simulati, poi controlla RLS e funzioni RPC
 * impersonando utenti diversi.
 *
 * Uso:  npm run db:verify
 *
 * Limiti: PGlite non è Supabase. Lo stub di `auth.uid()` legge
 * `request.jwt.claim.sub`; Storage, PostgREST e Auth reali non sono coinvolti.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  SUPABASE_DEFAULT_GRANTS,
  createSupabaseLikeDb,
  migrationFiles,
  readMigration,
} from "./lib/pglite-supabase";

const root = process.cwd();

const ORG = "de000000-0012-4000-8000-000000000001";
const SITE_VILLA = "de000000-0003-4000-8000-000000000001";
const SITE_CONDOMINIO = "de000000-0003-4000-8000-000000000002";
const WH_CENTRAL = "de000000-0005-4000-8000-000000000001";
const USERS = {
  admin: { auth: "a0000000-0000-4000-8000-000000000001", profile: "de000000-0001-4000-8000-000000000001" },
  luca: { auth: "a0000000-0000-4000-8000-000000000002", profile: "de000000-0001-4000-8000-000000000002" },
  andrea: { auth: "a0000000-0000-4000-8000-000000000003", profile: "de000000-0001-4000-8000-000000000003" },
  giuseppe: { auth: "a0000000-0000-4000-8000-000000000004", profile: "de000000-0001-4000-8000-000000000004" },
};

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function main() {
  const db = await createSupabaseLikeDb();

  for (const f of migrationFiles()) {
    try {
      await db.exec(readMigration(f));
      check(`migrazione ${f}`, true);
    } catch (e) {
      check(`migrazione ${f}`, false, (e as Error).message);
      throw e;
    }
  }
  await db.exec(SUPABASE_DEFAULT_GRANTS);
  try {
    await db.exec(readFileSync(join(root, "supabase", "seed.sql"), "utf8"));
    check("seed.sql caricato", true);
  } catch (e) {
    check("seed.sql caricato", false, (e as Error).message);
    throw e;
  }

  const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
  const as = async (who: keyof typeof USERS | null) => {
    await db.exec("reset role");
    if (who) {
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [USERS[who].auth]);
      await db.exec("set role authenticated");
    } else {
      await db.query("select set_config('request.jwt.claim.sub', '', false)");
    }
  };
  const fails = async (sql: string, params: unknown[] = []) => {
    try {
      await db.query(sql, params);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  };
  const stockCem = async () =>
    Number((await one<{ q: string }>(
      `select coalesce(sum(case when to_warehouse_id = $1 then quantity else 0 end),0) - coalesce(sum(case when from_warehouse_id = $1 then quantity else 0 end),0) as q
       from stock_movements m join products p on p.id = m.product_id where p.sku = 'CEM-001'`, [WH_CENTRAL]))!.q);

  // --- Coerenza dati -----------------------------------------------------------
  console.log("\nCoerenza del seed");
  const neg = await one<{ n: number }>(`
    select count(*)::int as n from (
      select product_id, w, sum(q) s from (
        select product_id, to_warehouse_id w, quantity q from stock_movements where to_warehouse_id is not null
        union all select product_id, from_warehouse_id, -quantity from stock_movements where from_warehouse_id is not null) x
      group by product_id, w having sum(q) < 0) y`);
  check("nessuna giacenza negativa", neg!.n === 0, `${neg!.n} negative`);
  const cemTotal = await one<{ q: string }>(`
    select sum(case when to_warehouse_id is not null then quantity else 0 end) - sum(case when from_warehouse_id is not null then quantity else 0 end) as q
    from stock_movements m join products p on p.id = m.product_id where p.sku = 'CEM-001'`);
  check("cemento CEM-001 totale = 165 sacchi", Number(cemTotal!.q) === 165, String(cemTotal!.q));

  // Collega gli account Auth simulati ai profili dimostrativi
  for (const u of Object.values(USERS)) {
    await db.query("insert into auth.users (id) values ($1)", [u.auth]);
    await db.query("update profiles set user_id = $1 where id = $2", [u.auth, u.profile]);
  }

  // --- Capocantiere ---------------------------------------------------------------
  console.log("\nCapocantiere (Luca Moretti)");
  await as("luca");
  const lucaSites = await one<{ n: number }>("select count(*)::int as n from sites");
  check("vede solo i 3 cantieri assegnati", lucaSites!.n === 3, String(lucaSites!.n));
  const lucaSup = await one<{ n: number }>("select count(*)::int as n from suppliers");
  check("non vede i fornitori", lucaSup!.n === 0, String(lucaSup!.n));
  const lucaExp = await one<{ n: number }>("select count(*)::int as n from expenses");
  check("non vede le spese", lucaExp!.n === 0, String(lucaExp!.n));
  check(
    "non può inserire movimenti direttamente",
    (await fails(`insert into stock_movements (organization_id, product_id, quantity, type, from_warehouse_id, site_id, source_type, operation_key)
                  select $1, id, 1, 'scarico_cantiere', $2, $3, 'manuale', 'hack-1' from products where sku = 'CEM-001'`, [ORG, WH_CENTRAL, SITE_VILLA])) !== null,
  );
  check(
    "non può creare rapportini su un cantiere non suo",
    (await fails(`insert into daily_reports (organization_id, site_id, date, author_id, weather) values ($1, $2, current_date, $3, 'sereno')`,
      [ORG, SITE_CONDOMINIO, USERS.luca.profile])) !== null,
  );

  const before = await (async () => { await as(null); await db.exec("reset role"); return stockCem(); })();
  await as("luca");
  const rep = await one<{ id: string; number: string }>(
    `insert into daily_reports (organization_id, site_id, date, author_id, weather) values ($1, $2, current_date, $3, 'sereno') returning id, number`,
    [ORG, SITE_VILLA, USERS.luca.profile]);
  check("crea bozza con numerazione automatica", /^RAP-\d{4}-\d{3}$/.test(rep!.number), rep!.number);
  await db.query(`insert into daily_report_workers (report_id, employee_id, organization_id, hours) values ($1, 'de000000-0002-4000-8000-000000000003', $2, 8)`, [rep!.id, ORG]);
  await db.query(`insert into daily_report_works (report_id, organization_id, description) values ($1, $2, 'Getto massetto bagno')`, [rep!.id, ORG]);
  await db.query(`insert into daily_report_materials (report_id, organization_id, product_id, quantity, source, warehouse_id)
                  select $1, $2, id, 5, 'magazzino', $3 from products where sku = 'CEM-001'`, [rep!.id, ORG, WH_CENTRAL]);
  const created = await one<{ n: number }>("select public.submit_daily_report($1) as n", [rep!.id]);
  check("invio rapportino: 1 scarico creato", created!.n === 1, String(created!.n));
  check("secondo invio rifiutato", (await fails("select public.submit_daily_report($1)", [rep!.id])) !== null);
  await db.exec("reset role");
  const after = await stockCem();
  check("consumo 5 sacchi → giacenza -5 esatti", before - after === 5, `${before} → ${after}`);
  await as("luca");
  const over = await fails(`select public.register_stock_movement(jsonb_build_object('product_id', id, 'quantity', 100000, 'type', 'scarico_cantiere',
                                   'from_warehouse_id', $1::text, 'site_id', $2::text, 'operation_key', 'over-1')) from products where sku = 'CEM-001'`, [WH_CENTRAL, SITE_VILLA]);
  check("scarico oltre giacenza bloccato", over !== null && /Giacenza insufficiente/.test(over), over ?? "nessun errore");
  check(
    "materiale già scaricato non modificabile",
    (await one<{ n: number }>(`with u as (update daily_report_materials set quantity = 1 where report_id = $1 returning 1) select count(*)::int as n from u`, [rep!.id]))!.n === 0,
  );

  // --- Operaio -------------------------------------------------------------------
  console.log("\nOperaio (Giuseppe Esposito)");
  await as("giuseppe");
  const gSites = await one<{ n: number }>("select count(*)::int as n from sites");
  check("vede solo il proprio cantiere", gSites!.n === 1, String(gSites!.n));
  const gReports = await one<{ n: number }>("select count(*)::int as n from daily_reports");
  check("non vede i rapportini", gReports!.n === 0, String(gReports!.n));
  const gOk = await fails(`select public.register_stock_movement(jsonb_build_object('product_id', id, 'quantity', 1, 'type', 'scarico_cantiere',
                                  'from_warehouse_id', $1::text, 'site_id', $2::text, 'operation_key', 'op-g-1')) from products where sku = 'CEM-001'`, [WH_CENTRAL, SITE_VILLA]);
  check("registra un consumo sul proprio cantiere", gOk === null, gOk ?? "");
  const gKo = await fails(`select public.register_stock_movement(jsonb_build_object('product_id', id, 'quantity', 1, 'type', 'scarico_cantiere',
                                  'from_warehouse_id', $1::text, 'site_id', $2::text, 'operation_key', 'op-g-2')) from products where sku = 'CEM-001'`, [WH_CENTRAL, SITE_CONDOMINIO]);
  check("non può scaricare su altri cantieri", gKo !== null);
  const gCarico = await fails(`select public.register_stock_movement(jsonb_build_object('product_id', id, 'quantity', 10, 'type', 'carico_iniziale',
                                  'to_warehouse_id', $1::text, 'operation_key', 'op-g-3')) from products where sku = 'CEM-001'`, [WH_CENTRAL]);
  check("non può caricare il magazzino", gCarico !== null);

  // --- Titolare: richieste, ordini, idempotenza ------------------------------------
  console.log("\nTitolare (Marco Ferretti)");
  await as("admin");
  const req = await one<{ id: string; number: string }>(
    `insert into material_requests (organization_id, site_id, requester_id, needed_by) values ($1, $2, $3, current_date + 3) returning id, number`,
    [ORG, SITE_VILLA, USERS.admin.profile]);
  const item = await one<{ id: string }>(
    `insert into material_request_items (request_id, organization_id, product_id, quantity_requested) select $1, $2, id, 10 from products where sku = 'CEM-001' returning id`,
    [req!.id, ORG]);
  await db.exec("reset role");
  const movBefore = (await one<{ n: number }>("select count(*)::int as n from stock_movements"))!.n;
  await as("admin");
  await db.query("update material_requests set status = 'approvata' where id = $1", [req!.id]);
  await db.query("update material_request_items set quantity_approved = 10 where id = $1", [item!.id]);
  await db.exec("reset role");
  const movAfterApprove = (await one<{ n: number }>("select count(*)::int as n from stock_movements"))!.n;
  check("approvazione richiesta: nessun movimento", movAfterApprove === movBefore, `${movBefore} → ${movAfterApprove}`);
  await as("admin");
  const lines = JSON.stringify([{ item_id: item!.id, quantity: 4 }]);
  const d1 = await one<{ n: number }>("select public.deliver_material_request($1, $2, $3::jsonb, 'prima consegna', 'op-del-1') as n", [req!.id, WH_CENTRAL, lines]);
  const d2 = await one<{ n: number }>("select public.deliver_material_request($1, $2, $3::jsonb, 'prima consegna', 'op-del-1') as n", [req!.id, WH_CENTRAL, lines]);
  await db.exec("reset role");
  const movAfterDeliver = (await one<{ n: number }>("select count(*)::int as n from stock_movements"))!.n;
  check("consegna: esattamente 1 movimento, ripetizione ignorata", d1!.n === 1 && d2!.n === 0 && movAfterDeliver === movBefore + 1, `${d1!.n}/${d2!.n}, +${movAfterDeliver - movBefore}`);
  const reqStatus = await one<{ status: string }>("select status from material_requests where id = $1", [req!.id]);
  check("consegna parziale → stato parzialmente_consegnata", reqStatus!.status === "parzialmente_consegnata", reqStatus!.status);

  // --- Riservatezza infortuni --------------------------------------------------------
  console.log("\nRiservatezza e isolamento");
  await as("luca");
  const incRep = await one<{ id: string }>(
    `insert into daily_reports (organization_id, site_id, date, author_id, weather) values ($1, $2, current_date, $3, 'sereno') returning id`,
    [ORG, SITE_VILLA, USERS.luca.profile]);
  await db.query(`insert into daily_report_incidents (report_id, organization_id, occurred, description) values ($1, $2, true, 'Test riservato')`, [incRep!.id, ORG]);
  const countInc = async () => (await one<{ n: number }>("select count(*)::int as n from daily_report_incidents where report_id = $1", [incRep!.id]))!.n;
  const lucaInc = await countInc();
  await as("admin");
  const adminInc = await countInc();
  await as("andrea");
  const andreaInc = await countInc();
  await as("giuseppe");
  const giuseppeInc = await countInc();
  check("infortunio visibile all'autore e al titolare", lucaInc === 1 && adminInc === 1, `autore ${lucaInc}, titolare ${adminInc}`);
  check("infortunio non visibile ad altro capocantiere né all'operaio", andreaInc === 0 && giuseppeInc === 0, `capocantiere ${andreaInc}, operaio ${giuseppeInc}`);

  // Seconda organizzazione: nessun accesso incrociato
  await db.exec("reset role");
  await db.exec(`
    insert into organizations (id, name) values ('b0000000-0000-4000-8000-000000000001', 'Altra impresa (test)');
    insert into auth.users (id) values ('b0000000-0000-4000-8000-0000000000aa');
    insert into profiles (user_id, organization_id, full_name, role) values ('b0000000-0000-4000-8000-0000000000aa', 'b0000000-0000-4000-8000-000000000001', 'Admin altra impresa', 'admin');
  `);
  await db.query("select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-0000000000aa', false)");
  await db.exec("set role authenticated");
  const x = await one<{ s: number; p: number; m: number }>("select (select count(*) from sites)::int s, (select count(*) from products)::int p, (select count(*) from stock_movements)::int m");
  check("altra organizzazione: zero cantieri, prodotti e movimenti visibili", x!.s === 0 && x!.p === 0 && x!.m === 0, JSON.stringify(x));
  const crossRpc = await fails("select public.submit_daily_report($1)", [rep!.id]);
  check("altra organizzazione: RPC su dati altrui rifiutata", crossRpc !== null);

  await db.exec("reset role");
  await db.close();
  console.log(`\n${passed} controlli superati, ${failed} falliti`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error("\nVerifica interrotta:", e instanceof Error ? e.message : e);
  process.exit(1);
});
