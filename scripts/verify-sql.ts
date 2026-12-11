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
import { randomUUID } from "node:crypto";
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
                                   'from_warehouse_id', $1::text, 'site_id', $2::text, 'operation_key', $3::text)) from products where sku = 'CEM-001'`, [WH_CENTRAL, SITE_VILLA, randomUUID()]);
  check("scarico oltre giacenza bloccato (EC_GIACENZA)", over !== null && /^EC_GIACENZA: giacenza insufficiente/.test(over), over ?? "nessun errore");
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
  // Pacchetto 2: l'operaio non scarica dal magazzino via RPC (dichiara i materiali; consuma solo dai suoi temporanei).
  const gOk = await fails(`select public.register_stock_movement(jsonb_build_object('product_id', id, 'quantity', 1, 'type', 'scarico_cantiere',
                                  'from_warehouse_id', $1::text, 'site_id', $2::text, 'operation_key', $3::text)) from products where sku = 'CEM-001'`, [WH_CENTRAL, SITE_VILLA, randomUUID()]);
  check("non scarica dal magazzino via RPC, nemmeno sul proprio cantiere (EC_PERMESSO)", gOk !== null && /^EC_PERMESSO/.test(gOk), gOk ?? "eseguito");
  const gKo = await fails(`select public.register_stock_movement(jsonb_build_object('product_id', id, 'quantity', 1, 'type', 'scarico_cantiere',
                                  'from_warehouse_id', $1::text, 'site_id', $2::text, 'operation_key', $3::text)) from products where sku = 'CEM-001'`, [WH_CENTRAL, SITE_CONDOMINIO, randomUUID()]);
  check("non può scaricare su altri cantieri", gKo !== null);
  const gCarico = await fails(`select public.register_stock_movement(jsonb_build_object('product_id', id, 'quantity', 10, 'type', 'carico_iniziale',
                                  'to_warehouse_id', $1::text, 'operation_key', $2::text)) from products where sku = 'CEM-001'`, [WH_CENTRAL, randomUUID()]);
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
  const deliveryKey = randomUUID();
  const d1 = await one<{ n: number }>("select public.deliver_material_request($1, $2, $3::jsonb, 'prima consegna', $4) as n", [req!.id, WH_CENTRAL, lines, deliveryKey]);
  const d2 = await one<{ n: number }>("select public.deliver_material_request($1, $2, $3::jsonb, 'prima consegna', $4) as n", [req!.id, WH_CENTRAL, lines, deliveryKey]);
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
  await ledgerChecks({ db, one, as, fails, stockCem, reportId: rep!.id, requestId: req!.id, itemId: item!.id, deliveryKey });
  await saveReportChecks({ db, one, as, fails });
  await economicChecks({ db, one, as, fails });
  await privacyChecks({ db, one, as, fails });
  await employeeChecks({ db, one, as, fails });
  await submitOnceChecks({ db, one, as, fails });
  await categoryChecks({ db, one, as, fails });
  await lowStockChecks({ db, one, as, fails });
  await importChecks({ db, one, as, fails });
  await temporaryChecks({ db, one, as, fails });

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
    (await fails("select public.deliver_material_request($1, $2, '[]'::jsonb, '', $3)", [requestId, WH_CENTRAL, randomUUID()])) !== null);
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
    ? await fails("select public.receive_purchase_order($1, $2, 'DDT-TEST', $3::jsonb, '', $4)",
        [openOrder.id, WH_CENTRAL, JSON.stringify([{ item_id: openOrder.item, quantity: 1 }]), randomUUID()])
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

// =============================================================================
// Pacchetto 2 (migrazioni 0005–0007): registro immutabile, chiavi, operazioni,
// visibilità, costi riservati, numerazione, Storage
// =============================================================================
type LedgerCtx = Ctx & { deliveryKey: string };
type OpResult = { id: string; number: string; duplicate: boolean; movements: { id: string; seq: number; product_id: string; quantity: number }[] };

const WH_DEPOSITO = "de000000-0005-4000-8000-000000000002";
const WH_FURGONE = "de000000-0005-4000-8000-000000000003";
const EMP_ANDREA = "de000000-0002-4000-8000-000000000002";
const EMP_GIUSEPPE = "de000000-0002-4000-8000-000000000003";
/** Funzioni di `public` eseguibili da anon ammesse (oggi nessuna). */
const ANON_FUNCTION_WHITELIST: string[] = [];

async function ledgerChecks({ db, one, as, fails, requestId, itemId, deliveryKey }: LedgerCtx) {
  const touched = async (sql: string, params: unknown[] = []) => {
    try {
      return (await one<{ n: number }>(`with u as (${sql} returning 1) select count(*)::int as n from u`, params))!.n;
    } catch {
      return -1;
    }
  };
  const denied = (n: number) => n <= 0;
  const count = async (sql: string, params: unknown[] = []) => (await one<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params))!.n;
  /** Conteggio senza RLS (ruolo proprietario), poi torna senza ruolo: chi chiama reimposta l'utente. */
  const pgCount = async (sql: string, params: unknown[] = []) => {
    await db.exec("reset role");
    return count(sql, params);
  };
  const code = (msg: string | null) => (msg === null ? "nessun errore" : (/^(EC_[A-Z]+)/.exec(msg)?.[1] ?? msg));
  const op = async (o: Record<string, unknown>) =>
    (await one<{ r: OpResult }>("select public.register_stock_operation($1::jsonb) as r", [JSON.stringify(o)]))!.r;
  const opFails = (o: Record<string, unknown>) => fails("select public.register_stock_operation($1::jsonb)", [JSON.stringify(o)]);
  const asService = async () => {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
    await db.exec("set role service_role");
  };

  await db.exec("reset role");
  const productCem = (await one<{ id: string }>("select id from products where sku = 'CEM-001'"))!.id;
  const other = (await one<{ id: string }>(
    `select m.product_id as id from stock_movements m join products p on p.id = m.product_id
     where (m.to_warehouse_id = $1 or m.from_warehouse_id = $1) and p.sku <> 'CEM-001' and p.active and p.unit in ('pz','sacchi','conf')
     group by m.product_id having sum(case when m.to_warehouse_id = $1 then m.quantity else -m.quantity end) >= 5
     order by 1 limit 1`, [WH_CENTRAL]))!.id;

  // --- Operazioni con più righe: atomicità e idempotenza ---------------------------
  console.log("\nOperazioni di magazzino (register_stock_operation)");
  const movTotal = () => pgCount("select 1 from stock_movements");
  const opTotal = () => pgCount("select 1 from stock_operations");
  const mov0 = await movTotal();
  const op0 = await opTotal();
  const keyT = randomUUID();
  await as("admin");
  const short = await opFails({ kind: "trasferimento", operation_key: keyT, from_warehouse_id: WH_CENTRAL, to_warehouse_id: WH_DEPOSITO,
    lines: [{ product_id: productCem, quantity: 1 }, { product_id: other, quantity: 100000 }] });
  check("più righe, una senza giacenza: operazione rifiutata (EC_GIACENZA)", code(short) === "EC_GIACENZA", short ?? "");
  const counterUsed = await pgCount("select 1 from document_counters where key = 'operazioni'");
  check("più righe, una senza giacenza: nessun movimento, nessuna testata, nessun numero consumato",
    (await movTotal()) === mov0 && (await opTotal()) === op0 && counterUsed === 0, `${(await movTotal()) - mov0} movimenti, contatore ${counterUsed}`);
  await as("admin");
  const transfer = { kind: "trasferimento", operation_key: keyT, from_warehouse_id: WH_CENTRAL, to_warehouse_id: WH_DEPOSITO,
    lines: [{ product_id: other, quantity: 2 }, { product_id: productCem, quantity: 1 }] };
  const r1 = await op(transfer);
  const r2 = await op(transfer);
  const created = (await movTotal()) - mov0;
  check("stessa operazione inviata due volte: movimenti creati una volta sola",
    !r1.duplicate && r2.duplicate && r1.id === r2.id && r1.number === r2.number && created === 2, `${created} movimenti, duplicate=${r2.duplicate}`);
  check("numero dell'operazione assegnato dal server (MOV-AAAA-001)", /^MOV-\d{4}-001$/.test(r1.number), r1.number);
  const lineKeys = (await db.query<{ operation_key: string; product_id: string }>(
    "select operation_key, product_id from stock_movements where operation_id = $1 order by operation_key", [r1.id])).rows;
  const sortedProducts = [other, productCem].sort();
  check("righe ordinate per articolo con chiavi op:{uuid}:line:{n}",
    lineKeys.length === 2 && lineKeys.every((l, i) => l.operation_key === `op:${keyT}:line:${i + 1}` && l.product_id === sortedProducts[i]),
    JSON.stringify(lineKeys));
  await as("admin");
  const changed = await opFails({ ...transfer, lines: [{ product_id: other, quantity: 3 }, { product_id: productCem, quantity: 1 }] });
  check("stessa chiave con righe diverse: EC_CHIAVE, nulla registrato", code(changed) === "EC_CHIAVE" && (await movTotal()) - mov0 === 2, changed ?? "");
  await as("admin");
  const twice = await opFails({ kind: "carico", operation_key: randomUUID(), to_warehouse_id: WH_CENTRAL,
    lines: [{ product_id: productCem, quantity: 1 }, { product_id: productCem, quantity: 2 }] });
  check("articolo ripetuto nella stessa operazione: rifiutato (EC_DATI)", code(twice) === "EC_DATI", twice ?? "");

  // --- Chiavi di idempotenza non dirottabili ------------------------------------------
  console.log("\nChiavi di idempotenza");
  await db.exec("reset role");
  const cemCost = Number((await one<{ c: string }>("select unit_cost::text as c from products where id = $1", [productCem]))!.c);
  await as("admin");
  const k = randomUUID();
  const manual = (q: number) => one<{ id: string }>(
    `select public.register_stock_movement(jsonb_build_object('product_id', $1::text, 'quantity', $5::numeric, 'type', 'carico_iniziale',
       'to_warehouse_id', $2::text, 'operation_key', $3::text, 'unit_cost', 999999, 'user_id', $4::text,
       'occurred_at', '2000-01-01T00:00:00Z', 'client_recorded_at', '2026-12-10T08:00:00+01:00')) as id`,
    [productCem, WH_CENTRAL, k, USERS.luca.profile, q]);
  const m1 = (await manual(3))!.id;
  await db.exec("reset role");
  const stored = (await one<{ operation_key: string; unit_cost: string; user_id: string; old: boolean; client: string }>(
    `select operation_key, unit_cost::text, user_id, occurred_at < now() - interval '1 day' as old, client_recorded_at::text as client
     from stock_movements where id = $1`, [m1]))!;
  check("chiave salvata con il prefisso del server (manual:{uuid})", stored.operation_key === `manual:${k}`, stored.operation_key);
  check("costo, autore e data decisi dal server (unit_cost, user_id e occurred_at del client ignorati)",
    Number(stored.unit_cost) === cemCost && stored.user_id === USERS.admin.profile && !stored.old && stored.client !== null,
    JSON.stringify(stored));
  const movK = await movTotal();
  await as("admin");
  const again = (await manual(3))!.id;
  check("stessa chiave, stesso contenuto: restituito il movimento esistente, nessun duplicato", again === m1 && (await movTotal()) === movK);
  await as("admin");
  const hijack = await fails(
    `select public.register_stock_movement(jsonb_build_object('product_id', $1::text, 'quantity', 4, 'type', 'carico_iniziale',
       'to_warehouse_id', $2::text, 'operation_key', $3::text))`, [productCem, WH_CENTRAL, k]);
  check("stessa chiave, contenuto diverso: EC_CHIAVE (la chiave non si dirotta)", code(hijack) === "EC_CHIAVE", hijack ?? "");
  const pct = await fails(
    `select public.register_stock_movement(jsonb_build_object('product_id', $1::text, 'quantity', 1, 'type', 'carico_iniziale',
       'to_warehouse_id', $2::text, 'operation_key', '%'))`, [productCem, WH_CENTRAL]);
  const pctDelivery = await fails("select public.deliver_material_request($1, $2, $3::jsonb, '', '%')",
    [requestId, WH_CENTRAL, JSON.stringify([{ item_id: itemId, quantity: 4 }])]);
  check("chiave «%»: rifiutata dalla regex (EC_CHIAVE), non trova la consegna già registrata",
    code(pct) === "EC_CHIAVE" && code(pctDelivery) === "EC_CHIAVE", `${pct} | ${pctDelivery}`);
  const otherDelivery = await fails("select public.deliver_material_request($1, $2, $3::jsonb, '', $4)",
    [requestId, WH_CENTRAL, JSON.stringify([{ item_id: itemId, quantity: 3 }]), deliveryKey]);
  check("consegna: stessa chiave con quantità diversa → EC_CHIAVE (confronto esatto, non «già fatto»)", code(otherDelivery) === "EC_CHIAVE", otherDelivery ?? "");
  await db.exec("reset role");
  const likeFns = await count(
    "select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~* 'operation_key\\s+(i?like|~)'");
  check("nessuna funzione confronta le chiavi con LIKE", likeFns === 0, `${likeFns} funzioni`);

  // --- Ordine dei movimenti: lock dell'organizzazione e seq ----------------------------
  console.log("\nOrdine dei movimenti (lock e seq)");
  const writers = (await db.query<{ proname: string; first: string }>(
    `select p.proname, coalesce(substring(lower(p.prosrc) from '\\mbegin\\M\\s+([^;]*);'), '') as first
     from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ~ '_post_movement\\(' and p.proname <> '_post_movement'`)).rows;
  const expectedWriters = ["deliver_material_request", "receive_purchase_order", "register_stock_movement", "register_stock_operation", "submit_daily_report"];
  check("ogni RPC che scrive movimenti prende il lock dell'organizzazione come PRIMA istruzione",
    expectedWriters.every((n) => writers.some((w) => w.proname === n)) && writers.every((w) => w.first.startsWith("perform pg_advisory_xact_lock(hashtext('mov:'")),
    writers.map((w) => `${w.proname}: ${w.first.slice(0, 40)}`).join("; "));
  await as("admin");
  await db.exec("begin");
  const inTx = await op({ kind: "carico", operation_key: randomUUID(), to_warehouse_id: WH_CENTRAL, lines: [{ product_id: productCem, quantity: 1 }] });
  const held = await count("select 1 from pg_locks where locktype = 'advisory' and granted");
  await db.exec("commit");
  const released = await count("select 1 from pg_locks where locktype = 'advisory' and granted");
  check("il lock dei movimenti resta fino al commit, poi si rilascia", held === 1 && released === 0, `durante ${held}, dopo ${released}`);
  const next = await op({ kind: "carico", operation_key: randomUUID(), to_warehouse_id: WH_CENTRAL, lines: [{ product_id: other, quantity: 1 }] });
  check("seq cresce nell'ordine di commit (transazione successiva → seq maggiore)",
    next.movements[0].seq > inTx.movements[0].seq && inTx.movements[0].seq > Math.max(...r1.movements.map((m) => m.seq)),
    `${r1.movements.map((m) => m.seq)} < ${inTx.movements[0].seq} < ${next.movements[0].seq}`);

  // --- Permessi per tipo (stessa matrice del TypeScript) --------------------------------
  console.log("\nPermessi per tipo e reso da cantiere");
  await db.exec("reset role");
  const net = Number((await one<{ n: string }>("select public._site_net($1, $2, $3)::text as n", [ORG, SITE_VILLA, productCem]))!.n);
  await as("luca");
  const resoKo = await opFails({ kind: "reso_cantiere", operation_key: randomUUID(), site_id: SITE_VILLA, to_warehouse_id: WH_CENTRAL,
    lines: [{ product_id: productCem, quantity: net + 1 }] });
  check(`capocantiere: reso da cantiere oltre il netto consegnato (${net}) rifiutato (EC_GIACENZA)`, code(resoKo) === "EC_GIACENZA", resoKo ?? "");
  const resoManualKo = await fails(
    `select public.register_stock_movement(jsonb_build_object('product_id', $1::text, 'quantity', $4::numeric, 'type', 'reso_cantiere',
       'to_warehouse_id', $2::text, 'site_id', $3::text, 'operation_key', $5::text))`, [productCem, WH_CENTRAL, SITE_VILLA, net + 1, randomUUID()]);
  check("reso oltre il netto rifiutato anche con register_stock_movement", code(resoManualKo) === "EC_GIACENZA", resoManualKo ?? "");
  const resoOk = await opFails({ kind: "reso_cantiere", operation_key: randomUUID(), site_id: SITE_VILLA, to_warehouse_id: WH_CENTRAL,
    lines: [{ product_id: productCem, quantity: 1 }] });
  check("capocantiere: reso da cantiere entro il netto", resoOk === null, resoOk ?? "");
  const lucaAff = await opFails({ kind: "affidamento", operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL, to_warehouse_id: WH_FURGONE,
    lines: [{ product_id: productCem, quantity: 1 }] });
  const lucaCarico = await opFails({ kind: "carico", operation_key: randomUUID(), to_warehouse_id: WH_CENTRAL, lines: [{ product_id: productCem, quantity: 1 }] });
  check("capocantiere: affidamento e carico non consentiti (EC_PERMESSO)", code(lucaAff) === "EC_PERMESSO" && code(lucaCarico) === "EC_PERMESSO", `${lucaAff} | ${lucaCarico}`);
  await as("giuseppe");
  const gPerm = await opFails({ kind: "consumo", operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL, site_id: SITE_VILLA,
    lines: [{ product_id: productCem, quantity: 1 }] });
  check("operaio: consumo da un magazzino fisso rifiutato (solo dai temporanei)", code(gPerm) === "EC_DATI", gPerm ?? "");
  const gRientro = await opFails({ kind: "rientro", operation_key: randomUUID(), from_warehouse_id: WH_FURGONE, to_warehouse_id: WH_CENTRAL,
    lines: [{ product_id: productCem, quantity: 1 }] });
  check("operaio: rientro non consentito (EC_PERMESSO)", code(gRientro) === "EC_PERMESSO", gRientro ?? "");

  // --- Magazzini temporanei: affidamento, consumo, rientro, chiusura ---------------------
  console.log("\nMagazzini temporanei e chiusura");
  await as("admin");
  const aff = await op({ kind: "affidamento", operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL, to_warehouse_id: WH_FURGONE,
    lines: [{ product_id: productCem, quantity: 4 }] });
  await db.exec("reset role");
  const affRow = (await one<{ employee_id: string; plate_snapshot: string }>("select employee_id, plate_snapshot from stock_operations where id = $1", [aff.id]))!;
  check("titolare: affidamento al furgone (persona = responsabile, targa registrata)",
    affRow.employee_id === EMP_GIUSEPPE && affRow.plate_snapshot === "XX000EC", JSON.stringify(affRow));
  await as("giuseppe");
  const gCons = await opFails({ kind: "consumo", operation_key: randomUUID(), from_warehouse_id: WH_FURGONE, site_id: SITE_VILLA,
    lines: [{ product_id: productCem, quantity: 1 }] });
  check("operaio: consumo dal proprio furgone sul proprio cantiere", gCons === null, gCons ?? "");
  const gConsOther = await opFails({ kind: "consumo", operation_key: randomUUID(), from_warehouse_id: WH_FURGONE, site_id: SITE_CONDOMINIO,
    lines: [{ product_id: productCem, quantity: 1 }] });
  check("operaio: consumo su un cantiere non suo rifiutato (EC_PERMESSO)", code(gConsOther) === "EC_PERMESSO", gConsOther ?? "");
  await as("luca");
  const lRientro = await opFails({ kind: "rientro", operation_key: randomUUID(), from_warehouse_id: WH_FURGONE, to_warehouse_id: WH_CENTRAL,
    lines: [{ product_id: productCem, quantity: 1 }] });
  check("capocantiere: rientro da un furgone non suo rifiutato (EC_PERMESSO)", code(lRientro) === "EC_PERMESSO", lRientro ?? "");
  await as("admin");
  const closeKo = await fails("select public.close_warehouse($1)", [WH_FURGONE]);
  check("chiusura di un furgone che contiene ancora materiale: rifiutata (EC_STATO)", code(closeKo) === "EC_STATO" && /contiene ancora/.test(closeKo ?? ""), closeKo ?? "");
  const closeMain = await fails("select public.close_warehouse($1)", [WH_CENTRAL]);
  check("il magazzino principale non si chiude", code(closeMain) === "EC_STATO", closeMain ?? "");
  const siteWh = (await one<{ id: string }>("select public.create_warehouse($1::jsonb) as id", [JSON.stringify({
    name: "Magazzino Condominio (verifica)", code: "CANT-VER", kind: "cantiere", responsible_employee_id: EMP_ANDREA, site_id: SITE_CONDOMINIO })]))!.id;
  const affC = await op({ kind: "affidamento", operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL, to_warehouse_id: siteWh,
    lines: [{ product_id: productCem, quantity: 2 }] });
  const dupSiteWh = await fails("select public.create_warehouse($1::jsonb)", [JSON.stringify({
    name: "Secondo magazzino Condominio", code: "CANT-VER2", kind: "cantiere", responsible_employee_id: EMP_ANDREA, site_id: SITE_CONDOMINIO })]);
  check("un solo magazzino di cantiere aperto per cantiere", code(dupSiteWh) === "EC_DATI", dupSiteWh ?? "");

  // Creazione automatica del magazzino di cantiere (affidamento verso un cantiere senza magazzino aperto)
  const autoAff = await op({ kind: "affidamento", operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL, site_id: SITE_VILLA,
    lines: [{ product_id: productCem, quantity: 1 }] });
  await db.exec("reset role");
  const autoWh = await one<{ id: string; kind: string; site_id: string; responsible_employee_id: string }>(
    "select w.id, w.kind, w.site_id, w.responsible_employee_id from stock_operations o join warehouses w on w.id = o.to_warehouse_id where o.id = $1", [autoAff.id]);
  check("affidamento verso un cantiere senza magazzino: il server crea il magazzino di cantiere",
    autoWh?.kind === "cantiere" && autoWh.site_id === SITE_VILLA, JSON.stringify(autoWh));

  // Visibilità
  console.log("\nVisibilità di magazzini, movimenti e giacenze");
  await as("luca");
  check("capocantiere: non vede il magazzino di un cantiere non suo né il furgone di un altro",
    (await count("select 1 from warehouses where id in ($1, $2)", [siteWh, WH_FURGONE])) === 0
      && (await count("select 1 from warehouses where id = $1", [WH_CENTRAL])) === 1);
  check("capocantiere: non vede movimenti e operazioni verso magazzini fuori dal suo perimetro",
    (await count("select 1 from stock_movements where to_warehouse_id in ($1, $2) or from_warehouse_id in ($1, $2)", [siteWh, WH_FURGONE])) === 0
      && (await count("select 1 from stock_operations where id in ($1, $2)", [affC.id, aff.id])) === 0);
  check("capocantiere: vede i movimenti interni tra magazzini fissi", (await count("select 1 from stock_movements where operation_id = $1", [r1.id])) === 2);
  const lucaLevels = await count("select 1 from public.stock_levels() where warehouse_id in ($1, $2)", [siteWh, WH_FURGONE]);
  check("capocantiere: stock_levels senza i magazzini fuori perimetro", lucaLevels === 0, `${lucaLevels} righe`);
  await as("giuseppe");
  const gWh = (await db.query<{ id: string }>("select id from warehouses")).rows.map((r) => r.id);
  // Il furgone di cui è responsabile e il magazzino del suo cantiere (creato sopra); nessun magazzino fisso.
  check("operaio: vede solo i temporanei suoi o del suo cantiere (nessun magazzino fisso)",
    gWh.length === 2 && gWh.includes(WH_FURGONE) && gWh.includes(autoWh!.id), gWh.join(", "));
  check("operaio: vede l'affidamento al proprio furgone",
    (await count("select 1 from stock_movements where to_warehouse_id = $1", [WH_FURGONE])) > 0
      && (await count("select 1 from stock_operations where id = $1", [aff.id])) === 1);
  check("operaio: non vede movimenti interni né quelli di altri cantieri o magazzini",
    (await count("select 1 from stock_movements where operation_id in ($1, $2)", [r1.id, affC.id])) === 0
      && (await count("select 1 from stock_movements where site_id is null and from_warehouse_id is distinct from $1 and to_warehouse_id is distinct from $1", [WH_FURGONE])) === 0);
  const gLevels = (await db.query<{ warehouse_id: string }>("select distinct warehouse_id from public.stock_levels()")).rows.map((r) => r.warehouse_id);
  check("operaio: stock_levels solo dei suoi magazzini temporanei", gLevels.length > 0 && gLevels.every((w) => w === WH_FURGONE || w === autoWh!.id), JSON.stringify(gLevels));
  await as("andrea");
  check("capocantiere del cantiere: vede il magazzino di cantiere e il suo affidamento",
    (await count("select 1 from warehouses where id = $1", [siteWh])) === 1 && (await count("select 1 from stock_operations where id = $1", [affC.id])) === 1);

  // Rientro e chiusura
  await as("admin");
  await db.exec("reset role");
  const vanStock = Number((await one<{ q: string }>(
    "select (coalesce(sum(case when to_warehouse_id = $1 then quantity end), 0) - coalesce(sum(case when from_warehouse_id = $1 then quantity end), 0))::text as q from stock_movements where product_id = $2",
    [WH_FURGONE, productCem]))!.q);
  await as("admin");
  const back = await opFails({ kind: "rientro", operation_key: randomUUID(), from_warehouse_id: WH_FURGONE, to_warehouse_id: WH_CENTRAL,
    lines: [{ product_id: productCem, quantity: vanStock }] });
  const closeOk = await fails("select public.close_warehouse($1)", [WH_FURGONE]);
  check(`rientro di tutto il materiale (${vanStock}) e chiusura del furgone a giacenza zero`, back === null && closeOk === null, `${back} | ${closeOk}`);
  const toClosed = await opFails({ kind: "affidamento", operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL, to_warehouse_id: WH_FURGONE,
    lines: [{ product_id: productCem, quantity: 1 }] });
  check("nessun movimento verso un magazzino chiuso (EC_STATO)", code(toClosed) === "EC_STATO", toClosed ?? "");

  // Ubicazioni
  console.log("\nUbicazioni");
  await as("admin");
  const z = (await one<{ id: string }>("select public.create_location($1, null, 'Scaffale Z') as id", [WH_CENTRAL]))!.id;
  const z1 = (await one<{ id: string }>("select public.create_location($1, $2, 'Z1') as id", [WH_CENTRAL, z]))!.id;
  const third = await fails("select public.create_location($1, $2, 'Z1-a')", [WH_CENTRAL, z1]);
  const sibling = await fails("select public.create_location($1, null, 'scaffale z')", [WH_CENTRAL]);
  const otherWh = await fails("select public.create_location($1, $2, 'Altro')", [WH_DEPOSITO, z]);
  check("ubicazioni: al massimo due livelli, nome unico tra fratelli, padre nello stesso magazzino",
    code(third) === "EC_DATI" && code(sibling) === "EC_DATI" && code(otherWh) === "EC_DATI", `${third} | ${sibling} | ${otherWh}`);
  const plWrong = await fails("select public.set_product_location($1, $2, $3)", [productCem, WH_DEPOSITO, z1]);
  const plOk = await fails("select public.set_product_location($1, $2, $3)", [productCem, WH_CENTRAL, z1]);
  check("ubicazione dell'articolo: solo nel magazzino dell'ubicazione", code(plWrong) === "EC_DATI" && plOk === null, `${plWrong} | ${plOk}`);
  check("ubicazioni: nessuna scrittura diretta via API",
    (await fails("insert into warehouse_locations (organization_id, warehouse_id, name) values ($1, $2, 'Diretta')", [ORG, WH_CENTRAL])) !== null
      && (await fails("update warehouses set active = false, closed_at = now() where id = $1", [WH_DEPOSITO])) !== null);
  await as("luca");
  check("capocantiere: non crea ubicazioni (EC_PERMESSO)", code(await fails("select public.create_location($1, null, 'Mia')", [WH_CENTRAL])) === "EC_PERMESSO");

  // --- Costi riservati -----------------------------------------------------------------
  console.log("\nCosti riservati");
  for (const who of ["luca", "giuseppe"] as const) {
    await as(who);
    const readCost =
      (await fails("select unit_cost from products limit 1")) !== null
      && (await fails("select hourly_cost from employees limit 1")) !== null
      && (await fails("select unit_cost from stock_movements limit 1")) !== null
      && (await fails("select * from products limit 1")) !== null;
    check(`${who}: unit_cost e hourly_cost illeggibili (anche con select *)`, readCost);
    const fn = [await fails("select * from public.product_costs()"), await fails("select * from public.movement_costs(0)"), await fails("select * from public.employee_costs()")];
    check(`${who}: funzioni dei costi rifiutate (EC_PERMESSO)`, fn.every((e) => code(e) === "EC_PERMESSO"), fn.join(" | "));
  }
  await as("luca");
  check("capocantiere: legge gli articoli senza i costi (colonne esplicite)", (await fails("select id, sku, name, unit, min_stock from products limit 1")) === null);
  await as("admin");
  check("titolare: nemmeno lui legge i costi direttamente dalla tabella", (await fails("select unit_cost from products limit 1")) !== null);
  await db.exec("reset role");
  const totals = (await one<{ p: number; m: number; e: number; maxseq: string }>(
    "select (select count(*) from products where organization_id = $1)::int p, (select count(*) from stock_movements where organization_id = $1)::int m, (select count(*) from employees where organization_id = $1)::int e, (select max(seq) from stock_movements where organization_id = $1)::text maxseq", [ORG]))!;
  await as("admin");
  const pc = await count("select * from public.product_costs()");
  const mc = await count("select * from public.movement_costs(0)");
  const ec = await count("select * from public.employee_costs()");
  const after = await count("select * from public.movement_costs($1)", [totals.maxseq]);
  const cemRow = await one<{ c: string }>("select unit_cost::text as c from public.product_costs() where product_id = $1", [productCem]);
  check("titolare: legge i costi con product_costs, movement_costs ed employee_costs",
    pc === totals.p && mc === totals.m && ec === totals.e && after === 0 && Number(cemRow!.c) === cemCost, `${pc}/${totals.p}, ${mc}/${totals.m}, ${ec}/${totals.e}, dopo l'ultimo seq ${after}`);

  // --- Registro immutabile ---------------------------------------------------------------
  console.log("\nRegistro immutabile (anche service_role e proprietario)");
  const ledger: [string, string][] = [["stock_movements", "reason"], ["stock_operations", "note"], ["audit_logs", "summary"]];
  for (const who of ["postgres", "service_role"] as const) {
    for (const [t, col] of ledger) {
      if (who === "postgres") await db.exec("reset role");
      else await asService();
      const before = await count(`select 1 from ${t}`);
      const upd = await fails(`update ${t} set ${col} = ${col} || ' (modificato)' where id = (select id from ${t} order by id limit 1)`);
      const del = await fails(`delete from ${t} where id = (select id from ${t} order by id limit 1)`);
      await db.exec("begin");
      const trunc = await fails(`truncate ${t} cascade`);
      await db.exec("rollback");
      if (who === "service_role") await asService();
      const afterCount = await count(`select 1 from ${t}`);
      check(`${who}: UPDATE, DELETE e TRUNCATE su ${t} falliscono (EC_STATO)`,
        [upd, del, trunc].every((e) => code(e) === "EC_STATO") && afterCount === before, `${code(upd)} / ${code(del)} / ${code(trunc)}`);
    }
  }
  await asService();
  check("service_role scavalca la RLS (come in Supabase) ma non i trigger del registro",
    (await count("select 1 from stock_movements")) === (await pgCount("select 1 from stock_movements")));
  await as("admin");
  const admUpd = await fails("update stock_movements set reason = 'x'");
  const admDel = await fails("delete from audit_logs");
  check("titolare via API: nessun privilegio di modifica o cancellazione sul registro", admUpd !== null && admDel !== null);
  await db.exec("reset role");
  const setNull = await count(
    `select 1 from pg_constraint c where c.contype = 'f' and c.conrelid in ('public.stock_movements'::regclass, 'public.stock_operations'::regclass, 'public.audit_logs'::regclass)
       and c.confrelid <> 'public.organizations'::regclass and c.confdeltype <> 'a'`);
  check("FK del registro tutte in NO ACTION (nessun SET NULL che riscriva i movimenti)", setNull === 0, `${setNull} FK`);
  const delProfile = await fails("delete from profiles where id = $1", [USERS.admin.profile]);
  const delSupplier = await fails("delete from suppliers where id = (select supplier_id from stock_movements where supplier_id is not null limit 1)");
  check("profilo o fornitore con movimenti: non cancellabili (vincolo, non SET NULL)", delProfile !== null && delSupplier !== null, `${delProfile} | ${delSupplier}`);
  await as("admin");
  const anag = await Promise.all([
    touched("delete from products where id = $1", [productCem]),
    touched("delete from employees where id = $1", [EMP_ANDREA]),
    touched("delete from suppliers where id = (select id from suppliers limit 1)"),
    touched("delete from warehouses where id = $1", [WH_DEPOSITO]),
    touched("delete from profiles where id = $1", [USERS.andrea.profile]),
  ]);
  check("titolare: articoli, dipendenti, fornitori, magazzini e profili non si cancellano (si disattivano)", anag.every(denied), anag.join(","));
  check("titolare: disattiva un articolo e un fornitore", (await touched("update products set active = false where id = $1", [other])) === 1
    && (await touched("update suppliers set active = false where id = (select id from suppliers order by id limit 1)")) === 1);
  await db.query("update products set active = true where id = $1", [other]);

  // --- Audit con {old, new} --------------------------------------------------------------
  console.log("\nAudit");
  await as("admin");
  await db.query("update warehouses set address = 'Via verifica 1' where id = $1", [WH_DEPOSITO]);
  await db.exec("reset role");
  const movAudit = await one<{ ok: boolean }>(
    "select (details->'new'->>'id') = $1::text and details->'old' = 'null'::jsonb as ok from audit_logs where entity_type = 'stock_movements' and entity_id = $1::uuid", [m1]);
  const opAudit = await count("select 1 from audit_logs where entity_type = 'stock_operations' and entity_id = $1", [r1.id]);
  const whAudit = await one<{ o: string; n: string }>(
    "select details->'old'->>'address' as o, details->'new'->>'address' as n from audit_logs where entity_type = 'warehouses' and action = 'update' and entity_id = $1 order by id desc limit 1", [WH_DEPOSITO]);
  check("audit degli inserimenti nel registro (movimenti e operazioni) con il dettaglio della riga", movAudit?.ok === true && opAudit === 1);
  check("audit delle modifiche con valori prima e dopo ({old, new})", whAudit?.n === "Via verifica 1" && whAudit.o !== whAudit.n, JSON.stringify(whAudit));

  // --- Rapportini: bozza con movimenti non cancellabile ------------------------------------
  console.log("\nRapportini con movimenti");
  await as("luca");
  const draftWithMov = (await one<{ id: string }>(
    "insert into daily_reports (organization_id, site_id, date, author_id, weather) values ($1, $2, current_date, $3, 'sereno') returning id",
    [ORG, SITE_VILLA, USERS.luca.profile]))!.id;
  await db.query("insert into daily_report_workers (report_id, employee_id, organization_id, hours) values ($1, $2, $3, 8)", [draftWithMov, EMP_GIUSEPPE, ORG]);
  await db.query("insert into daily_report_works (report_id, organization_id, description) values ($1, $2, 'Posa')", [draftWithMov, ORG]);
  await db.query("insert into daily_report_materials (report_id, organization_id, product_id, quantity, source, warehouse_id) values ($1, $2, $3, 1, 'magazzino', $4)",
    [draftWithMov, ORG, productCem, WH_CENTRAL]);
  await one("select public.submit_daily_report($1)", [draftWithMov]);
  await as("admin");
  await one("select public.review_daily_report($1, 'respingi', 'Da correggere (verifica)')", [draftWithMov]);
  await as("luca");
  await one("select public.reopen_daily_report($1)", [draftWithMov]);
  check("bozza riaperta con movimenti collegati: non cancellabile", denied(await touched("delete from daily_reports where id = $1", [draftWithMov])));
  const emptyDraft = (await one<{ id: string }>(
    "insert into daily_reports (organization_id, site_id, date, author_id, weather) values ($1, $2, current_date, $3, 'sereno') returning id",
    [ORG, SITE_VILLA, USERS.luca.profile]))!.id;
  check("bozza senza movimenti: cancellabile dall'autore", (await touched("delete from daily_reports where id = $1", [emptyDraft])) === 1);

  // --- Numerazione -------------------------------------------------------------------------
  console.log("\nNumerazione dei documenti");
  await db.exec("reset role");
  await db.query("insert into document_counters (organization_id, key, year, value) values ($1, 'verifica', extract(year from now() at time zone 'Europe/Rome')::int, 998)", [ORG]);
  const nums: string[] = [];
  for (let i = 0; i < 3; i++) nums.push((await one<{ n: string }>("select public.next_document_number($1, 'verifica', 'TST') as n", [ORG]))!.n);
  const romeYear = (await one<{ y: number }>("select extract(year from now() at time zone 'Europe/Rome')::int as y"))!.y;
  check("il 1000° numero dell'anno è «…-1000» (nessun troncamento) e non collide con il 100°",
    nums[0] === `TST-${romeYear}-999` && nums[1] === `TST-${romeYear}-1000` && nums[2] === `TST-${romeYear}-1001` && nums[1] !== `TST-${romeYear}-100`,
    nums.join(", "));

  // --- Storage ---------------------------------------------------------------------------
  console.log("\nStorage");
  const linked = `${ORG}/generale/verifica-collegato.pdf`;
  const loose = `${ORG}/generale/verifica-libero.pdf`;
  await as("admin");
  await db.query("insert into documents (organization_id, name, category, date, file_name, storage_path) values ($1, 'Verifica', 'altro', current_date, 'v.pdf', $2)", [ORG, linked]);
  await db.exec("reset role");
  await db.query("insert into storage.objects (bucket_id, name) values ('documents', $1), ('documents', $2)", [linked, loose]);
  await as("admin");
  check("file collegato a un documento: non cancellabile finché esiste il documento", denied(await touched("delete from storage.objects where name = $1", [linked])));
  check("file non collegato: cancellabile dal titolare", (await touched("delete from storage.objects where name = $1", [loose])) === 1);

  // --- Funzioni eseguibili da anon ----------------------------------------------------------
  console.log("\nPrivilegi delle funzioni");
  await db.exec("reset role");
  const anonFns = (await db.query<{ f: string }>(
    "select p.oid::regprocedure::text as f from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute') order by 1")).rows
    .map((r) => r.f).filter((f) => !ANON_FUNCTION_WHITELIST.includes(f));
  check("anon: nessuna funzione di public eseguibile (whitelist vuota)", anonFns.length === 0, anonFns.join(", "));
  const internal = ["_post_movement(uuid,jsonb)", "_fail(text,text)", "_op_key(text,text)", "_lock_products(uuid,uuid[])",
    "next_document_number(uuid,text,text)", "_site_warehouse(uuid,uuid)", "guard_ledger_immutable()"];
  const exposed = [];
  for (const f of internal) {
    if ((await one<{ ok: boolean }>("select has_function_privilege('authenticated', $1::regprocedure, 'execute') as ok", [`public.${f}`]))!.ok) exposed.push(f);
  }
  check("authenticated: funzioni interne non eseguibili", exposed.length === 0, exposed.join(", "));
}

