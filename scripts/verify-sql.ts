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
  await db.exec(SUPABASE_DEFAULT_GRANTS);

  for (const f of migrationFiles()) {
    try {
      await db.exec(readMigration(f));
      check(`migrazione ${f}`, true);
    } catch (e) {
      check(`migrazione ${f}`, false, (e as Error).message);
      throw e;
    }
  }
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

  await hardeningChecks({ db, one, as, fails, stockCem, reportId: rep!.id, requestId: req!.id, itemId: item!.id });

  await db.exec("reset role");
  await db.close();
  console.log(`\n${passed} controlli superati, ${failed} falliti`);
  if (failed > 0) process.exit(1);
}

// =============================================================================
// Migrazione 0004 (messa in sicurezza): permessi negati e funzioni legittime
// =============================================================================
type Ctx = {
  db: Awaited<ReturnType<typeof createSupabaseLikeDb>>;
  one: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T | undefined>;
  as: (who: keyof typeof USERS | null) => Promise<void>;
  fails: (sql: string, params?: unknown[]) => Promise<string | null>;
  stockCem: () => Promise<number>;
  reportId: string;
  requestId: string;
  itemId: string;
};

const ORG_B = "b0000000-0000-4000-8000-000000000001";
const ORG_B_ADMIN = "b0000000-0000-4000-8000-0000000000aa";