// =============================================================================
// Pacchetto 4a (migrazione 0008): save_daily_report
// =============================================================================
async function saveReportChecks({ db, one, as, fails }: Pick<Ctx, "db" | "one" | "as" | "fails">) {
  console.log("\nRapportino salvato con save_daily_report");
  const code = (msg: string | null) => (msg === null ? "nessun errore" : (/(EC_[A-Z]+)/.exec(msg)?.[1] ?? msg));
  const count = async (sql: string, params: unknown[] = []) => (await one<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params))!.n;
  const save = async (p: Record<string, unknown>) =>
    (await one<{ r: { id: string; number: string; created: boolean } }>("select public.save_daily_report($1::jsonb) as r", [JSON.stringify(p)]))!.r;
  const saveFails = (p: Record<string, unknown>) => fails("select public.save_daily_report($1::jsonb)", [JSON.stringify(p)]);

  await db.exec("reset role");
  const productCem = (await one<{ id: string }>("select id from products where sku = 'CEM-001'"))!.id;
  const lucaEmp = (await one<{ id: string }>("select employee_id as id from profiles where id = $1", [USERS.luca.profile]))!.id;
  const lucaSite = (await one<{ id: string }>("select id from sites where foreman_id = $1 and deleted_at is null order by id limit 1", [lucaEmp]))!.id;
  const foreignSite = (await one<{ id: string }>(
    "select id from sites where organization_id = $1 and deleted_at is null and foreman_id is distinct from $2 order by id limit 1", [ORG, lucaEmp]))!.id;
  const activity = await one<{ id: string }>("select id from activities where site_id = $1 limit 1", [lucaSite]);
  const otherActivity = await one<{ id: string }>("select id from activities where site_id <> $1 limit 1", [lucaSite]);

  const reportId = randomUUID();
  const workId = randomUUID();
  const matMag = randomUUID();
  const matCant = randomUUID();
  const base = {
    id: reportId, site_id: lucaSite, date: "2026-12-01", weather: "sereno", temperature: "7.5",
    problems: "", delays: "", notes: "Verifica 0008", incident: { occurred: false, description: "" },
    workers: [{ employee_id: EMP_GIUSEPPE, hours: "8" }],
    works: [{ id: workId, description: "Getto", activity_id: activity?.id ?? null, quantity: "2.5", unit: "m³" }],
    materials: [
      { id: matMag, product_id: productCem, quantity: "2", source: "magazzino", warehouse_id: WH_CENTRAL },
      { id: matCant, product_id: productCem, quantity: "1", source: "cantiere", warehouse_id: null },
    ],
  };

  await as("luca");
  const first = await save(base);
  const header = await one<{ number: string; status: string; author_id: string }>("select number, status, author_id from daily_reports where id = $1", [reportId]);
  check("crea la bozza con gli id del client: numero assegnato dal server, autore e stato non scelti dal client",
    first.created && /^RAP-\d{4}-\d+$/.test(first.number) && header?.status === "bozza" && header.author_id === USERS.luca.profile,
    JSON.stringify({ first, header }));
  const again = await save(base);
  const rows = async () => ({
    reports: await count("select 1 from daily_reports where id = $1", [reportId]),
    workers: await count("select 1 from daily_report_workers where report_id = $1", [reportId]),
    works: await count("select 1 from daily_report_works where report_id = $1", [reportId]),
    materials: await count("select 1 from daily_report_materials where report_id = $1", [reportId]),
  });
  const afterAgain = await rows();
  check("reinvio identico: stesso rapportino, nessuna riga duplicata",
    !again.created && again.number === first.number && JSON.stringify(afterAgain) === JSON.stringify({ reports: 1, workers: 1, works: 1, materials: 2 }),
    JSON.stringify({ again, afterAgain }));

  const edited = { ...base, notes: "Modificato", workers: [{ employee_id: EMP_GIUSEPPE, hours: "6.5" }, { employee_id: EMP_ANDREA, hours: "4" }],
    materials: [{ ...base.materials[0], quantity: "3" }] };
  await save(edited);
  const ed = await one<{ notes: string; h: string; m: number; q: string }>(
    `select r.notes, (select sum(hours) from daily_report_workers where report_id = r.id)::text as h,
            (select count(*)::int from daily_report_materials where report_id = r.id) as m,
            (select quantity::text from daily_report_materials where id = $2) as q
     from daily_reports r where r.id = $1`, [reportId, matMag]);
  check("modifica della bozza: testata, operai e materiali aggiornati, riga tolta eliminata",
    ed?.notes === "Modificato" && Number(ed.h) === 10.5 && ed.m === 1 && Number(ed.q) === 3, JSON.stringify(ed));

  const bad = await saveFails({ ...edited, materials: [...edited.materials, { id: randomUUID(), product_id: productCem, quantity: "-1", source: "magazzino", warehouse_id: WH_CENTRAL }], notes: "Non deve restare" });
  const notesAfter = (await one<{ notes: string }>("select notes from daily_reports where id = $1", [reportId]))!.notes;
  check("atomicità: un errore sull'ultima riga non lascia modifiche a metà", code(bad) === "EC_DATI" && notesAfter === "Modificato", `${bad} | ${notesAfter}`);
  check("quantità e ore non valide rifiutate",
    code(await saveFails({ ...edited, workers: [{ employee_id: EMP_GIUSEPPE, hours: "17" }] })) === "EC_DATI"
    && code(await saveFails({ ...edited, materials: [{ ...edited.materials[0], quantity: "1.2345" }] })) === "EC_DATI"
    && code(await saveFails({ ...edited, workers: [{ employee_id: EMP_GIUSEPPE, hours: "4" }, { employee_id: EMP_GIUSEPPE, hours: "4" }] })) === "EC_DATI");
  if (otherActivity) {
    check("attività di un altro cantiere rifiutata",
      code(await saveFails({ ...edited, works: [{ ...base.works[0], activity_id: otherActivity.id }] })) === "EC_DATI");
  }
  check("cantiere non accessibile al capocantiere: EC_PERMESSO",
    code(await saveFails({ ...base, id: randomUUID(), site_id: foreignSite, materials: [] })) === "EC_PERMESSO");

  await as("giuseppe");
  check("operaio: EC_PERMESSO", code(await saveFails({ ...base, id: randomUUID(), materials: [] })) === "EC_PERMESSO");
  await as("andrea");
  check("bozza di un altro autore: EC_PERMESSO", code(await saveFails({ ...edited, site_id: lucaSite })) === "EC_PERMESSO");
  await as("admin");
  check("titolare: la bozza del capocantiere non diventa sua (EC_PERMESSO)", code(await saveFails(edited)) === "EC_PERMESSO");
  await as(null);
  await db.exec("set role anon");
  check("anon: non esegue save_daily_report", (await saveFails(base)) !== null);

  // Invio: scarica la riga «magazzino»; poi il rapportino non si modifica più.
  await as("luca");
  await one("select public.submit_daily_report($1)", [reportId]);
  const posted = await one<{ status: string; mov: string | null }>(
    "select r.status, m.movement_id as mov from daily_reports r join daily_report_materials m on m.report_id = r.id where r.id = $1 and m.id = $2", [reportId, matMag]);
  check("submit_daily_report dopo il salvataggio: inviato e materiale scaricato", posted?.status !== "bozza" && posted?.mov != null, JSON.stringify(posted));
  check("rapportino già inviato: EC_STATO", code(await saveFails(edited)) === "EC_STATO");

  // Respinto: si riapre e si salva; le righe già scaricate restano come sono.
  await as("admin");
  await one("select public.review_daily_report($1, 'respingi', 'Verifica 0008')", [reportId]);
  await as("luca");
  const reopened = await save({ ...edited, notes: "Corretto" });
  const st = (await one<{ status: string }>("select status from daily_reports where id = $1", [reportId]))!.status;
  check("respinto: il salvataggio lo riapre come bozza", !reopened.created && st === "bozza", st);
  check("riga già scaricata modificata: EC_STATO",
    code(await saveFails({ ...edited, materials: [{ ...edited.materials[0], quantity: "5" }] })) === "EC_STATO");
  check("riga già scaricata rimossa: EC_STATO", code(await saveFails({ ...edited, materials: [] })) === "EC_STATO");
  const movs = await count("select 1 from daily_report_materials where report_id = $1 and movement_id is not null", [reportId]);
  check("righe scaricate intatte dopo i rifiuti", movs === 1, String(movs));
  await db.exec("reset role");
  const audit = await count("select 1 from audit_logs where entity_id = $1 and action like 'rapportino.%'", [reportId]);
  check("audit di creazione, modifiche e riapertura", audit >= 4, String(audit));

  // --- Articoli: insert/update diretti (scheda articolo, senza chiedere la riga indietro) ------------------
  console.log("\nArticoli dalla scheda del titolare");
  const newProduct = randomUUID();
  const insertProduct = "insert into products (id, organization_id, sku, name, category, description, unit, min_stock, unit_cost, supplier_id, location, active) values ($1, $2, $3, 'Articolo verifica 0008', 'varie', '', 'pz', 0, 12.5, null, '', true)";
  await as("luca");
  check("capocantiere: non crea articoli", (await fails(insertProduct, [randomUUID(), ORG, "VER-CAPO"])) !== null);
  await as("admin");
  const created = await fails(insertProduct, [newProduct, ORG, "VER-0008"]);
  const deactivated = await fails("update products set name = 'Articolo verifica (mod.)', unit_cost = 13, active = false where id = $1", [newProduct]);
  const costRow = await one<{ c: string }>("select unit_cost::text as c from public.product_costs() where product_id = $1", [newProduct]);
  check("titolare: crea, modifica (costo compreso) e disattiva un articolo senza leggere unit_cost dalla tabella",
    created === null && deactivated === null && Number(costRow?.c) === 13, `${created} | ${deactivated} | ${costRow?.c}`);
  check("titolare: articolo di un'altra organizzazione rifiutato", (await fails(insertProduct, [randomUUID(), ORG_B, "VER-ALTRA"])) !== null);
  check("titolare: gli articoli non si cancellano", (await fails("delete from products where id = $1", [newProduct])) !== null);
  await db.exec("reset role");
}

// =============================================================================
// Migrazione 0009: budget, importo contrattuale e costo giornaliero dei mezzi riservati
// =============================================================================

async function economicChecks({ db, one, as }: Pick<Ctx, "db" | "one" | "as" | "fails">) {
  console.log("\nDati economici di cantieri e mezzi (0009)");
  /** Codice SQLSTATE dell'errore (42501 = privilegio mancante), oppure EC_* dal messaggio; null se eseguita. */
  const sqlError = async (sql: string, params: unknown[] = []) => {
    try {
      await db.query(sql, params);
      return null;
    } catch (e) {
      const err = e as { code?: string; message: string };
      return /^(EC_[A-Z]+)/.exec(err.message)?.[1] ?? err.code ?? err.message;
    }
  };
  const touched = async (sql: string, params: unknown[] = []) => {
    try {
      return (await one<{ n: number }>(`with t as (${sql} returning id) select count(*)::int as n from t`, params))!.n;
    } catch {
      return -1;
    }
  };
  const count = async (sql: string, params: unknown[] = []) => (await one<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params))!.n;

  // Struttura: privilegi effettivi e funzioni
  await db.exec("reset role");
  const priv = (await one<{ readable: boolean; definer: boolean; anon: boolean }>(`
    select (has_column_privilege('authenticated', 'public.sites', 'budget', 'SELECT')
            or has_column_privilege('authenticated', 'public.sites', 'contract_value', 'SELECT')
            or has_column_privilege('authenticated', 'public.equipment', 'daily_cost', 'SELECT')
            or has_column_privilege('anon', 'public.sites', 'budget', 'SELECT')
            or has_column_privilege('anon', 'public.sites', 'contract_value', 'SELECT')
            or has_column_privilege('anon', 'public.equipment', 'daily_cost', 'SELECT')) as readable,
           (select bool_and(p.prosecdef and p.proconfig @> array['search_path=public'])
              from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('site_financials', 'equipment_costs')) as definer,
           (has_function_privilege('anon', 'public.site_financials()', 'EXECUTE')
            or has_function_privilege('anon', 'public.equipment_costs()', 'EXECUTE')) as anon`))!;
  check("colonne economiche non leggibili da authenticated né da anon (privilegi effettivi)", !priv.readable);
  check("site_financials ed equipment_costs: SECURITY DEFINER, search_path fisso, non eseguibili da anon", priv.definer && !priv.anon);

  const seedSites = (await db.query<{ id: string; budget: string; contract_value: string | null }>(
    "select id, budget::text, contract_value::text from sites where organization_id = $1 order by id", [ORG])).rows;
  const seedEquipment = (await db.query<{ id: string; daily_cost: string }>(
    "select id, daily_cost::text from equipment where organization_id = $1 order by id", [ORG])).rows;
  const lucaSite = (await one<{ id: string }>(
    "select s.id from sites s join profiles p on p.employee_id = s.foreman_id where p.id = $1 order by s.id limit 1", [USERS.luca.profile]))!.id;
  const anyEquipment = seedEquipment[0].id;

  // Capocantiere e operaio: nessuna lettura, nemmeno indiretta, e nessuna scrittura
  const denied: [string, string][] = [
    ["select budget", "select budget from sites"],
    ["select contract_value", "select contract_value from sites"],
    ["select * su sites", "select * from sites"],
    ["filtro su budget", "select id from sites where budget > 0"],
    ["filtro su contract_value", "select id from sites where contract_value is null"],
    ["ordinamento su budget", "select id from sites order by budget"],
    ["ordinamento su contract_value", "select id from sites order by contract_value"],
    ["join da un'altra tabella", "select s.budget from daily_reports r join sites s on s.id = r.site_id"],
    ["returning di un update", "update sites set notes = notes where false returning budget"],
    ["select daily_cost", "select daily_cost from equipment"],
    ["select * su equipment", "select * from equipment"],
    ["filtro su daily_cost", "select id from equipment where daily_cost > 0"],
    ["ordinamento su daily_cost", "select id from equipment order by daily_cost"],
  ];
  for (const who of ["luca", "giuseppe"] as const) {
    const role = who === "luca" ? "capocantiere" : "operaio";
    await as(who);
    const results = await Promise.all(denied.map(async ([label, sql]) => [label, await sqlError(sql)] as const));
    const wrong = results.filter(([, e]) => e !== "42501");
    check(`${role}: 42501 su budget, contract_value e daily_cost (select, *, filtri, ordinamenti, join, returning)`,
      wrong.length === 0, wrong.map(([l, e]) => `${l}: ${e ?? "eseguita"}`).join(" | "));
    const fn = [await sqlError("select * from public.site_financials()"), await sqlError("select * from public.equipment_costs()")];
    check(`${role}: site_financials ed equipment_costs rifiutate (EC_PERMESSO)`, fn.every((e) => e === "EC_PERMESSO"), fn.join(" | "));
    const writes = [
      await touched("update sites set budget = 1, contract_value = 1 where id = $1", [lucaSite]),
      await touched("update equipment set daily_cost = 1 where id = $1", [anyEquipment]),
    ];
    check(`${role}: non modifica budget, importo contrattuale né costo giornaliero`, writes.every((n) => n <= 0), writes.join(", "));
    check(`${role}: non crea cantieri né mezzi`,
      (await sqlError(`insert into sites (organization_id, code, name, client, address, city, start_date, expected_end_date, budget)
                       values ($1, 'VER-NO', 'No', 'No', 'No', 'No', current_date, current_date + 1, 1)`, [ORG])) !== null
      && (await sqlError("insert into equipment (organization_id, code, name, category, daily_cost) values ($1, 'VER-NO', 'No', 'utensili', 1)", [ORG])) !== null);
  }
  await as("luca");
  check("capocantiere: legge i dati operativi dei propri cantieri (colonne esplicite)",
    (await sqlError("select id, code, name, status, progress, foreman_id, expected_end_date from sites")) === null
      && (await count("select id from sites")) === 3);
  check("capocantiere: legge le informazioni operative dei mezzi (colonne esplicite)",
    (await sqlError("select id, code, name, category, status, site_id, responsible_id, next_maintenance from equipment")) === null);
  check("capocantiere: aggiorna ancora stato e avanzamento del proprio cantiere",
    (await sqlError("select public.update_site_status($1, 'attivo', 40)", [lucaSite])) === null);
  await as("giuseppe");
  check("operaio: legge i dati operativi del proprio cantiere",
    (await sqlError("select id, code, name, status, progress from sites")) === null && (await count("select id from sites")) >= 1);

  // anon
  await as(null);
  await db.exec("set role anon");
  check("anon: nessun accesso a colonne e funzioni economiche",
    (await sqlError("select budget from sites")) !== null && (await sqlError("select * from public.site_financials()")) !== null
      && (await sqlError("select * from public.equipment_costs()")) !== null);

  // Titolare: nessuna lettura diretta, lettura con le RPC, scritture con return=minimal
  await as("admin");
  check("titolare: nemmeno lui legge budget e daily_cost direttamente dalla tabella",
    (await sqlError("select budget from sites")) === "42501" && (await sqlError("select daily_cost from equipment")) === "42501");
  const fin = (await db.query<{ site_id: string; budget: string; contract_value: string | null }>(
    "select site_id, budget::text, contract_value::text from public.site_financials()")).rows;
  const eqc = (await db.query<{ equipment_id: string; daily_cost: string }>(
    "select equipment_id, daily_cost::text from public.equipment_costs()")).rows;
  const sameSites = fin.length === seedSites.length && seedSites.every((s, i) =>
    fin[i].site_id === s.id && Number(fin[i].budget) === Number(s.budget)
      && (s.contract_value === null ? fin[i].contract_value === null : Number(fin[i].contract_value) === Number(s.contract_value)));
  const sameEquipment = eqc.length === seedEquipment.length && seedEquipment.every((e, i) =>
    eqc[i].equipment_id === e.id && Number(eqc[i].daily_cost) === Number(e.daily_cost));
  check("titolare: site_financials ed equipment_costs restituiscono tutti i valori esistenti (NULL compresi)",
    sameSites && sameEquipment && seedSites.some((s) => s.contract_value === null),
    `cantieri ${fin.length}/${seedSites.length}, mezzi ${eqc.length}/${seedEquipment.length}`);

  const newSite = randomUUID();
  const newEquipment = randomUUID();
  const created = [
    await sqlError(`insert into sites (id, organization_id, code, name, client, address, city, start_date, expected_end_date, budget, contract_value)
                    values ($1, $2, 'VER-0009', 'Cantiere verifica 0009', 'Cliente', 'Via Prova 1', 'Torino', current_date, current_date + 90, 120000, 150000)`,
      [newSite, ORG]),
    await sqlError("insert into equipment (id, organization_id, code, name, category, daily_cost) values ($1, $2, 'VER-0009', 'Mezzo verifica 0009', 'macchinari', 85)",
      [newEquipment, ORG]),
  ];
  const updated = [
    await sqlError("update sites set budget = 125000, contract_value = null, name = 'Cantiere verifica 0009 (mod.)' where id = $1", [newSite]),
    await sqlError("update equipment set daily_cost = 90, notes = 'mod.' where id = $1", [newEquipment]),
  ];
  const siteRow = await one<{ budget: string; contract_value: string | null }>(
    "select budget::text, contract_value::text from public.site_financials() where site_id = $1", [newSite]);
  const eqRow = await one<{ daily_cost: string }>("select daily_cost::text from public.equipment_costs() where equipment_id = $1", [newEquipment]);
  check("titolare: crea e modifica cantieri e mezzi (valori economici compresi) senza rileggere le righe",
    [...created, ...updated].every((e) => e === null), [...created, ...updated].join(" | "));
  check("titolare: rilegge i valori modificati con le RPC",
    Number(siteRow?.budget) === 125000 && siteRow?.contract_value === null && Number(eqRow?.daily_cost) === 90,
    `${siteRow?.budget} / ${siteRow?.contract_value} / ${eqRow?.daily_cost}`);
  check("titolare: cantiere e mezzo di un'altra organizzazione rifiutati",
    (await sqlError(`insert into sites (organization_id, code, name, client, address, city, start_date, expected_end_date, budget)
                     values ($1, 'VER-ALTRA', 'Altra', 'Altra', 'Altra', 'Altra', current_date, current_date + 1, 1)`, [ORG_B])) !== null
      && (await sqlError("insert into equipment (organization_id, code, name, category, daily_cost) values ($1, 'VER-ALTRA', 'Altra', 'utensili', 1)", [ORG_B])) !== null);

  // Titolare di un'altra organizzazione: solo i propri valori
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [ORG_B_ADMIN]);
  await db.exec("set role authenticated");
  const foreign = [
    await count("select 1 from public.site_financials() f where f.site_id = any($1::uuid[])", [seedSites.map((s) => s.id)]),
    await count("select 1 from public.equipment_costs() f where f.equipment_id = any($1::uuid[])", [seedEquipment.map((e) => e.id)]),
  ];
  check("titolare di un'altra organizzazione: nessun valore economico della prima", foreign.every((n) => n === 0), foreign.join(", "));
  await db.exec("reset role");
}