async function hardeningChecks({ db, one, as, fails, stockCem, reportId, requestId, itemId }: Ctx) {
  /** Righe toccate da un UPDATE/DELETE (0 = bloccato dalla RLS); errore → -1. */
  const touched = async (sql: string, params: unknown[] = []) => {
    try {
      return (await one<{ n: number }>(`with u as (${sql} returning 1) select count(*)::int as n from u`, params))!.n;
    } catch {
      return -1;
    }
  };
  const denied = (n: number) => n <= 0;

  await db.exec("reset role");
  const lucaOtherSite = (await one<{ id: string }>(
    `select s.id from sites s join profiles p on p.employee_id = s.foreman_id
     where p.id = $1 and s.id <> $2 order by s.code limit 1`, [USERS.luca.profile, SITE_VILLA]))!.id;
  const productCem = (await one<{ id: string }>("select id from products where sku = 'CEM-001'"))!.id;
  const employeeA = "de000000-0002-4000-8000-000000000003";
  const orderA = (await one<{ id: string }>("select id from purchase_orders where organization_id = $1 limit 1", [ORG]))!.id;
  const notificationA = (await one<{ id: string }>("select id from notifications where organization_id = $1 limit 1", [ORG]))!.id;

  // --- Privilegi ed esecuzione delle funzioni ------------------------------------
  console.log("\nPrivilegi e funzioni riservate");
  await db.query("select set_config('request.jwt.claim.sub', '', false)");
  await db.exec("set role anon");
  check("anon: nessun accesso alle tabelle", (await fails("select count(*) from sites")) !== null);
  check("anon: RPC non eseguibili", (await fails("select public.register_stock_movement('{}'::jsonb)")) !== null);
  check("anon: funzioni di contesto non eseguibili", (await fails("select public.auth_org_id()")) !== null);
  await as("luca");
  check("authenticated: funzione interna _post_movement non eseguibile",
    (await fails("select public._post_movement($1, '{}'::jsonb)", [ORG])) !== null);
  check("authenticated: document_counters inaccessibile", (await fails("select count(*) from document_counters")) !== null);
  check("authenticated: audit non scrivibile", (await fails(
    "insert into audit_logs (organization_id, action, entity_type) values ($1, 'x', 'y')", [ORG])) !== null);
  const lucaReview = await fails("select public.review_daily_report($1, 'approva')", [reportId]);
  check("capocantiere: review_daily_report riservata al titolare", lucaReview !== null && /titolare/.test(lucaReview), lucaReview ?? "eseguita");
  check("capocantiere: deliver_material_request riservata al titolare",
    (await fails("select public.deliver_material_request($1, $2, '[]'::jsonb, '', 'x')", [requestId, WH_CENTRAL])) !== null);
  check("capocantiere: non può cancellare l'organizzazione", denied(await touched("delete from organizations where id = $1", [ORG])));

  // --- Righe delle richieste materiali (D1) --------------------------------------
  console.log("\nRichieste materiali: righe (D1)");
  await as("admin");
  const reqA = (await one<{ id: string }>(
    `insert into material_requests (organization_id, site_id, requester_id, needed_by) values ($1, $2, $3, current_date + 5) returning id`,
    [ORG, SITE_VILLA, USERS.admin.profile]))!.id;
  const itemA = (await one<{ id: string }>(
    `insert into material_request_items (request_id, organization_id, product_id, quantity_requested) values ($1, $2, $3, 8) returning id`,
    [reqA, ORG, productCem]))!.id;
  await as("giuseppe");
  check("operaio: non modifica la quantità approvata", denied(await touched("update material_request_items set quantity_approved = 999 where id = $1", [itemA])));
  check("operaio: non modifica la quantità consegnata", denied(await touched("update material_request_items set quantity_delivered = 8 where id = $1", [itemA])));
  check("operaio: non aggiunge righe alle richieste", (await fails(
    "insert into material_request_items (request_id, organization_id, product_id, quantity_requested) values ($1, $2, $3, 1)", [reqA, ORG, productCem])) !== null);

  await as("luca");
  const reqL = await one<{ id: string; number: string }>(
    `insert into material_requests (organization_id, site_id, requester_id, needed_by, number) values ($1, $2, $3, current_date + 4, 'FALSO-1') returning id, number`,
    [ORG, SITE_VILLA, USERS.luca.profile]);
  check("capocantiere: crea una richiesta sul proprio cantiere (numero assegnato dal sistema)", /^RIC-\d{4}-\d{3}$/.test(reqL!.number), reqL!.number);
  const itemL = (await one<{ id: string }>(
    `insert into material_request_items (request_id, organization_id, product_id, quantity_requested) values ($1, $2, $3, 6) returning id`,
    [reqL!.id, ORG, productCem]))!.id;
  check("capocantiere: modifica la quantità richiesta della propria richiesta", (await touched("update material_request_items set quantity_requested = 7 where id = $1", [itemL])) === 1);
  check("capocantiere: non approva quantità", (await fails("update material_request_items set quantity_approved = 7 where id = $1", [itemL])) !== null);
  check("capocantiere: non registra consegne", (await fails("update material_request_items set quantity_delivered = 7 where id = $1", [itemL])) !== null);
  check("capocantiere: non inserisce righe già consegnate", (await fails(
    "insert into material_request_items (request_id, organization_id, product_id, quantity_requested, quantity_delivered) values ($1, $2, $3, 5, 5)",
    [reqL!.id, ORG, productCem])) !== null);
  check("capocantiere: non tocca righe di richieste altrui", denied(await touched("update material_request_items set quantity_requested = 1 where id = $1", [itemA])));
  await as("admin");
  check("titolare: righe di una richiesta già in consegna bloccate", denied(await touched("update material_request_items set quantity_requested = 1 where id = $1", [itemId])));
  check("titolare: quantità consegnata solo dalla consegna", (await fails("update material_request_items set quantity_delivered = 1 where id = $1", [itemA])) !== null);

  // --- Testata delle richieste (D2) ---------------------------------------------
  console.log("\nRichieste materiali: testata (D2)");
  await as("luca");
  check("richiedente: non cambia il cantiere", (await fails("update material_requests set site_id = $2 where id = $1", [reqL!.id, lucaOtherSite])) !== null);
  check("richiedente: non cambia il richiedente", (await fails("update material_requests set requester_id = $2 where id = $1", [reqL!.id, USERS.andrea.profile])) !== null);
  check("richiedente: non approva da sé", (await fails("update material_requests set status = 'approvata' where id = $1", [reqL!.id])) !== null);
  check("richiedente: non collega ordini", (await fails(
    "update material_requests set purchase_order_id = $2 where id = $1", [reqL!.id, orderA])) !== null);
  check("richiedente: modifica note e scadenza", (await touched("update material_requests set notes = 'urgente', needed_by = current_date + 2 where id = $1", [reqL!.id])) === 1);
  await as("andrea");
  check("altro capocantiere: non modifica richieste di cantieri non assegnati",
    denied(await touched("update material_requests set notes = 'x' where id = $1", [reqL!.id])) && denied(await touched("update material_requests set notes = 'x' where id = $1", [reqA])));
  await as("admin");
  check("titolare: non imposta 'consegnata' senza consegna", (await fails("update material_requests set status = 'consegnata' where id = $1", [reqA])) !== null);
  check("titolare: approva una richiesta", (await touched("update material_requests set status = 'approvata' where id = $1", [reqA])) === 1);
  check("titolare: approva le quantità", (await touched("update material_request_items set quantity_approved = 8 where id = $1", [itemA])) === 1);
  await as("luca");
  check("richiedente: annulla la propria richiesta in attesa", (await touched("update material_requests set status = 'annullata' where id = $1", [reqL!.id])) === 1);
  check("richiesta annullata: non più modificabile", denied(await touched("update material_requests set notes = 'y' where id = $1", [reqL!.id])));

  // --- Segnalazioni (D3) -----------------------------------------------------------
  console.log("\nSegnalazioni di cantiere (D3)");
  await as("admin");
  const issueC = (await one<{ id: string }>(
    `insert into site_issues (organization_id, site_id, title, severity, reported_by) values ($1, $2, 'Perdita', 'media', $3) returning id`,
    [ORG, SITE_CONDOMINIO, USERS.admin.profile]))!.id;
  await as("luca");
  const issueV = (await one<{ id: string }>(
    `insert into site_issues (organization_id, site_id, title, severity, reported_by) values ($1, $2, 'Ponteggio', 'alta', $3) returning id`,
    [ORG, SITE_VILLA, USERS.luca.profile]))!.id;
  check("capocantiere: non risolve segnalazioni di altri cantieri", denied(await touched("update site_issues set status = 'risolta' where id = $1", [issueC])));
  check("capocantiere: non sposta una segnalazione su altri cantieri", (await fails("update site_issues set site_id = $2 where id = $1", [issueV, SITE_CONDOMINIO])) !== null);
  check("capocantiere: risolve una segnalazione del proprio cantiere",
    (await touched("update site_issues set status = 'risolta', resolution_note = 'Fissato', resolved_by = $2 where id = $1", [issueV, USERS.andrea.profile])) === 1);
  const resolved = await one<{ resolved_by: string }>("select resolved_by from site_issues where id = $1", [issueV]);
  check("risoluzione: autore registrato dal sistema, non dal client", resolved!.resolved_by === USERS.luca.profile, resolved!.resolved_by);
  await as("giuseppe");
  check("operaio: non risolve segnalazioni", denied(await touched("update site_issues set status = 'aperta' where id = $1", [issueV])));

  // --- Rapportini (D4) ---------------------------------------------------------------
  console.log("\nRapportini (D4)");
  await as("luca");
  const draft = (await one<{ id: string }>(
    `insert into daily_reports (organization_id, site_id, date, author_id, weather) values ($1, $2, current_date, $3, 'sereno') returning id`,
    [ORG, SITE_VILLA, USERS.luca.profile]))!.id;
  check("autore: non approva da sé il proprio rapportino", (await fails("update daily_reports set status = 'approvato' where id = $1", [draft])) !== null);
  check("autore: non si assegna la revisione", (await fails("update daily_reports set reviewed_by = $2, reviewed_at = now() where id = $1", [draft, USERS.luca.profile])) !== null);
  check("autore: non cambia il numero", (await fails("update daily_reports set number = 'RAP-0000-999' where id = $1", [draft])) !== null);
  check("autore: modifica le note della bozza", (await touched("update daily_reports set notes = 'ok' where id = $1", [draft])) === 1);
  check("autore: non modifica un rapportino inviato", denied(await touched("update daily_reports set notes = 'x' where id = $1", [reportId])));
  await as("admin");
  const rejected = await fails("select public.review_daily_report($1, 'respingi', 'Manca la quantità posata')", [reportId]);
  check("titolare: respinge un rapportino", rejected === null, rejected ?? "");
  await as("luca");
  check("rapportino respinto: non modificabile finché non riaperto", denied(await touched("update daily_reports set notes = 'x' where id = $1", [reportId])));
  await as("andrea");
  check("riapertura: solo l'autore", (await fails("select public.reopen_daily_report($1)", [reportId])) !== null);
  await as("luca");
  const reopened = await fails("select public.reopen_daily_report($1)", [reportId]);
  check("autore: riapre il rapportino respinto", reopened === null, reopened ?? "");
  check("rapportino riaperto: di nuovo modificabile", (await touched("update daily_reports set notes = 'corretto' where id = $1", [reportId])) === 1);
  await db.exec("reset role");
  const stockBefore = await stockCem();
  await as("luca");
  const resent = await one<{ n: number }>("select public.submit_daily_report($1) as n", [reportId]);
  await db.exec("reset role");
  check("nuovo invio: nessuno scarico duplicato", resent!.n === 0 && (await stockCem()) === stockBefore, `${resent!.n} scarichi`);

  // --- Funzioni legittime dei tre ruoli ---------------------------------------------
  console.log("\nFunzioni legittime dopo la messa in sicurezza");
  await db.exec("reset role");
  const openOrder = await one<{ id: string; item: string; left: string }>(
    `select o.id, i.id as item, (i.quantity - i.quantity_received)::text as left from purchase_orders o
     join purchase_order_items i on i.order_id = o.id
     where o.status in ('inviato','confermato','parzialmente_consegnato') and i.quantity > i.quantity_received limit 1`);
  const myActivity = await one<{ id: string }>(
    "select a.id from activities a where a.assignee_id = $1 and a.status <> 'completata' limit 1", [employeeA]);
  await as("admin");
  const recv = openOrder
    ? await fails("select public.receive_purchase_order($1, $2, 'DDT-TEST', $3::jsonb, '', 'recv-1')",
        [openOrder.id, WH_CENTRAL, JSON.stringify([{ item_id: openOrder.item, quantity: 1 }])])
    : "nessun ordine aperto nel seed";
  check("titolare: ricevimento merce da ordine", recv === null, recv ?? "");
  await as("luca");
  const siteSt = await fails("select public.update_site_status($1, 'attivo', 65)", [SITE_VILLA]);
  check("capocantiere: aggiorna stato e avanzamento del proprio cantiere", siteSt === null, siteSt ?? "");
  check("capocantiere: non aggiorna cantieri altrui", (await fails("select public.update_site_status($1, 'attivo', 10)", [SITE_CONDOMINIO])) !== null);
  await as("giuseppe");
  const actOk = myActivity ? await fails("select public.update_activity_progress($1, 'in_corso', 40, 2)", [myActivity.id]) : "nessuna attività assegnata";
  check("operaio: aggiorna l'avanzamento delle proprie attività", actOk === null, actOk ?? "");
  check("operaio: non modifica direttamente le attività", denied(await touched("update activities set progress = 99 where assignee_id = $1", [employeeA])));

  // --- Integrità tra organizzazioni (D5) --------------------------------------------
  console.log("\nIntegrità tra organizzazioni (D5)");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [ORG_B_ADMIN]);
  await db.exec("set role authenticated");
  const siteB = await fails(`insert into sites (organization_id, code, name, client, address, city, start_date, expected_end_date)
                             values ($1, 'B-001', 'Cantiere B', 'Cliente B', 'Via B', 'Milano', current_date, current_date + 30)`, [ORG_B]);
  check("titolare altra impresa: crea un proprio cantiere", siteB === null, siteB ?? "");
  check("titolare altra impresa: non collega un dipendente di un'altra organizzazione", (await fails(
    `insert into sites (organization_id, code, name, client, address, city, start_date, expected_end_date, foreman_id)
     values ($1, 'B-002', 'Cantiere B2', 'Cliente B', 'Via B', 'Milano', current_date, current_date + 30, $2)`, [ORG_B, employeeA])) !== null);
  check("titolare altra impresa: non segna come lette notifiche altrui", (await fails(
    "insert into notification_reads (notification_id, profile_id) select $1, id from profiles where user_id = $2", [notificationA, ORG_B_ADMIN])) !== null);
  await db.exec("reset role");
  // Anche senza RLS (service_role / SQL Editor) i vincoli impediscono i collegamenti incrociati.
  check("vincolo: movimento di un'impresa su prodotto di un'altra rifiutato", (await fails(
    `insert into stock_movements (organization_id, product_id, quantity, type, to_warehouse_id, source_type, operation_key)
     select $1, $2, 1, 'carico_iniziale', $3, 'manuale', 'cross-1'`, [ORG_B, productCem, WH_CENTRAL])) !== null);
  check("vincolo: profilo collegato a dipendente di un'altra impresa rifiutato", (await fails(
    "update profiles set employee_id = $2 where user_id = $1", [ORG_B_ADMIN, employeeA])) !== null);

  // --- Cancellazione organizzazione (D6) ---------------------------------------------
  console.log("\nCancellazione organizzazione (D6)");
  check("cancellazione senza consenso esplicito rifiutata", (await fails("delete from organizations where id = $1", [ORG_B])) !== null);
  await db.exec("begin");
  await db.exec("select set_config('edilcontrol.allow_org_delete', 'on', true)");
  const delA = await fails("delete from organizations where id = $1", [ORG]);
  const left = delA ? null : await one<{ n: number }>(
    "select (select count(*) from sites where organization_id = $1) + (select count(*) from stock_movements where organization_id = $1) + (select count(*) from audit_logs where organization_id = $1) as n", [ORG]);
  await db.exec("rollback");
  check("cancellazione dell'impresa demo completa (cascata senza errori di FK/audit)", delA === null && Number(left!.n) === 0, delA ?? `${left?.n} righe residue`);
  const still = await one<{ n: number }>("select count(*)::int as n from sites where organization_id = $1", [ORG]);
  check("rollback: dati dell'impresa demo intatti", still!.n === 5, String(still!.n));
}

main().catch((e) => {
  console.error("\nVerifica interrotta:", e instanceof Error ? e.message : e);
  process.exit(1);
});