// =============================================================================
// Migrazione 0010: privacy per ruolo su attività, profili, mezzi e assegnamenti
// =============================================================================
// Ogni controllo intercetta i propri errori: senza la 0010 (controprova) i controlli risultano ✗, la verifica
// non si interrompe.

const SITE_CAPANNONE = "de000000-0003-4000-8000-000000000003";
const SITE_BIANCHI = "de000000-0003-4000-8000-000000000004";
const EMP_LUCA = "de000000-0002-4000-8000-000000000001";
const EMP_MATTEO = "de000000-0002-4000-8000-000000000008";
const EQ = (n: number) => `de000000-000b-4000-8000-00000000000${n}`;
const EQ_BET = EQ(1);
const EQ_ESC = EQ(3);
const EQ_FUR = EQ(4);
const EQ_PON = EQ(2);
const EQ_GRU = EQ(7);

async function privacyChecks({ db, one, as }: Pick<Ctx, "db" | "one" | "as" | "fails">) {
  console.log("\nPrivacy per ruolo (0010)");
  const sqlError = async (sql: string, params: unknown[] = []) => {
    try {
      await db.query(sql, params);
      return null;
    } catch (e) {
      const err = e as { code?: string; message: string };
      return /^(EC_[A-Z]+)/.exec(err.message)?.[1] ?? err.code ?? err.message;
    }
  };
  /** Righe restituite; -1 se la query fallisce (così un errore non passa per «0 righe»). */
  const rows = async (sql: string, params: unknown[] = []) => {
    try {
      return (await db.query(sql, params)).rows.length;
    } catch {
      return -1;
    }
  };
  const ids = async (sql: string, params: unknown[] = []) => {
    try {
      return (await db.query<{ id: string }>(sql, params)).rows.map((r) => r.id).sort();
    } catch (e) {
      return [`errore: ${(e as Error).message}`];
    }
  };
  const same = (a: string[], b: string[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

  // Riferimenti calcolati come proprietario (senza RLS)
  await db.exec("reset role");
  const total = (await one<{ a: number; p: number; e: number; ea: number; people: number }>(`
    select (select count(*) from activities where organization_id = $1)::int a,
           (select count(*) from profiles where organization_id = $1)::int p,
           (select count(*) from equipment where organization_id = $1)::int e,
           (select count(*) from equipment_assignments where organization_id = $1)::int ea,
           ((select count(*) from profiles where organization_id = $1)
            + (select count(*) from employees e where organization_id = $1
                 and not exists (select 1 from profiles p where p.employee_id = e.id)))::int people`, [ORG]))!;
  const activitiesOf = async (where: string, params: unknown[]) =>
    (await db.query<{ id: string }>(`select id from activities where organization_id = $1 and ${where}`, [ORG, ...params])).rows.map((r) => r.id);
  const lucaSites = (await db.query<{ id: string }>("select id from sites where foreman_id = $1", [EMP_LUCA])).rows.map((r) => r.id);
  const lucaActs = await activitiesOf("site_id = any($2::uuid[])", [lucaSites]);
  const andreaActs = await activitiesOf("site_id in (select id from sites where foreman_id = $2)", [EMP_ANDREA]);
  const giuseppeActs = await activitiesOf(
    "assignee_id = $2 and site_id = (select site_id from employees where id = $2)", [EMP_GIUSEPPE]);
  const colleagueAct = (await activitiesOf(
    "site_id = (select site_id from employees where id = $2) and assignee_id is distinct from $2", [EMP_GIUSEPPE]))[0];
  // Storico completo dei mezzi di cui Luca è responsabile: un'assegnazione chiusa del furgone su un cantiere di
  // Andrea (Luca la vede perché è responsabile del mezzo, Andrea perché il cantiere è suo).
  const furHistory = randomUUID();
  await db.query(`insert into equipment_assignments (id, organization_id, equipment_id, site_id, responsible_id, start_date, end_date, note)
                  values ($1, $2, $3, $4, $5, current_date - 40, current_date - 30, 'verifica 0010')`,
  [furHistory, ORG, EQ_FUR, SITE_CONDOMINIO, EMP_LUCA]);
  // Mezzo di Matteo (non di Luca) sul cantiere di Andrea, con storico: invisibile a Luca.
  const gruOther = randomUUID();
  await db.query(`insert into equipment_assignments (id, organization_id, equipment_id, site_id, responsible_id, start_date, end_date, note)
                  values ($1, $2, $3, $4, $5, current_date - 20, current_date - 10, 'verifica 0010')`,
  [gruOther, ORG, EQ_GRU, SITE_CONDOMINIO, EMP_MATTEO]);
  const eaIds = async (where: string, params: unknown[] = []) =>
    (await db.query<{ id: string }>(`select id from equipment_assignments where organization_id = $1 and ${where}`, [ORG, ...params])).rows.map((r) => r.id);
  const lucaEa = await eaIds("(site_id = any($2::uuid[]) or equipment_id = $3)", [lucaSites, EQ_FUR]);
  const andreaEa = await eaIds("site_id in (select id from sites where foreman_id = $2)", [EMP_ANDREA]);

  // D7: responsabile del mezzo = equipment.responsible_id. Nel database nessun trigger o RPC lo allinea
  // all'assegnazione aperta (in modalità Supabase l'assegnazione non è ancora collegata): si controlla che i dati
  // siano coerenti, così un disallineamento introdotto a mano non passa inosservato.
  const misaligned = await rows(`select 1 from equipment e join equipment_assignments a on a.equipment_id = e.id and a.end_date is null
                                  where a.responsible_id is distinct from e.responsible_id or a.site_id is distinct from e.site_id`);
  check("mezzi: responsabile e cantiere coerenti con l'assegnazione aperta", misaligned === 0, String(misaligned));

  // Realtime: nessuna di queste tabelle è pubblicata (in PGlite non esiste supabase_realtime; sul progetto la
  // stessa query è nei passi di rilascio, docs/collaudo-supabase.md §8).
  const published = await rows(
    "select 1 from pg_publication_tables where schemaname = 'public' and tablename in ('activities', 'profiles', 'employees', 'equipment', 'equipment_assignments', 'sites')");
  check("Realtime: attività, profili, dipendenti, cantieri e mezzi non pubblicati (nessun canale oltre la RLS)", published === 0, String(published));

  // --- Attività ------------------------------------------------------------------------------------
  await as("giuseppe");
  check("operaio: legge solo le attività assegnate a lui",
    same(await ids("select id from activities"), giuseppeActs) && giuseppeActs.length > 0, `${giuseppeActs.length} attese`);
  check("operaio: nessuna attività dei colleghi né non assegnata, anche con filtri",
    (await rows("select id from activities where id = $1", [colleagueAct])) === 0
      && (await rows("select id from activities where assignee_id is distinct from $1", [EMP_GIUSEPPE])) === 0
      && (await rows("select id from activities where assignee_id is null")) === 0);
  check("operaio: aggiorna ancora l'avanzamento delle proprie attività (RPC)",
    (await sqlError("select public.update_activity_progress($1, 'in_corso', 50, 0)", [giuseppeActs[0]])) === null);
  check("operaio: non aggiorna attività dei colleghi (RPC) né direttamente",
    (await sqlError("select public.update_activity_progress($1, 'in_corso', 50, 0)", [colleagueAct])) !== null
      && (await rows("update activities set progress = 1 where id = $1 returning id", [giuseppeActs[0]])) <= 0);
  await as("luca");
  check("capocantiere: tutte le attività dei cantieri che gestisce, nessuna degli altri",
    same(await ids("select id from activities"), lucaActs) && (await rows("select id from activities where site_id = $1", [SITE_CONDOMINIO])) === 0,
    `${lucaActs.length} attese`);
  check("capocantiere: crea e modifica ancora attività dei suoi cantieri",
    (await sqlError(`insert into activities (organization_id, site_id, title, category, start_date, due_date)
                     values ($1, $2, 'Attività verifica 0010', 'varie', current_date, current_date + 1)`, [ORG, SITE_CAPANNONE])) === null
      && (await rows("update activities set notes = 'verifica 0010' where id = $1 returning id", [lucaActs[0]])) === 1);
  await as("andrea");
  check("altro capocantiere: solo le attività dei suoi cantieri", same(await ids("select id from activities"), andreaActs));
  await as("admin");
  check("titolare: tutte le attività dell'organizzazione", (await rows("select id from activities")) === total.a + 1, String(total.a + 1));

  // --- Profili e people_directory --------------------------------------------------------------------
  for (const who of ["luca", "giuseppe"] as const) {
    const role = who === "luca" ? "capocantiere" : "operaio";
    await as(who);
    check(`${role}: legge solo il proprio profilo (anche con filtri sugli altri)`,
      same(await ids("select id from profiles"), [USERS[who].profile])
        && (await rows("select id from profiles where role = 'admin'")) === 0
        && (await rows("select email from profiles where id = $1", [USERS.admin.profile])) === 0);
    const dir = await rows("select * from public.people_directory()");
    check(`${role}: people_directory restituisce i nomi di tutta l'organizzazione, dipendenti senza account compresi`,
      dir === total.people, `${dir}/${total.people}`);
  }
  await as("giuseppe");
  const named = await one<{ n: string }>("select display_name as n from public.people_directory() where employee_id = $1", [EMP_MATTEO]).catch(() => undefined);
  check("operaio: people_directory dà il nome di un collega senza account", /^Matteo \S+/.test(named?.n ?? ""), named?.n ?? "");
  await as("admin");
  check("titolare: legge tutti i profili dell'organizzazione", (await rows("select id from profiles")) === total.p, String(total.p));
  await db.exec("reset role");
  const dirCols = (await db.query<{ c: string }>(`
    select unnest(p.proargnames) as c from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = 'people_directory'`).catch(() => ({ rows: [] as { c: string }[] }))).rows.map((r) => r.c);
  check("people_directory: solo profile_id, employee_id, display_name, role (niente email, telefono, costi, note)",
    same(dirCols, ["profile_id", "employee_id", "display_name", "role"]), dirCols.join(", "));
  // Profilo disattivato: nessun nome
  await db.query("update profiles set active = false where id = $1", [USERS.andrea.profile]);
  await as("andrea");
  check("profilo disattivato: people_directory rifiutata (EC_PERMESSO)", (await sqlError("select * from public.people_directory()")) === "EC_PERMESSO");
  await db.exec("reset role");
  await db.query("update profiles set active = true where id = $1", [USERS.andrea.profile]);

  // --- Mezzi e assegnamenti ------------------------------------------------------------------------------
  await as("giuseppe");
  const gEq = [
    await rows("select id from equipment"),
    await rows("select id from equipment where responsible_id = $1", [EMP_GIUSEPPE]),
    await rows("select id from equipment where site_id = $1", [SITE_VILLA]),
    await rows("select e.id from equipment e join equipment_assignments a on a.equipment_id = e.id"),
    await rows("select id from equipment_assignments"),
    await rows("select id from equipment_assignments where responsible_id = $1", [EMP_GIUSEPPE]),
    await rows("select a.id from equipment_assignments a join sites s on s.id = a.site_id"),
  ];
  check("operaio: 0 mezzi e 0 assegnamenti, anche con filtri e join (anche quelli di cui è responsabile)",
    gEq.every((n) => n === 0), gEq.join(", "));
  check("operaio: can_access_equipment falso anche sul mezzo di cui è responsabile",
    (await one<{ ok: boolean }>("select public.can_access_equipment($1) as ok", [EQ_BET]).catch(() => undefined))?.ok === false);
  await as("luca");
  check("capocantiere: mezzi dei suoi cantieri e quelli di cui è responsabile (furgone in deposito), non gli altri",
    same(await ids("select id from equipment"), [EQ_BET, EQ_ESC, EQ_FUR])
      && (await rows("select id from equipment where id in ($1, $2)", [EQ_PON, EQ_GRU])) === 0);
  check("capocantiere: assegnamenti dei suoi cantieri e storico completo dei mezzi di cui è responsabile",
    same(await ids("select id from equipment_assignments"), lucaEa) && lucaEa.includes(furHistory) && !lucaEa.includes(gruOther),
    `${lucaEa.length} attesi`);
  check("capocantiere: nessun assegnamento di altri cantieri, anche con filtri e join",
    (await rows("select id from equipment_assignments where id = $1", [gruOther])) === 0
      && (await rows("select a.id from equipment_assignments a where a.equipment_id = $1", [EQ_PON])) === 0);
  check("capocantiere: non scrive mezzi né assegnamenti",
    (await rows("update equipment set notes = 'x' where id = $1 returning id", [EQ_FUR])) <= 0
      && (await sqlError("insert into equipment_assignments (organization_id, equipment_id, site_id, start_date) values ($1, $2, $3, current_date)",
        [ORG, EQ_FUR, SITE_BIANCHI])) !== null);
  await as("andrea");
  check("altro capocantiere: solo i mezzi e gli assegnamenti dei suoi cantieri",
    same(await ids("select id from equipment"), [EQ_PON]) && same(await ids("select id from equipment_assignments"), andreaEa) && andreaEa.includes(furHistory),
    `mezzi ${(await ids("select id from equipment")).join(" ")} | assegnamenti ${(await ids("select id from equipment_assignments")).length}/${andreaEa.length}`);
  await as("admin");
  check("titolare: tutti i mezzi e tutti gli assegnamenti",
    (await rows("select id from equipment")) === total.e && (await rows("select id from equipment_assignments")) === total.ea + 2);

  // --- anon e altra organizzazione -------------------------------------------------------------------------
  await as(null);
  await db.exec("set role anon");
  check("anon: nessun accesso a attività, profili, mezzi, assegnamenti e people_directory",
    (await Promise.all([
      sqlError("select id from activities"), sqlError("select id from profiles"), sqlError("select id from equipment"),
      sqlError("select id from equipment_assignments"), sqlError("select * from public.people_directory()"),
    ])).every((e) => e !== null));
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [ORG_B_ADMIN]);
  await db.exec("set role authenticated");
  const foreign = [
    await rows("select id from activities where organization_id = $1", [ORG]),
    await rows("select id from profiles where organization_id = $1", [ORG]),
    await rows("select id from equipment where organization_id = $1", [ORG]),
    await rows("select id from equipment_assignments where organization_id = $1", [ORG]),
    await rows("select 1 from public.people_directory() d where d.profile_id = $1 or d.employee_id = $2", [USERS.admin.profile, EMP_MATTEO]),
  ];
  check("titolare di un'altra organizzazione: nessuna riga e nessun nome della prima", foreign.every((n) => n === 0), foreign.join(", "));
  await db.exec("reset role");
}

// =============================================================================
// Migrazione 0011: dipendenti, assegnazioni ai cantieri, assegnatari e presenti nel rapportino
// =============================================================================
// Come per la 0010: ogni controllo intercetta i propri errori, così la controprova senza la 0011 segna ✗.

const EMP_PAOLO = "de000000-0002-4000-8000-000000000004";
const EMP_DAVIDE = "de000000-0002-4000-8000-000000000006";

async function employeeChecks({ db, one, as }: Pick<Ctx, "db" | "one" | "as" | "fails">) {
  console.log("\nDipendenti e assegnatari (0011)");
  const sqlError = async (sql: string, params: unknown[] = []) => {
    try {
      await db.query(sql, params);
      return null;
    } catch (e) {
      const err = e as { code?: string; message: string };
      return /^(EC_[A-Z]+)/.exec(err.message)?.[1] ?? err.code ?? err.message;
    }
  };
  const rows = async (sql: string, params: unknown[] = []) => {
    try {
      return (await db.query(sql, params)).rows.length;
    } catch {
      return -1;
    }
  };
  const ids = async (sql: string, params: unknown[] = []) => {
    try {
      return (await db.query<{ id: string }>(sql, params)).rows.map((r) => r.id).sort();
    } catch (e) {
      return [`errore: ${(e as Error).message}`];
    }
  };
  const same = (a: string[], b: string[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
  const saveReport = (siteId: string, workers: string[]) =>
    sqlError("select public.save_daily_report($1::jsonb)", [JSON.stringify({
      id: randomUUID(), site_id: siteId, date: "2026-12-02", weather: "sereno", temperature: "8",
      problems: "", delays: "", notes: "Verifica 0011", incident: { occurred: false, description: "" },
      workers: workers.map((w) => ({ employee_id: w, hours: "8" })), works: [], materials: [],
    })]);

  // Riferimenti come proprietario
  await db.exec("reset role");
  const lucaSites = (await db.query<{ id: string }>("select id from sites where foreman_id = $1", [EMP_LUCA])).rows.map((r) => r.id);
  const empIds = async (where: string, params: unknown[]) =>
    (await db.query<{ id: string }>(`select id from employees where organization_id = $1 and (${where})`, [ORG, ...params])).rows.map((r) => r.id);
  const lucaStaff = await empIds("id = $2 or site_id = any($3::uuid[])", [EMP_LUCA, lucaSites]);
  const andreaStaff = await empIds("id = $2 or site_id in (select id from sites where foreman_id = $2)", [EMP_ANDREA]);
  const allEmployees = await empIds("true", []);
  const statusOf = new Map((await db.query<{ id: string; status: string }>("select id, status from employees where organization_id = $1", [ORG])).rows.map((r) => [r.id, r.status]));
  const saIds = async (where: string, params: unknown[]) =>
    (await db.query<{ id: string }>(`select id from site_assignments where organization_id = $1 and (${where})`, [ORG, ...params])).rows.map((r) => r.id);
  const lucaSa = await saIds("site_id = any($2::uuid[])", [lucaSites]);
  const allSa = await saIds("true", []);
  const bEmployee = randomUUID();
  await db.query("insert into employees (id, organization_id, first_name, last_name) values ($1, $2, 'Esterno', 'Altra impresa')", [bEmployee, ORG_B]);
  const lucaActivity = (await db.query<{ id: string }>(
    "select id from activities where site_id = $1 and assignee_id = $2 limit 1", [SITE_BIANCHI, EMP_GIUSEPPE])).rows[0]?.id;

  const priv = await one<{ hidden: boolean; avail: boolean }>(`
    select not (has_column_privilege('authenticated', 'public.employees', 'status', 'SELECT')
             or has_column_privilege('authenticated', 'public.employees', 'notes', 'SELECT')
             or has_column_privilege('authenticated', 'public.employees', 'hire_date', 'SELECT')
             or has_column_privilege('anon', 'public.employees', 'status', 'SELECT')) as hidden,
           has_column_privilege('authenticated', 'public.employees', 'availability', 'SELECT') as avail`).catch(() => undefined);
  check("employees: status, notes e hire_date non leggibili da authenticated e anon; availability sì", priv?.hidden === true && priv.avail === true);
  const avail = await one<{ ok: boolean }>(`select bool_and(availability = case status when 'attivo' then 'attivo' when 'non_attivo' then 'non_attivo' else 'assente' end) as ok
                                              from employees`).catch(() => undefined);
  check("availability: attivo / assente (ferie e malattia insieme) / non_attivo", avail?.ok === true);

  // --- Righe e colonne per ruolo ------------------------------------------------------------------
  const hidden: [string, string][] = [
    ["status", "select status from employees"],
    ["notes", "select notes from employees"],
    ["hire_date", "select hire_date from employees"],
    ["select *", "select * from employees"],
    ["filtro su status", "select id from employees where status = 'malattia'"],
    ["ordinamento su status", "select id from employees order by status"],
    ["filtro su notes", "select id from employees where notes <> ''"],
  ];
  for (const who of ["luca", "giuseppe", "admin"] as const) {
    const role = who === "luca" ? "capocantiere" : who === "giuseppe" ? "operaio" : "titolare";
    await as(who);
    const res = await Promise.all(hidden.map(async ([l, sql]) => [l, await sqlError(sql)] as const));
    const wrong = res.filter(([, e]) => e !== "42501");
    check(`${role}: 42501 su status, notes e hire_date (anche propri, con filtri e ordinamenti)`, wrong.length === 0,
      wrong.map(([l, e]) => `${l}: ${e ?? "eseguita"}`).join(" | "));
  }
  await as("luca");
  check("capocantiere: legge sé stesso e il personale dei cantieri che gestisce",
    same(await ids("select id from employees"), lucaStaff), `${lucaStaff.length} attesi`);
  check("capocantiere: nessun dipendente di altri cantieri, anche filtrando per id",
    (await rows("select id from employees where id = $1", [EMP_PAOLO])) === 0);
  check("capocantiere: telefono, email e disponibilità del suo personale leggibili",
    (await rows("select id, phone, email, availability from employees where id = $1", [EMP_DAVIDE])) === 1);
  check("capocantiere: employee_private rifiutata (EC_PERMESSO)", (await sqlError("select * from public.employee_private()")) === "EC_PERMESSO");
  check("capocantiere: assegnazioni ai cantieri solo dei suoi cantieri", same(await ids("select id from site_assignments"), lucaSa), `${lucaSa.length} attese`);
  await as("andrea");
  check("altro capocantiere: solo il suo personale", same(await ids("select id from employees"), andreaStaff));
  await as("giuseppe");
  check("operaio: legge solo sé stesso, con la sola disponibilità", same(await ids("select id, availability from employees"), [EMP_GIUSEPPE]));
  check("operaio: employee_private rifiutata e nessuna assegnazione ai cantieri",
    (await sqlError("select * from public.employee_private()")) === "EC_PERMESSO" && (await rows("select id from site_assignments")) === 0);
  await as("admin");
  check("titolare: tutti i dipendenti e tutte le assegnazioni",
    same(await ids("select id from employees"), allEmployees) && same(await ids("select id from site_assignments"), allSa));
  const privRows = await db.query<{ employee_id: string; status: string }>("select employee_id, status from public.employee_private()").catch(() => ({ rows: [] as { employee_id: string; status: string }[] }));
  check("titolare: employee_private restituisce stato, data di assunzione e note di tutti",
    privRows.rows.length === allEmployees.length && privRows.rows.every((r) => statusOf.get(r.employee_id) === r.status));
  const upd = await sqlError("update employees set status = 'malattia', notes = 'Verifica 0011' where id = $1", [EMP_DAVIDE]);
  const after = await one<{ status: string; notes: string }>("select status, notes from public.employee_private() where employee_id = $1", [EMP_DAVIDE]).catch(() => undefined);
  await as("luca");
  const seen = await one<{ a: string }>("select availability as a from employees where id = $1", [EMP_DAVIDE]).catch(() => undefined);
  check("titolare: modifica stato e note senza rileggerli; il capocantiere vede solo «assente»",
    upd === null && after?.status === "malattia" && after.notes === "Verifica 0011" && seen?.a === "assente",
    `${upd} | ${after?.status} | ${seen?.a}`);
  await as("admin");
  await sqlError("update employees set status = 'attivo', notes = '' where id = $1", [EMP_DAVIDE]);

  // --- Assegnatario delle attività ---------------------------------------------------------------
  const insertActivity = (siteId: string, assignee: string | null) =>
    sqlError(`insert into activities (organization_id, site_id, title, category, start_date, due_date, assignee_id)
              values ($1, $2, 'Attività verifica 0011', 'varie', current_date, current_date + 1, $3)`, [ORG, siteId, assignee]);
  await as("luca");
  const okSameSite = await insertActivity(SITE_VILLA, EMP_DAVIDE);
  const okForeman = await insertActivity(SITE_BIANCHI, EMP_LUCA);
  const okNone = await insertActivity(SITE_BIANCHI, null);
  check("assegnatario: personale del cantiere dell'attività, il suo capocantiere o nessuno",
    okSameSite === null && okForeman === null && okNone === null, `${okSameSite} | ${okForeman} | ${okNone}`);
  check("assegnatario: rifiutato chi non lavora nel cantiere dell'attività (EC_DATI), anche se visibile al capocantiere",
    (await insertActivity(SITE_BIANCHI, EMP_GIUSEPPE)) === "EC_DATI" && (await insertActivity(SITE_VILLA, EMP_PAOLO)) === "EC_DATI");
  const villaAct = (await db.query<{ id: string }>("select id from activities where site_id = $1 and assignee_id = $2 limit 1", [SITE_VILLA, EMP_DAVIDE])).rows[0]?.id;
  check("assegnatario: rifiutato anche cambiando assegnatario o cantiere di un'attività esistente",
    (await sqlError("update activities set assignee_id = $2 where id = $1", [villaAct, EMP_PAOLO])) === "EC_DATI"
      && (await sqlError("update activities set site_id = $2 where id = $1", [villaAct, SITE_CAPANNONE])) === "EC_DATI");
  check("assegnatario: le attività esistenti si modificano ancora se assegnatario e cantiere non cambiano",
    lucaActivity !== undefined && (await sqlError("update activities set notes = 'verifica 0011' where id = $1", [lucaActivity])) === null);
  await as("admin");
  check("assegnatario: la regola vale anche per il titolare", (await insertActivity(SITE_BIANCHI, EMP_PAOLO)) === "EC_DATI");

  // --- Presenti nel rapportino ---------------------------------------------------------------------
  await as("luca");
  check("rapportino: il capocantiere indica un operaio di un altro cantiere (prestito)",
    (await saveReport(SITE_VILLA, [EMP_GIUSEPPE, EMP_PAOLO])) === null);
  await db.exec("reset role");
  await db.query("update employees set status = 'non_attivo' where id = $1", [EMP_PAOLO]);
  await as("luca");
  check("rapportino: rifiutato un dipendente non attivo (EC_STATO)", (await saveReport(SITE_VILLA, [EMP_PAOLO])) === "EC_STATO");
  check("rapportino: rifiutato un dipendente di un'altra organizzazione (EC_DATI)", (await saveReport(SITE_VILLA, [bEmployee])) === "EC_DATI");
  await db.exec("reset role");
  await db.query("update employees set status = 'attivo' where id = $1", [EMP_PAOLO]);
  await as("luca");
  check("rapportino: dopo la riattivazione il dipendente si indica di nuovo", (await saveReport(SITE_VILLA, [EMP_PAOLO])) === null);

  // --- anon e altra organizzazione -------------------------------------------------------------------
  await as(null);
  await db.exec("set role anon");
  check("anon: nessun accesso a dipendenti, assegnazioni ed employee_private",
    (await Promise.all([sqlError("select id from employees"), sqlError("select id from site_assignments"), sqlError("select * from public.employee_private()")]))
      .every((e) => e !== null));
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [ORG_B_ADMIN]);
  await db.exec("set role authenticated");
  const foreign = [
    await rows("select id from employees where organization_id = $1", [ORG]),
    await rows("select id from site_assignments where organization_id = $1", [ORG]),
    await rows("select 1 from public.employee_private() p where p.employee_id = any($1::uuid[])", [allEmployees]),
  ];
  check("titolare di un'altra organizzazione: nessun dipendente, assegnazione o dato riservato della prima", foreign.every((n) => n === 0), foreign.join(", "));
  await db.exec("reset role");
}

main().catch((e) => {
  console.error("\nVerifica interrotta:", e instanceof Error ? e.message : e);
  process.exit(1);
});

// =============================================================================
// Pacchetto 4b (migrazione 0012): invio del rapportino idempotente per la coda offline
// =============================================================================
async function submitOnceChecks({ db, one, as, fails }: Pick<Ctx, "db" | "one" | "as" | "fails">) {
  console.log("\nInvio del rapportino idempotente (submit_daily_report_once)");
  const code = (msg: string | null) => (msg === null ? "nessun errore" : (/(EC_[A-Z]+)/.exec(msg)?.[1] ?? msg));
  const count = async (sql: string, params: unknown[] = []) => (await one<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params))!.n;
  const submit = async (report: string, key: string) =>
    (await one<{ r: { movements: number; duplicate: boolean } }>("select public.submit_daily_report_once($1, $2) as r", [report, key]))!.r;

  await db.exec("reset role");
  const productCem = (await one<{ id: string }>("select id from products where sku = 'CEM-001'"))!.id;
  const lucaEmp = (await one<{ id: string }>("select employee_id as id from profiles where id = $1", [USERS.luca.profile]))!.id;
  const lucaSite = (await one<{ id: string }>("select id from sites where foreman_id = $1 and deleted_at is null order by id limit 1", [lucaEmp]))!.id;
  const draft = (id: string) => ({
    id, site_id: lucaSite, date: "2026-12-02", weather: "sereno", temperature: "6", problems: "", delays: "", notes: "Verifica 0012",
    incident: { occurred: false, description: "" },
    workers: [{ employee_id: EMP_GIUSEPPE, hours: "8" }],
    works: [{ id: randomUUID(), description: "Massetto", activity_id: null, quantity: "1", unit: "m²" }],
    materials: [{ id: randomUUID(), product_id: productCem, quantity: "1", source: "magazzino", warehouse_id: WH_CENTRAL }],
  });
  const reportA = randomUUID();
  const reportB = randomUUID();
  const key = randomUUID();

  await as("luca");
  await one("select public.save_daily_report($1::jsonb)", [JSON.stringify(draft(reportA))]);
  await one("select public.save_daily_report($1::jsonb)", [JSON.stringify(draft(reportB))]);
  await db.exec("reset role");
  const movBefore = await count("select 1 from stock_movements");
  await as("luca");
  const first = await submit(reportA, key);
  const second = await submit(reportA, key);
  await db.exec("reset role");
  const movAfter = await count("select 1 from stock_movements");
  const receipts = await count("select 1 from report_submissions where report_id = $1", [reportA]);
  const status = (await one<{ status: string }>("select status from daily_reports where id = $1", [reportA]))!.status;
  check("stessa chiave due volte: un solo invio, un solo scarico, il secondo è «duplicato»",
    !first.duplicate && first.movements === 1 && second.duplicate && second.movements === 1 && movAfter - movBefore === 1 && receipts === 1 && status === "inviato",
    JSON.stringify({ first, second, mov: movAfter - movBefore, receipts, status }));

  await as("luca");
  check("stessa chiave su un altro rapportino: EC_CHIAVE", code(await fails("select public.submit_daily_report_once($1, $2)", [reportB, key])) === "EC_CHIAVE");
  check("chiave nuova su un rapportino già inviato: EC_STATO (come submit_daily_report)",
    code(await fails("select public.submit_daily_report_once($1, $2)", [reportA, randomUUID()])) === "EC_STATO");
  check("chiave non valida: EC_CHIAVE", code(await fails("select public.submit_daily_report_once($1, 'non-uuid')", [reportB])) === "EC_CHIAVE");
  await as("giuseppe");
  check("operaio: non invia il rapportino altrui", (await fails("select public.submit_daily_report_once($1, $2)", [reportB, randomUUID()])) !== null);
  await as("luca");
  check("authenticated: report_submissions non leggibile né scrivibile dalle API",
    (await fails("select 1 from report_submissions")) !== null
    && (await fails("insert into report_submissions (organization_id, operation_key, report_id) values ($1, 'submit:x', $2)", [ORG, reportB])) !== null);
  await as(null);
  await db.exec("set role anon");
  check("anon: non esegue submit_daily_report_once", (await fails("select public.submit_daily_report_once($1, $2)", [reportB, randomUUID()])) !== null);

  // Registro immutabile, come stock_movements (0006): anche per il proprietario e service_role.
  for (const who of ["postgres", "service_role"] as const) {
    await db.exec("reset role");
    if (who === "service_role") await db.exec("set role service_role");
    const upd = await fails("update report_submissions set movements = 99 where report_id = $1", [reportA]);
    const del = await fails("delete from report_submissions where report_id = $1", [reportA]);
    await db.exec("begin");
    const trunc = await fails("truncate report_submissions");
    await db.exec("rollback");
    if (who === "service_role") await db.exec("set role service_role");
    const left = await count("select 1 from report_submissions where report_id = $1 and movements = 1", [reportA]);
    check(`${who}: UPDATE, DELETE e TRUNCATE su report_submissions falliscono (EC_STATO)`,
      [upd, del, trunc].every((e) => code(e) === "EC_STATO") && left === 1, `${code(upd)} / ${code(del)} / ${code(trunc)}`);
  }
  await db.exec("reset role");
  await db.exec("begin");
  await db.exec("select set_config('edilcontrol.allow_org_delete', 'on', true)");
  const delOrg = await fails("delete from organizations where id = $1", [ORG]);
  const leftRows = delOrg ? -1 : await count("select 1 from report_submissions where organization_id = $1", [ORG]);
  await db.exec("rollback");
  check("cancellazione dell'organizzazione con consenso: le ricevute se ne vanno con la cascata", delOrg === null && leftRows === 0, delOrg ?? String(leftRows));
  check("rollback: ricevuta intatta", (await count("select 1 from report_submissions where report_id = $1", [reportA])) === 1);
}

const errCode = (msg: string | null) => (msg === null ? "nessun errore" : (/(EC_[A-Z]+)/.exec(msg)?.[1] ?? msg));

async function categoryChecks({ db, one, as, fails }: Pick<Ctx, "db" | "one" | "as" | "fails">) {
  console.log("\nCategorie e sottocategorie (0014)");
  const create = async (parent: string | null, name: string) =>
    (await one<{ id: string }>("select public.create_product_category($1, $2) as id", [parent, name]))!.id;
  await as("admin");
  const comp = await create(null, "COMPONENTI TEST");
  const att = await create(null, "ATTREZZATURA TEST");
  const valv = await create(comp, "VALVOLE");
  const again = await create(null, "componenti test");
  check("nome duplicato con maiuscole diverse: stesso id", again === comp);
  const passanti = await create(comp, "PASSANTI a SIGILLO");
  const stored = (await one<{ name: string }>("select name from product_categories where id = $1", [passanti]))!.name;
  check("il nome si salva com'è scritto", stored === "PASSANTI a SIGILLO", stored);
  check("terzo livello rifiutato", errCode(await fails("select public.create_product_category($1, 'TROPPO')", [valv])) === "EC_DATI");
  const prod = (await one<{ id: string }>("select id from products where sku = 'CEM-001'"))!.id;
  await db.query("update products set category_id = $1, subcategory_id = $2 where id = $3", [comp, valv, prod]);
  const p = await one<{ c: string; s: string }>("select category_id c, subcategory_id s from products where id = $1", [prod]);
  check("articolo con categoria e sottocategoria (aggiornamento del titolare)", p!.c === comp && p!.s === valv);
  check("sottocategoria di un'altra categoria rifiutata",
    errCode(await fails("update products set category_id = $1, subcategory_id = $2 where id = $3", [att, valv, prod])) === "EC_DATI");
  check("sottocategoria come categoria principale rifiutata",
    errCode(await fails("update products set category_id = $1, subcategory_id = null where id = $2", [valv, prod])) === "EC_DATI");
  check("sottocategoria senza categoria rifiutata",
    (await fails("update products set category_id = null, subcategory_id = $1 where id = $2", [valv, prod])) !== null);
  await db.query("update products set category_id = null, subcategory_id = null where id = $1", [prod]);
  check("scrittura diretta su product_categories negata",
    (await fails("insert into product_categories (organization_id, name) values ($1, 'X')", [ORG])) !== null);
  await as("luca");
  check("capocantiere: legge le categorie", ((await one<{ n: number }>("select count(*)::int n from product_categories"))!.n) >= 3);
  check("capocantiere: legge category_id e subcategory_id degli articoli", (await fails("select category_id, subcategory_id from products limit 1")) === null);
  check("capocantiere: non crea categorie (EC_PERMESSO)", errCode(await fails("select public.create_product_category(null, 'NUOVA')")) === "EC_PERMESSO");
  await as(null);
  await db.exec("set role anon");
  check("anon: non esegue create_product_category", (await fails("select public.create_product_category(null, 'NUOVA')")) !== null);
  await db.exec("reset role");
}

async function lowStockChecks({ db, one, as }: Pick<Ctx, "db" | "one" | "as" | "fails">) {
  console.log("\nScorta bassa sui soli magazzini fissi (0013)");
  await as("admin");
  const sku = "SCORTA-" + randomUUID().slice(0, 6).toUpperCase();
  const pid = (await one<{ id: string }>(
    "insert into products (organization_id, sku, name, unit, min_stock) values ($1, $2, 'Articolo prova scorta', 'pz', 10) returning id", [ORG, sku]))!.id;
  const op = (kind: string, from: string | null, to: string | null, qty: number) =>
    one("select public.register_stock_operation($1::jsonb)", [JSON.stringify({
      kind, from_warehouse_id: from, to_warehouse_id: to, operation_key: randomUUID(), lines: [{ product_id: pid, quantity: String(qty) }],
      note: "", reason: "", document_ref: "", site_id: null, supplier_id: null, employee_id: null, adjustment: null })]);
  await op("carico", null, WH_CENTRAL, 15);
  await db.exec("reset role");
  // Furgone di prova aperto (quello del seed è stato chiuso da un controllo precedente).
  const van = (await one<{ id: string }>(
    `insert into warehouses (organization_id, name, code, address, is_main, kind, responsible_employee_id)
     values ($1, 'Squadra prova scorta', 'SQ-SCORTA', '', false, 'squadra', $2) returning id`, [ORG, EMP_GIUSEPPE]))!.id;
  const alerts = async () => (await one<{ n: number }>("select count(*)::int n from notifications where type = 'scorta_bassa' and href = $1", [`/magazzino/${pid}`]))!.n;
  check("carico sopra la scorta: nessun avviso", (await alerts()) === 0);
  await as("admin");
  await op("affidamento", WH_CENTRAL, van, 8);
  await db.exec("reset role");
  const msg = await one<{ message: string }>("select message from notifications where type = 'scorta_bassa' and href = $1", [`/magazzino/${pid}`]);
  check("affidamento che lascia il fisso sotto la scorta (totale 15 ≥ 10): avviso con giacenza fissa 7",
    (await alerts()) === 1 && /fissi 7/.test(msg?.message ?? ""), msg?.message ?? "nessun avviso");
}

async function importChecks({ db, one, as, fails }: Pick<Ctx, "db" | "one" | "as" | "fails">) {
  console.log("\nInventario iniziale (import_initial_inventory)");
  await db.exec("reset role");
  const wh = (await one<{ id: string }>(
    `insert into warehouses (organization_id, name, code, address, is_main, kind) values ($1, 'Deposito import', 'DIMP', '', false, 'deposito') returning id`, [ORG]))!.id;
  const key = `import:inventario:${wh}`;
  const payload = (over: Record<string, unknown> = {}) => JSON.stringify({
    warehouse_id: wh, operation_key: key,
    articles: [
      { sku: "ZZI-001", name: "Valvola prova", unit: "pz", min_stock: 2, unit_cost: 3.5, supplier_id: null,
        category: "COMPONENTI PROVA", subcategory: "VALVOLE", location: "Scaffale Z", sublocation: "Ripiano 1" },
      { sku: "ZZI-002", name: "Tubo prova", unit: "m", min_stock: 0, unit_cost: 0, supplier_id: null,
        category: "", subcategory: "", location: "", sublocation: "" },
    ],
    lines: [{ sku: "ZZI-001", quantity: "4" }, { sku: "ZZI-002", quantity: "12.5" }],
    ...over,
  });
  const count = async (sql: string, params: unknown[] = []) => (await one<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params))!.n;
  const imp = (p: string) => one<{ r: { id: string; number: string; duplicate: boolean; created_products: number } }>("select public.import_initial_inventory($1::jsonb) as r", [p]);

  await as("luca");
  check("capocantiere: EC_PERMESSO", errCode(await fails("select public.import_initial_inventory($1::jsonb)", [payload()])) === "EC_PERMESSO");
  await as("admin");
  // Errore nell'ultima riga: niente viene scritto (né articoli né categorie né ubicazioni).
  const bad = await fails("select public.import_initial_inventory($1::jsonb)", [payload({ lines: [{ sku: "ZZI-001", quantity: "4" }, { sku: "ZZI-999", quantity: "1" }] })]);
  await db.exec("reset role");
  const leftovers = [await count("select 1 from products where sku in ('ZZI-001','ZZI-002')"),
    await count("select 1 from product_categories where name = 'COMPONENTI PROVA'"),
    await count("select 1 from warehouse_locations where warehouse_id = $1", [wh])].join(",");
  check("errore a metà (codice inesistente): nessuna riga scritta", errCode(bad) === "EC_DATI" && leftovers === "0,0,0", `${bad} / ${leftovers}`);
  await as("admin");
  check("chiave diversa da import:inventario:{magazzino}: EC_CHIAVE",
    errCode(await fails("select public.import_initial_inventory($1::jsonb)", [payload({ operation_key: "import:inventario:altro" })])) === "EC_CHIAVE");
  await db.exec("reset role");
  const team = (await one<{ id: string }>(
    `insert into warehouses (organization_id, name, code, address, is_main, kind, responsible_employee_id)
     values ($1, 'Squadra prova import', 'SQ-IMP', '', false, 'squadra', $2) returning id`, [ORG, EMP_GIUSEPPE]))!.id;
  await as("admin");
  const tempErr = await fails("select public.import_initial_inventory($1::jsonb)", [payload({ warehouse_id: team, operation_key: `import:inventario:${team}` })]);
  check("magazzino temporaneo rifiutato", errCode(tempErr) === "EC_DATI" && /fisso/.test(tempErr ?? ""), tempErr ?? "");

  const first = (await imp(payload()))!.r;
  await db.exec("reset role");
  const movs = await one<{ n: number; q: string }>("select count(*)::int n, sum(quantity)::text q from stock_movements where operation_id = $1 and type = 'carico_iniziale' and to_warehouse_id = $2", [first.id, wh]);
  const op = await one<{ kind: string; key: string; note: string }>("select kind, operation_key as key, note from stock_operations where id = $1", [first.id]);
  const art = await one<{ c: string; s: string; loc: string }>(
    `select c.name c, s.name s, l.name || ' › ' || coalesce(sl.name, '') as loc from products p
       join product_categories c on c.id = p.category_id join product_categories s on s.id = p.subcategory_id
       join product_locations pl on pl.product_id = p.id and pl.warehouse_id = $1
       join warehouse_locations sl on sl.id = pl.location_id left join warehouse_locations l on l.id = sl.parent_id
      where p.sku = 'ZZI-001'`, [wh]);
  const noCat = await one<{ c: string | null }>("select category_id c from products where sku = 'ZZI-002'");
  check("import riuscito: un'operazione carico, due movimenti, chiave import:inventario:{magazzino}",
    !first.duplicate && first.created_products === 2 && movs!.n === 2 && Number(movs!.q) === 16.5 && op!.kind === "carico" && op!.key === key && op!.note === "Inventario iniziale",
    JSON.stringify({ first, movs, op }));
  check("categorie, sottocategorie e ubicazioni mancanti create e assegnate",
    art?.c === "COMPONENTI PROVA" && art?.s === "VALVOLE" && art?.loc === "Scaffale Z › Ripiano 1", JSON.stringify(art));
  check("articolo senza categoria resta senza", noCat!.c === null);

  await as("admin");
  const dup = (await imp(payload()))!.r;
  await db.exec("reset role");
  check("stessa chiave e stesso contenuto (risposta persa): duplicate, nessun movimento in più",
    dup.duplicate && dup.id === first.id && (await count("select 1 from stock_movements where to_warehouse_id = $1", [wh])) === 2);
  await as("admin");
  check("secondo import sullo stesso magazzino con dati diversi: EC_STATO",
    errCode(await fails("select public.import_initial_inventory($1::jsonb)", [payload({ lines: [{ sku: "ZZI-001", quantity: "5" }] })])) === "EC_STATO");

  // Magazzino con movimenti precedenti per gli articoli importati: rifiutato.
  const cem = (await one<{ id: string }>("select id from products where sku = 'CEM-001'"))!.id;
  void cem;
  check("magazzino con movimenti già registrati per quegli articoli: EC_STATO",
    errCode(await fails("select public.import_initial_inventory($1::jsonb)", [JSON.stringify({
      warehouse_id: WH_CENTRAL, operation_key: `import:inventario:${WH_CENTRAL}`, articles: [], lines: [{ sku: "CEM-001", quantity: "1" }] })])) === "EC_STATO");
  check("unità non ammessa: EC_DATI e nulla scritto",
    errCode(await fails("select public.import_initial_inventory($1::jsonb)", [JSON.stringify({
      warehouse_id: WH_DEPOSITO, operation_key: `import:inventario:${WH_DEPOSITO}`,
      articles: [{ sku: "ZZI-777", name: "X", unit: "xx" }], lines: [] })])) === "EC_DATI"
    && (await count("select 1 from products where sku = 'ZZI-777'")) === 0);
  await as(null);
  await db.exec("set role anon");
  check("anon: non esegue import_initial_inventory", (await fails("select public.import_initial_inventory($1::jsonb)", [payload()])) !== null);
  await db.exec("reset role");
}

// =============================================================================
// Migrazione 0016: magazzini temporanei (furgone nuovo, conta di fine giornata)
// =============================================================================
const MATTEO_AUTH = "a0000000-0000-4000-8000-000000000009";

async function temporaryChecks({ db, one, as, fails }: Pick<Ctx, "db" | "one" | "as" | "fails">) {
  console.log("\nMagazzini temporanei: furgone nuovo, conta di fine giornata, chiusura");
  const count = async (sql: string, params: unknown[] = []) => (await one<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params))!.n;
  const code = (msg: string | null) => (msg === null ? "nessun errore" : (/(EC_[A-Z]+)/.exec(msg)?.[1] ?? msg));
  const op = async (o: Record<string, unknown>) =>
    (await one<{ r: { id: string } }>("select public.register_stock_operation($1::jsonb) as r", [JSON.stringify(o)]))!.r;
  type CountResult = { id: string; number: string; duplicate: boolean; differences: number; operations: { id: string; number: string; reason: string }[] };
  const countRpc = async (c: Record<string, unknown>) =>
    (await one<{ r: CountResult }>("select public.register_stock_count($1::jsonb) as r", [JSON.stringify(c)]))!.r;
  const countFails = (c: Record<string, unknown>) => fails("select public.register_stock_count($1::jsonb)", [JSON.stringify(c)]);
  const asMatteo = async () => {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [MATTEO_AUTH]);
    await db.exec("set role authenticated");
  };

  await db.exec("reset role");
  // Secondo operaio di prova (Matteo, dati inventati del seed): non è responsabile del furgone nuovo.
  await db.query("insert into auth.users (id) values ($1)", [MATTEO_AUTH]);
  await db.query("insert into profiles (user_id, organization_id, full_name, role, employee_id) values ($1, $2, 'Matteo (verifica)', 'operaio', $3)",
    [MATTEO_AUTH, ORG, EMP_MATTEO]);
  const vehicle = (await one<{ id: string }>(
    "insert into equipment (organization_id, code, name, category) values ($1, 'FUR-VER', 'Furgone di verifica', 'veicoli') returning id", [ORG]))!.id;
  const product = (await one<{ id: string }>(
    `select m.product_id as id from stock_movements m join products p on p.id = m.product_id
     where (m.to_warehouse_id = $1 or m.from_warehouse_id = $1) and p.active and p.unit in ('pz','sacchi','conf')
     group by m.product_id having sum(case when m.to_warehouse_id = $1 then m.quantity else -m.quantity end) >= 20
     order by 1 limit 1`, [WH_CENTRAL]))!.id;
  const total = async () => {
    await db.exec("reset role");
    return Number((await one<{ q: string }>(
      `select (coalesce(sum(case when to_warehouse_id is not null then quantity end), 0)
             - coalesce(sum(case when from_warehouse_id is not null then quantity end), 0))::text as q
       from stock_movements where product_id = $1`, [product]))!.q);
  };
  const stockIn = async (wh: string) => {
    await db.exec("reset role");
    return Number((await one<{ q: string }>(
      "select (coalesce(sum(case when to_warehouse_id = $1 then quantity end), 0) - coalesce(sum(case when from_warehouse_id = $1 then quantity end), 0))::text as q from stock_movements where product_id = $2",
      [wh, product]))!.q);
  };

  // Creazione: targa e mezzo obbligatori per un nuovo furgone.
  await as("admin");
  const base = { name: "Furgone verifica", code: "FUR-VER", kind: "furgone", responsible_employee_id: EMP_GIUSEPPE };
  const noPlate = await fails("select public.create_warehouse($1::jsonb)", [JSON.stringify({ ...base, equipment_id: vehicle })]);
  const noVehicle = await fails("select public.create_warehouse($1::jsonb)", [JSON.stringify({ ...base, plate: "VE123RF" })]);
  check("nuovo furgone senza targa o senza mezzo: rifiutato (EC_DATI)",
    code(noPlate) === "EC_DATI" && code(noVehicle) === "EC_DATI", `${noPlate} / ${noVehicle}`);
  const van = (await one<{ id: string }>("select public.create_warehouse($1::jsonb) as id",
    [JSON.stringify({ ...base, plate: "VE123RF", equipment_id: vehicle })]))!.id;
  check("nuovo furgone con mezzo Veicoli, targa e responsabile: creato", !!van);

  // Affidamento 10: la somma delle giacenze non cambia.
  const sum0 = await total();
  await as("admin");
  await op({ kind: "affidamento", operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL, to_warehouse_id: van,
    lines: [{ product_id: product, quantity: 10 }] });
  check("affidamento: la somma delle giacenze di tutti i magazzini non cambia", (await total()) === sum0 && (await stockIn(van)) === 10);

  // Visibilità: il responsabile vede furgone e giacenza; un altro operaio no.
  await as("giuseppe");
  const gLevel = await one<{ q: string }>("select quantity::text as q from public.stock_levels() where warehouse_id = $1 and product_id = $2", [van, product]);
  check("operaio responsabile: vede il furgone e la sua giacenza",
    (await count("select 1 from warehouses where id = $1", [van])) === 1 && Number(gLevel?.q) === 10, JSON.stringify(gLevel));
  await asMatteo();
  check("altro operaio: non vede il furgone, la sua giacenza né i movimenti",
    (await count("select 1 from warehouses where id = $1", [van])) === 0
      && (await count("select 1 from public.stock_levels() where warehouse_id = $1", [van])) === 0
      && (await count("select 1 from stock_movements where to_warehouse_id = $1 or from_warehouse_id = $1", [van])) === 0);

  // Consumo 7 dal furgone, poi rabbocco «porta a 10» (residuo 3 → affida 7).
  await as("giuseppe");
  const cons = await fails("select public.register_stock_operation($1::jsonb)", [JSON.stringify({ kind: "consumo", operation_key: randomUUID(),
    from_warehouse_id: van, site_id: SITE_VILLA, lines: [{ product_id: product, quantity: 7 }] })]);
  check("operaio responsabile: consuma dal furgone", cons === null && (await stockIn(van)) === 3, cons ?? "");
  await as("admin");
  await op({ kind: "affidamento", operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL, to_warehouse_id: van, note: "Rabbocco",
    lines: [{ product_id: product, quantity: 10 - 3 }] });
  check("rabbocco porta a 10: residuo 3 + 7 = 10", (await stockIn(van)) === 10);

  // Conta di fine giornata.
  const key = randomUUID();
  const good = { count_key: key, warehouse_id: van, lines: [{ product_id: product, expected: 10, counted: 9, reason: "ammanco" }] };
  await asMatteo();
  check("conta: un altro operaio riceve EC_PERMESSO", code(await countFails({ ...good, count_key: randomUUID() })) === "EC_PERMESSO");
  await as("luca");
  check("conta: un capocantiere non responsabile riceve EC_PERMESSO", code(await countFails({ ...good, count_key: randomUUID() })) === "EC_PERMESSO");
  await as(null);
  await db.exec("set role anon");
  check("anon: non esegue register_stock_count", (await countFails(good)) !== null);
  await as("giuseppe");
  const noReason = await countFails({ ...good, count_key: randomUUID(), lines: [{ product_id: product, expected: 10, counted: 9 }] });
  const wrongDir = await countFails({ ...good, count_key: randomUUID(), lines: [{ product_id: product, expected: 10, counted: 9, reason: "eccedenza" }] });
  check("conta: differenza senza motivo o con motivo nel verso sbagliato rifiutata (EC_DATI)",
    code(noReason) === "EC_DATI" && code(wrongDir) === "EC_DATI", `${noReason} / ${wrongDir}`);
  const stale = await countFails({ ...good, count_key: randomUUID(), lines: [{ product_id: product, expected: 3, counted: 2, reason: "rotto" }] });
  await db.exec("reset role");
  check("conta con giacenza attesa superata: EC_STATO e nessuna riga scritta",
    code(stale) === "EC_STATO" && (await count("select 1 from stock_counts where warehouse_id = $1", [van])) === 0, stale ?? "");
  await as("giuseppe");
  const res = await countRpc(good);
  await db.exec("reset role");
  const adj = await one<{ kind: string; employee_id: string; adjustment_reason: string; count_id: string; from_wh: string; plate: string }>(
    "select kind, employee_id, adjustment_reason, count_id, from_warehouse_id as from_wh, plate_snapshot as plate from stock_operations where id = $1",
    [res.operations[0]?.id]);
  const adjMov = await one<{ n: number; q: string }>("select count(*)::int n, sum(quantity)::text q from stock_movements where operation_id = $1 and from_warehouse_id = $2",
    [res.operations[0]?.id, van]);
  check("conta del responsabile: una rettifica con motivo ammanco, responsabile e collegamento alla conta",
    !res.duplicate && res.differences === 1 && res.operations.length === 1 && adj?.kind === "rettifica" && adj.adjustment_reason === "ammanco"
      && adj.employee_id === EMP_GIUSEPPE && adj.count_id === res.id && adj.from_wh === van && adj.plate === "VE123RF"
      && adjMov!.n === 1 && Number(adjMov!.q) === 1 && (await stockIn(van)) === 9, JSON.stringify({ res, adj, adjMov }));
  await as("giuseppe");
  const again = await countRpc(good);
  const changed = await countFails({ ...good, lines: [{ product_id: product, expected: 10, counted: 8, reason: "ammanco" }] });
  await db.exec("reset role");
  check("conta ripetuta: duplicate, nessun movimento in più; stessa chiave con dati diversi: EC_CHIAVE",
    again.duplicate && again.id === res.id && code(changed) === "EC_CHIAVE"
      && (await count("select 1 from stock_operations where count_id = $1", [res.id])) === 1 && (await stockIn(van)) === 9,
    `${JSON.stringify(again)} / ${changed}`);
  check("stock_counts è immutabile", (await fails("update stock_counts set lines = '[]'::jsonb where id = $1", [res.id])) !== null
    && (await fails("delete from stock_counts where id = $1", [res.id])) !== null);
  await as("giuseppe");
  check("operaio responsabile: vede la propria conta", (await count("select 1 from stock_counts where id = $1", [res.id])) === 1);
  await asMatteo();
  check("altro operaio: non vede la conta", (await count("select 1 from stock_counts where id = $1", [res.id])) === 0);

  // Cambio responsabile: nessun movimento, audit con i nomi.
  await db.exec("reset role");
  const movBefore = await count("select 1 from stock_movements");
  const names = (await db.query<{ id: string; n: string }>("select id, first_name || ' ' || last_name as n from employees where id in ($1, $2)",
    [EMP_GIUSEPPE, EMP_MATTEO])).rows;
  const nameOf = (id: string) => names.find((r) => r.id === id)!.n;
  await as("admin");
  await one("select public.set_warehouse_responsible($1, $2)", [van, EMP_MATTEO]);
  await db.exec("reset role");
  const audit = await one<{ summary: string }>(
    "select summary from audit_logs where action = 'magazzino.responsabile' and entity_id = $1 order by id desc limit 1", [van]);
  check("cambio responsabile: nessun movimento e audit con i nomi (vecchio → nuovo)",
    (await count("select 1 from stock_movements")) === movBefore
      && (audit?.summary ?? "").includes(nameOf(EMP_GIUSEPPE)) && (audit?.summary ?? "").includes(nameOf(EMP_MATTEO)), audit?.summary ?? "");
  await asMatteo();
  check("dopo il cambio: il nuovo responsabile vede il furgone", (await count("select 1 from warehouses where id = $1", [van])) === 1);
  await as("giuseppe");
  check("dopo il cambio: il vecchio responsabile non lo vede più", (await count("select 1 from warehouses where id = $1", [van])) === 0);

  // Chiusura: rifiutata con giacenza, riuscita dopo il rientro di tutto.
  await as("admin");
  check("chiusura con giacenza: EC_STATO", code(await fails("select public.close_warehouse($1)", [van])) === "EC_STATO");
  const sum1 = await total();
  await as("admin");
  await op({ kind: "rientro", operation_key: randomUUID(), from_warehouse_id: van, to_warehouse_id: WH_CENTRAL,
    lines: [{ product_id: product, quantity: 9 }] });
  check("rientro: la somma delle giacenze non cambia e il furgone è vuoto", (await total()) === sum1 && (await stockIn(van)) === 0);
  await as("admin");
  const closed = await fails("select public.close_warehouse($1)", [van]);
  check("chiusura dopo il rientro di tutto: riuscita", closed === null, closed ?? "");

  // Magazzino di cantiere creato una sola volta al primo affidamento.
  await db.exec("reset role");
  const freeSite = await one<{ id: string }>(
    `select s.id from sites s where s.organization_id = $1 and s.deleted_at is null and s.status <> 'archiviato'
       and not exists (select 1 from warehouses w where w.site_id = s.id and w.kind = 'cantiere' and w.active) order by s.code limit 1`, [ORG]);
  if (!freeSite) {
    check("cantiere senza magazzino disponibile per la verifica", false);
  } else {
    await as("admin");
    const a1 = await op({ kind: "affidamento", operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL, site_id: freeSite.id, lines: [{ product_id: product, quantity: 1 }] });
    await as("admin");
    const a2 = await op({ kind: "affidamento", operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL, site_id: freeSite.id, lines: [{ product_id: product, quantity: 1 }] });
    await db.exec("reset role");
    const whs = (await db.query<{ id: string }>("select to_warehouse_id as id from stock_operations where id in ($1, $2)", [a1.id, a2.id])).rows;
    check("primo affidamento a un cantiere: magazzino di cantiere creato una sola volta",
      (await count("select 1 from warehouses where site_id = $1 and kind = 'cantiere'", [freeSite.id])) === 1 && whs[0].id === whs[1].id);
  }
  await db.exec("reset role");
}
