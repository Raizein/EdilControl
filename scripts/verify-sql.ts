/**
 * Verifica automatica dello schema Supabase SENZA un progetto Supabase:
 * esegue migrazioni + seed in PGlite (PostgreSQL compilato in WebAssembly) con
 * schemi `auth` e `storage` simulati, poi controlla RLS e funzioni RPC
 * impersonando utenti diversi.
 *
 * Uso:  npm run db:verify
 *
 * Controprova (pacchetto 7): EDIL_SKIP_MIGRATIONS=20261210000017 salta le migrazioni
 * indicate (prefissi separati da virgola); EDIL_VERIFY_ONLY=consumiAffidati esegue
 * solo quella sezione (dopo migrazioni, seed e collegamento degli account).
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
import { ddtChecks } from "./lib/verify-ddt";
import { ddtOperazioniChecks } from "./lib/verify-ddt-operazioni";
import { apiErpChecks, movementWritersCoverage } from "./lib/verify-api-erp";
import { membriChecks } from "./lib/verify-membri";
import { perimetroChecks } from "./lib/verify-perimetro";
import { canConsumeFrom, type ConsumeContext } from "../src/lib/domain/allowed-sources";
import type { AppRole } from "../src/types/domain";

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
  // 0028: conta le chiamate per funzione, per provare che ogni funzione che scrive movimenti gira con la guardia.
  await db.exec("set track_functions = 'all'");

  const skip = (process.env.EDIL_SKIP_MIGRATIONS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const only = process.env.EDIL_VERIFY_ONLY ?? "";
  for (const f of migrationFiles()) {
    if (skip.some((x) => f.startsWith(x))) {
      console.log(`  · migrazione ${f} SALTATA (EDIL_SKIP_MIGRATIONS, controprova)`);
      continue;
    }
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

  if (only) {
    const sections: Record<string, (c: Pick<Ctx, "db" | "one" | "as" | "fails">) => Promise<void>> = { consumiAffidati: consumiAffidatiChecks, lavoriOperai: lavoriOperaiChecks, impostazioniMagazzino: impostazioniMagazzinoChecks, assegnazioni: assegnazioniChecks, ubicazioniLivelli: ubicazioniLivelliChecks, ddt: (c) => ddtChecks({ ...c, check }), ddtOperazioni: async (c) => { await ddtChecks({ ...c, check }); await ddtOperazioniChecks({ ...c, check }); }, apiErp: (c) => apiErpChecks({ ...c, check }), membri: (c) => membriChecks({ ...c, check }), perimetro: (c) => perimetroChecks({ ...c, check }) };
    if (!sections[only]) throw new Error(`EDIL_VERIFY_ONLY: sezione sconosciuta ${only}`);
    await sections[only]({ db, one, as, fails });
    await db.exec("reset role");
    await db.close();
    console.log(`\n${passed} controlli superati, ${failed} falliti (solo la sezione ${only})`);
    if (failed > 0) process.exit(1);
    return;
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

  // 0017: il rapportino consuma solo materiale affidato. Il magazzino del cantiere Villa
  // riceve un affidamento di prova (superuser, senza testata: nessun numero MOV consumato).
  await db.exec("reset role");
  const villaWh = await siteWarehouseOf(db, SITE_VILLA);
  await seedTemp(db, villaWh, "CEM-001", 20);
  const centralBefore = await stockCem();
  const before = await stockOf(db, villaWh, "CEM-001");
  await as("luca");
  const rep = await one<{ id: string; number: string }>(
    `insert into daily_reports (organization_id, site_id, date, author_id, weather) values ($1, $2, current_date, $3, 'sereno') returning id, number`,
    [ORG, SITE_VILLA, USERS.luca.profile]);
  check("crea bozza con numerazione automatica", /^RAP-\d{4}-\d{3}$/.test(rep!.number), rep!.number);
  await db.query(`insert into daily_report_workers (report_id, employee_id, organization_id, hours) values ($1, 'de000000-0002-4000-8000-000000000003', $2, 8)`, [rep!.id, ORG]);
  await db.query(`insert into daily_report_works (report_id, organization_id, description) values ($1, $2, 'Getto massetto bagno')`, [rep!.id, ORG]);
  await db.query(`insert into daily_report_materials (report_id, organization_id, product_id, quantity, source, warehouse_id, employee_id)
                  select $1, $2, id, 5, 'affidato', $3, $4 from products where sku = 'CEM-001'`, [rep!.id, ORG, villaWh, EMP_GIUSEPPE]);
  const created = await one<{ n: number }>("select public.submit_daily_report($1) as n", [rep!.id]);
  check("invio rapportino: 1 scarico creato (materiale affidato al cantiere)", created!.n === 1, String(created!.n));
  check("secondo invio rifiutato", (await fails("select public.submit_daily_report($1)", [rep!.id])) !== null);
  await db.exec("reset role");
  const after = await stockOf(db, villaWh, "CEM-001");
  check("consumo 5 sacchi → giacenza del magazzino di cantiere -5 esatti, Centrale invariato",
    before - after === 5 && (await stockCem()) === centralBefore, `${before} → ${after}`);
  await as("luca");
  const over = await fails(`select public.register_stock_movement(jsonb_build_object('product_id', id, 'quantity', 100000, 'type', 'scarico_cantiere',
                                   'from_warehouse_id', $1::text, 'site_id', $2::text, 'operation_key', $3::text)) from products where sku = 'CEM-001'`, [villaWh, SITE_VILLA, randomUUID()]);
  check("scarico oltre giacenza bloccato (EC_GIACENZA)", over !== null && /^EC_GIACENZA: giacenza insufficiente/.test(over), over ?? "nessun errore");
  const fromFixed = await fails(`select public.register_stock_movement(jsonb_build_object('product_id', id, 'quantity', 1, 'type', 'scarico_cantiere',
                                   'from_warehouse_id', $1::text, 'site_id', $2::text, 'operation_key', $3::text)) from products where sku = 'CEM-001'`, [WH_CENTRAL, SITE_VILLA, randomUUID()]);
  check("0017: scarico dal magazzino fisso verso il cantiere rifiutato (EC_DATI)", fromFixed !== null && /^EC_DATI: lo scarico verso un cantiere/.test(fromFixed), fromFixed ?? "nessun errore");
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
  await consumiAffidatiChecks({ db, one, as, fails });
  await lavoriOperaiChecks({ db, one, as, fails });
  await impostazioniMagazzinoChecks({ db, one, as, fails });
  await assegnazioniChecks({ db, one, as, fails });
  await anagraficheChecks({ db, one, as, fails });
  await ubicazioniLivelliChecks({ db, one, as, fails });
  await anagraficheBChecks({ db, one, as, fails });
  await ddtChecks({ db, one, as, fails, check });
  await ddtOperazioniChecks({ db, one, as, fails, check });
  await apiErpChecks({ db, one, as, fails, check });
  await membriChecks({ db, one, as, fails, check });
  await perimetroChecks({ db, one, as, fails, check });
  await movementWritersCoverage({ db, check });

  await db.exec("reset role");
  await db.close();
  console.log(`\n${passed} controlli superati, ${failed} falliti`);
  if (failed > 0) process.exit(1);
}

// -----------------------------------------------------------------------------
// Aiuti per il materiale affidato (0017)
// -----------------------------------------------------------------------------
type Db = Awaited<ReturnType<typeof createSupabaseLikeDb>>;
/** Magazzino del cantiere (creato dal server se manca), come superuser. */
async function siteWarehouseOf(db: Db, site: string) {
  await db.exec("reset role");
  return (await db.query<{ id: string }>("select public._site_warehouse($1, $2)::text as id", [ORG, site])).rows[0].id;
}
/** Affidamento di prova dal Centrale (superuser, senza testata: nessun numero MOV consumato). */
async function seedTemp(db: Db, to: string, sku: string, qty: number) {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub', '', false)");
  // 0028: come ogni scrittura di movimenti, nella stessa transazione del lock «mov:<org>».
  await db.exec("begin");
  await db.query("select pg_advisory_xact_lock(hashtext('mov:' || $1::text))", [ORG]);
  await db.query(
    `select public._post_movement($1, jsonb_build_object('product_id', p.id::text, 'quantity', $2::numeric, 'type', 'affidamento',
       'from_warehouse_id', $3::text, 'to_warehouse_id', w.id::text, 'site_id', w.site_id::text,
       'employee_id', w.responsible_employee_id::text, 'source_type', 'manuale', 'reason', 'Affidamento di prova',
       'operation_key', 'verifica:affida:' || gen_random_uuid()::text))
     from products p, warehouses w where p.organization_id = $1 and p.sku = $4 and w.id = $5::uuid`,
    [ORG, qty, WH_CENTRAL, sku, to]);
  await db.exec("commit");
}
/** Giacenza di un articolo (per codice) in un magazzino, dal registro. */
async function stockOf(db: Db, wh: string, sku: string) {
  await db.exec("reset role");
  const r = await db.query<{ q: string }>(
    `select (coalesce(sum(case when m.to_warehouse_id = $1 then m.quantity end), 0)
           - coalesce(sum(case when m.from_warehouse_id = $1 then m.quantity end), 0))::text as q
       from stock_movements m join products p on p.id = m.product_id where p.organization_id = $3 and p.sku = $2`, [wh, sku, ORG]);
  return Number(r.rows[0].q);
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
  // Dalla 0021 i cantieri si creano con create_site (la scrittura diretta è rifiutata).
  const siteB = await fails("select public.create_site($1::jsonb)", [JSON.stringify({ operation_key: randomUUID(), code: "B-001",
    name: "Cantiere B", client: "Cliente B", address: "Via B", city: "Milano", start_date: "2026-01-10", expected_end_date: "2026-02-10" })]);
  check("titolare altra impresa: crea un proprio cantiere", siteB === null, siteB ?? "");
  check("titolare altra impresa: non collega un dipendente di un'altra organizzazione", (await fails(
    "select public.create_site($1::jsonb)", [JSON.stringify({ operation_key: randomUUID(), code: "B-002", name: "Cantiere B2",
      client: "Cliente B", address: "Via B", city: "Milano", start_date: "2026-01-10", expected_end_date: "2026-02-10", foreman_id: employeeA })])) !== null);
  check("titolare altra impresa: non segna come lette notifiche altrui", (await fails(
    "insert into notification_reads (notification_id, profile_id) select $1, id from profiles where user_id = $2", [notificationA, ORG_B_ADMIN])) !== null);
  await db.exec("reset role");
  // Anche senza RLS (service_role / SQL Editor) i vincoli impediscono i collegamenti incrociati.
  // Con il lock dell'impresa B preso (0028), così a rifiutare è il vincolo e non la guardia.
  await db.exec("begin");
  await db.query("select pg_advisory_xact_lock(hashtext('mov:' || $1::text))", [ORG_B]);
  const crossMsg = await fails(
    `insert into stock_movements (organization_id, product_id, quantity, type, to_warehouse_id, source_type, operation_key)
     select $1, $2, 1, 'carico_iniziale', $3, 'manuale', 'cross-1'`, [ORG_B, productCem, WH_CENTRAL]);
  await db.exec("rollback");
  check("vincolo: movimento di un'impresa su prodotto di un'altra rifiutato", crossMsg !== null && !/EC_INTERNO/.test(crossMsg), crossMsg ?? "");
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
// 0027/0029: le sole funzioni per anon sono le api_v1_* (la chiave API si verifica dentro ciascuna).
const ANON_FUNCTION_WHITELIST: string[] = [
  "api_v1_articoli(text,uuid,integer)", "api_v1_cantieri(text,uuid,integer)", "api_v1_giacenze(text,timestamp with time zone,bigint)",
  "api_v1_magazzini(text)", "api_v1_movimenti(text,bigint,integer)", "api_v1_scarichi(text,jsonb)",
  "api_v1_disponibilita(text,text,text)", "api_v1_commesse(text,jsonb)",
];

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
  const expectedWriters = ["assign_and_consume", "deliver_material_request", "receive_purchase_order", "regularize_report_return",
    "register_stock_movement", "register_stock_operation", "submit_daily_report"];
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
  check("capocantiere: non vede il magazzino di un cantiere non suo, il furgone di un altro né il principale (0030)",
    (await count("select 1 from warehouses where id in ($1, $2, $3)", [siteWh, WH_FURGONE, WH_CENTRAL])) === 0);
  check("capocantiere: non vede movimenti e operazioni verso magazzini fuori dal suo perimetro",
    (await count("select 1 from stock_movements where to_warehouse_id in ($1, $2) or from_warehouse_id in ($1, $2)", [siteWh, WH_FURGONE])) === 0
      && (await count("select 1 from stock_operations where id in ($1, $2)", [affC.id, aff.id])) === 0);
  check("capocantiere: non vede i movimenti interni tra magazzini fissi (0031)", (await count("select 1 from stock_movements where operation_id = $1", [r1.id])) === 0);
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
  check("capocantiere del cantiere: vede il magazzino di cantiere, non l'affidamento che parte dal principale (0031)",
    (await count("select 1 from warehouses where id = $1", [siteWh])) === 1 && (await count("select 1 from stock_operations where id = $1", [affC.id])) === 0);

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
  // 0023: fino a 6 livelli sotto il magazzino (prima 2); il settimo è rifiutato.
  let deep = z1;
  let deepError: string | null = null;
  try {
    for (const n of ["Z1-a", "Z1-b", "Z1-c", "Z1-d"]) deep = (await one<{ id: string }>("select public.create_location($1, $2, $3) as id", [WH_CENTRAL, deep, n]))!.id;
  } catch (e) {
    deepError = (e as Error).message;
  }
  check("ubicazioni: terzo, quarto, quinto e sesto livello ammessi (0023)", deepError === null, deepError ?? "");
  const seventh = await fails("select public.create_location($1, $2, 'Z1-e')", [WH_CENTRAL, deep]);
  const sibling = await fails("select public.create_location($1, null, 'scaffale z')", [WH_CENTRAL]);
  const otherWh = await fails("select public.create_location($1, $2, 'Altro')", [WH_DEPOSITO, z]);
  check("ubicazioni: fino a 6 livelli (il settimo rifiutato), nome unico tra fratelli, padre nello stesso magazzino",
    code(seventh) === "EC_DATI" && code(sibling) === "EC_DATI" && code(otherWh) === "EC_DATI", `${seventh} | ${sibling} | ${otherWh}`);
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
  check("capocantiere: legge gli articoli senza i costi (colonne esplicite)", (await fails("select id, sku, name, unit from products limit 1")) === null);
  check("capocantiere: la scorta minima non si legge, né dalla tabella né con product_min_stock (0031)",
    (await fails("select min_stock from products limit 1")) !== null && code(await fails("select * from public.product_min_stock()")) === "EC_PERMESSO");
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
  // Dalla 0024 il fornitore si disattiva con set_supplier_active (scrittura diretta rifiutata). I fornitori del seed hanno
  // tutti ordini aperti: se ne crea uno nuovo con create_supplier.
  try {
    const freeSupplier = (await one<{ r: { id: string } }>("select public.create_supplier($1::jsonb) as r",
      [JSON.stringify({ name: "Fornitore verifica registro", operation_key: randomUUID() })]))!.r.id;
    const supplierDirect = await touched("update suppliers set active = false where id = $1", [freeSupplier]);
    const supplierOff = await one<{ r: { duplicate: boolean } }>("select public.set_supplier_active($1::jsonb) as r",
      [JSON.stringify({ id: freeSupplier, active: false, operation_key: randomUUID() })]);
    check("titolare: disattiva un articolo e un fornitore (fornitore solo con set_supplier_active, UPDATE diretto rifiutato)",
      (await touched("update products set active = false where id = $1", [other])) === 1
      && denied(supplierDirect) && supplierOff?.r.duplicate === false
      && (await one<{ active: boolean }>("select active from suppliers where id = $1", [freeSupplier]))?.active === false, String(supplierDirect));
    await db.query("select public.set_supplier_active($1::jsonb)", [JSON.stringify({ id: freeSupplier, active: true, operation_key: randomUUID() })]);
  } catch (e) {
    check("titolare: disattiva un articolo e un fornitore (fornitore solo con set_supplier_active, UPDATE diretto rifiutato)", false, (e as Error).message);
    await as("admin");
  }
  await db.query("update products set active = true where id = $1", [other]);

  // --- Audit con {old, new} --------------------------------------------------------------
  console.log("\nAudit");
  await as("admin");
  // 0019: nome e indirizzo si cambiano solo con rename_warehouse (scrittura diretta revocata).
  await db.query("select public.rename_warehouse($1, (select name from warehouses where id = $1), 'Via verifica 1')", [WH_DEPOSITO]);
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
  const villaWhL = await siteWarehouseOf(db, SITE_VILLA);
  await as("luca");
  const draftWithMov = (await one<{ id: string }>(
    "insert into daily_reports (organization_id, site_id, date, author_id, weather) values ($1, $2, current_date, $3, 'sereno') returning id",
    [ORG, SITE_VILLA, USERS.luca.profile]))!.id;
  await db.query("insert into daily_report_workers (report_id, employee_id, organization_id, hours) values ($1, $2, $3, 8)", [draftWithMov, EMP_GIUSEPPE, ORG]);
  await db.query("insert into daily_report_works (report_id, organization_id, description) values ($1, $2, 'Posa')", [draftWithMov, ORG]);
  await db.query("insert into daily_report_materials (report_id, organization_id, product_id, quantity, source, warehouse_id, employee_id) values ($1, $2, $3, 1, 'affidato', $4, $5)",
    [draftWithMov, ORG, productCem, villaWhL, EMP_GIUSEPPE]);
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
  check("anon: solo le api_v1_* della 0027 sono eseguibili", anonFns.length === 0, anonFns.join(", "));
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

  // 0017: il materiale scaricato arriva dal magazzino del cantiere (affidamento di prova).
  const lucaSiteWh = await siteWarehouseOf(db, lucaSite);
  await seedTemp(db, lucaSiteWh, "CEM-001", 10);
  const otherProduct = (await one<{ id: string }>("select id from products where organization_id = $1 and sku <> 'CEM-001' and active order by sku limit 1", [ORG]))!.id;

  const reportId = randomUUID();
  const workId = randomUUID();
  const matMag = randomUUID();
  const matCant = randomUUID();
  const matAff = randomUUID();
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

  // 0017: una bozza con una riga «magazzino» (prelievo diretto dal fisso, versione precedente) si
  // salva senza perdere dati; l'errore compare solo all'invio, con un messaggio comprensibile.
  await as("luca");
  const magSubmit = await fails("select public.submit_daily_report($1)", [reportId]);
  const magKept = await one<{ status: string; source: string; q: string; wh: string; mov: string | null }>(
    `select r.status, m.source, m.quantity::text as q, m.warehouse_id::text as wh, m.movement_id::text as mov
       from daily_reports r join daily_report_materials m on m.report_id = r.id where r.id = $1 and m.id = $2`, [reportId, matMag]);
  check("0017: bozza con riga «magazzino» salvata senza errori e senza perdere dati",
    magKept?.status === "bozza" && magKept.source === "magazzino" && Number(magKept.q) === 3 && magKept.wh === WH_CENTRAL && magKept.mov === null,
    JSON.stringify(magKept));
  check("0017: invio con riga «magazzino» rifiutato (EC_DATI «sostituisci con materiale affidato»), nulla scaricato",
    code(magSubmit) === "EC_DATI" && /Sostituisci la riga con materiale affidato/.test(magSubmit ?? "")
      && (await count("select 1 from stock_movements where source_type = 'rapportino' and source_id = $1", [reportId])) === 0,
    magSubmit ?? "nessun errore");
  const withAff = { ...edited, materials: [{ id: matAff, product_id: productCem, quantity: "3", source: "affidato", warehouse_id: lucaSiteWh, employee_id: EMP_GIUSEPPE }] };
  await save(withAff);

  // Invio: scarica la riga «affidato»; poi il rapportino non si modifica più.
  await as("luca");
  await one("select public.submit_daily_report($1)", [reportId]);
  const posted = await one<{ status: string; mov: string | null }>(
    "select r.status, m.movement_id as mov from daily_reports r join daily_report_materials m on m.report_id = r.id where r.id = $1 and m.id = $2", [reportId, matAff]);
  check("submit_daily_report dopo il salvataggio: inviato e materiale scaricato", posted?.status !== "bozza" && posted?.mov != null, JSON.stringify(posted));
  check("rapportino già inviato: EC_STATO", code(await saveFails(withAff)) === "EC_STATO");

  // Respinto: si riapre e si salva; le righe già scaricate restano come sono.
  await as("admin");
  await one("select public.review_daily_report($1, 'respingi', 'Verifica 0008')", [reportId]);
  await as("luca");
  const reopened = await save({ ...withAff, notes: "Corretto" });
  const st = (await one<{ status: string }>("select status from daily_reports where id = $1", [reportId]))!.status;
  check("respinto: il salvataggio lo riapre come bozza", !reopened.created && st === "bozza", st);
  // 0017: di una riga già scaricata si cambia solo la quantità (o si toglie); articolo,
  // origine, magazzino e persona restano quelli dello scarico (EC_STATO).
  const postedLine = withAff.materials[0];
  check("riga già scaricata: cambio di articolo, magazzino, origine o persona → EC_STATO",
    code(await saveFails({ ...withAff, materials: [{ ...postedLine, product_id: otherProduct }] })) === "EC_STATO"
    && code(await saveFails({ ...withAff, materials: [{ ...postedLine, warehouse_id: WH_FURGONE }] })) === "EC_STATO"
    && code(await saveFails({ ...withAff, materials: [{ ...postedLine, source: "magazzino", warehouse_id: WH_CENTRAL, employee_id: null }] })) === "EC_STATO"
    && code(await saveFails({ ...withAff, workers: [...withAff.workers], materials: [{ ...postedLine, employee_id: EMP_ANDREA }] })) === "EC_STATO");
  const movs = await count("select 1 from daily_report_materials where report_id = $1 and movement_id is not null", [reportId]);
  check("righe scaricate intatte dopo i rifiuti", movs === 1, String(movs));
  const qtyOk = await saveFails({ ...withAff, materials: [{ ...postedLine, quantity: "2" }] });
  const qtyNow = (await one<{ q: string }>("select quantity::text as q from daily_report_materials where id = $1", [matAff]))?.q;
  check("0017: riga già scaricata, quantità cambiata in bozza (la differenza la registra l'invio)", qtyOk === null && Number(qtyNow) === 2, `${qtyOk} | ${qtyNow}`);
  const removeOk = await saveFails({ ...withAff, materials: [] });
  check("0017: riga già scaricata tolta dalla bozza (all'invio diventa un reso)",
    removeOk === null && (await count("select 1 from daily_report_materials where id = $1", [matAff])) === 0, removeOk ?? "");
  await save({ ...withAff, notes: "Corretto" });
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

  // Dalla 0021 i cantieri si scrivono con create_site / update_site.
  let newSite: string = randomUUID();
  const siteBase = { code: "VER-0009", name: "Cantiere verifica 0009", client: "Cliente", address: "Via Prova 1", city: "Torino",
    start_date: "2026-03-01", expected_end_date: "2026-06-01" };
  let newEquipment: string = randomUUID();
  const created = [
    await sqlError("select (public.create_site($1::jsonb))->>'id'", [JSON.stringify({ ...siteBase, operation_key: randomUUID(), budget: 120000, contract_value: 150000 })])
      .then(async (e) => { newSite = (await one<{ id: string }>("select id from sites where code = 'VER-0009'"))?.id ?? newSite; return e; }),
    // Dalla 0024 i mezzi si scrivono con create_equipment / update_equipment.
    await sqlError("select public.create_equipment($1::jsonb)", [JSON.stringify({ code: "VER-0009", name: "Mezzo verifica 0009", category: "macchinari",
      status: "disponibile", daily_cost: 85, operation_key: randomUUID() })])
      .then(async (e) => { newEquipment = (await one<{ id: string }>("select id from equipment where code = 'VER-0009'"))?.id ?? newEquipment; return e; }),
  ];
  const updated = [
    await sqlError("select public.update_site($1::jsonb)", [JSON.stringify({ ...siteBase, id: newSite, operation_key: randomUUID(),
      name: "Cantiere verifica 0009 (mod.)", budget: 125000, contract_value: null })]),
    await sqlError("select public.update_equipment($1::jsonb)", [JSON.stringify({ id: newEquipment, daily_cost: 90, notes: "mod.", operation_key: randomUUID() })]),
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
  // Dalla 0021 con update_employee: i campi non inviati (data di assunzione, costo orario) restano invariati.
  const davide = await one<{ first_name: string; last_name: string; job_title: string; phone: string; email: string; skills: string[] }>(
    "select first_name, last_name, job_title, phone, email, skills from employees where id = $1", [EMP_DAVIDE]);
  const upd = await sqlError("select public.update_employee($1::jsonb)", [JSON.stringify({ ...davide, id: EMP_DAVIDE, operation_key: randomUUID(),
    status: "malattia", notes: "Verifica 0011" })]);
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
  const lucaSiteWh = await siteWarehouseOf(db, lucaSite); // 0017: consumo dal materiale affidato al cantiere
  await seedTemp(db, lucaSiteWh, "CEM-001", 4);
  const draft = (id: string) => ({
    id, site_id: lucaSite, date: "2026-12-02", weather: "sereno", temperature: "6", problems: "", delays: "", notes: "Verifica 0012",
    incident: { occurred: false, description: "" },
    workers: [{ employee_id: EMP_GIUSEPPE, hours: "8" }],
    works: [{ id: randomUUID(), description: "Massetto", activity_id: null, quantity: "1", unit: "m²" }],
    materials: [{ id: randomUUID(), product_id: productCem, quantity: "1", source: "affidato", warehouse_id: lucaSiteWh, employee_id: EMP_GIUSEPPE }],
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

// =============================================================================
// Pacchetto 7a (migrazione 0017): consumi solo da materiale affidato
// =============================================================================
const EMP_FRANCESCO = "de000000-0002-4000-8000-000000000007";

async function consumiAffidatiChecks({ db, one, as, fails }: Pick<Ctx, "db" | "one" | "as" | "fails">) {
  console.log("\nConsumi solo da materiale affidato (0017)");
  const code = (msg: string | null) => (msg === null ? "nessun errore" : (/(EC_[A-Z]+)/.exec(msg)?.[1] ?? msg));
  const count = async (sql: string, params: unknown[] = []) => (await one<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params))!.n;
  /** Ogni controllo isolato: senza la 0017 (controprova) fallisce il controllo, non la verifica intera. */
  const safe = async (name: string, fn: () => Promise<[boolean, string?]>) => {
    try {
      const [ok, detail] = await fn();
      check(name, ok, detail ?? "");
    } catch (e) {
      check(name, false, (e as Error).message);
    }
  };
  const save = async (p: Record<string, unknown>) => one("select public.save_daily_report($1::jsonb) as r", [JSON.stringify(p)]);
  const saveFails = (p: Record<string, unknown>) => fails("select public.save_daily_report($1::jsonb)", [JSON.stringify(p)]);
  const submit = async (r: string) => Number((await one<{ n: number }>("select public.submit_daily_report($1) as n", [r]))!.n);
  const reject = async (r: string) => {
    await as("admin");
    await one("select public.review_daily_report($1, 'respingi', 'Verifica 0017')", [r]);
    await as("luca");
    await one("select public.reopen_daily_report($1)", [r]);
  };
  // Letture di controllo come superuser (la visibilità per ruolo ha i suoi controlli).
  const moves = async (r: string) => { await db.exec("reset role"); return movesRaw(r); };
  const movesRaw = async (r: string) => (await db.query<{ key: string; type: string; q: string; from_wh: string | null; to_wh: string | null; emp: string | null; usr: string | null }>(
    `select operation_key as key, type, quantity::text as q, from_warehouse_id::text as from_wh, to_warehouse_id::text as to_wh,
            employee_id::text as emp, user_id::text as usr
       from stock_movements where source_type = 'rapportino' and source_id = $1 order by seq`, [r])).rows;
  const sources = async (site: string, report: string | null = null) =>
    (await db.query<{ warehouse_id: string; product_id: string; available: string }>(
      "select warehouse_id::text, product_id::text, available::text from public.report_material_sources($1, $2)", [site, report])).rows;
  const rsm = (m: Record<string, unknown>) => fails("select public.register_stock_movement($1::jsonb)", [JSON.stringify(m)]);
  const rso = (o: Record<string, unknown>) => fails("select public.register_stock_operation($1::jsonb)", [JSON.stringify(o)]);
  const aac = (o: Record<string, unknown>) => fails("select public.assign_and_consume($1::jsonb)", [JSON.stringify(o)]);
  const reg = (o: Record<string, unknown>) => fails("select public.regularize_report_return($1::jsonb)", [JSON.stringify(o)]);
  const regRun = async (o: Record<string, unknown>) =>
    (await one<{ r: { movement_id: string; quantity: number; duplicate: boolean } }>("select public.regularize_report_return($1::jsonb) as r", [JSON.stringify(o)]))!.r;

  // --- Dati di prova (inventati) ----------------------------------------------------------
  await db.exec("reset role");
  const productCem = (await one<{ id: string }>("select id from products where organization_id = $1 and sku = 'CEM-001'", [ORG]))!.id;
  const otherProduct = (await one<{ id: string }>(
    `select m.product_id as id from stock_movements m join products p on p.id = m.product_id
      where m.organization_id = $1 and (m.to_warehouse_id = $2 or m.from_warehouse_id = $2) and p.sku <> 'CEM-001' and p.active and p.unit in ('pz','sacchi','conf')
      group by m.product_id having sum(case when m.to_warehouse_id = $2 then m.quantity else -m.quantity end) >= 10 order by 1 limit 1`, [ORG, WH_CENTRAL]))!.id;
  const villaWh = await siteWarehouseOf(db, SITE_VILLA);
  await as("admin");
  const mkSquad = async (code: string, name: string, resp: string) =>
    (await one<{ id: string }>("select public.create_warehouse($1::jsonb)::text as id", [JSON.stringify({ name, code, kind: "squadra", responsible_employee_id: resp })]))!.id;
  let sqDav = "", sqPao = "", sqClose = "";
  try {
    sqDav = await mkSquad("SQ-V17-DAV", "Squadra Davide (verifica 0017)", EMP_DAVIDE);
    sqPao = await mkSquad("SQ-V17-PAO", "Squadra Paolo (verifica 0017)", EMP_PAOLO);
    sqClose = await mkSquad("SQ-V17-CHI", "Squadra da chiudere (verifica 0017)", EMP_GIUSEPPE);
  } catch (e) {
    check("magazzini temporanei di prova creati", false, (e as Error).message);
    return;
  }
  for (const [wh, q] of [[sqDav, 20], [sqPao, 10], [sqClose, 3], [villaWh, 10]] as const) await seedTemp(db, wh, "CEM-001", q);
  await seedTemp(db, sqDav, (await one<{ sku: string }>("select sku from products where id = $1", [otherProduct]))!.sku, 5);
  // Persone inventate per le prove negative: una non attiva e una di un'altra organizzazione.
  const inactiveEmp = randomUUID();
  const foreignEmp = randomUUID();
  await db.query("insert into employees (id, organization_id, first_name, last_name, job_title, status) values ($1, $2, 'Verifica', 'Inattivo', 'Operaio', 'non_attivo')", [inactiveEmp, ORG]);
  await db.query("insert into organizations (id, name) values ($1, 'Altra impresa (test)') on conflict (id) do nothing", [ORG_B]);
  await db.query("insert into employees (id, organization_id, first_name, last_name, job_title, status) values ($1, $2, 'Verifica', 'Esterno', 'Operaio', 'attivo')", [foreignEmp, ORG_B]);

  // --- Magazzini ammessi (report_material_sources) ------------------------------------------
  console.log("\n  Magazzini ammessi per contesto");
  await safe("capocantiere, contesto consumo: magazzino del cantiere e squadra di un assegnato sì; squadra di un altro cantiere, fissi no", async () => {
    await as("luca");
    const w = new Set((await sources(SITE_VILLA)).map((r) => r.warehouse_id));
    return [w.has(villaWh) && w.has(sqDav) && !w.has(sqPao) && !w.has(WH_CENTRAL) && !w.has(WH_DEPOSITO), [...w].join(", ")];
  });
  await safe("capocantiere: cantiere non suo → EC_PERMESSO", async () => {
    await as("luca");
    const e = await fails("select * from public.report_material_sources($1)", [SITE_CONDOMINIO]);
    return [code(e) === "EC_PERMESSO", e ?? "nessun errore"];
  });
  await safe("operaio: solo i suoi temporanei e il magazzino del suo cantiere (non la squadra di un collega)", async () => {
    await as("giuseppe");
    const w = new Set((await sources(SITE_VILLA)).map((r) => r.warehouse_id));
    return [w.has(villaWh) && w.has(sqClose) && !w.has(sqDav) && !w.has(sqPao) && !w.has(WH_CENTRAL), [...w].join(", ")];
  });
  await safe("altro capocantiere: la squadra di un assegnato al suo cantiere sì, quella di Villa no", async () => {
    await as("andrea");
    const w = new Set((await sources(SITE_CONDOMINIO)).map((r) => r.warehouse_id));
    return [w.has(sqPao) && !w.has(sqDav) && !w.has(villaWh), [...w].join(", ")];
  });
  await safe("nessun costo tra le colonne restituite", async () => {
    await db.exec("reset role");
    const cols = (await db.query<{ c: string }>(
      `select unnest(proargnames) as c from pg_proc where proname = 'report_material_sources' and pronamespace = 'public'::regnamespace`)).rows.map((r) => r.c);
    return [cols.length > 0 && !cols.some((c) => /cost|valore|price/.test(c)), cols.join(", ")];
  });
  await safe("anon: report_material_sources non eseguibile", async () => {
    await as(null);
    await db.exec("set role anon");
    const e = await fails("select * from public.report_material_sources($1)", [SITE_VILLA]);
    await db.exec("reset role");
    return [e !== null, e ?? "eseguito"];
  });

  // --- Rapportino: prestito, presenti, autorizzazioni ----------------------------------------
  console.log("\n  Rapportino: materiale affidato, presenti e prestiti");
  const r1 = randomUUID();
  const r2 = randomUUID();
  const l1 = randomUUID(); // squadra di Paolo (in prestito a Villa), usato da Paolo
  const l2 = randomUUID(); // squadra di Davide (assegnato a Villa), usato da Giuseppe
  const report = (id: string, workers: string[], materials: Record<string, unknown>[], notes = "Verifica 0017") => ({
    id, site_id: SITE_VILLA, date: "2026-12-03", weather: "sereno", temperature: "5", problems: "", delays: "", notes,
    incident: { occurred: false, description: "" },
    workers: workers.map((e) => ({ employee_id: e, hours: "8" })),
    works: [{ id: `${id.slice(0, 24)}000000000001`, description: "Posa blocchi", activity_id: null, quantity: "1", unit: "m²" }],
    materials,
  });
  const line = (id: string, wh: string, emp: string, q: number, product = productCem) =>
    ({ id, product_id: product, quantity: String(q), source: "affidato", warehouse_id: wh, employee_id: emp });
  let r1Body = report(r1, [EMP_GIUSEPPE, EMP_PAOLO], [line(l1, sqPao, EMP_PAOLO, 2), line(l2, sqDav, EMP_GIUSEPPE, 3)]);

  await safe("con il prestito presente nel rapportino: la sua squadra diventa ammessa (contesto rapportino)", async () => {
    await as("luca");
    await save(r1Body);
    const w = new Set((await sources(SITE_VILLA, r1)).map((r) => r.warehouse_id));
    return [w.has(sqPao) && w.has(sqDav), [...w].join(", ")];
  });
  await safe("un altro rapportino dello stesso cantiere, senza quel prestito: la squadra non è ammessa", async () => {
    await as("luca");
    await save(report(r2, [EMP_GIUSEPPE], []));
    const w = new Set((await sources(SITE_VILLA, r2)).map((r) => r.warehouse_id));
    const e1 = await saveFails(report(r2, [EMP_GIUSEPPE], [line(randomUUID(), sqPao, EMP_GIUSEPPE, 1)]));
    const e2 = await saveFails(report(r2, [EMP_GIUSEPPE], [line(randomUUID(), sqDav, EMP_PAOLO, 1)]));
    return [!w.has(sqPao) && code(e1) === "EC_PERMESSO" && code(e2) === "EC_DATI", `${[...w].join(", ")} | ${e1} | ${e2}`];
  });
  await safe("altro capocantiere: il rapportino di Luca non è consultabile (EC_PERMESSO)", async () => {
    await as("andrea");
    const e = await fails("select * from public.report_material_sources($1, $2)", [SITE_VILLA, r1]);
    return [code(e) === "EC_PERMESSO", e ?? "nessun errore"];
  });
  await safe("scrittura diretta di una riga non ammessa: l'invio la rifiuta (EC_PERMESSO) e non scrive nulla", async () => {
    await as("luca");
    const bad = randomUUID();
    await db.query(`insert into daily_report_materials (id, report_id, organization_id, product_id, quantity, source, warehouse_id, employee_id)
                    values ($1, $2, $3, $4, 1, 'affidato', $5, $6)`, [bad, r2, ORG, productCem, sqPao, EMP_GIUSEPPE]);
    const e = await fails("select public.submit_daily_report($1)", [r2]);
    const left = await count("select 1 from stock_movements where source_type = 'rapportino' and source_id = $1", [r2]);
    await db.query("delete from daily_report_materials where id = $1", [bad]);
    return [code(e) === "EC_PERMESSO" && left === 0, `${e} | ${left}`];
  });
  await safe("invio: un movimento per riga; chi ha usato = la persona della riga; chi registra = l'autore", async () => {
    await as("luca");
    const n = await submit(r1);
    const m = await moves(r1);
    const ok = n === 2 && m.length === 2
      && m.some((x) => x.key === `report:${r1}:line:${l1}` && x.from_wh === sqPao && x.emp === EMP_PAOLO)
      && m.some((x) => x.key === `report:${r1}:line:${l2}` && x.from_wh === sqDav && x.emp === EMP_GIUSEPPE)
      && m.every((x) => x.type === "scarico_cantiere" && x.usr === USERS.luca.profile);
    await db.exec("reset role");
    const linked = await count("select 1 from daily_report_materials d join stock_movements m on m.id = d.movement_id where d.report_id = $1 and d.employee_id = m.employee_id", [r1]);
    return [ok && linked === 2, JSON.stringify(m)];
  });

  // --- Righe già scaricate: difesa contro le scritture dirette ------------------------------
  console.log("\n  Righe già scaricate");
  await safe("rapportino respinto e riaperto dall'autore: torna bozza con le righe scaricate", async () => {
    await reject(r1);
    await db.exec("reset role");
    return [(await count("select 1 from daily_reports where id = $1 and status = 'bozza'", [r1])) === 1
      && (await count("select 1 from daily_report_materials where report_id = $1 and movement_id is not null", [r1])) === 2];
  });
  await safe("scrittura diretta su una riga scaricata: articolo, magazzino, persona, origine e movimento rifiutati", async () => {
    await as("luca");
    const tries = [
      ["update daily_report_materials set product_id = $2 where id = $1", [l2, otherProduct]],
      ["update daily_report_materials set warehouse_id = $2 where id = $1", [l2, sqPao]],
      ["update daily_report_materials set employee_id = $2 where id = $1", [l2, EMP_PAOLO]],
      ["update daily_report_materials set source = 'magazzino', employee_id = null where id = $1", [l2]],
      ["update daily_report_materials set movement_id = null where id = $1", [l2]],
    ] as const;
    const errs: (string | null)[] = [];
    for (const [sql, params] of tries) errs.push(await fails(sql, [...params]));
    await db.exec("reset role");
    const mid = (await one<{ id: string }>("select id::text from stock_movements where operation_key = $1", [`report:${r1}:line:${l1}`]))!.id;
    await as("luca");
    const ins = await fails(`insert into daily_report_materials (report_id, organization_id, product_id, quantity, source, warehouse_id, employee_id, movement_id)
                             values ($1, $2, $3, 1, 'affidato', $4, $5, $6)`, [r1, ORG, productCem, sqPao, EMP_PAOLO, mid]);
    return [errs.every((e) => e !== null) && ins !== null, [...errs, ins].map(code).join(" / ")];
  });
  await safe("scrittura diretta: la quantità di una riga scaricata si cambia in bozza (la differenza la registra l'invio)", async () => {
    await as("luca");
    const n = (await db.query("update daily_report_materials set quantity = 3 where id = $1 returning 1", [l2])).rows.length;
    return [n === 1, String(n)];
  });
  await safe("save_daily_report del titolare (rapportino suo): stesse regole sulle righe scaricate (EC_STATO)", async () => {
    await db.exec("reset role");
    await siteWarehouseOf(db, SITE_CONDOMINIO);
    await seedTemp(db, await siteWarehouseOf(db, SITE_CONDOMINIO), "CEM-001", 2);
    const condWh = await siteWarehouseOf(db, SITE_CONDOMINIO);
    const ra = randomUUID();
    const la = randomUUID();
    const body = { ...report(ra, [EMP_PAOLO], [line(la, condWh, EMP_PAOLO, 1)]), site_id: SITE_CONDOMINIO };
    await as("admin");
    await save(body);
    await submit(ra);
    await one("select public.review_daily_report($1, 'respingi', 'Verifica 0017')", [ra]);
    await one("select public.reopen_daily_report($1)", [ra]);
    const e = await saveFails({ ...body, materials: [{ ...body.materials[0], employee_id: EMP_FRANCESCO }] });
    const ok = await saveFails({ ...body, materials: [{ ...body.materials[0], quantity: "1" }] });
    return [code(e) === "EC_STATO" && ok === null, `${e} | ${ok}`];
  });

  // --- Reinvio: solo la differenza, dai movimenti immutabili --------------------------------
  console.log("\n  Reinvio: solo la differenza");
  await safe("caso di collaudo: riaperto, quantità ridotta (3 → 1), reinviato → un solo reso, verso l'origine, con l'utilizzatore originale", async () => {
    await as("luca");
    r1Body = report(r1, [EMP_GIUSEPPE, EMP_PAOLO], [line(l1, sqPao, EMP_PAOLO, 2), line(l2, sqDav, EMP_GIUSEPPE, 1)]);
    await save(r1Body);
    const before = await stockOf(db, sqDav, "CEM-001");
    await as("luca");
    const n = await submit(r1);
    const m = (await moves(r1)).filter((x) => x.type === "reso_cantiere");
    const after = await stockOf(db, sqDav, "CEM-001");
    const audit = await count("select 1 from audit_logs where entity_id = $1 and action = 'rapportino.rettifica_consumi'", [r1]);
    return [n === 1 && m.length === 1 && m[0].key === `report:${r1}:line:${l2}:rettifica:1` && Number(m[0].q) === 2
      && m[0].to_wh === sqDav && m[0].emp === EMP_GIUSEPPE && after - before === 2 && audit === 1, JSON.stringify({ n, m, before, after, audit })];
  });
  await safe("reinvio senza modifiche: nessun movimento", async () => {
    await reject(r1);
    const before = (await moves(r1)).length;
    await as("luca");
    const n = await submit(r1);
    return [n === 0 && (await moves(r1)).length === before, `${n}`];
  });
  await safe("quantità aumentata (1 → 4): uno scarico di 3 con chiave :rettifica:2, stessa origine e persona", async () => {
    await reject(r1);
    r1Body = report(r1, [EMP_GIUSEPPE, EMP_PAOLO], [line(l1, sqPao, EMP_PAOLO, 2), line(l2, sqDav, EMP_GIUSEPPE, 4)]);
    await save(r1Body);
    const n = await submit(r1);
    const m = (await moves(r1)).find((x) => x.key === `report:${r1}:line:${l2}:rettifica:2`);
    return [n === 1 && m?.type === "scarico_cantiere" && Number(m.q) === 3 && m.from_wh === sqDav && m.emp === EMP_GIUSEPPE, JSON.stringify(m)];
  });
  await safe("rettifica in più con l'utilizzatore non più presente: EC_DATI, nulla scritto", async () => {
    await reject(r1);
    const before = (await moves(r1)).length;
    await as("luca");
    await save(report(r1, [EMP_PAOLO], [line(l1, sqPao, EMP_PAOLO, 2), line(l2, sqDav, EMP_GIUSEPPE, 5)]));
    const e = await fails("select public.submit_daily_report($1)", [r1]);
    return [code(e) === "EC_DATI" && /non è più tra i presenti/.test(e ?? "") && (await moves(r1)).length === before, e ?? "nessun errore"];
  });
  await safe("rettifica in più da un magazzino non più ammesso (prestito tolto): EC_PERMESSO", async () => {
    await as("luca");
    await save(report(r1, [EMP_GIUSEPPE], [line(l1, sqPao, EMP_PAOLO, 3), line(l2, sqDav, EMP_GIUSEPPE, 4)]));
    const e = await fails("select public.submit_daily_report($1)", [r1]);
    return [code(e) === "EC_PERMESSO", e ?? "nessun errore"];
  });
  await safe("riga tolta (anche con il prestito non più presente): reso del netto verso l'origine, con l'utilizzatore originale", async () => {
    await as("luca");
    await save(report(r1, [EMP_GIUSEPPE], [line(l2, sqDav, EMP_GIUSEPPE, 4)]));
    const n = await submit(r1);
    const m = (await moves(r1)).find((x) => x.key === `report:${r1}:line:${l1}:rettifica:1`);
    return [n === 1 && m?.type === "reso_cantiere" && Number(m.q) === 2 && m.to_wh === sqPao && m.emp === EMP_PAOLO, JSON.stringify(m)];
  });
  await safe("riga tolta, reinvio ripetuto: nessun doppio reso", async () => {
    await reject(r1);
    const before = (await moves(r1)).length;
    await as("luca");
    const n = await submit(r1);
    return [n === 0 && (await moves(r1)).length === before, `${n}`];
  });
  await safe("cantiere non modificabile se il rapportino ha movimenti, anche di righe tolte", async () => {
    await reject(r1);
    const e = await saveFails({ ...report(r1, [EMP_GIUSEPPE], [line(l2, sqDav, EMP_GIUSEPPE, 4)]), site_id: SITE_CAPANNONE });
    await as("luca");
    await submit(r1);
    return [code(e) === "EC_STATO", e ?? "nessun errore"];
  });

  // --- Origine chiusa: errore chiaro e regolarizzazione del titolare ---------------------------
  console.log("\n  Origine chiusa e «Regolarizza reso»");
  const r3 = randomUUID();
  const l4 = randomUUID();
  const r3Body = (q: number) => report(r3, [EMP_GIUSEPPE], [line(l4, sqClose, EMP_GIUSEPPE, q)]);
  let regKey = "";
  await safe("origine chiusa: il reinvio con meno materiale è rifiutato con un messaggio per il capocantiere (avvisa il titolare)", async () => {
    await as("luca");
    await save(r3Body(3));
    await submit(r3);
    await as("admin");
    const closed = await fails("select public.close_warehouse($1)", [sqClose]);
    await reject(r3);
    await save(r3Body(1));
    const before = (await moves(r3)).length;
    await as("luca");
    const e = await fails("select public.submit_daily_report($1)", [r3]);
    const st = (await one<{ s: string }>("select status as s from daily_reports where id = $1", [r3]))!.s;
    return [closed === null && code(e) === "EC_STATO" && /è chiuso/.test(e ?? "") && /Avvisa il titolare/.test(e ?? "") && /Regolarizza reso/.test(e ?? "")
      && (await moves(r3)).length === before && st === "bozza", `${closed} | ${e} | ${st}`];
  });
  await safe("regolarizzazione: solo il titolare (capocantiere EC_PERMESSO)", async () => {
    await as("luca");
    const e = await reg({ operation_key: randomUUID(), report_id: r3, line_id: l4, to_warehouse_id: WH_CENTRAL, quantity: 2, reason: "Squadra sciolta" });
    return [code(e) === "EC_PERMESSO", e ?? "nessun errore"];
  });
  await safe("regolarizzazione: quantità diversa da quella calcolata dal registro → EC_DATI; motivo mancante → EC_DATI", async () => {
    await as("admin");
    const e1 = await reg({ operation_key: randomUUID(), report_id: r3, line_id: l4, to_warehouse_id: WH_CENTRAL, quantity: 1, reason: "Squadra sciolta" });
    const e2 = await reg({ operation_key: randomUUID(), report_id: r3, line_id: l4, to_warehouse_id: WH_CENTRAL, quantity: 2, reason: "" });
    return [code(e1) === "EC_DATI" && code(e2) === "EC_DATI", `${e1} | ${e2}`];
  });
  await safe("regolarizzazione del titolare: reso verso la destinazione scelta, utilizzatore originale, chiave :rettifica:1, audit", async () => {
    await as("admin");
    regKey = randomUUID();
    const r = await regRun({ operation_key: regKey, report_id: r3, line_id: l4, to_warehouse_id: WH_CENTRAL, quantity: 2, reason: "Squadra sciolta, materiale rientrato in sede" });
    const m = (await moves(r3)).find((x) => x.key === `report:${r3}:line:${l4}:rettifica:1`);
    const audit = await count("select 1 from audit_logs where entity_id = $1 and action = 'rapportino.regolarizzazione_reso'", [r3]); // superuser (moves)
    const rows = await count("select 1 from report_return_regularizations where report_id = $1", [r3]);
    return [!r.duplicate && m?.type === "reso_cantiere" && Number(m.q) === 2 && m.to_wh === WH_CENTRAL && m.emp === EMP_GIUSEPPE
      && m.usr === USERS.admin.profile && audit === 1 && rows === 1, JSON.stringify({ r, m, audit, rows })];
  });
  await safe("regolarizzazione ripetuta con la stessa chiave: duplicato, nessun movimento in più", async () => {
    await as("admin");
    const before = (await moves(r3)).length;
    const r = await regRun({ operation_key: regKey, report_id: r3, line_id: l4, to_warehouse_id: WH_CENTRAL, quantity: 2, reason: "Squadra sciolta, materiale rientrato in sede" });
    return [r.duplicate && (await moves(r3)).length === before, JSON.stringify(r)];
  });
  await safe("stessa chiave con destinazione, motivo o quantità diversi: EC_CHIAVE", async () => {
    await as("admin");
    const base = { operation_key: regKey, report_id: r3, line_id: l4, to_warehouse_id: WH_CENTRAL, quantity: 2, reason: "Squadra sciolta, materiale rientrato in sede" };
    const e = [await reg({ ...base, to_warehouse_id: WH_DEPOSITO }), await reg({ ...base, reason: "Altro motivo scritto" }), await reg({ ...base, quantity: 1 })];
    return [e.every((x) => code(x) === "EC_CHIAVE"), e.map(code).join(" / ")];
  });
  await safe("dopo la regolarizzazione il reinvio non registra un secondo reso", async () => {
    await as("luca");
    const before = (await moves(r3)).length;
    const n = await submit(r3);
    const st = (await one<{ s: string }>("select status as s from daily_reports where id = $1", [r3]))!.s;
    const resi = (await moves(r3)).filter((x) => x.type === "reso_cantiere").length;
    return [n === 0 && (await moves(r3)).length === before && st === "inviato" && resi === 1, `${n} | ${st} | ${resi}`];
  });
  await safe("report_return_regularizations: non leggibile né scrivibile dalle API; UPDATE, DELETE e TRUNCATE rifiutati anche al proprietario", async () => {
    await as("admin");
    const read = await fails("select 1 from report_return_regularizations");
    const errs: (string | null)[] = [];
    for (const who of ["postgres", "service_role"] as const) {
      await db.exec("reset role");
      if (who === "service_role") await db.exec("set role service_role");
      errs.push(await fails("update report_return_regularizations set reason = 'x' where report_id = $1", [r3]));
      errs.push(await fails("delete from report_return_regularizations where report_id = $1", [r3]));
      await db.exec("begin");
      errs.push(await fails("truncate report_return_regularizations"));
      await db.exec("rollback");
    }
    await db.exec("reset role");
    return [read !== null && errs.every((e) => e !== null) && (await count("select 1 from report_return_regularizations where report_id = $1", [r3])) === 1,
      [read, ...errs].map(code).join(" / ")];
  });

  // --- Percorsi di scarico e «chi ha usato» -------------------------------------------------
  console.log("\n  Percorsi di scarico e chi ha usato il materiale");
  const mv = (o: Record<string, unknown>) => ({ product_id: productCem, quantity: 1, type: "scarico_cantiere", site_id: SITE_VILLA, operation_key: randomUUID(), ...o });
  await safe("register_stock_movement: capocantiere con un'altra persona come utilizzatore → EC_PERMESSO", async () => {
    await as("luca");
    // Magazzino del suo cantiere (accessibile anche prima della 0017): l'errore viene dall'utilizzatore.
    const e = await rsm(mv({ from_warehouse_id: villaWh, employee_id: EMP_DAVIDE }));
    return [code(e) === "EC_PERMESSO" && /solo il materiale che hai usato tu/.test(e ?? ""), e ?? "nessun errore"];
  });
  await safe("register_stock_movement: capocantiere da una squadra di un altro cantiere → EC_PERMESSO", async () => {
    await as("luca");
    const e = await rsm(mv({ from_warehouse_id: sqPao }));
    return [code(e) === "EC_PERMESSO", e ?? "nessun errore"];
  });
  await safe("register_stock_movement: consumo ammesso; utilizzatore = chi registra (capocantiere); reinvio identico = duplicato; dati diversi → EC_CHIAVE", async () => {
    await as("luca");
    const k = randomUUID();
    const body = mv({ from_warehouse_id: sqDav, operation_key: k, reason: "Consumo di prova" });
    const id1 = (await one<{ id: string }>("select public.register_stock_movement($1::jsonb)::text as id", [JSON.stringify(body)]))!.id;
    const id2 = (await one<{ id: string }>("select public.register_stock_movement($1::jsonb)::text as id", [JSON.stringify(body)]))!.id;
    const diff = await rsm({ ...body, reason: "Altra causale" });
    await db.exec("reset role");
    const row = await one<{ emp: string; usr: string }>("select employee_id::text as emp, user_id::text as usr from stock_movements where id = $1", [id1]);
    return [id1 === id2 && code(diff) === "EC_CHIAVE" && row?.emp === EMP_LUCA && row.usr === USERS.luca.profile, `${diff} | ${JSON.stringify(row)}`];
  });
  await safe("register_stock_movement: titolare, scarico manuale da un magazzino fisso → EC_DATI", async () => {
    await as("admin");
    const e = await rsm(mv({ mode: "manuale", from_warehouse_id: WH_CENTRAL, employee_id: EMP_DAVIDE }));
    return [code(e) === "EC_DATI", e ?? "nessun errore"];
  });
  await safe("register_stock_movement: titolare con utilizzatore indicato → user_id titolare, employee_id = persona indicata", async () => {
    await as("admin");
    const id = (await one<{ id: string }>("select public.register_stock_movement($1::jsonb)::text as id",
      [JSON.stringify(mv({ from_warehouse_id: sqDav, employee_id: EMP_DAVIDE }))]))!.id;
    await db.exec("reset role");
    const row = await one<{ emp: string; usr: string }>("select employee_id::text as emp, user_id::text as usr from stock_movements where id = $1", [id]);
    return [row?.emp === EMP_DAVIDE && row.usr === USERS.admin.profile, JSON.stringify(row)];
  });
  await safe("register_stock_movement: titolare senza utilizzatore, persona non attiva o di un'altra organizzazione → EC_DATI", async () => {
    await as("admin");
    const e = [await rsm(mv({ from_warehouse_id: sqDav })), await rsm(mv({ from_warehouse_id: sqDav, employee_id: inactiveEmp })),
      await rsm(mv({ from_warehouse_id: sqDav, employee_id: foreignEmp }))];
    return [e.every((x) => code(x) === "EC_DATI"), e.join(" | ")];
  });
  await safe("register_stock_movement: utilizzatore su un movimento che non è un consumo → EC_DATI", async () => {
    await as("admin");
    const e = await rsm({ product_id: productCem, quantity: 1, type: "carico_iniziale", to_warehouse_id: WH_CENTRAL, employee_id: EMP_DAVIDE, operation_key: randomUUID() });
    return [code(e) === "EC_DATI", e ?? "nessun errore"];
  });
  const opBody = (o: Record<string, unknown>) => ({ kind: "consumo", operation_key: randomUUID(), site_id: SITE_VILLA, lines: [{ product_id: productCem, quantity: 1 }], ...o });
  await safe("register_stock_operation: operaio dalla squadra di un collega → EC_PERMESSO; con un altro utilizzatore → EC_PERMESSO", async () => {
    await as("giuseppe");
    const e1 = await rso(opBody({ from_warehouse_id: sqDav }));
    const e2 = await rso(opBody({ from_warehouse_id: villaWh, employee_id: EMP_DAVIDE }));
    return [code(e1) === "EC_PERMESSO" && code(e2) === "EC_PERMESSO", `${e1} | ${e2}`];
  });
  await safe("register_stock_operation: capocantiere con un altro utilizzatore → EC_PERMESSO; titolare da un fisso → EC_DATI", async () => {
    await as("luca");
    const e1 = await rso(opBody({ from_warehouse_id: villaWh, employee_id: EMP_DAVIDE }));
    await as("admin");
    const e2 = await rso(opBody({ from_warehouse_id: WH_CENTRAL, employee_id: EMP_DAVIDE }));
    return [code(e1) === "EC_PERMESSO" && code(e2) === "EC_DATI", `${e1} | ${e2}`];
  });
  await safe("register_stock_operation: titolare con utilizzatore indicato → testata e movimento con user_id titolare ed employee_id indicato", async () => {
    await as("admin");
    const r = (await one<{ r: { id: string } }>("select public.register_stock_operation($1::jsonb) as r", [JSON.stringify(opBody({ from_warehouse_id: sqDav, employee_id: EMP_DAVIDE }))]))!.r;
    await db.exec("reset role");
    const row = await one<{ e1: string; u1: string; e2: string; u2: string }>(
      `select o.employee_id::text as e1, o.user_id::text as u1, m.employee_id::text as e2, m.user_id::text as u2
         from stock_operations o join stock_movements m on m.operation_id = o.id where o.id = $1`, [r.id]);
    return [row?.e1 === EMP_DAVIDE && row.e2 === EMP_DAVIDE && row.u1 === USERS.admin.profile && row.u2 === USERS.admin.profile, JSON.stringify(row)];
  });
  await safe("register_stock_operation: stessa chiave, contenuto identico → duplicato; un solo campo diverso → EC_CHIAVE (uno per campo)", async () => {
    await as("admin");
    const supplier = (await db.query<{ id: string }>("select id::text from suppliers where organization_id = $1 and active order by id limit 2", [ORG])).rows;
    const base = opBody({ from_warehouse_id: sqDav, employee_id: EMP_DAVIDE, note: "Nota", reason: "Motivo", document_ref: "DOC-1",
      lines: [{ product_id: productCem, quantity: 1 }, { product_id: otherProduct, quantity: 1 }] });
    const first = (await one<{ r: { duplicate: boolean } }>("select public.register_stock_operation($1::jsonb) as r", [JSON.stringify(base)]))!.r;
    const again = (await one<{ r: { duplicate: boolean } }>("select public.register_stock_operation($1::jsonb) as r", [JSON.stringify({ ...base, client_recorded_at: new Date().toISOString() })]))!.r;
    const variants: [string, Record<string, unknown>][] = [
      ["note", { note: "Altra nota" }], ["motivo", { reason: "Altro motivo" }], ["documento", { document_ref: "DOC-2" }],
      ["persona", { employee_id: EMP_GIUSEPPE }], ["cantiere", { site_id: SITE_CAPANNONE }], ["origine", { from_warehouse_id: villaWh }],
      ["quantità", { lines: [{ product_id: productCem, quantity: 2 }, { product_id: otherProduct, quantity: 1 }] }],
      ["righe", { lines: [{ product_id: productCem, quantity: 1 }] }],
      ["fornitore", { supplier_id: supplier[0]?.id }],
    ];
    const out: string[] = [];
    for (const [label, v] of variants) out.push(`${label}:${code(await rso({ ...base, ...v }))}`);
    const acq = { kind: "acquisto", operation_key: randomUUID(), to_warehouse_id: WH_CENTRAL, supplier_id: supplier[0]?.id, lines: [{ product_id: productCem, quantity: 1 }] };
    await rso(acq);
    out.push(`fornitore (acquisto):${code(await rso({ ...acq, supplier_id: supplier[1]?.id }))}`);
    const rett = { kind: "rettifica", operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL, adjustment: "aumento", reason: "Differenza inventario", lines: [{ product_id: productCem, quantity: 1 }] };
    await rso(rett);
    out.push(`verso:${code(await rso({ ...rett, adjustment: "diminuzione" }))}`);
    return [!first.duplicate && again.duplicate && out.every((x) => x.endsWith(":EC_CHIAVE")), out.join(", ")];
  });
  await safe("assign_and_consume: solo il titolare (EC_PERMESSO); utilizzatore e motivo obbligatori; origine fissa e destinazione temporanea", async () => {
    const body = { operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL, to_warehouse_id: sqDav, site_id: SITE_VILLA, employee_id: EMP_DAVIDE,
      reason: "Materiale preso al volo", lines: [{ product_id: productCem, quantity: 2 }] };
    await as("luca");
    const e1 = await aac(body);
    await as("admin");
    const e2 = await aac({ ...body, employee_id: null });
    const e3 = await aac({ ...body, reason: "" });
    const e4 = await aac({ ...body, from_warehouse_id: sqPao });
    const e5 = await aac({ ...body, to_warehouse_id: WH_DEPOSITO });
    return [code(e1) === "EC_PERMESSO" && [e2, e3, e4, e5].every((x) => code(x) === "EC_DATI"), [e1, e2, e3, e4, e5].map(code).join(" / ")];
  });
  await safe("assign_and_consume: affidamento + consumo in una transazione; user_id titolare, employee_id indicato; duplicato; dati diversi → EC_CHIAVE", async () => {
    await as("admin");
    const k = randomUUID();
    const body = { operation_key: k, from_warehouse_id: WH_CENTRAL, to_warehouse_id: sqDav, site_id: SITE_VILLA, employee_id: EMP_DAVIDE,
      reason: "Materiale preso al volo", lines: [{ product_id: productCem, quantity: 2 }] };
    const sq0 = await stockOf(db, sqDav, "CEM-001");
    await as("admin");
    const r1x = (await one<{ r: { affidamento: { id: string }; consumo: { id: string }; duplicate: boolean } }>("select public.assign_and_consume($1::jsonb) as r", [JSON.stringify(body)]))!.r;
    const r2x = (await one<{ r: { duplicate: boolean } }>("select public.assign_and_consume($1::jsonb) as r", [JSON.stringify(body)]))!.r;
    const diff = await aac({ ...body, employee_id: EMP_GIUSEPPE });
    await db.exec("reset role");
    const m = (await db.query<{ type: string; emp: string; usr: string; key: string }>(
      `select type, employee_id::text as emp, user_id::text as usr, operation_key as key from stock_movements where operation_id in ($1, $2) order by seq`,
      [r1x.affidamento.id, r1x.consumo.id])).rows;
    const sq1 = await stockOf(db, sqDav, "CEM-001");
    return [!r1x.duplicate && r2x.duplicate && code(diff) === "EC_CHIAVE" && m.length === 2 && sq1 === sq0
      && m[0].type === "affidamento" && m[0].emp === EMP_DAVIDE && m[0].key === `affcons:${k}:aff:line:1`
      && m[1].type === "scarico_cantiere" && m[1].emp === EMP_DAVIDE && m[1].key === `affcons:${k}:con:line:1`
      && m.every((x) => x.usr === USERS.admin.profile), JSON.stringify({ m, diff, sq0, sq1 })];
  });
  await safe("assign_and_consume: stato parziale (una sola testata) → EC_CHIAVE, nulla scritto", async () => {
    const k = randomUUID();
    await db.exec("reset role");
    await db.query(`insert into stock_operations (organization_id, number, kind, from_warehouse_id, to_warehouse_id, employee_id, note, reason, document_ref, operation_key)
                    values ($1, 'MOV-VERIFICA', 'affidamento', $2, $3, $4, '', 'Materiale preso al volo', '', $5)`, [ORG, WH_CENTRAL, sqDav, EMP_DAVIDE, `affcons:${k}:aff`]);
    const before = await count("select 1 from stock_movements");
    await as("admin");
    const e = await aac({ operation_key: k, from_warehouse_id: WH_CENTRAL, to_warehouse_id: sqDav, site_id: SITE_VILLA, employee_id: EMP_DAVIDE,
      reason: "Materiale preso al volo", lines: [{ product_id: productCem, quantity: 1 }] });
    await db.exec("reset role");
    return [code(e) === "EC_CHIAVE" && (await count("select 1 from stock_movements")) === before, e ?? "nessun errore"];
  });
  await safe("assign_and_consume multi-riga: due articoli, una chiave, quattro movimenti; una riga oltre la giacenza annulla tutto", async () => {
    await as("admin");
    const k = randomUUID();
    const body = { operation_key: k, from_warehouse_id: WH_CENTRAL, to_warehouse_id: sqDav, site_id: SITE_VILLA, employee_id: EMP_DAVIDE,
      reason: "Materiale preso al volo", lines: [{ product_id: productCem, quantity: 1 }, { product_id: otherProduct, quantity: 1 }] };
    await one("select public.assign_and_consume($1::jsonb)", [JSON.stringify(body)]);
    await db.exec("reset role");
    const n = await count("select 1 from stock_movements where operation_key like $1", [`affcons:${k}:%`]);
    const users = await count("select 1 from stock_movements where operation_key like $1 and user_id <> $2", [`affcons:${k}:%`, USERS.admin.profile]);
    const before = await count("select 1 from stock_movements");
    const opsBefore = await count("select 1 from stock_operations");
    await as("admin");
    const e = await aac({ ...body, operation_key: randomUUID(), lines: [{ product_id: productCem, quantity: 1 }, { product_id: otherProduct, quantity: 999999 }] });
    await db.exec("reset role");
    const after = await count("select 1 from stock_movements");
    const opsAfter = await count("select 1 from stock_operations");
    return [n === 4 && users === 0 && e !== null && after === before && opsAfter === opsBefore, JSON.stringify({ n, users, e, before, after, opsBefore, opsAfter })];
  });
  await safe("rientro (non consumo): il capocantiere indica un'altra persona dal magazzino del suo cantiere → accettato; user_id = capocantiere", async () => {
    await as("luca");
    const r = (await one<{ r: { id: string } }>("select public.register_stock_operation($1::jsonb) as r", [JSON.stringify({
      kind: "rientro", operation_key: randomUUID(), from_warehouse_id: villaWh, to_warehouse_id: WH_CENTRAL, employee_id: EMP_DAVIDE,
      lines: [{ product_id: productCem, quantity: 1 }] })]))!.r;
    await db.exec("reset role");
    const row = await one<{ e: string; u: string }>("select employee_id::text as e, user_id::text as u from stock_movements where operation_id = $1", [r.id]);
    return [row?.e === EMP_DAVIDE && row.u === USERS.luca.profile, JSON.stringify(row)];
  });
  await safe("consegna di una richiesta: affidamento al magazzino del cantiere (responsabile), nessuno scarico", async () => {
    await db.exec("reset role"); // richiesta approvata di prova, scritta come superuser
    const req = (await one<{ id: string }>("insert into material_requests (organization_id, site_id, requester_id, needed_by, status) values ($1, $2, $3, current_date + 2, 'approvata') returning id::text",
      [ORG, SITE_VILLA, USERS.admin.profile]))!.id;
    const item = (await one<{ id: string }>("insert into material_request_items (request_id, organization_id, product_id, quantity_requested, quantity_approved) values ($1, $2, $3, 5, 5) returning id::text",
      [req, ORG, productCem]))!.id;
    const wh0 = await stockOf(db, villaWh, "CEM-001");
    await as("admin");
    const k = randomUUID();
    await one("select public.deliver_material_request($1, $2, $3::jsonb, 'Consegna di prova', $4)", [req, WH_CENTRAL, JSON.stringify([{ item_id: item, quantity: 2 }]), k]);
    await db.exec("reset role");
    const m = await one<{ type: string; to_wh: string; emp: string; site: string }>(
      "select type, to_warehouse_id::text as to_wh, employee_id::text as emp, site_id::text as site from stock_movements where operation_key = $1",
      [`request:${req}:delivery:${k}:${item}`]);
    const wh1 = await stockOf(db, villaWh, "CEM-001");
    return [m?.type === "affidamento" && m.to_wh === villaWh && m.emp === EMP_LUCA && m.site === SITE_VILLA && wh1 - wh0 === 2, JSON.stringify({ m, wh0, wh1 })];
  });
  await safe("consegna registrata prima della 0017 (scarico dal fisso), ripetuta: riconosciuta come duplicato", async () => {
    await db.exec("reset role"); // richiesta approvata di prova, scritta come superuser
    const req = (await one<{ id: string }>("insert into material_requests (organization_id, site_id, requester_id, needed_by, status) values ($1, $2, $3, current_date + 2, 'approvata') returning id::text",
      [ORG, SITE_VILLA, USERS.admin.profile]))!.id;
    const item = (await one<{ id: string }>("insert into material_request_items (request_id, organization_id, product_id, quantity_requested, quantity_approved) values ($1, $2, $3, 5, 5) returning id::text",
      [req, ORG, productCem]))!.id;
    const k = randomUUID();
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
    await db.exec("begin");
    await db.query("select pg_advisory_xact_lock(hashtext('mov:' || $1::text))", [ORG]);
    await db.query(`select public._post_movement($1, jsonb_build_object('product_id', $2::text, 'quantity', 1, 'type', 'scarico_cantiere',
                      'from_warehouse_id', $3::text, 'site_id', $4::text, 'source_type', 'richiesta', 'source_id', $5::text, 'operation_key', $6::text))`,
      [ORG, productCem, WH_CENTRAL, SITE_VILLA, req, `request:${req}:delivery:${k}:${item}`]);
    await db.exec("commit");
    const before = await count("select 1 from stock_movements");
    await as("admin");
    const n = (await one<{ n: number }>("select public.deliver_material_request($1, $2, $3::jsonb, '', $4) as n", [req, WH_CENTRAL, JSON.stringify([{ item_id: item, quantity: 1 }]), k]))!.n;
    await db.exec("reset role");
    return [n === 0 && (await count("select 1 from stock_movements")) === before, String(n)];
  });

  // --- Righe storiche: scaricate con una chiave precedente alla 0017 -------------------------
  console.log("\n  Righe storiche (chiave precedente alla 0017)");
  {
    // Come i dati dimostrativi: riga «magazzino» scaricata con la chiave report:{r}:submit:{n}.
    const rl = randomUUID();
    const ll = randomUUID();
    const legacyBody = report(rl, [EMP_GIUSEPPE], [{ id: ll, product_id: productCem, quantity: "2", source: "magazzino", warehouse_id: WH_CENTRAL }], "Verifica righe storiche");
    let ready = false;
    try {
      await as("luca");
      await save(legacyBody);
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub', '', false)");
      await db.exec("begin");
      await db.query("select pg_advisory_xact_lock(hashtext('mov:' || $1::text))", [ORG]);
      const mv = (await one<{ id: string }>(`select public._post_movement($1, jsonb_build_object('product_id', $2::text, 'quantity', 2, 'type', 'scarico_cantiere',
                      'from_warehouse_id', $3::text, 'site_id', $4::text, 'source_type', 'rapportino', 'source_id', $5::text,
                      'operation_key', $6::text))::text as id`, [ORG, productCem, WH_CENTRAL, SITE_VILLA, rl, `report:${rl}:submit:0`]))!.id;
      await db.exec("commit");
      await db.query("update daily_report_materials set movement_id = $2 where id = $1", [ll, mv]);
      ready = true;
    } catch (e) {
      check("righe storiche: dati di prova preparati", false, (e as Error).message);
    }
    if (ready) {
      await safe("riga storica: la bozza si salva invariata, senza perdite", async () => {
        await as("luca");
        const e = await saveFails(legacyBody);
        await db.exec("reset role");
        const row = await one<{ q: string; src: string; wh: string; mv: string | null }>(
          "select quantity::text as q, source as src, warehouse_id::text as wh, movement_id::text as mv from daily_report_materials where id = $1", [ll]);
        return [e === null && row?.q === "2.000" && row.src === "magazzino" && row.wh === WH_CENTRAL && row.mv !== null, `${e} ${JSON.stringify(row)}`];
      });
      await safe("riga storica: quantità cambiata o riga tolta con save_daily_report → EC_STATO, nulla cambia", async () => {
        await as("luca");
        const e1 = await saveFails({ ...legacyBody, materials: [{ ...legacyBody.materials[0], quantity: "1" }] });
        const e2 = await saveFails({ ...legacyBody, materials: [] });
        await db.exec("reset role");
        const q = (await one<{ q: string }>("select quantity::text as q from daily_report_materials where id = $1", [ll]))?.q;
        return [code(e1) === "EC_STATO" && code(e2) === "EC_STATO" && q === "2.000", `${e1} | ${e2} | ${q}`];
      });
      await safe("riga storica: modifica o cancellazione diretta dalle API → EC_STATO", async () => {
        await as("luca");
        const e1 = await fails("update daily_report_materials set quantity = 1 where id = $1", [ll]);
        const e2 = await fails("delete from daily_report_materials where id = $1", [ll]);
        await db.exec("reset role");
        const n = await count("select 1 from daily_report_materials where id = $1 and quantity = 2", [ll]);
        return [code(e1) === "EC_STATO" && code(e2) === "EC_STATO" && n === 1, `${e1} | ${e2} | ${n}`];
      });
      await safe("riga storica: l'invio non la riscarica e non la rifiuta (come prima della 0017)", async () => {
        await as("luca");
        const before = (await moves(rl)).length;
        await as("luca");
        const n = await submit(rl);
        const after = await moves(rl);
        const st = (await one<{ s: string }>("select status as s from daily_reports where id = $1", [rl]))!.s;
        return [n === 0 && after.length === before && before === 1 && st === "inviato", JSON.stringify({ n, before, after: after.length, st })];
      });
    }
  }

  // --- Catalogo: privilegi, scrittori del registro, ordine dei lock ---------------------------
  console.log("\n  Catalogo");
  // --- Coerenza TS ↔ SQL: stessa matrice ruolo × contesto × persona × magazzino ------------------
  await safe("coerenza TS↔SQL: canConsumeFrom (TS) = _consume_allowed (SQL) su ruolo × cantiere × magazzino × persona, stessi dati", async () => {
    await db.exec("reset role");
    const emps = (await db.query<{ id: string; site_id: string | null; status: string }>("select id::text, site_id::text, status from employees where organization_id = $1", [ORG])).rows;
    const sitesRows = (await db.query<{ id: string; foreman_id: string | null }>("select id::text, foreman_id::text from sites where organization_id = $1", [ORG])).rows;
    const whs = (await db.query<{ id: string; kind: string; active: boolean; site_id: string | null; responsible_employee_id: string | null }>(
      "select id::text, kind, active, site_id::text, responsible_employee_id::text from warehouses where organization_id = $1", [ORG])).rows;
    const tsDb = {
      employees: emps.map((e) => ({ id: e.id, siteId: e.site_id, status: e.status })),
      sites: sitesRows.map((x) => ({ id: x.id, foremanId: x.foreman_id })),
      users: [],
      warehouses: whs.map((w) => ({ id: w.id, kind: w.kind, active: w.active, siteId: w.site_id, responsibleEmployeeId: w.responsible_employee_id, isMain: w.kind === "principale" })),
    } as unknown as Parameters<typeof canConsumeFrom>[0];
    const callers: [AppRole, string | null][] = [["admin", null], ["capocantiere", EMP_LUCA], ["capocantiere", EMP_ANDREA], ["operaio", EMP_GIUSEPPE], ["operaio", EMP_DAVIDE], ["operaio", EMP_PAOLO]];
    const contexts: ConsumeContext[] = ["consumo", "lavoro"];
    const diffs: string[] = [];
    let cases = 0;
    for (const [role, emp] of callers)
      for (const ctx of contexts)
        for (const site of [SITE_VILLA, SITE_CONDOMINIO])
          for (const wh of whs) {
            const sql = (await one<{ ok: boolean }>("select public._consume_allowed($1, $2, $3, $4, null, $5, $6) as ok", [ORG, site, wh.id, ctx, role, emp]))!.ok;
            const ts = canConsumeFrom(tsDb, wh.id, { siteId: site, context: ctx, report: null, role, callerEmployeeId: emp });
            cases++;
            if (sql !== ts) diffs.push(`${role}/${emp?.slice(-2)}/${ctx}/${site.slice(-2)}/${wh.kind}:${wh.id.slice(-4)} sql=${sql} ts=${ts}`);
          }
    return [cases > 100 && diffs.length === 0, `${cases} casi; ${diffs.slice(0, 5).join(" | ")}`];
  });
  await safe("funzioni interne della 0017 non eseguibili da authenticated né da anon", async () => {
    await db.exec("reset role");
    const bad = (await db.query<{ f: string }>(
      `select p.proname as f from pg_proc p where p.pronamespace = 'public'::regnamespace
          and p.proname in ('_authorized_people', '_consume_allowed', '_material_user', '_report_line_state', 'guard_report_material')
          and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE'))`)).rows.map((r) => r.f);
    const exists = await count("select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname in ('_authorized_people', '_consume_allowed', '_material_user', '_report_line_state')");
    return [bad.length === 0 && exists === 4, bad.join(", ") || `${exists} funzioni`];
  });
  await safe("RPC nuove: SECURITY DEFINER, search_path fisso, eseguibili da authenticated e non da anon", async () => {
    await db.exec("reset role");
    const rows = (await db.query<{ f: string; ok: boolean }>(
      `select p.proname as f, (p.prosecdef and p.proconfig @> array['search_path=public']
                               and has_function_privilege('authenticated', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE')) as ok
         from pg_proc p where p.pronamespace = 'public'::regnamespace
          and p.proname in ('report_material_sources', 'regularize_report_return', 'assign_and_consume')`)).rows;
    return [rows.length === 3 && rows.every((r) => r.ok), JSON.stringify(rows)];
  });
  await safe("nuovi scrittori del registro: lock dei movimenti come prima istruzione", async () => {
    await db.exec("reset role");
    const rows = (await db.query<{ f: string; first: string }>(
      `select p.proname as f, coalesce(substring(lower(p.prosrc) from '\\mbegin\\M\\s+([^;]*);'), '') as first from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.proname in ('assign_and_consume', 'regularize_report_return')`)).rows;
    return [rows.length === 2 && rows.every((r) => r.first.startsWith("perform pg_advisory_xact_lock(hashtext('mov:'")), JSON.stringify(rows)];
  });
  await safe("ordine dei lock: nessuna funzione prende `lav:` dopo `mov:`", async () => {
    await db.exec("reset role");
    const bad = (await db.query<{ f: string }>(
      `select p.proname as f from pg_proc p where p.pronamespace = 'public'::regnamespace
          and position('hashtext(''lav:''' in p.prosrc) > 0 and position('hashtext(''mov:''' in p.prosrc) > 0
          and position('hashtext(''lav:''' in p.prosrc) > position('hashtext(''mov:''' in p.prosrc)`)).rows.map((r) => r.f);
    return [bad.length === 0, bad.join(", ")];
  });
  await safe("nessun confronto LIKE o regex sulle chiavi delle righe del rapportino", async () => {
    await db.exec("reset role");
    const bad = (await db.query<{ f: string }>(
      `select p.proname as f from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ~* 'operation_key\\s+(i?like|~)'`)).rows.map((r) => r.f);
    return [bad.length === 0, bad.join(", ")];
  });
  await db.exec("reset role");
}

// ---------------------------------------------------------------------------
// 0018 — Lavori degli operai e salvataggio atomico con il rapportino
// ---------------------------------------------------------------------------
const ACT_GIUSEPPE = "de000000-0007-4000-8000-000000000003"; // «Muratura nuove partizioni interne», Villa, assegnata a Giuseppe
const ACT_DAVIDE = "de000000-0007-4000-8000-000000000002"; // Villa, assegnata a Davide

async function lavoriOperaiChecks({ db, one, as, fails }: Pick<Ctx, "db" | "one" | "as" | "fails">) {
  console.log("\nLavori degli operai e salvataggio atomico (0018)");
  const code = (msg: string | null) => (msg === null ? "nessun errore" : (/(EC_[A-Z]+)/.exec(msg)?.[1] ?? msg));
  const count = async (sql: string, params: unknown[] = []) => { await db.exec("reset role"); return (await one<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params))!.n; };
  const safe = async (name: string, fn: () => Promise<[boolean, string?]>) => {
    try {
      const [ok, detail] = await fn();
      check(name, ok, detail ?? "");
    } catch (e) {
      check(name, false, (e as Error).message);
    }
  };
  const rpc = async <T = Record<string, unknown>>(fn: string, p: unknown) => (await one<{ r: T }>(`select public.${fn}($1::jsonb) as r`, [JSON.stringify(p)]))!.r;
  const rpcFails = (fn: string, p: unknown) => fails(`select public.${fn}($1::jsonb)`, [JSON.stringify(p)]);
  const saveWith = async (p: unknown, ids: string[], key: string) =>
    (await one<{ r: Record<string, unknown> }>("select public.save_daily_report_with_work($1::jsonb, $2::uuid[], $3) as r", [JSON.stringify(p), ids, key]))!.r;
  const saveWithFails = (p: unknown, ids: string[], key: string) =>
    fails("select public.save_daily_report_with_work($1::jsonb, $2::uuid[], $3)", [JSON.stringify(p), ids, key]);
  const events = async (id: string) => {
    await db.exec("reset role");
    return (await db.query<{ seq: number; action: string; event_key: string; profile_id: string }>(
      "select seq, action, event_key, profile_id::text from work_entry_events where work_entry_id = $1 order by seq", [id])).rows;
  };
  const entry = async (id: string) => {
    await db.exec("reset role");
    return (await one<{ status: string; report_id: string | null; event_seq: number; author_id: string; employee_id: string; hours: string }>(
      "select status, report_id::text, event_seq, author_id::text, employee_id::text, hours::text from work_entries where id = $1", [id]))!;
  };
  const snapshot = async () => {
    await db.exec("reset role");
    return JSON.stringify((await db.query(`select
      (select count(*) from daily_reports) r, (select count(*) from daily_report_materials) m, (select count(*) from daily_report_workers) w,
      (select count(*) from stock_movements) mv, (select count(*) from work_entry_events) ev, (select count(*) from report_save_requests) rq,
      (select string_agg(id::text || ':' || coalesce(report_id::text, '-') || ':' || status || ':' || event_seq, ',' order by id) from work_entries) we`)).rows[0]);
  };

  // --- Dati di prova (inventati) ----------------------------------------------------------
  await db.exec("reset role");
  const productCem = (await one<{ id: string }>("select id from products where organization_id = $1 and sku = 'CEM-001'", [ORG]))!.id;
  const villaWh = await siteWarehouseOf(db, SITE_VILLA);
  // Giuseppe e Davide assegnati a Villa (dato di prova): la regola è employees.site_id o capocantiere.
  await db.query("update employees set site_id = $1 where id = any($2::uuid[])", [SITE_VILLA, [EMP_GIUSEPPE, EMP_DAVIDE]]);
  const stock0 = await stockOf(db, villaWh, "CEM-001");
  if (stock0 < 12) await seedTemp(db, villaWh, "CEM-001", 12 - stock0);
  const workBody = (over: Record<string, unknown> = {}) => ({
    operation_key: randomUUID(), activity_id: ACT_GIUSEPPE, progress: 90, hours: 6, description: "Posati blocchi forati lato nord",
    notes: "", warehouse_id: villaWh, materials: [{ product_id: productCem, quantity: 4 }], photo_ids: [], ...over,
  });
  const reportBody = (id: string, materials: unknown[] = [], over: Record<string, unknown> = {}) => ({
    id, site_id: SITE_VILLA, date: "2026-12-11", weather: "sereno", temperature: "", problems: "", delays: "", notes: "Verifica 0018",
    incident: { occurred: false, description: "" }, workers: [{ employee_id: EMP_GIUSEPPE, hours: "6" }],
    works: [{ id: randomUUID(), description: "Muratura", activity_id: ACT_GIUSEPPE, quantity: "", unit: "" }], materials, ...over,
  });

  // --- Registrazione ---------------------------------------------------------------------
  console.log("\n  Registrazione e correzione");
  const regBody = workBody({ author_id: USERS.luca.profile, employee_id: EMP_DAVIDE });
  let entryId = "";
  await safe("operaio registra: da verificare, autore ed esecutore dall'autenticazione (campi autore del client ignorati), evento 1 «inviato»", async () => {
    await as("giuseppe");
    const r = await rpc<{ id: string; duplicate: boolean }>("register_work_entry", regBody);
    entryId = r.id;
    const e = await entry(r.id);
    const ev = await events(r.id);
    return [!r.duplicate && e.status === "da_verificare" && e.author_id === USERS.giuseppe.profile && e.employee_id === EMP_GIUSEPPE
      && e.event_seq === 1 && ev.length === 1 && ev[0].action === "inviato" && ev[0].event_key === `lav:${regBody.operation_key}`, JSON.stringify({ e, ev })];
  });
  await safe("registrazione: nessun movimento di magazzino", async () => {
    return [(await count("select 1 from stock_movements where source_id = $1", [entryId])) === 0];
  });
  await safe("stessa chiave, stesso contenuto → duplicato, nessun evento né lavoro in più", async () => {
    const before = await snapshot();
    await as("giuseppe");
    const r = await rpc<{ id: string; duplicate: boolean }>("register_work_entry", regBody);
    return [r.duplicate && r.id === entryId && (await snapshot()) === before];
  });
  await safe("stessa chiave, contenuto diverso → EC_CHIAVE, nulla scritto", async () => {
    const before = await snapshot();
    await as("giuseppe");
    const e = await rpcFails("register_work_entry", { ...regBody, hours: 7 });
    return [code(e) === "EC_CHIAVE" && (await snapshot()) === before, e ?? ""];
  });
  await safe("permessi: titolare EC_PERMESSO; operaio su attività di un collega EC_PERMESSO; capocantiere su attività non sua EC_PERMESSO", async () => {
    await as("admin");
    const e1 = await rpcFails("register_work_entry", workBody());
    await as("giuseppe");
    const e2 = await rpcFails("register_work_entry", workBody({ activity_id: ACT_DAVIDE }));
    await as("luca");
    const e3 = await rpcFails("register_work_entry", workBody());
    return [[e1, e2, e3].every((x) => code(x) === "EC_PERMESSO"), [e1, e2, e3].map(code).join(" / ")];
  });
  await safe("operaio non assegnato al cantiere → EC_PERMESSO", async () => {
    await db.exec("reset role");
    await db.query("update employees set site_id = $1 where id = $2", [SITE_CONDOMINIO, EMP_GIUSEPPE]);
    await as("giuseppe");
    const e = await rpcFails("register_work_entry", workBody());
    await db.exec("reset role");
    await db.query("update employees set site_id = $1 where id = $2", [SITE_VILLA, EMP_GIUSEPPE]);
    return [code(e) === "EC_PERMESSO", e ?? ""];
  });
  await safe("magazzino fisso o non ammesso nel contesto «lavoro» → EC_PERMESSO; materiali senza magazzino → EC_DATI", async () => {
    await as("giuseppe");
    const e1 = await rpcFails("register_work_entry", workBody({ warehouse_id: WH_CENTRAL }));
    const e2 = await rpcFails("register_work_entry", workBody({ warehouse_id: null }));
    return [code(e1) === "EC_PERMESSO" && code(e2) === "EC_DATI", `${e1} | ${e2}`];
  });
  await safe("anon: le RPC dei lavori non sono eseguibili", async () => {
    await db.exec("reset role");
    await db.exec("set role anon");
    const e = await rpcFails("register_work_entry", workBody());
    await db.exec("reset role");
    return [e !== null && /permission denied/i.test(e), e ?? ""];
  });

  // --- Revisione e correzione ------------------------------------------------------------
  const corrKey = randomUUID();
  await safe("revisione: operaio EC_PERMESSO; capocantiere di un altro cantiere EC_PERMESSO; motivo corto EC_DATI", async () => {
    await as("giuseppe");
    const e1 = await rpcFails("review_work_entry", { id: entryId, action: "conferma", operation_key: randomUUID() });
    await as("andrea");
    const e2 = await rpcFails("review_work_entry", { id: entryId, action: "conferma", operation_key: randomUUID() });
    await as("luca");
    const e3 = await rpcFails("review_work_entry", { id: entryId, action: "correzione", note: "no", operation_key: randomUUID() });
    return [code(e1) === "EC_PERMESSO" && code(e2) === "EC_PERMESSO" && code(e3) === "EC_DATI", [e1, e2, e3].map(code).join(" / ")];
  });
  await safe("capocantiere chiede la correzione: da correggere, evento 2; stessa chiave → duplicato; nota diversa → EC_CHIAVE", async () => {
    await as("luca");
    const body = { id: entryId, action: "correzione", note: "Indica anche le ore del pomeriggio", operation_key: corrKey };
    const r1 = await rpc<{ duplicate: boolean }>("review_work_entry", body);
    const r2 = await rpc<{ duplicate: boolean }>("review_work_entry", body);
    const e3 = await rpcFails("review_work_entry", { ...body, note: "Altra nota di correzione" });
    const e = await entry(entryId);
    const ev = await events(entryId);
    return [!r1.duplicate && r2.duplicate && code(e3) === "EC_CHIAVE" && e.status === "da_correggere" && ev.length === 2 && ev[1].action === "correzione_richiesta",
      JSON.stringify({ e, ev: ev.map((x) => x.action), e3 })];
  });
  const modKey = randomUUID();
  await safe("correzione: solo l'autore (capocantiere EC_PERMESSO); l'autore corregge → da verificare, evento 3 con i campi cambiati", async () => {
    await as("luca");
    const e1 = await rpcFails("update_work_entry", { ...workBody(), id: entryId, hours: 8, operation_key: randomUUID() });
    await as("giuseppe");
    await rpc("update_work_entry", { ...workBody(), id: entryId, hours: 8, operation_key: modKey });
    await db.exec("reset role");
    const ev = (await one<{ action: string; before: { hours?: number }; after: { hours?: number } }>(
      "select action, before, after from work_entry_events where work_entry_id = $1 and seq = 3", [entryId]))!;
    const e = await entry(entryId);
    return [code(e1) === "EC_PERMESSO" && e.status === "da_verificare" && Number(e.hours) === 8 && ev.action === "corretto"
      && Number(ev.before.hours) === 6 && Number(ev.after.hours) === 8 && !("description" in ev.after), JSON.stringify({ e1, ev })];
  });
  await safe("correzione ripetuta con la stessa chiave → duplicato; contenuto diverso → EC_CHIAVE", async () => {
    await as("giuseppe");
    const r = await rpc<{ duplicate: boolean }>("update_work_entry", { ...workBody(), id: entryId, hours: 8, operation_key: modKey });
    const e = await rpcFails("update_work_entry", { ...workBody(), id: entryId, hours: 9, operation_key: modKey });
    return [r.duplicate && code(e) === "EC_CHIAVE" && (await entry(entryId)).event_seq === 3, e ?? ""];
  });
  await safe("conferma del capocantiere: verificato, evento 4", async () => {
    await as("luca");
    await rpc("review_work_entry", { id: entryId, action: "conferma", operation_key: randomUUID() });
    const e = await entry(entryId);
    return [e.status === "verificato" && e.event_seq === 4, JSON.stringify(e)];
  });

  // --- Cronologia e accessi ----------------------------------------------------------------
  console.log("\n  Cronologia immutabile e accessi");
  await safe("scritture dirette dalle API su work_entries, work_entry_events e report_save_requests rifiutate", async () => {
    await as("giuseppe");
    const e1 = await fails("update work_entries set hours = 1 where id = $1", [entryId]);
    const e2 = await fails("insert into work_entry_events (organization_id, work_entry_id, seq, profile_id, action, event_key, content_hash) values ($1, $2, 99, $3, 'inviato', 'x', 'x')", [ORG, entryId, USERS.giuseppe.profile]);
    await as("admin");
    const e3 = await fails("delete from work_entries where id = $1", [entryId]);
    const e4 = await fails("select * from report_save_requests");
    return [[e1, e2, e3, e4].every((x) => x !== null && /permission denied/i.test(x)), [e1, e2, e3, e4].join(" | ")];
  });
  await safe("cronologia immutabile anche per il proprietario: UPDATE, DELETE, TRUNCATE su eventi e richieste; DELETE dei lavori", async () => {
    await db.exec("reset role");
    const r = await Promise.all([
      fails("update work_entry_events set note = 'x' where work_entry_id = $1", [entryId]),
      fails("delete from work_entry_events where work_entry_id = $1", [entryId]),
      fails("truncate work_entry_events cascade"),
      fails("truncate report_save_requests"),
      fails("delete from work_entries where id = $1", [entryId]),
    ]);
    return [r.every((x) => code(x) === "EC_STATO"), r.map(code).join(" / ")];
  });
  await safe("lettura: autore e capocantiere del cantiere vedono il lavoro e la cronologia; capocantiere di un altro cantiere no", async () => {
    await as("giuseppe");
    const a = (await db.query("select id from work_entries where id = $1", [entryId])).rows.length;
    const ae = (await db.query("select seq from work_entry_events where work_entry_id = $1", [entryId])).rows.length;
    await as("luca");
    const b = (await db.query("select id from work_entries where id = $1", [entryId])).rows.length;
    await as("andrea");
    const c = (await db.query("select id from work_entries where id = $1", [entryId])).rows.length;
    const ce = (await db.query("select seq from work_entry_events where work_entry_id = $1", [entryId])).rows.length;
    return [a === 1 && ae === 4 && b === 1 && c === 0 && ce === 0, JSON.stringify({ a, ae, b, c, ce })];
  });
  await safe("sequenza eventi: 1..n senza buchi, uguale a event_seq; chiavi univoche", async () => {
    const ev = await events(entryId);
    const e = await entry(entryId);
    return [ev.every((x, i) => x.seq === i + 1) && ev.length === e.event_seq && new Set(ev.map((x) => x.event_key)).size === ev.length, JSON.stringify(ev)];
  });

  // --- Salvataggio atomico -----------------------------------------------------------------
  console.log("\n  Salvataggio atomico del rapportino con i lavori");
  const rep1 = randomUUID();
  const line1 = randomUUID();
  const rep1Body = reportBody(rep1, [{ id: line1, product_id: productCem, quantity: "4", source: "affidato", warehouse_id: villaWh, employee_id: EMP_GIUSEPPE }]);
  const saveKey = randomUUID();
  await safe("nuovo rapportino + collegamento: un solo salvataggio, evento 5 «collegato» con chiave link:{lavoro}:5, richiesta registrata", async () => {
    await as("luca");
    const r = await saveWith(rep1Body, [entryId], saveKey);
    const e = await entry(entryId);
    const ev = await events(entryId);
    const rq = await count("select 1 from report_save_requests where operation_key = $1 and report_id = $2", [`rsave:${saveKey}`, rep1]);
    return [r.id === rep1 && r.duplicate === false && e.report_id === rep1 && ev.length === 5 && ev[4].action === "collegato"
      && ev[4].event_key === `link:${entryId}:5` && rq === 1, JSON.stringify({ r, e, ev: ev.at(-1) })];
  });
  await safe("retry dello stesso salvataggio: stesso risultato, nessun effetto (stato SQL identico)", async () => {
    const before = await snapshot();
    await as("luca");
    const r = await saveWith(rep1Body, [entryId], saveKey);
    return [r.duplicate === true && r.id === rep1 && (await snapshot()) === before, JSON.stringify(r)];
  });
  await safe("report_save_requests immutabile anche per il proprietario: UPDATE e DELETE della richiesta registrata (EC_STATO)", async () => {
    await db.exec("reset role");
    const e1 = await fails("update report_save_requests set content_hash = 'x' where operation_key = $1", [`rsave:${saveKey}`]);
    const e2 = await fails("delete from report_save_requests where operation_key = $1", [`rsave:${saveKey}`]);
    return [code(e1) === "EC_STATO" && code(e2) === "EC_STATO", `${e1} | ${e2}`];
  });
  await safe("stessa chiave, contenuto diverso → EC_CHIAVE, nulla scritto", async () => {
    const before = await snapshot();
    await as("luca");
    const e1 = await saveWithFails({ ...rep1Body, notes: "Diverso" }, [entryId], saveKey);
    const e2 = await saveWithFails(rep1Body, [], saveKey);
    return [code(e1) === "EC_CHIAVE" && code(e2) === "EC_CHIAVE" && (await snapshot()) === before, `${e1} | ${e2}`];
  });
  await safe("collegamento già in atto, ripetuto con una chiave nuova: nessun evento", async () => {
    await as("luca");
    await saveWith(rep1Body, [entryId], randomUUID());
    return [(await entry(entryId)).event_seq === 5];
  });
  await safe("doppio collegamento: lo stesso lavoro in un secondo rapportino → EC_STATO e rollback completo (il rapportino nuovo non esiste)", async () => {
    const before = await snapshot();
    const rep2 = randomUUID();
    await as("luca");
    const e = await saveWithFails(reportBody(rep2, [], { date: "2026-12-12" }), [entryId], randomUUID());
    const exists = await count("select 1 from daily_reports where id = $1", [rep2]);
    return [code(e) === "EC_STATO" && exists === 0 && (await snapshot()) === before, e ?? ""];
  });
  await safe("errore durante il collegamento (lavoro non confermato) su un rapportino esistente: testata, righe, eventi e richiesta invariati", async () => {
    await as("giuseppe");
    const other = (await rpc<{ id: string }>("register_work_entry", workBody({ materials: [], warehouse_id: null }))).id;
    const before = await snapshot();
    const notesBefore = (await one<{ n: string }>("select notes as n from daily_reports where id = $1", [rep1]))!.n;
    await as("luca");
    const e = await saveWithFails({ ...rep1Body, notes: "Modifica che non deve restare", materials: [] }, [entryId, other], randomUUID());
    await db.exec("reset role");
    const notesAfter = (await one<{ n: string }>("select notes as n from daily_reports where id = $1", [rep1]))!.n;
    return [code(e) === "EC_STATO" && (await snapshot()) === before && notesAfter === notesBefore, `${e} | ${notesBefore} → ${notesAfter}`];
  });
  await safe("rapportino con lavori collegati: eliminazione e cambio di cantiere rifiutati (anche con save_daily_report della 0017)", async () => {
    await as("luca");
    const e1 = await fails("delete from daily_reports where id = $1", [rep1]);
    const e2 = await rpcFails("save_daily_report", { ...rep1Body, site_id: SITE_CONDOMINIO, materials: [] });
    return [e1 !== null && e2 !== null, `${e1} | ${e2}`];
  });
  await safe("scollegamento: tolto dal rapportino → evento «scollegato» con chiave unlink:{lavoro}:6; ricollegato → link:{lavoro}:7", async () => {
    await as("luca");
    await saveWith(rep1Body, [], randomUUID());
    const a = await entry(entryId);
    await saveWith(rep1Body, [entryId], randomUUID());
    const ev = await events(entryId);
    return [a.report_id === null && ev[5]?.event_key === `unlink:${entryId}:6` && ev[6]?.event_key === `link:${entryId}:7` && (await entry(entryId)).report_id === rep1,
      JSON.stringify(ev.slice(5))];
  });
  await safe("lavoro collegato: correzione dell'autore e richiesta di correzione rifiutate (EC_STATO)", async () => {
    await as("giuseppe");
    const e1 = await rpcFails("update_work_entry", { ...workBody(), id: entryId, operation_key: randomUUID() });
    await as("luca");
    const e2 = await rpcFails("review_work_entry", { id: entryId, action: "correzione", note: "Ricontrolla tutto", operation_key: randomUUID() });
    return [code(e1) === "EC_STATO" && code(e2) === "EC_STATO", `${e1} | ${e2}`];
  });

  // --- Disponibilità all'invio ---------------------------------------------------------------
  console.log("\n  Disponibilità: il controllo definitivo è l'invio");
  await safe("due lavori che insieme superano la giacenza: bozza del rapportino rifiutata (EC_GIACENZA, 0022), nessun movimento, giacenza mai negativa", async () => {
    const avail = await stockOf(db, villaWh, "CEM-001");
    const half = Math.floor(avail / 2) + 1;
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      await as("giuseppe");
      const id = (await rpc<{ id: string }>("register_work_entry", workBody({ materials: [{ product_id: productCem, quantity: half }] }))).id;
      await as("luca");
      await rpc("review_work_entry", { id, action: "conferma", operation_key: randomUUID() });
      ids.push(id);
    }
    const rep = randomUUID();
    const lines = ids.map(() => ({ id: randomUUID(), product_id: productCem, quantity: String(half), source: "affidato", warehouse_id: villaWh, employee_id: EMP_GIUSEPPE }));
    // Dalla 0022 il rifiuto arriva già al salvataggio della bozza (prima: all'invio). Il controllo all'invio resta
    // ed è provato nella sezione 0022 e in db:verify:concurrency.
    const mv = await count("select 1 from stock_movements");
    await as("luca");
    const e = await saveWithFails(reportBody(rep, lines, { date: "2026-12-13" }), ids, randomUUID());
    const after = await stockOf(db, villaWh, "CEM-001");
    return [code(e) === "EC_GIACENZA" && (await count("select 1 from stock_movements")) === mv && after === avail && after >= 0
      && (await count("select 1 from daily_reports where id = $1", [rep])) === 0, `${e} | ${avail} → ${after}`];
  });
  // --- 0022: giacenza controllata al salvataggio --------------------------------------------
  console.log("\n  Materiali affidati: giacenza al salvataggio (0022)");
  await db.exec("reset role");
  const zeroPid = (await one<{ id: string }>(
    `select p.id from products p where p.organization_id = $1 and p.active
       and coalesce((select sum(case when m.to_warehouse_id = $2 then m.quantity else -m.quantity end) from stock_movements m
                      where m.product_id = p.id and (m.to_warehouse_id = $2 or m.from_warehouse_id = $2)), 0) = 0 order by p.sku limit 1`, [ORG, villaWh]))!.id;
  const villaCem = await stockOf(db, villaWh, "CEM-001");
  // Il lavoro lo registra solo l'operaio (il capocantiere: rapportino, sotto).
  for (const who of ["giuseppe"] as const) {
    await safe(`${who}: lavoro con articolo a giacenza 0 o oltre la giacenza → EC_GIACENZA; nessun lavoro creato`, async () => {
      const n0 = await count("select 1 from work_entries");
      await as(who);
      const a = await rpcFails("register_work_entry", workBody({ materials: [{ product_id: zeroPid, quantity: 2 }] }));
      await as(who);
      const b = await rpcFails("register_work_entry", workBody({ materials: [{ product_id: productCem, quantity: villaCem + 1 }] }));
      return [code(a) === "EC_GIACENZA" && code(b) === "EC_GIACENZA" && (await count("select 1 from work_entries")) === n0, `${a} | ${b}`];
    });
  }
  await safe("operaio: furgone di cui non fa parte → EC_PERMESSO (richiesta costruita a mano)", async () => {
    await as("giuseppe");
    const e = await rpcFails("register_work_entry", workBody({ warehouse_id: WH_FURGONE, materials: [{ product_id: productCem, quantity: 1 }] }));
    return [code(e) === "EC_PERMESSO" || code(e) === "EC_DATI", e ?? "nessun errore"];
  });
  await safe("capocantiere: bozza con articolo a 0 o oltre la giacenza → EC_GIACENZA, niente salvato", async () => {
    const before = await snapshot();
    await as("luca");
    const a = await rpcFails("save_daily_report", reportBody(randomUUID(), [{ id: randomUUID(), product_id: zeroPid, quantity: "2", source: "affidato", warehouse_id: villaWh, employee_id: EMP_GIUSEPPE }], { date: "2026-12-14" }));
    await as("luca");
    const b = await saveWithFails(reportBody(randomUUID(), [{ id: randomUUID(), product_id: productCem, quantity: String(villaCem + 1), source: "affidato", warehouse_id: villaWh, employee_id: EMP_GIUSEPPE }], { date: "2026-12-14" }), [], randomUUID());
    return [code(a) === "EC_GIACENZA" && code(b) === "EC_GIACENZA" && (await snapshot()) === before, `${a} | ${b}`];
  });
  await safe("operaio: «già presente in cantiere» rifiutato (EC_PERMESSO); al capocantiere ammesso, senza scarico", async () => {
    await as("giuseppe");
    const a = await rpcFails("save_daily_report", reportBody(randomUUID(), [{ id: randomUUID(), product_id: zeroPid, quantity: "2", source: "cantiere" }], { date: "2026-12-15" }));
    await as("luca");
    const b = await rpcFails("save_daily_report", reportBody(randomUUID(), [{ id: randomUUID(), product_id: zeroPid, quantity: "2", source: "cantiere" }], { date: "2026-12-16" }));
    return [code(a) === "EC_PERMESSO" && b === null, `${a} | ${b}`];
  });
  await safe("riga entro la giacenza: bozza accettata; report_material_sources non restituisce righe a 0", async () => {
    await as("luca");
    const e = await rpcFails("save_daily_report", reportBody(randomUUID(), [{ id: randomUUID(), product_id: productCem, quantity: "1", source: "affidato", warehouse_id: villaWh, employee_id: EMP_GIUSEPPE }], { date: "2026-12-17" }));
    await as("giuseppe");
    const zero = await count("select 1 from public.report_material_sources($1) where available <= 0", [SITE_VILLA]);
    return [e === null && zero === 0, `${e} | ${zero}`];
  });

  await safe("invio del rapportino con lavori: scarica solo le righe del rapportino (un movimento), i lavori restano collegati", async () => {
    await as("luca");
    const n = await submitCount(db, rep1);
    const mv = await count("select 1 from stock_movements where source_id = $1", [rep1]);
    const e = await entry(entryId);
    return [n === 1 && mv === 1 && e.report_id === rep1 && e.status === "verificato", JSON.stringify({ n, mv, e })];
  });

  // --- Catalogo ------------------------------------------------------------------------------
  await safe("RPC 0018: SECURITY DEFINER, search_path fisso; interne non eseguibili da authenticated né anon", async () => {
    await db.exec("reset role");
    const pub = ["register_work_entry", "update_work_entry", "review_work_entry", "save_daily_report_with_work"];
    const internal = ["_lav_lock", "_work_content", "_work_check_context", "_work_apply_progress", "_work_event", "_work_event_replay", "_jsonb_changed"];
    const rows = (await db.query<{ proname: string; sd: boolean; cfg: string[] | null; auth: boolean; anon: boolean }>(
      `select proname, prosecdef as sd, proconfig as cfg, has_function_privilege('authenticated', oid, 'execute') as auth,
              has_function_privilege('anon', oid, 'execute') as anon
         from pg_proc where pronamespace = 'public'::regnamespace and proname = any($1)`, [[...pub, ...internal]])).rows;
    const bad = rows.filter((r) => r.anon || (pub.includes(r.proname) ? !r.sd || !r.auth || !(r.cfg ?? []).some((c) => c.startsWith("search_path=")) : r.auth));
    return [rows.length === pub.length + internal.length && bad.length === 0, JSON.stringify(bad)];
  });
  await safe("ordine dei lock nelle RPC dei lavori: `lav:` come prima istruzione, nessun `mov:`", async () => {
    await db.exec("reset role");
    const rows = (await db.query<{ proname: string; src: string }>(
      "select proname, prosrc as src from pg_proc where pronamespace = 'public'::regnamespace and proname = any($1)",
      [["register_work_entry", "update_work_entry", "review_work_entry", "save_daily_report_with_work"]])).rows;
    const bad = rows.filter((r) => !/^\s*declare[\s\S]*?begin\s*perform public\._lav_lock\(/i.test(r.src) || r.src.includes("'mov:'"));
    return [rows.length === 4 && bad.length === 0, bad.map((b) => b.proname).join(", ")];
  });
}

const ORG_C = "c0000000-0000-4000-8000-000000000001";
const ORG_C_ADMIN = "c0000000-0000-4000-8000-0000000000aa";

/** 0019: Impostazioni › Magazzino (rinomina, disattiva, riattiva; ultimo magazzino fisso; storico dei nomi). */
async function impostazioniMagazzinoChecks({ db, one, as, fails }: Pick<Ctx, "db" | "one" | "as" | "fails">) {
  console.log("\nImpostazioni › Magazzino (0019)");
  const code = (msg: string | null) => (msg === null ? "nessun errore" : (/(EC_[A-Z]+)/.exec(msg)?.[1] ?? msg));
  const safe = async (name: string, fn: () => Promise<[boolean, string?]>) => {
    try {
      const [ok, detail] = await fn();
      check(name, ok, detail ?? "");
    } catch (e) {
      check(name, false, (e as Error).message);
    }
  };
  const su = async () => db.exec("reset role");
  const val = async <T,>(sql: string, params: unknown[] = []) => (await one<{ v: T }>(sql, params))!.v;
  const ledger = async () => { await su(); return JSON.stringify((await db.query("select count(*)::int n, coalesce(max(seq), 0)::text s, md5(coalesce(string_agg(id::text || quantity::text, ',' order by id), '')) h from stock_movements")).rows[0]); };
  const audits = async (action: string, id: string) => { await su(); return Number(await val<number>("select count(*)::int as v from audit_logs where action = $1 and entity_id = $2", [action, id])); };
  const asOrgC = async () => {
    await su();
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [ORG_C_ADMIN]);
    await db.exec("set role authenticated");
  };
  const ledger0 = await ledger();

  // --- Privilegi e catalogo ------------------------------------------------------------------
  const FNS = ["rename_warehouse", "rename_location", "set_location_active", "rename_product_category", "set_product_category_active", "close_warehouse"];
  await safe("RPC 0019: SECURITY DEFINER, search_path=public, eseguibili da authenticated e non da anon", async () => {
    await su();
    const rows = (await db.query<{ proname: string; def: boolean; cfg: string; auth: boolean; anon: boolean }>(
      `select p.proname, p.prosecdef def, array_to_string(p.proconfig, ',') cfg,
              has_function_privilege('authenticated', p.oid, 'execute') auth, has_function_privilege('anon', p.oid, 'execute') anon
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any($1)`, [FNS])).rows;
    const bad = rows.filter((r) => !r.def || r.cfg !== "search_path=public" || !r.auth || r.anon);
    return [rows.length === FNS.length && bad.length === 0, JSON.stringify(bad)];
  });
  await safe("log_warehouse_rename (trigger) non eseguibile da authenticated né anon", async () => {
    await su();
    const r = await one<{ a: boolean; b: boolean }>("select has_function_privilege('authenticated', 'public.log_warehouse_rename()', 'execute') a, has_function_privilege('anon', 'public.log_warehouse_rename()', 'execute') b");
    return [r!.a === false && r!.b === false];
  });

  // --- Dati di prova (inventati) -------------------------------------------------------------
  await as("admin");
  const depA = await val<string>("select public.create_warehouse($1::jsonb) as v", [JSON.stringify({ kind: "deposito", name: "VER19 Deposito A", code: "VER19-A", address: "Via Prova 1" })]);
  const depB = await val<string>("select public.create_warehouse($1::jsonb) as v", [JSON.stringify({ kind: "deposito", name: "VER19 Deposito B", code: "VER19-B", address: "" })]);
  const loc = async (wh: string, parent: string | null, name: string) => val<string>("select public.create_location($1, $2, $3) as v", [wh, parent, name]);
  const scaffA = await loc(depA, null, "Scaffale A");
  const a1 = await loc(depA, scaffA, "A1");
  const a2 = await loc(depA, scaffA, "A2");
  const scaffB = await loc(depA, null, "Scaffale B");
  const b1 = await loc(depA, scaffB, "B1");
  const cat = async (parent: string | null, name: string) => val<string>("select public.create_product_category($1, $2) as v", [parent, name]);
  const catT = await cat(null, "VER19 TUBI");
  const subRame = await cat(catT, "Rame");
  const subPvc = await cat(catT, "PVC");
  const catR = await cat(null, "VER19 RACCORDI");
  const subR = await cat(catR, "Rame");
  await su();
  const productCem = await val<string>("select id::text as v from products where organization_id = $1 and sku = 'CEM-001'", [ORG]);
  const tempWh = await val<string>("select id::text as v from warehouses where organization_id = $1 and active and kind not in ('principale','deposito') order by code limit 1", [ORG]);

  // --- Permessi: capocantiere, operaio, anon --------------------------------------------------
  const calls: [string, unknown[]][] = [
    ["select public.rename_warehouse($1, 'X', '')", [depA]],
    ["select public.rename_location($1, 'X')", [scaffA]],
    ["select public.set_location_active($1, false)", [scaffA]],
    ["select public.rename_product_category($1, 'X')", [catT]],
    ["select public.set_product_category_active($1, false)", [catT]],
    ["select public.close_warehouse($1)", [depB]],
  ];
  for (const who of ["luca", "giuseppe"] as const) {
    await safe(`${who === "luca" ? "capocantiere" : "operaio"}: tutte le funzioni 0019 rifiutate (EC_PERMESSO), nulla cambia`, async () => {
      await as(who);
      const res = [];
      for (const [sql, p] of calls) res.push(code(await fails(sql, p)));
      await su();
      const unchanged = (await val<string>("select name as v from warehouses where id = $1", [depA])) === "VER19 Deposito A"
        && (await val<boolean>("select active as v from warehouse_locations where id = $1", [scaffA])) === true
        && (await val<string>("select name as v from product_categories where id = $1", [catT])) === "VER19 TUBI"
        && (await val<boolean>("select active as v from warehouses where id = $1", [depB])) === true;
      return [res.every((r) => r === "EC_PERMESSO") && unchanged, res.join(",")];
    });
  }
  await safe("anon: nessuna funzione 0019 eseguibile", async () => {
    await as(null);
    await db.exec("set role anon");
    const res = [];
    for (const [sql, p] of calls) res.push(await fails(sql, p));
    await su();
    return [res.every((r) => r !== null)];
  });

  // --- Magazzini fissi: rinomina --------------------------------------------------------------
  console.log("\n  Rinomina dei magazzini fissi");
  await safe("titolare rinomina nome e indirizzo; codice, tipo, targa e responsabile invariati; audit con vecchio/nuovo", async () => {
    await as("admin");
    const changed = await val<boolean>("select public.rename_warehouse($1, 'VER19 Deposito Nord', 'Via Nuova 2') as v", [depA]);
    await su();
    const w = await one<{ name: string; address: string; code: string; kind: string; plate: string | null; resp: string | null }>(
      "select name, address, code, kind, plate, responsible_employee_id::text resp from warehouses where id = $1", [depA]);
    const a = await one<{ o: string; n: string }>("select details->'old'->>'name' o, details->'new'->>'name' n from audit_logs where action = 'magazzino.rinominato' and entity_id = $1", [depA]);
    return [changed === true && w!.name === "VER19 Deposito Nord" && w!.address === "Via Nuova 2" && w!.code === "VER19-A" && w!.kind === "deposito"
      && w!.plate === null && a?.o === "VER19 Deposito A" && a?.n === "VER19 Deposito Nord", JSON.stringify({ w, a })];
  });
  await safe("storico dei nomi: una riga con vecchio e nuovo nome e indirizzo", async () => {
    await su();
    const r = (await db.query<{ old_name: string; new_name: string; old_address: string; new_address: string }>(
      "select old_name, new_name, old_address, new_address from warehouse_renames where warehouse_id = $1", [depA])).rows;
    return [r.length === 1 && r[0].old_name === "VER19 Deposito A" && r[0].new_name === "VER19 Deposito Nord" && r[0].old_address === "Via Prova 1" && r[0].new_address === "Via Nuova 2", JSON.stringify(r)];
  });
  await safe("rinomina ripetuta uguale: nessuna modifica, nessun audit né storico in più", async () => {
    await as("admin");
    const changed = await val<boolean>("select public.rename_warehouse($1, ' VER19 Deposito Nord ', 'Via Nuova 2') as v", [depA]);
    const n = await audits("magazzino.rinominato", depA);
    const h = await val<number>("select count(*)::int as v from warehouse_renames where warehouse_id = $1", [depA]);
    return [changed === false && n === 1 && h === 1];
  });
  await safe("nome già usato da un altro magazzino aperto (maiuscole diverse) → EC_DATI", async () => {
    await as("admin");
    const e = await fails("select public.rename_warehouse($1, 'ver19 deposito b', '')", [depA]);
    return [code(e) === "EC_DATI", e ?? ""];
  });
  await safe("magazzino temporaneo → EC_DATI (si gestisce da Furgoni e squadre)", async () => {
    await as("admin");
    const e = await fails("select public.rename_warehouse($1, 'Nuovo', '')", [tempWh]);
    return [code(e) === "EC_DATI" && /Furgoni e squadre/.test(e ?? ""), e ?? ""];
  });
  await safe("nome vuoto o troppo lungo, indirizzo troppo lungo → EC_DATI", async () => {
    await as("admin");
    const r = [await fails("select public.rename_warehouse($1, '  ', '')", [depA]), await fails("select public.rename_warehouse($1, $2, '')", [depA, "x".repeat(81)]),
      await fails("select public.rename_warehouse($1, 'Ok', $2)", [depA, "x".repeat(201)])];
    return [r.every((e) => code(e) === "EC_DATI"), r.join(" | ")];
  });
  await safe("scrittura diretta di nome, codice, indirizzo o targa negata anche al titolare", async () => {
    await as("admin");
    const r = [await fails("update warehouses set name = 'Diretto' where id = $1", [depA]), await fails("update warehouses set code = 'ZZZ' where id = $1", [depA]),
      await fails("update warehouses set address = 'x' where id = $1", [depA]), await fails("update warehouses set plate = 'AB123CD' where id = $1", [tempWh])];
    return [r.every((e) => e !== null), r.join(" | ")];
  });
  await safe("warehouse_renames immutabile: UPDATE, DELETE e TRUNCATE rifiutati anche al proprietario; nessuna scrittura via API", async () => {
    await su();
    const r = [await fails("update warehouse_renames set new_name = 'x' where warehouse_id = $1", [depA]), await fails("delete from warehouse_renames where warehouse_id = $1", [depA]),
      await fails("truncate warehouse_renames")];
    await as("admin");
    const api = await fails("insert into warehouse_renames (organization_id, warehouse_id, old_name, old_address, new_name, new_address) values ($1, $2, 'a', '', 'b', '')", [ORG, depA]);
    return [r.every((e) => e !== null) && api !== null, [...r, api].join(" | ")];
  });
  await safe("storico dei nomi: leggibile dal titolare; non dal capocantiere (deposito fuori perimetro, 0031) né da un'altra organizzazione", async () => {
    await as("admin");
    const admin = await val<number>("select count(*)::int as v from warehouse_renames where warehouse_id = $1", [depA]);
    await as("luca");
    const luca = await val<number>("select count(*)::int as v from warehouse_renames where warehouse_id = $1", [depA]);
    await su();
    await db.query("insert into organizations (id, name) values ($1, 'Impresa C (test)') on conflict (id) do nothing", [ORG_C]);
    await db.query("insert into auth.users (id) values ($1) on conflict (id) do nothing", [ORG_C_ADMIN]);
    await db.query("insert into profiles (user_id, organization_id, full_name, role) select $1, $2, 'Admin impresa C', 'admin' where not exists (select 1 from profiles where user_id = $1)", [ORG_C_ADMIN, ORG_C]);
    await asOrgC();
    const other = await val<number>("select count(*)::int as v from warehouse_renames");
    await su();
    return [admin === 1 && luca === 0 && other === 0, `${admin} ${luca} ${other}`];
  });
  await safe("magazzino di un'altra organizzazione: rinomina e chiusura rifiutate (non trovato)", async () => {
    await asOrgC();
    const r = [await fails("select public.rename_warehouse($1, 'Mio', '')", [depB]), await fails("select public.close_warehouse($1)", [depB]),
      await fails("select public.rename_location($1, 'Mio')", [scaffA]), await fails("select public.set_location_active($1, false)", [scaffA]),
      await fails("select public.rename_product_category($1, 'Mia')", [catT]), await fails("select public.set_product_category_active($1, false)", [catT])];
    await su();
    return [r.every((e) => code(e) === "EC_DATI"), r.join(" | ")];
  });

  // --- Chiusura: ultimo magazzino fisso e principale -----------------------------------------
  console.log("\n  Chiusura dei magazzini fissi");
  await safe("principale: non si chiude (EC_STATO con messaggio chiaro), resta attivo", async () => {
    await as("admin");
    const e = await fails("select public.close_warehouse($1)", [WH_CENTRAL]);
    await su();
    return [code(e) === "EC_STATO" && /principale/.test(e ?? "") && (await val<boolean>("select active as v from warehouses where id = $1", [WH_CENTRAL])) === true, e ?? ""];
  });
  await safe("deposito vuoto con un altro fisso attivo: si chiude; ripetizione innocua (true)", async () => {
    await as("admin");
    const first = await val<boolean>("select public.close_warehouse($1) as v", [depB]);
    const again = await val<boolean>("select public.close_warehouse($1) as v", [depB]);
    return [first === false && again === true];
  });
  await safe("ultimo magazzino fisso attivo (organizzazione senza principale): chiusura rifiutata, resta attivo", async () => {
    await asOrgC();
    const c1 = await val<string>("select public.create_warehouse($1::jsonb) as v", [JSON.stringify({ kind: "deposito", name: "C Deposito 1", code: "C-1" })]);
    const c2 = await val<string>("select public.create_warehouse($1::jsonb) as v", [JSON.stringify({ kind: "deposito", name: "C Deposito 2", code: "C-2" })]);
    const first = await fails("select public.close_warehouse($1)", [c1]);
    const last = await fails("select public.close_warehouse($1)", [c2]);
    await su();
    const active = await val<number>("select count(*)::int as v from warehouses where organization_id = $1 and active", [ORG_C]);
    return [first === null && code(last) === "EC_STATO" && /ultimo magazzino fisso/.test(last ?? "") && active === 1, `${first} | ${last} | attivi ${active}`];
  });
  await safe("controlli precedenti di close_warehouse conservati: deposito con giacenza rifiutato", async () => {
    await as("admin");
    const e = await fails("select public.close_warehouse($1)", ["de000000-0005-4000-8000-000000000002"]);
    await su();
    const stock = await val<number>(`select count(*)::int as v from (select product_id from stock_movements where to_warehouse_id = $1 or from_warehouse_id = $1 group by product_id
      having sum(case when to_warehouse_id = $1 then quantity else -quantity end) <> 0) x`, ["de000000-0005-4000-8000-000000000002"]);
    return [stock === 0 ? e === null : code(e) === "EC_STATO", `${e} (articoli in giacenza ${stock})`];
  });

  // --- Ubicazioni ----------------------------------------------------------------------------
  console.log("\n  Ubicazioni e sotto-ubicazioni");
  await safe("rinomina ubicazione e sotto-ubicazione; audit con vecchio/nuovo; uguale = nessun audit", async () => {
    await as("admin");
    const r1 = await val<boolean>("select public.rename_location($1, 'Scaffale Alto') as v", [scaffA]);
    const r2 = await val<boolean>("select public.rename_location($1, 'A-01') as v", [a1]);
    const r3 = await val<boolean>("select public.rename_location($1, 'Scaffale Alto') as v", [scaffA]);
    const n = await audits("ubicazione.rinominata", scaffA);
    return [r1 && r2 && r3 === false && n === 1];
  });
  await safe("nome duplicato tra fratelli rifiutato (anche maiuscole diverse); stesso nome in un altro ramo ammesso", async () => {
    await as("admin");
    const dupTop = await fails("select public.rename_location($1, 'scaffale alto')", [scaffB]);
    const dupSub = await fails("select public.rename_location($1, 'a2')", [a1]);
    const otherBranch = await fails("select public.rename_location($1, 'A-01')", [b1]);
    return [code(dupTop) === "EC_DATI" && code(dupSub) === "EC_DATI" && otherBranch === null, `${dupTop} | ${dupSub} | ${otherBranch}`];
  });
  await safe("ubicazione di un altro magazzino: l'articolo non si può collocare lì (padre/figlio nello stesso magazzino)", async () => {
    await as("admin");
    const e = await fails("select public.set_product_location($1, $2, $3)", [productCem, WH_CENTRAL, a1]);
    return [code(e) === "EC_DATI", e ?? ""];
  });
  await safe("disattiva il padre con articoli dentro: disattivate anche le figlie attive, audit con l'elenco; l'articolo resta collocato e leggibile", async () => {
    await as("admin");
    await db.query("select public.set_product_location($1, $2, $3)", [productCem, depA, a2]);
    const changed = await val<boolean>("select public.set_location_active($1, false) as v", [scaffA]);
    await su();
    const st = (await db.query<{ id: string; active: boolean }>("select id::text, active from warehouse_locations where id = any($1::uuid[])", [[scaffA, a1, a2]])).rows;
    const children = await val<string[]>("select details->'children' as v from audit_logs where action = 'ubicazione.disattivata' and entity_id = $1", [scaffA]);
    const placed = await val<string>("select l.name as v from product_locations pl join warehouse_locations l on l.id = pl.location_id where pl.product_id = $1 and pl.warehouse_id = $2", [productCem, depA]);
    return [changed === true && st.every((r) => !r.active) && JSON.stringify(children) === JSON.stringify(["Scaffale Alto › A-01", "Scaffale Alto › A2"]) && placed === "A2", JSON.stringify({ st, children, placed })];
  });
  await safe("voce disattivata: non assegnabile, non rinominabile, figlia non riattivabile a padre disattivo", async () => {
    await as("admin");
    const assign = await fails("select public.set_product_location($1, $2, $3)", [productCem, depA, a1]);
    const rename = await fails("select public.rename_location($1, 'Nuovo')", [scaffA]);
    const child = await fails("select public.set_location_active($1, true)", [a1]);
    return [code(assign) === "EC_STATO" && code(rename) === "EC_STATO" && code(child) === "EC_STATO", `${assign} | ${rename} | ${child}`];
  });
  // 0023: riattivando il padre si riattivano le figlie spente insieme a lui; una spenta prima resta spenta.
  await safe("riattivare il padre riattiva le figlie spente con lui (0023); spenta da sola resta spenta; ripetizione = false senza audit", async () => {
    await as("admin");
    const p = await val<boolean>("select public.set_location_active($1, true) as v", [scaffA]);
    await su();
    const kids = (await db.query<{ active: boolean }>("select active from warehouse_locations where parent_id = $1", [scaffA])).rows;
    await as("admin");
    const off = await val<boolean>("select public.set_location_active($1, false) as v", [a1]);
    await val<boolean>("select public.set_location_active($1, false) as v", [scaffA]);
    await val<boolean>("select public.set_location_active($1, true) as v", [scaffA]);
    await su();
    const a1Off = await val<boolean>("select active as v from warehouse_locations where id = $1", [a1]);
    await as("admin");
    const c = await val<boolean>("select public.set_location_active($1, true) as v", [a1]);
    const again = await val<boolean>("select public.set_location_active($1, true) as v", [a1]);
    const n = await audits("ubicazione.riattivata", a1);
    return [p && kids.every((k) => k.active) && off && a1Off === false && c && again === false && n === 1, JSON.stringify({ kids, a1Off, n })];
  });
  await safe("ubicazioni: nessuna cancellazione né scrittura diretta via API", async () => {
    await as("admin");
    const r = [await fails("delete from warehouse_locations where id = $1", [b1]), await fails("update warehouse_locations set name = 'x' where id = $1", [b1]),
      await fails("update warehouse_locations set active = false where id = $1", [b1])];
    await su();
    const still = await val<boolean>("select active as v from warehouse_locations where id = $1", [b1]);
    return [still === true && r.every((e) => e !== null), r.join(" | ")];
  });
  await safe("magazzino chiuso: le sue ubicazioni non si rinominano (EC_STATO)", async () => {
    await as("admin");
    await su();
    const locB = await val<string>("insert into warehouse_locations (organization_id, warehouse_id, name) values ($1, $2, 'Su chiuso') returning id::text as v", [ORG, depB]);
    await as("admin");
    const e = await fails("select public.rename_location($1, 'Altro')", [locB]);
    return [code(e) === "EC_STATO", e ?? ""];
  });

  // --- Categorie -----------------------------------------------------------------------------
  console.log("\n  Categorie e sottocategorie");
  await safe("rinomina categoria e sottocategoria; uguale = nessun audit", async () => {
    await as("admin");
    const r1 = await val<boolean>("select public.rename_product_category($1, 'VER19 TUBAZIONI') as v", [catT]);
    const r2 = await val<boolean>("select public.rename_product_category($1, 'Rame cotto') as v", [subRame]);
    const r3 = await val<boolean>("select public.rename_product_category($1, 'Rame cotto') as v", [subRame]);
    return [r1 && r2 && r3 === false && (await audits("categoria.rinominata", subRame)) === 1];
  });
  await safe("categorie: nome duplicato tra fratelli rifiutato; stesso nome in un'altra categoria ammesso", async () => {
    await as("admin");
    const dupTop = await fails("select public.rename_product_category($1, 'ver19 raccordi')", [catT]);
    const dupSub = await fails("select public.rename_product_category($1, 'pvc')", [subRame]);
    const other = await fails("select public.rename_product_category($1, 'Rame cotto')", [subR]);
    return [code(dupTop) === "EC_DATI" && code(dupSub) === "EC_DATI" && other === null, `${dupTop} | ${dupSub} | ${other}`];
  });
  await safe("disattiva una categoria usata da un articolo: cascata sulle sottocategorie, audit con l'elenco, articolo invariato", async () => {
    await su();
    await db.query("update products set category_id = $1, subcategory_id = $2 where id = $3", [catT, subPvc, productCem]);
    await as("admin");
    const changed = await val<boolean>("select public.set_product_category_active($1, false) as v", [catT]);
    await su();
    const st = (await db.query<{ active: boolean }>("select active from product_categories where id = any($1::uuid[])", [[catT, subRame, subPvc]])).rows;
    const children = await val<string[]>("select details->'children' as v from audit_logs where action = 'categoria.disattivata' and entity_id = $1", [catT]);
    const p = await one<{ c: string; s: string }>("select category_id::text c, subcategory_id::text s from products where id = $1", [productCem]);
    return [changed && st.every((r) => !r.active) && JSON.stringify(children) === JSON.stringify(["PVC", "Rame cotto"]) && p!.c === catT && p!.s === subPvc, JSON.stringify({ children, p })];
  });
  await safe("categorie: riattivare il padre non riattiva le figlie; figlia a padre disattivo rifiutata", async () => {
    await as("admin");
    await db.query("select public.set_product_category_active($1, false)", [catR]);
    const child = await fails("select public.set_product_category_active($1, true)", [subR]);
    const p = await val<boolean>("select public.set_product_category_active($1, true) as v", [catT]);
    await su();
    const kids = (await db.query<{ active: boolean }>("select active from product_categories where parent_id = $1", [catT])).rows;
    await db.query("update products set category_id = null, subcategory_id = null where id = $1", [productCem]);
    return [code(child) === "EC_STATO" && p && kids.every((k) => !k.active), child ?? ""];
  });
  await safe("categorie: nessuna cancellazione né modifica diretta via API", async () => {
    await as("admin");
    const r = [await fails("delete from product_categories where id = $1", [catR]), await fails("update product_categories set name = 'x' where id = $1", [catR])];
    await su();
    return [r.every((e) => e !== null), r.join(" | ")];
  });

  await safe("nessun movimento creato, modificato o cancellato dalle funzioni 0019", async () => [(await ledger()) === ledger0, `${ledger0} → ${await ledger()}`]);
  await su();
}

// -----------------------------------------------------------------------------
// 0020 — Mezzi e attrezzature: registro delle assegnazioni (ASS-AAAA-NNN)
// -----------------------------------------------------------------------------
const EQ_DEM = EQ(5);
const EQ_CMP = EQ(6);

async function assegnazioniChecks({ db, one, as, fails }: Pick<Ctx, "db" | "one" | "as" | "fails">) {
  console.log("\nMezzi e attrezzature: assegnazioni (0020)");
  const code = (msg: string | null) => (msg === null ? "nessun errore" : (/(EC_[A-Z]+)/.exec(msg)?.[1] ?? msg));
  const safe = async (name: string, fn: () => Promise<[boolean, string?]>) => {
    try {
      const [ok, detail] = await fn();
      check(name, ok, detail ?? "");
    } catch (e) {
      check(name, false, (e as Error).message);
    }
  };
  const su = async () => db.exec("reset role");
  const year = Number((await one<{ y: number }>("select extract(year from (now() at time zone 'Europe/Rome'))::int as y"))!.y);
  const num = (n: number) => `ASS-${year}-${String(n).padStart(3, "0")}`;
  const counter = async () => {
    await su();
    return Number((await one<{ v: string }>("select coalesce((select value::text from document_counters where organization_id = $1 and key = 'assegnazione'), '0') as v", [ORG]))!.v);
  };
  const ledger = async () => { await su(); return JSON.stringify((await db.query("select count(*)::int n, coalesce(max(seq), 0)::text s, md5(coalesce(string_agg(id::text || quantity::text, ',' order by id), '')) h from stock_movements")).rows[0]); };
  const whs = async () => { await su(); return JSON.stringify((await db.query("select md5(string_agg(row(w.*)::text, ',' order by id)) h from warehouses w")).rows[0]); };
  const state = async (id: string) => {
    await su();
    return (await one<{ r: string | null; v: string | null; s: string | null; st: string }>("select responsible_id r, vehicle_id v, site_id s, status st from equipment where id = $1", [id]))!;
  };
  type Res = { id: string; number: string; duplicate: boolean };
  const reg = async (p: Record<string, unknown>) => (await one<{ r: Res }>("select public.register_assignment($1::jsonb) as r", [JSON.stringify(p)]))!.r;
  const cancel = async (p: Record<string, unknown>) => (await one<{ r: Res }>("select public.cancel_assignment($1::jsonb) as r", [JSON.stringify(p)]))!.r;
  const regErr = async (p: Record<string, unknown>) => code(await fails("select public.register_assignment($1::jsonb)", [JSON.stringify(p)]));
  const cancelErr = async (p: Record<string, unknown>) => code(await fails("select public.cancel_assignment($1::jsonb)", [JSON.stringify(p)]));
  const ledger0 = await ledger();
  const whs0 = await whs();

  // --- Catalogo ------------------------------------------------------------------------------------
  await safe("RPC 0020: SECURITY DEFINER, search_path=public, eseguibili da authenticated e non da anon", async () => {
    await su();
    const FNS = ["register_assignment", "cancel_assignment", "my_equipment"];
    const rows = (await db.query<{ proname: string; def: boolean; cfg: string; auth: boolean; anon: boolean }>(
      `select p.proname, p.prosecdef def, array_to_string(p.proconfig, ',') cfg,
              has_function_privilege('authenticated', p.oid, 'execute') auth, has_function_privilege('anon', p.oid, 'execute') anon
         from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any($1)`, [FNS])).rows;
    const bad = rows.filter((r) => !r.def || r.cfg !== "search_path=public" || !r.auth || r.anon);
    return [rows.length === FNS.length && bad.length === 0, JSON.stringify(bad)];
  });
  await safe("funzioni interne (_ass_write, _ass_lock, _ass_check_role, etichette) non eseguibili da authenticated", async () => {
    await su();
    const r = (await db.query<{ proname: string }>(
      `select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
          and p.proname in ('_ass_write', '_ass_lock', '_ass_check_role', '_employee_label', '_equipment_label', '_site_label', 'guard_equipment_assignment')
          and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))`)).rows;
    return [r.length === 0, r.map((x) => x.proname).join(", ")];
  });
  await safe("registro: solo policy SELECT, nessun privilegio di scrittura; storico precedente in sola lettura", async () => {
    await su();
    const r = await one<{ pol: number; w: boolean; ea: number; eaw: boolean }>(
      `select (select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'equipment_assignment_log' and cmd <> 'SELECT') pol,
              has_table_privilege('authenticated', 'public.equipment_assignment_log', 'INSERT,UPDATE,DELETE,TRUNCATE') w,
              (select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'equipment_assignments' and cmd <> 'SELECT') ea,
              has_table_privilege('authenticated', 'public.equipment_assignments', 'INSERT,UPDATE,DELETE') eaw`);
    return [r!.pol === 0 && !r!.w && r!.ea === 0 && !r!.eaw, JSON.stringify(r)];
  });

  // --- Prima assegnazione, numero, valori precedenti -------------------------------------------------
  const c0 = await counter();
  await as("admin");
  const k1 = randomUUID();
  const p1 = { equipment_id: EQ_CMP, responsible_id: EMP_GIUSEPPE, vehicle_id: EQ_FUR, site_id: SITE_VILLA, note: "Prima assegnazione di prova", operation_key: k1 };
  const a1 = await reg(p1);
  await safe("titolare: attrezzatura assegnata a responsabile, furgone e commessa → ASS-AAAA-001", async () => {
    const s = await state(EQ_CMP);
    return [a1.number === num(c0 + 1) && !a1.duplicate && s.r === EMP_GIUSEPPE && s.v === EQ_FUR && s.s === SITE_VILLA && s.st === "in_uso", `${a1.number} ${JSON.stringify(s)}`];
  });
  await safe("la riga porta stato nuovo, precedente (vuoto), etichette con targa, autore e note", async () => {
    await su();
    const r = (await one<Record<string, string | null>>("select * from equipment_assignment_log where id = $1", [a1.id]))!;
    return [r.kind === "assegnazione" && r.prev_responsible_id === null && r.prev_site_id === null && r.prev_vehicle_id === null
      && String(r.equipment_label).startsWith("CMP-01") && /Esposito/.test(String(r.responsible_label)) && /FUR-01.*\(XX000EC\)/.test(String(r.vehicle_label))
      && String(r.site_label).length > 0 && r.created_by === USERS.admin.profile && String(r.created_by_label).length > 0 && r.note === "Prima assegnazione di prova",
    JSON.stringify(r)];
  });

  // --- Idempotenza: il duplicato non consuma il numero ------------------------------------------------
  await as("admin");
  const dup = await reg(p1);
  const cAfterDup = await counter();
  await safe("reinvio con la stessa chiave e lo stesso contenuto: stesso numero, duplicate=true, contatore invariato", async () =>
    [dup.duplicate && dup.number === a1.number && dup.id === a1.id && cAfterDup === c0 + 1, `${JSON.stringify(dup)} contatore ${cAfterDup}`]);
  await as("admin");
  const keyClash = await regErr({ ...p1, note: "altro" });
  await safe("stessa chiave con contenuto diverso: EC_CHIAVE, contatore invariato", async () => [keyClash === "EC_CHIAVE" && (await counter()) === c0 + 1, keyClash]);
  await as("luca");
  const keyOther = await regErr(p1);
  await safe("stessa chiave da un altro utente: EC_CHIAVE (non restituisce la riga altrui)", async () => [keyOther === "EC_CHIAVE" && (await counter()) === c0 + 1, keyOther]);

  // --- Controlli dei dati ------------------------------------------------------------------------------
  await as("admin");
  const errs = {
    nessuno: await regErr({ ...p1, operation_key: randomUUID() }),
    mezzoSuMezzo: await regErr({ equipment_id: EQ_ESC, responsible_id: EMP_MATTEO, vehicle_id: EQ_FUR, site_id: SITE_CAPANNONE, note: "", operation_key: randomUUID() }),
    nonVeicolo: await regErr({ ...p1, vehicle_id: EQ_GRU, operation_key: randomUUID() }),
    chiusa: await regErr({ ...p1, site_id: SITE_BIANCHI, operation_key: randomUUID() }),
    manut: await regErr({ equipment_id: EQ_DEM, responsible_id: null, vehicle_id: null, site_id: SITE_VILLA, note: "", operation_key: randomUUID() }),
    chiave: await regErr({ ...p1, operation_key: "non-un-uuid" }),
    id: await regErr({ ...p1, equipment_id: "x", operation_key: randomUUID() }),
  };
  await safe("errori EC_*: nessun cambiamento, mezzo su mezzo, mezzo non veicolo, commessa chiusa, mezzo in manutenzione, chiave e id non validi",
    async () => [errs.nessuno === "EC_DATI" && errs.mezzoSuMezzo === "EC_DATI" && errs.nonVeicolo === "EC_DATI" && errs.chiusa === "EC_STATO"
      && errs.manut === "EC_STATO" && errs.chiave === "EC_CHIAVE" && errs.id === "EC_DATI", JSON.stringify(errs)]);
  await safe("nessun errore ha consumato un numero", async () => [(await counter()) === c0 + 1, String(await counter())]);

  // --- Nessuna scrittura che salti la funzione ------------------------------------------------------
  await as("admin");
  const direct = {
    resp: code(await fails("update equipment set responsible_id = $1 where id = $2", [EMP_DAVIDE, EQ_CMP])),
    site: code(await fails("update equipment set site_id = null where id = $1", [EQ_CMP])),
    veh: code(await fails("update equipment set vehicle_id = null where id = $1", [EQ_CMP])),
    ins: code(await fails("insert into equipment (organization_id, code, name, category, site_id) values ($1, 'VER20-X', 'Prova', 'utensili', $2)", [ORG, SITE_VILLA])),
    log: await fails("insert into equipment_assignment_log (organization_id, number, kind, equipment_id, operation_key, content_hash) values ($1, 'ASS-X', 'assegnazione', $2, 'k', 'h')", [ORG, EQ_CMP]),
    old: await fails("insert into equipment_assignments (organization_id, equipment_id, site_id, start_date) values ($1, $2, $3, current_date)", [ORG, EQ_CMP, SITE_VILLA]),
    notes: await fails("update equipment set notes = 'nota di prova 0020' where id = $1", [EQ_CMP]),
  };
  // Dalla 0024 nessuna scrittura diretta su equipment (privilegio revocato): tutto rifiutato, note comprese.
  await safe("titolare: responsabile, commessa, mezzo e note non si cambiano con UPDATE/INSERT diretti (0024); registro e storico precedente non scrivibili",
    async () => [Object.values(direct).every((e) => e !== null), JSON.stringify(direct)]);
  // Guardia 0020 ancora attiva: con GRANT e policy ripristinati per errore, responsabile/commessa/mezzo restano EC_PERMESSO
  // (messaggio delle assegnazioni) e la guardia 0024 rifiuta anche le note.
  await su();
  await db.exec("grant insert, update on public.equipment to authenticated");
  await db.exec("create policy verifica_0020_tmp on public.equipment for all to authenticated using (true) with check (true)");
  await as("admin");
  const guarded = {
    resp: await fails("update equipment set responsible_id = $1 where id = $2", [EMP_DAVIDE, EQ_CMP]),
    site: await fails("update equipment set site_id = null where id = $1", [EQ_CMP]),
    veh: await fails("update equipment set vehicle_id = null where id = $1", [EQ_CMP]),
    ins: await fails("insert into equipment (organization_id, code, name, category, site_id) values ($1, 'VER20-X', 'Prova', 'utensili', $2)", [ORG, SITE_VILLA]),
    notes: await fails("update equipment set notes = 'nota di prova 0020' where id = $1", [EQ_CMP]),
  };
  await su();
  await db.exec("drop policy verifica_0020_tmp on public.equipment");
  await db.exec("revoke insert, update on public.equipment from authenticated");
  await safe("guardie con GRANT ripristinato: responsabile/commessa/mezzo EC_PERMESSO (0020), note EC_PERMESSO (0024)",
    async () => [(["resp", "site", "veh", "ins"] as const).every((x) => code(guarded[x]) === "EC_PERMESSO" && /assegnazione/.test(guarded[x] ?? ""))
      && code(guarded.notes) === "EC_PERMESSO", JSON.stringify(guarded)]);
  await as("admin");
  await safe("titolare: le note si cambiano con update_equipment (responsabile, commessa e mezzo invariati)", async () => {
    const before = await one<{ r: string; s: string; v: string }>("select responsible_id::text r, site_id::text s, vehicle_id::text v from equipment where id = $1", [EQ_CMP]);
    const e = await fails("select public.update_equipment($1::jsonb)", [JSON.stringify({ id: EQ_CMP, notes: "nota di prova 0020", operation_key: randomUUID() })]);
    const after = await one<{ r: string; s: string; v: string; notes: string }>("select responsible_id::text r, site_id::text s, vehicle_id::text v, notes from equipment where id = $1", [EQ_CMP]);
    return [e === null && after?.notes === "nota di prova 0020" && after.r === before?.r && after.s === before?.s && after.v === before?.v, e ?? JSON.stringify(after)];
  });
  await su();
  const imm = [
    await fails("update equipment_assignment_log set note = 'x' where id = $1", [a1.id]),
    await fails("delete from equipment_assignment_log where id = $1", [a1.id]),
    await fails("truncate equipment_assignment_log"),
  ];
  await safe("registro immutabile anche per il proprietario (UPDATE, DELETE, TRUNCATE → EC_STATO)", async () => [imm.every((e) => code(e) === "EC_STATO"), imm.join(" | ")]);

  // --- Capocantiere ------------------------------------------------------------------------------------
  await as("luca");
  const luca = {
    ok: await reg({ equipment_id: EQ_BET, responsible_id: EMP_MATTEO, vehicle_id: null, site_id: SITE_CAPANNONE, note: "Spostata al capannone", operation_key: randomUUID() }).then((r) => r.number).catch((e: Error) => code(e.message)),
    altrui: await regErr({ equipment_id: EQ_PON, responsible_id: EMP_DAVIDE, vehicle_id: null, site_id: SITE_CONDOMINIO, note: "", operation_key: randomUUID() }),
    versoAltrui: await regErr({ equipment_id: EQ_ESC, responsible_id: EMP_MATTEO, vehicle_id: null, site_id: SITE_CONDOMINIO, note: "", operation_key: randomUUID() }),
    toglie: await regErr({ equipment_id: EQ_ESC, responsible_id: EMP_MATTEO, vehicle_id: null, site_id: null, note: "", operation_key: randomUUID() }),
    senzaCommessa: await regErr({ equipment_id: EQ_FUR, responsible_id: EMP_DAVIDE, vehicle_id: null, site_id: SITE_VILLA, note: "", operation_key: randomUUID() }),
  };
  await safe("capocantiere: assegna tra i suoi cantieri; non su mezzi di altri cantieri, non verso cantieri altrui, non toglie la commessa, non da «in deposito»",
    async () => [luca.ok === num(c0 + 2) && luca.altrui === "EC_PERMESSO" && luca.versoAltrui === "EC_PERMESSO" && luca.toglie === "EC_PERMESSO" && luca.senzaCommessa === "EC_PERMESSO",
      JSON.stringify(luca)]);
  await as("giuseppe");
  const opErr = [await regErr({ ...p1, responsible_id: EMP_DAVIDE, operation_key: randomUUID() }), await cancelErr({ id: a1.id, note: "x", operation_key: randomUUID() })];
  await safe("operaio: non registra né annulla (EC_PERMESSO)", async () => [opErr.every((e) => e === "EC_PERMESSO"), opErr.join(" | ")]);

  // --- Annullamenti: sequenza ------------------------------------------------------------------------
  await as("admin");
  const a2 = await reg({ equipment_id: EQ_CMP, responsible_id: EMP_DAVIDE, vehicle_id: EQ_FUR, site_id: SITE_VILLA, note: "Cambio responsabile", operation_key: randomUUID() });
  const a3 = await reg({ equipment_id: EQ_CMP, responsible_id: EMP_DAVIDE, vehicle_id: null, site_id: SITE_CAPANNONE, note: "Al capannone, senza furgone", operation_key: randomUUID() });
  await as("admin");
  const early = await cancelErr({ id: a1.id, note: "prova", operation_key: randomUUID() });
  const noNote = await cancelErr({ id: a3.id, note: "  ", operation_key: randomUUID() });
  await safe("annullamento: non della prima mentre le successive sono valide (EC_STATO); motivo obbligatorio (EC_DATI)", async () =>
    [early === "EC_STATO" && noNote === "EC_DATI", `${early} | ${noNote}`]);
  await as("admin");
  const kx3 = randomUUID();
  const x3 = await cancel({ id: a3.id, note: "Registrata per errore", operation_key: kx3 });
  await safe("annulla A3: nuova riga ASS che rimanda ad A3; il mezzo torna allo stato di A2", async () => {
    const s = await state(EQ_CMP);
    await su();
    const r = (await one<{ kind: string; cancels_id: string; r: string; s: string; pr: string; ps: string }>(
      "select kind, cancels_id, responsible_id r, site_id s, prev_responsible_id pr, prev_site_id ps from equipment_assignment_log where id = $1", [x3.id]))!;
    return [r.kind === "annullamento" && r.cancels_id === a3.id && s.r === EMP_DAVIDE && s.v === EQ_FUR && s.s === SITE_VILLA && r.ps === SITE_CAPANNONE,
      `${x3.number} ${JSON.stringify(r)} ${JSON.stringify(s)}`];
  });
  await as("admin");
  const cx = await counter();
  const dupCancel = await cancel({ id: a3.id, note: "Registrata per errore", operation_key: kx3 });
  await safe("annullamento reinviato con la stessa chiave: stesso numero, contatore invariato", async () =>
    [dupCancel.duplicate && dupCancel.number === x3.number && (await counter()) === cx, JSON.stringify(dupCancel)]);
  await as("admin");
  const again = await cancelErr({ id: a3.id, note: "di nuovo", operation_key: randomUUID() });
  const ofCancel = await cancelErr({ id: x3.id, note: "annullo l'annullamento", operation_key: randomUUID() });
  const stillA1 = await cancelErr({ id: a1.id, note: "prova", operation_key: randomUUID() });
  await safe("A3 già annullata (EC_STATO); un annullamento non si annulla (EC_STATO); A1 ancora no, A2 è l'ultima valida (EC_STATO)", async () =>
    [again === "EC_STATO" && ofCancel === "EC_STATO" && stillA1 === "EC_STATO", `${again} | ${ofCancel} | ${stillA1}`]);
  await as("admin");
  await cancel({ id: a2.id, note: "Responsabile sbagliato", operation_key: randomUUID() });
  const sA1 = await state(EQ_CMP);
  await as("admin");
  await cancel({ id: a1.id, note: "Annullo anche la prima", operation_key: randomUUID() });
  const s0 = await state(EQ_CMP);
  await safe("dopo A3 si annulla A2 (torna ad A1), poi A1 (torna senza responsabile, mezzo e commessa, «disponibile»)", async () =>
    [sA1.r === EMP_GIUSEPPE && sA1.v === EQ_FUR && sA1.s === SITE_VILLA && s0.r === null && s0.v === null && s0.s === null && s0.st === "disponibile",
      `${JSON.stringify(sA1)} ${JSON.stringify(s0)}`]);
  await as("admin");
  const none = await cancelErr({ id: a1.id, note: "ancora", operation_key: randomUUID() });
  await safe("tutto annullato: nessuna assegnazione da annullare (EC_STATO)", async () => [none === "EC_STATO", none]);

  // --- Numerazione senza buchi né doppioni --------------------------------------------------------------
  await safe("numeri ASS consecutivi da 1, senza buchi né doppioni (errori e duplicati non consumano numeri)", async () => {
    await su();
    const nums = (await db.query<{ number: string }>("select number from equipment_assignment_log where organization_id = $1 order by seq", [ORG])).rows.map((r) => r.number);
    const expected = nums.map((_, i) => num(c0 + i + 1));
    return [JSON.stringify(nums) === JSON.stringify(expected) && (await counter()) === c0 + nums.length, nums.join(", ")];
  });

  // --- Lettura per ruolo ------------------------------------------------------------------------------
  // Un'attrezzatura in carico all'operaio (senza commessa: è in manutenzione), per my_equipment.
  await as("admin");
  await reg({ equipment_id: EQ_DEM, responsible_id: EMP_GIUSEPPE, vehicle_id: null, site_id: null, note: "In carico per la riparazione", operation_key: randomUUID() });
  await su();
  const all = (await db.query<{ id: string }>("select id from equipment_assignment_log where organization_id = $1", [ORG])).rows.length;
  await as("admin");
  const nAdmin = (await db.query("select id from equipment_assignment_log")).rows.length;
  const gExpected = (await db.query<{ code: string }>("select code from equipment where organization_id = $1 and responsible_id = $2 order by code", [ORG, EMP_GIUSEPPE])).rows.map((r) => r.code);
  await as("giuseppe");
  const gRows = (await db.query<{ r: string | null; pr: string | null }>("select responsible_id r, prev_responsible_id pr from equipment_assignment_log")).rows;
  const gEq = (await db.query("select id from equipment")).rows.length;
  const gMine = (await db.query<{ code: string }>("select code from public.my_equipment()")).rows.map((r) => r.code);
  await safe("operaio: legge solo le righe in cui è o era il responsabile; nessun accesso a equipment (0010 invariata); my_equipment = mezzi in carico", async () =>
    [gRows.length > 0 && gRows.every((r) => r.r === EMP_GIUSEPPE || r.pr === EMP_GIUSEPPE) && gEq === 0 && gExpected.includes("DEM-01") && JSON.stringify(gMine) === JSON.stringify(gExpected),
      `${gRows.length} righe, equipment ${gEq}, my_equipment ${gMine.join(",")} atteso ${gExpected.join(",")}`]);
  await as("andrea");
  const aRows = (await db.query<{ s: string | null; ps: string | null }>("select site_id s, prev_site_id ps from equipment_assignment_log")).rows;
  await safe("altro capocantiere: nessuna riga di cantieri non suoi", async () => [aRows.every((r) => r.s === SITE_CONDOMINIO || r.ps === SITE_CONDOMINIO), `${aRows.length} righe`]);
  await as("luca");
  const lRows = (await db.query("select id from equipment_assignment_log")).rows.length;
  await safe("titolare legge tutto; capocantiere le righe dei suoi cantieri", async () => [nAdmin === all && lRows > 0 && lRows <= all, `${nAdmin}/${all}, Luca ${lRows}`]);

  // --- Le attrezzature non sono giacenza ----------------------------------------------------------------
  await safe("nessun movimento di magazzino né magazzino creato, modificato o cancellato dalle assegnazioni", async () =>
    [(await ledger()) === ledger0 && (await whs()) === whs0, `${ledger0} → ${await ledger()}`]);
  await su();
}

async function submitCount(db: Db, report: string) {
  return Number((await db.query<{ n: number }>("select public.submit_daily_report($1) as n", [report])).rows[0].n);
}

// -----------------------------------------------------------------------------
// 0021 — Anagrafiche su database: cantieri, personale, account
// -----------------------------------------------------------------------------
async function anagraficheChecks({ db, one, as, fails }: Pick<Ctx, "db" | "one" | "as" | "fails">) {
  console.log("\nAnagrafiche su database: cantieri, personale, account (0021)");
  const code = (msg: string | null) => (msg === null ? "nessun errore" : (/(EC_[A-Z]+)/.exec(msg)?.[1] ?? msg));
  const safe = async (name: string, fn: () => Promise<[boolean, string?]>) => {
    try {
      const [ok, detail] = await fn();
      check(name, ok, detail ?? "");
    } catch (e) {
      check(name, false, (e as Error).message);
    }
  };
  const su = async () => { await db.exec("reset role"); await db.query("select set_config('request.jwt.claim.sub', '', false)"); };
  type Res = { id: string; duplicate: boolean };
  const call = async (fn: string, p: Record<string, unknown>) =>
    (await one<{ r: Res }>(`select public.${fn}($1::jsonb) as r`, [JSON.stringify(p)]))!.r;
  const err = async (fn: string, p: Record<string, unknown>) => code(await fails(`select public.${fn}($1::jsonb)`, [JSON.stringify(p)]));
  const k = () => randomUUID();
  const count = async (sql: string, params: unknown[] = []) => { await su(); return Number((await one<{ n: number }>(sql, params))!.n); };
  const ledger = async () => { await su(); return JSON.stringify((await db.query("select count(*)::int n, md5(coalesce(string_agg(id::text || quantity::text, ',' order by id), '')) h from stock_movements")).rows[0]); };
  const ledger0 = await ledger();
  const site = (extra: Record<string, unknown> = {}) => ({ name: "Cantiere anagrafiche", client: "Cliente prova", address: "Via Prova 2",
    city: "Torino", start_date: "2026-04-01", expected_end_date: "2026-09-30", budget: 50000, contract_value: 65000, ...extra });
  const person = (extra: Record<string, unknown> = {}) => ({ first_name: "Prova", last_name: "Anagrafica", job_title: "Muratore",
    phone: "", email: "", status: "attivo", skills: [], hourly_cost: 31.5, notes: "nota riservata", ...extra });

  // --- Catalogo e solo titolare ------------------------------------------------------------------
  const FNS = ["create_site", "update_site", "set_site_status", "create_employee", "update_employee", "assign_employee_site",
    "link_account", "set_profile_role", "set_profile_active"];
  await safe("RPC 0021: SECURITY DEFINER, search_path=public, eseguibili da authenticated e non da anon", async () => {
    await su();
    const rows = (await db.query<{ proname: string; def: boolean; cfg: string; auth: boolean; anon: boolean }>(
      `select p.proname, p.prosecdef def, array_to_string(p.proconfig, ',') cfg,
              has_function_privilege('authenticated', p.oid, 'execute') auth, has_function_privilege('anon', p.oid, 'execute') anon
         from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any($1)`, [FNS])).rows;
    return [rows.length === FNS.length && rows.every((r) => r.def && r.cfg === "search_path=public" && r.auth && !r.anon), JSON.stringify(rows.filter((r) => !r.def || !r.auth || r.anon))];
  });
  await safe("funzioni interne 0021 non eseguibili da authenticated; guardia SECURITY INVOKER", async () => {
    await su();
    const r = await one<{ n: number; inv: boolean }>(
      `select count(*) filter (where has_function_privilege('authenticated', p.oid, 'execute'))::int n,
              (select not prosecdef from pg_proc where oid = 'public.guard_registry_direct_write()'::regprocedure) inv
         from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '\\_anag\\_%'`);
    return [r!.n === 0 && r!.inv, JSON.stringify(r)];
  });
  for (const helper of ["_require_admin", "_anag_require_admin"]) {
    await safe(`${helper}: passa solo il titolare (capocantiere e operaio EC_PERMESSO, nessun utente EC_PERMESSO)`, async () => {
      const res: string[] = [];
      for (const who of ["admin", "luca", "andrea", "giuseppe"] as const) {
        await db.exec("reset role");
        await db.query("select set_config('request.jwt.claim.sub', $1, false)", [USERS[who].auth]);
        res.push(code(await fails(`select public.${helper}()`)));
      }
      await su();
      res.push(code(await fails(`select public.${helper}()`)));
      return [res.join(",") === "nessun errore,EC_PERMESSO,EC_PERMESSO,EC_PERMESSO,EC_PERMESSO", res.join(",")];
    });
  }

  // --- Permessi per ruolo ------------------------------------------------------------------------
  for (const who of ["luca", "giuseppe"] as const) {
    await as(who);
    const res = [
      await err("create_site", { ...site({ code: "ANA-RUOLO" }), operation_key: k() }),
      await err("update_site", { ...site({ code: "VILLA" }), id: SITE_VILLA, operation_key: k() }),
      await err("create_employee", { ...person(), operation_key: k() }),
      await err("update_employee", { ...person(), id: EMP_GIUSEPPE, operation_key: k() }),
      await err("assign_employee_site", { employee_id: EMP_GIUSEPPE, site_id: null, operation_key: k() }),
      await err("link_account", { employee_id: EMP_GIUSEPPE, email: "x@esempio.test", role: "operaio", operation_key: k() }),
      await err("set_profile_role", { profile_id: USERS.giuseppe.profile, role: "admin", confirm_admin: true, operation_key: k() }),
      await err("set_profile_active", { profile_id: USERS.admin.profile, active: false, operation_key: k() }),
    ];
    check(`${who}: anagrafiche e account rifiutati (EC_PERMESSO)`, res.every((r) => r === "EC_PERMESSO"), res.join(","));
  }
  await as("giuseppe");
  check("operaio: stato del cantiere rifiutato (EC_PERMESSO)",
    (await err("set_site_status", { id: SITE_VILLA, status: "attivo", progress: 10, operation_key: k() })) === "EC_PERMESSO");

  // --- Scrittura diretta rifiutata anche al titolare -------------------------------------------
  await as("admin");
  const direct = [
    await fails(`insert into sites (organization_id, code, name, client, address, city, start_date, expected_end_date)
                 values ($1, 'ANA-DIR', 'x', 'x', 'x', 'x', current_date, current_date)`, [ORG]),
    await fails("update sites set name = name where id = $1", [SITE_VILLA]),
    await fails("delete from sites where id = $1", [SITE_VILLA]),
    await fails("update employees set phone = phone where id = $1", [EMP_GIUSEPPE]),
    await fails("insert into employees (organization_id, first_name, last_name) values ($1, 'x', 'y')", [ORG]),
    await fails("update profiles set role = 'admin' where id = $1", [USERS.giuseppe.profile]),
    await fails("delete from site_assignments"),
  ];
  check("titolare: INSERT/UPDATE/DELETE diretti su cantieri, personale, profili e assegnazioni rifiutati",
    direct.every((e) => e !== null), direct.map((e) => (e === null ? "ok" : "rifiutato")).join(","));
  await safe("guardia: anche con un GRANT ripristinato per errore, authenticated non scrive", async () => {
    await su();
    await db.exec("grant update on public.employees to authenticated");
    await db.exec("create policy verifica_0021_tmp on public.employees for update to authenticated using (true) with check (true)");
    await as("admin");
    const e = await fails("update employees set phone = phone where id = $1", [EMP_GIUSEPPE]);
    await su();
    await db.exec("drop policy verifica_0021_tmp on public.employees");
    await db.exec("revoke update on public.employees from authenticated");
    return [code(e) === "EC_PERMESSO", e ?? ""];
  });

  // --- Cantieri ----------------------------------------------------------------------------------
  await as("admin");
  const siteKey = k();
  const siteP = { ...site({ code: "ana-001", foreman_id: EMP_LUCA, worker_ids: [EMP_PAOLO] }), operation_key: siteKey };
  const s1 = await call("create_site", siteP);
  await safe("titolare: crea il cantiere (codice in maiuscolo, personale assegnato con storico)", async () => {
    await su();
    const r = await one<{ code: string; sa: number }>(
      "select code, (select count(*)::int from site_assignments where site_id = $1 and employee_id = $2 and end_date is null) sa from sites where id = $1",
      [s1.id, EMP_PAOLO]);
    return [r?.code === "ANA-001" && r.sa === 1 && !s1.duplicate, JSON.stringify(r)];
  });
  await as("admin");
  const nSites = await count("select count(*)::int n from sites");
  const opsBefore = await count("select count(*)::int n from registry_operations");
  await as("admin");
  const dup = await call("create_site", siteP);
  check("idempotenza: stessa chiave e stessi dati = duplicato, nessuna seconda scrittura",
    dup.duplicate && dup.id === s1.id && (await count("select count(*)::int n from sites")) === nSites
      && (await count("select count(*)::int n from registry_operations")) === opsBefore);
  await as("admin");
  check("idempotenza: stessa chiave con dati diversi = EC_CHIAVE",
    (await err("create_site", { ...siteP, name: "Altro nome" })) === "EC_CHIAVE");
  check("idempotenza: chiave non valida = EC_CHIAVE", (await err("create_site", { ...siteP, operation_key: "abc" })) === "EC_CHIAVE");
  const dupCode = await err("create_site", { ...site({ code: "Ana-001" }), operation_key: k() });
  check("codice cantiere duplicato (anche con maiuscole diverse) = EC_DATI", dupCode === "EC_DATI", dupCode);
  check("dati non validi: date incoerenti, capocantiere di un'altra impresa o inesistente = EC_DATI",
    (await err("create_site", { ...site({ code: "ANA-DATE", expected_end_date: "2026-01-01" }), operation_key: k() })) === "EC_DATI"
      && (await err("create_site", { ...site({ code: "ANA-FOR", foreman_id: randomUUID() }), operation_key: k() })) === "EC_DATI");
  await safe("altra impresa: il codice è univoco per organizzazione (stesso codice ammesso)", async () => {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [ORG_B_ADMIN]);
    await db.exec("set role authenticated");
    const e = await err("create_site", { ...site({ code: "ANA-001" }), operation_key: k() });
    return [e === "nessun errore", e];
  });

  // Dati economici
  await as("luca");
  const lucaBudget = await fails("select budget from sites where id = $1", [s1.id]);
  const lucaSees = await one<{ id: string }>("select id from sites where id = $1", [s1.id]).catch(() => undefined);
  const lucaFin = code(await fails("select * from public.site_financials()"));
  check("capocantiere: vede il nuovo cantiere ma non budget e importo (colonne e RPC rifiutate)",
    lucaSees?.id === s1.id && lucaBudget !== null && lucaFin === "EC_PERMESSO", `${lucaBudget} | ${lucaFin}`);
  await as("giuseppe");
  check("operaio: nessun valore economico del nuovo cantiere",
    (await fails("select contract_value from sites where id = $1", [s1.id])) !== null);
  await as("admin");
  await call("update_site", { ...site({ code: "ANA-001B", foreman_id: EMP_LUCA, worker_ids: [], budget: 51000, contract_value: null }), id: s1.id, operation_key: k() });
  await safe("titolare: modifica (codice, budget, importo nullo) e rilegge i valori con site_financials", async () => {
    const f = await one<{ budget: string; contract_value: string | null }>("select budget::text, contract_value::text from public.site_financials() where site_id = $1", [s1.id]);
    await su();
    const sa = await one<{ open: number; closed: number }>(
      "select count(*) filter (where end_date is null)::int open, count(*) filter (where end_date is not null)::int closed from site_assignments where site_id = $1", [s1.id]);
    const c = await one<{ code: string }>("select code from sites where id = $1", [s1.id]);
    return [Number(f?.budget) === 51000 && f?.contract_value === null && sa?.open === 0 && sa.closed === 1 && c?.code === "ANA-001B",
      `${JSON.stringify(f)} ${JSON.stringify(sa)} ${c?.code}`];
  });
  await safe("update_site: i campi non inviati restano invariati (nessun azzeramento per omissione)", async () => {
    await as("admin");
    await call("update_site", { id: s1.id, name: "Cantiere anagrafiche (rinominato)", operation_key: k() });
    const f = await one<{ budget: string }>("select budget::text from public.site_financials() where site_id = $1", [s1.id]);
    await su();
    const r = await one<{ code: string; client: string }>("select code, client from sites where id = $1", [s1.id]);
    return [Number(f?.budget) === 51000 && r?.code === "ANA-001B" && r.client === "Cliente prova", `${f?.budget} ${JSON.stringify(r)}`];
  });

  // Stato: capocantiere, archiviazione, riapertura
  await as("luca");
  const st = await call("set_site_status", { id: s1.id, status: "attivo", progress: 30, operation_key: k() });
  check("capocantiere: cambia stato e avanzamento del suo cantiere", !st.duplicate);
  check("capocantiere: non cambia lo stato dei cantieri altrui (EC_PERMESSO)",
    (await err("set_site_status", { id: SITE_CONDOMINIO, status: "attivo", progress: 30, operation_key: k() })) === "EC_PERMESSO");
  check("capocantiere: completare o archiviare = EC_PERMESSO (anche con la vecchia update_site_status)",
    (await err("set_site_status", { id: s1.id, status: "archiviato", progress: 30, operation_key: k() })) === "EC_PERMESSO"
      && (await err("set_site_status", { id: s1.id, status: "completato", progress: 100, operation_key: k() })) === "EC_PERMESSO"
      && code(await fails("select public.update_site_status($1, 'archiviato', 30)", [s1.id])) === "EC_PERMESSO");
  const tempWh = await siteWarehouseOf(db, s1.id);
  await as("admin");
  const arch1 = await err("set_site_status", { id: s1.id, status: "archiviato", progress: 30, operation_key: k() });
  check("archiviazione rifiutata con un affidamento aperto (magazzino del cantiere attivo) = EC_STATO", arch1 === "EC_STATO", arch1);
  await seedTemp(db, tempWh, "CEM-001", 3);
  await su();
  await db.query("update warehouses set active = false, closed_at = now() where id = $1", [tempWh]);
  await as("admin");
  const arch2 = await err("set_site_status", { id: s1.id, status: "archiviato", progress: 30, operation_key: k() });
  const arch2old = code(await fails("select public.update_site_status($1, 'archiviato', 30)", [s1.id]));
  const arch2form = await err("update_site", { id: s1.id, status: "archiviato", operation_key: k() });
  check("archiviazione rifiutata con giacenza nel magazzino del cantiere (vecchia RPC e scheda comprese) = EC_STATO",
    arch2 === "EC_STATO" && arch2old === "EC_STATO" && arch2form === "EC_STATO", `${arch2} ${arch2old} ${arch2form}`);
  await as("admin");
  const s2 = await call("create_site", { ...site({ code: "ANA-002" }), operation_key: k() });
  const arch3 = await err("set_site_status", { id: s2.id, status: "archiviato", progress: 50, operation_key: k() });
  await as("luca");
  check("titolare: archivia un cantiere senza giacenze né affidamenti", arch3 === "nessun errore", arch3);
  await as("admin");
  check("cantiere archiviato: non si modifica (EC_STATO)",
    (await err("update_site", { id: s2.id, name: "x", operation_key: k() })) === "EC_STATO");
  check("titolare: riapre il cantiere archiviato",
    (await err("set_site_status", { id: s2.id, status: "attivo", progress: 50, operation_key: k() })) === "nessun errore");
  await as("admin");
  await call("set_site_status", { id: s2.id, status: "completato", progress: 50, operation_key: k() });
  await su();
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [USERS.admin.auth]);
  check("completato: avanzamento portato a 100", Number((await one<{ p: number }>("select progress p from sites where id = $1", [s2.id]))!.p) === 100);

  // --- Personale ---------------------------------------------------------------------------------
  await as("admin");
  const e1 = await call("create_employee", { ...person({ email: "Prova.Anagrafica@Esempio.test", site_id: SITE_VILLA }), operation_key: k() });
  await safe("titolare: crea la persona (email minuscola, assegnazione iniziale nello storico)", async () => {
    await su();
    const r = await one<{ email: string; site: string; sa: number }>(
      "select email, site_id::text site, (select count(*)::int from site_assignments where employee_id = $1 and end_date is null) sa from employees where id = $1", [e1.id]);
    return [r?.email === "prova.anagrafica@esempio.test" && r.site === SITE_VILLA && r.sa === 1, JSON.stringify(r)];
  });
  await as("admin");
  check("email della persona già usata da un'altra persona attiva = EC_DATI",
    (await err("create_employee", { ...person({ email: "PROVA.anagrafica@esempio.test" }), operation_key: k() })) === "EC_DATI");
  await as("luca");
  check("capocantiere: costo orario, note e stato della nuova persona non leggibili",
    (await fails("select hourly_cost from employees where id = $1", [e1.id])) !== null
      && (await fails("select notes from employees where id = $1", [e1.id])) !== null
      && code(await fails("select * from public.employee_private()")) === "EC_PERMESSO");
  await as("giuseppe");
  check("operaio: costo orario della nuova persona non leggibile", (await fails("select hourly_cost from employees where id = $1", [e1.id])) !== null);
  await as("admin");
  await call("update_employee", { id: e1.id, phone: "000", operation_key: k() });
  await safe("update_employee: campi non inviati invariati (costo orario e note restano)", async () => {
    await su();
    const r = await one<{ c: string; n: string; s: string }>("select hourly_cost::text c, notes n, site_id::text s from employees where id = $1", [e1.id]);
    return [Number(r?.c) === 31.5 && r?.n === "nota riservata" && r.s === SITE_VILLA, JSON.stringify(r)];
  });
  await as("admin");
  const asg = await call("assign_employee_site", { employee_id: e1.id, site_id: SITE_CONDOMINIO, note: "", operation_key: k() });
  check("assegnazione a un altro cantiere: chiude la precedente, apre la nuova (nessuna cancellazione)",
    !asg.duplicate && (await count("select count(*)::int n from site_assignments where employee_id = $1", [e1.id])) === 2
      && (await count("select count(*)::int n from site_assignments where employee_id = $1 and end_date is null and site_id = $2", [e1.id, SITE_CONDOMINIO])) === 1);
  await as("admin");
  check("assegnazione a un cantiere archiviato o completato = EC_DATI",
    (await err("assign_employee_site", { employee_id: e1.id, site_id: s2.id, operation_key: k() })) === "EC_DATI");

  // Disattivazione
  const deactivate = async (id: string) => { await as("admin"); return err("update_employee", { id, status: "non_attivo", operation_key: k() }); };
  await su();
  await db.query("update equipment set responsible_id = $1 where id = $2", [e1.id, EQ(1)]);
  const d1 = await deactivate(e1.id);
  await su();
  await db.query("update equipment set responsible_id = null where id = $1", [EQ(1)]);
  await db.query("update warehouses set responsible_employee_id = $1 where id = $2", [e1.id, tempWh]);
  await db.query("update warehouses set active = true, closed_at = null where id = $1", [tempWh]);
  const d2 = await deactivate(e1.id);
  await su();
  await db.query("update warehouses set responsible_employee_id = $1 where id = $2", [EMP_LUCA, tempWh]);
  check("disattivazione rifiutata se responsabile di un mezzo o attrezzatura = EC_STATO", d1 === "EC_STATO", d1);
  check("disattivazione rifiutata se responsabile di un magazzino temporaneo attivo = EC_STATO", d2 === "EC_STATO", d2);

  // --- Account -----------------------------------------------------------------------------------
  const authNew = randomUUID();
  await su();
  await db.query("insert into auth.users (id, email) values ($1, 'Prova.Anagrafica@Esempio.TEST')", [authNew]);
  await as("admin");
  const noAcc = await err("link_account", { employee_id: e1.id, email: "nessuno@esempio.test", role: "operaio", operation_key: k() });
  check("collegamento: email senza account in Authentication = EC_DATI", noAcc === "EC_DATI", noAcc);
  check("collegamento: ruolo titolare senza conferma esplicita = EC_DATI",
    (await err("link_account", { employee_id: e1.id, email: "prova.anagrafica@esempio.test", role: "admin", operation_key: k() })) === "EC_DATI");
  const linkKey = k();
  const link = await call("link_account", { employee_id: e1.id, email: "  prova.ANAGRAFICA@esempio.test ", role: "operaio", operation_key: linkKey });
  await safe("collegamento: email senza distinzione di maiuscole, profilo operaio attivo creato", async () => {
    await su();
    const r = await one<{ u: string; role: string; active: boolean; email: string }>(
      "select user_id::text u, role, active, email from profiles where id = $1", [link.id]);
    return [r?.u === authNew && r.role === "operaio" && r.active && r.email === "prova.anagrafica@esempio.test", JSON.stringify(r)];
  });
  await as("admin");
  check("collegamento: reinvio con la stessa chiave = duplicato",
    (await call("link_account", { employee_id: e1.id, email: "  prova.ANAGRAFICA@esempio.test ", role: "operaio", operation_key: linkKey })).duplicate);
  await as("admin");
  const e2 = await call("create_employee", { ...person({ first_name: "Seconda" }), operation_key: k() });
  check("collegamento: account già collegato = EC_STATO",
    (await err("link_account", { employee_id: e2.id, email: "prova.anagrafica@esempio.test", role: "operaio", operation_key: k() })) === "EC_STATO");
  check("collegamento: persona che ha già un account = EC_STATO",
    (await err("link_account", { employee_id: e1.id, email: "altro@esempio.test", role: "operaio", operation_key: k() })) === "EC_STATO");
  const authDupA = randomUUID();
  const authDupB = randomUUID();
  await su();
  await db.query("insert into auth.users (id, email) values ($1, 'doppia@esempio.test'), ($2, 'DOPPIA@esempio.test')", [authDupA, authDupB]);
  const lucaEmail = (await one<{ e: string }>("select email e from profiles where id = $1", [USERS.luca.profile]))!.e;
  const authSameMail = randomUUID();
  await db.query("insert into auth.users (id, email) values ($1, upper($2))", [authSameMail, lucaEmail]);
  await as("admin");
  check("collegamento: email presente due volte in Authentication = EC_DATI",
    (await err("link_account", { employee_id: e2.id, email: "doppia@esempio.test", role: "operaio", operation_key: k() })) === "EC_DATI");
  check("collegamento: email già usata da un altro profilo = EC_DATI",
    lucaEmail !== "" && (await err("link_account", { employee_id: e2.id, email: lucaEmail, role: "operaio", operation_key: k() })) === "EC_DATI");

  // Bozza di rapportino dell'account collegato: la persona non si disattiva
  await su();
  await db.query(`insert into daily_reports (organization_id, number, site_id, date, author_id, weather, status)
                  values ($1, 'RAP-VER-0021', $2, current_date, $3, 'sereno', 'bozza')`, [ORG, SITE_CONDOMINIO, link.id]);
  const d3 = await deactivate(e1.id);
  check("disattivazione rifiutata con rapportini in bozza = EC_STATO", d3 === "EC_STATO", d3);
  await as("admin");
  const d4 = await deactivate(e2.id);
  await safe("disattivazione ammessa senza responsabilità; audit «dipendente.disattivato»", async () => {
    await su();
    const a = await one<{ n: number }>("select count(*)::int n from audit_logs where entity_id = $1 and action = 'dipendente.disattivato'", [e2.id]);
    return [d4 === "nessun errore" && a?.n === 1, `${d4} ${a?.n}`];
  });

  // Ruoli
  const authAdm = randomUUID();
  await su();
  await db.query("insert into auth.users (id, email) values ($1, 'secondo.titolare@esempio.test')", [authAdm]);
  await as("admin");
  const e3 = await call("create_employee", { ...person({ first_name: "Secondo", last_name: "Titolare" }), operation_key: k() });
  const adm = await call("link_account", { employee_id: e3.id, email: "secondo.titolare@esempio.test", role: "admin", confirm_admin: true, operation_key: k() });
  await safe("titolare concesso con conferma esplicita: audit dedicato", async () => {
    await su();
    const a = await one<{ n: number }>("select count(*)::int n from audit_logs where entity_id = $1 and action = 'account.titolare_concesso'", [adm.id]);
    return [a?.n === 1, String(a?.n)];
  });
  await as("admin");
  check("ruolo: non si cambia il proprio (EC_STATO)",
    (await err("set_profile_role", { profile_id: USERS.admin.profile, role: "operaio", operation_key: k() })) === "EC_STATO");
  check("account: non si disattiva il proprio (EC_STATO)",
    (await err("set_profile_active", { profile_id: USERS.admin.profile, active: false, operation_key: k() })) === "EC_STATO");
  check("ruolo: promozione a titolare senza conferma = EC_DATI",
    (await err("set_profile_role", { profile_id: link.id, role: "admin", operation_key: k() })) === "EC_DATI");
  check("ruolo: operaio → capocantiere", (await err("set_profile_role", { profile_id: link.id, role: "capocantiere", operation_key: k() })) === "nessun errore");
  check("account: disattiva e riattiva un altro account",
    (await err("set_profile_active", { profile_id: link.id, active: false, operation_key: k() })) === "nessun errore"
      && (await err("set_profile_active", { profile_id: link.id, active: true, operation_key: k() })) === "nessun errore");
  await safe("ultimo titolare: il secondo titolare toglie il primo, poi non può restare solo", async () => {
    // Il secondo titolare (appena collegato) declassa il primo: ammesso perché ne resta uno.
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [authAdm]);
    await db.exec("set role authenticated");
    const a = await err("set_profile_role", { profile_id: USERS.admin.profile, role: "capocantiere", operation_key: k() });
    // Il primo, ora capocantiere, non può più gestire account.
    await as("admin");
    const b = await err("set_profile_role", { profile_id: adm.id, role: "operaio", operation_key: k() });
    // Ripristino come superuser con la funzione interna di controllo (_anag_keep_admin) verificata a parte.
    await su();
    const c = code(await fails("select public._anag_keep_admin($1, $2)", [ORG, adm.id]));
    await db.exec("alter table profiles disable trigger profiles_00_guard_direct");
    await db.query("update profiles set role = 'admin' where id = $1", [USERS.admin.profile]);
    await db.exec("alter table profiles enable trigger profiles_00_guard_direct");
    return [a === "nessun errore" && b === "EC_PERMESSO" && c === "EC_STATO", `${a} ${b} ${c}`];
  });
  await as("admin");
  check("ruolo: declassare l'altro titolare è ammesso se ne resta uno",
    (await err("set_profile_role", { profile_id: adm.id, role: "operaio", operation_key: k() })) === "nessun errore");
  await safe("audit scritto per cantieri, persone e account", async () => {
    await su();
    const r = await one<{ a: string[] }>(
      "select array_agg(distinct action order by action) a from audit_logs where action in ('cantiere.creato','cantiere.modificato','cantiere.stato','dipendente.creato','dipendente.modificato','dipendente.assegnato','account.collegato','account.ruolo','account.disattivato','account.riattivato')");
    return [r?.a.length === 10, JSON.stringify(r?.a)];
  });
  check("nessun effetto su movimenti e giacenze (a parte l'affidamento di prova)", await (async () => {
    const after = JSON.parse(await ledger()) as { n: number };
    return after.n === (JSON.parse(ledger0) as { n: number }).n + 1;
  })());
  await su();
}

// -----------------------------------------------------------------------------
// 0023 — Ubicazioni a più livelli: eliminazione, spostamento, import a percorso
// -----------------------------------------------------------------------------
async function ubicazioniLivelliChecks({ db, one, as, fails }: Pick<Ctx, "db" | "one" | "as" | "fails">) {
  console.log("\nUbicazioni a più livelli, eliminazione e spostamento (0023)");
  const code = (msg: string | null) => (msg === null ? "nessun errore" : (/(EC_[A-Z]+)/.exec(msg)?.[1] ?? msg));
  const safe = async (name: string, fn: () => Promise<[boolean, string?]>) => {
    try {
      const [ok, detail] = await fn();
      check(name, ok, detail ?? "");
    } catch (e) {
      check(name, false, (e as Error).message);
    }
  };
  const su = async () => db.exec("reset role");
  const val = async <T,>(sql: string, params: unknown[] = []) => (await one<{ v: T }>(sql, params))!.v;
  const ledger = async () => { await su(); return JSON.stringify((await db.query("select count(*)::int n, md5(coalesce(string_agg(id::text || quantity::text, ',' order by id), '')) h from stock_movements")).rows[0]); };
  const loc = async (wh: string, parent: string | null, name: string) => { await as("admin"); return val<string>("select public.create_location($1, $2, $3) as v", [wh, parent, name]); };
  const del = (p: Record<string, unknown>) => fails("select public.delete_location($1::jsonb)", [JSON.stringify(p)]);
  const delOk = async (p: Record<string, unknown>) => val<Record<string, unknown>>("select public.delete_location($1::jsonb) as v", [JSON.stringify(p)]);
  /** Impatto mostrato nella finestra di conferma (0033): sotto-ubicazioni e articoli collegati attesi. */
  const impatto = (subs: number, arts: number) => ({ expected_sublocations: subs, expected_articles: arts });
  const move = (p: Record<string, unknown>) => fails("select public.move_location($1::jsonb)", [JSON.stringify(p)]);
  const pathOf = async (id: string) => { await su(); return val<string>("select public._location_path($1) as v", [id]); };
  const exists = async (id: string) => { await su(); return val<boolean>("select exists (select 1 from warehouse_locations where id = $1) as v", [id]); };
  const productId = async (sku: string) => { await su(); return val<string>("select id::text as v from products where organization_id = $1 and sku = $2", [ORG, sku]); };
  const ledger0 = await ledger();

  const FNS = ["create_location", "set_location_active", "location_delete_preview", "delete_location", "move_location", "import_initial_inventory_v2"];
  await safe("RPC 0023: SECURITY DEFINER, search_path=public, eseguibili da authenticated e non da anon", async () => {
    await su();
    const rows = (await db.query<{ proname: string; def: boolean; cfg: string; auth: boolean; anon: boolean }>(
      `select p.proname, p.prosecdef def, array_to_string(p.proconfig, ',') cfg,
              has_function_privilege('authenticated', p.oid, 'execute') auth, has_function_privilege('anon', p.oid, 'execute') anon
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any($1)`, [FNS])).rows;
    const bad = rows.filter((r) => !r.def || r.cfg !== "search_path=public" || !r.auth || r.anon);
    return [rows.length === FNS.length && bad.length === 0, JSON.stringify(bad)];
  });
  await safe("aiuti interni (_location_*) e location_requests non accessibili alle API", async () => {
    await su();
    const r = await one<{ a: boolean; b: boolean; c: boolean }>(
      `select has_function_privilege('authenticated', 'public._location_branch(uuid)', 'execute') a,
              has_function_privilege('authenticated', 'public._location_replay(uuid, text, text, text)', 'execute') b,
              has_table_privilege('authenticated', 'public.location_requests', 'select') c`);
    return [r!.a === false && r!.b === false && r!.c === false, JSON.stringify(r)];
  });

  // --- Dati di prova: Scaffale 1 › Piano 2 › Posizione C nel Centrale (CEM-001 ha giacenza lì) -----
  let s1 = "", p2 = "", pc = "", p4 = "", dest = "";
  try {
    s1 = await loc(WH_CENTRAL, null, "VER23 Scaffale 1");
    p2 = await loc(WH_CENTRAL, s1, "Piano 2");
    pc = await loc(WH_CENTRAL, p2, "Posizione C");
    p4 = await loc(WH_CENTRAL, pc, "Cassetto 4");
    dest = await loc(WH_CENTRAL, null, "VER23 Destinazione");
  } catch (e) {
    check("dati di prova a 4 livelli (Scaffale 1 › Piano 2 › Posizione C › Cassetto 4)", false, (e as Error).message);
    await su();
    return;
  }
  await safe("percorso a 4 livelli: «VER23 Scaffale 1 › Piano 2 › Posizione C › Cassetto 4»", async () =>
    [(await pathOf(p4)) === "VER23 Scaffale 1 › Piano 2 › Posizione C › Cassetto 4"]);

  // --- Permessi -------------------------------------------------------------------------------
  for (const who of ["luca", "andrea", "giuseppe"] as const) {
    await safe(`${who}: eliminazione, spostamento, anteprima e import v2 → EC_PERMESSO`, async () => {
      await as(who);
      const r = [
        await del({ operation_key: `ver23:perm:del:${who}`, location_id: p4 }),
        await move({ operation_key: `ver23:perm:mv:${who}`, location_id: p4, parent_id: dest }),
        await fails("select public.location_delete_preview($1)", [p4]),
        await fails("select public.import_initial_inventory_v2($1::jsonb)", [JSON.stringify({ warehouse_id: WH_CENTRAL, articles: [], lines: [] })]),
        await fails("select public.create_location($1, $2, 'Nuova')", [WH_CENTRAL, p4]),
      ];
      return [r.every((e) => code(e) === "EC_PERMESSO"), r.join(" | ")];
    });
  }
  await safe("nessuna scrittura diretta (insert/update/delete) su ubicazioni e articoli collegati", async () => {
    await as("admin");
    const r = [
      await fails("delete from warehouse_locations where id = $1", [p4]),
      await fails("update warehouse_locations set parent_id = null where id = $1", [p4]),
      await fails("insert into warehouse_locations (organization_id, warehouse_id, name) values ($1, $2, 'x')", [ORG, WH_CENTRAL]),
      await fails("delete from product_locations"),
    ];
    return [r.every((e) => e !== null && /permission denied|42501/i.test(e)), r.join(" | ")];
  });

  // --- Articoli collegati (12, CEM-001 con giacenza) --------------------------------------------
  await su();
  const skus = (await db.query<{ id: string; sku: string }>(
    "select id::text, sku from products where organization_id = $1 and active order by sku limit 12", [ORG])).rows;
  for (const [i, p] of skus.entries()) {
    const target = i % 2 === 0 ? pc : p4;
    await db.query(
      `insert into product_locations (organization_id, product_id, warehouse_id, location_id) values ($1, $2, $3, $4)
       on conflict (organization_id, product_id, warehouse_id) do update set location_id = excluded.location_id`, [ORG, p.id, WH_CENTRAL, target]);
  }
  const cem = await productId("CEM-001");
  await db.query(`insert into product_locations (organization_id, product_id, warehouse_id, location_id) values ($1, $2, $3, $4)
    on conflict (organization_id, product_id, warehouse_id) do update set location_id = excluded.location_id`, [ORG, cem, WH_CENTRAL, pc]);
  const linked = Number(await val<number>("select count(*)::int as v from product_locations where location_id in ($1, $2)", [pc, p4]));

  await safe("anteprima: ramo, sotto-ubicazioni, articoli collegati (primi 10) e quanti hanno giacenza", async () => {
    await as("admin");
    const pv = await val<{ locations: number; sublocations: number; articles: number; articles_with_stock: number; article_list: { sku: string; stock: number }[]; path: string }>(
      "select public.location_delete_preview($1) as v", [p2]);
    return [pv.locations === 3 && pv.sublocations === 2 && pv.articles === linked && pv.article_list.length === 10
      && pv.articles_with_stock >= 1 && pv.path === "VER23 Scaffale 1 › Piano 2", JSON.stringify({ ...pv, article_list: pv.article_list.length })];
  });
  await safe("ramo con sotto-ubicazioni senza conferma: rifiutato (EC_DATI), nulla eliminato", async () => {
    await as("admin");
    const e = await del({ operation_key: "ver23:ramo:senza-conferma", location_id: p2, articles: "unlink", ...impatto(2, linked) });
    return [code(e) === "EC_DATI" && /2 sotto-ubicazioni/.test(e ?? "") && (await exists(p2)) && (await exists(p4)), e ?? ""];
  });
  await safe("articoli collegati senza scelta: rifiutato con l'elenco (codice e nome, primi 10 e «e altri N»)", async () => {
    await as("admin");
    const e = await del({ operation_key: "ver23:articoli:senza-scelta", location_id: p2, confirm_branch: true, ...impatto(2, linked) });
    const first = skus[0];
    const others = linked - 10;
    return [code(e) === "EC_DATI" && e!.includes(`${linked} articoli collegati`) && e!.includes(first.sku) && e!.includes(`e altri ${others}`) && (await exists(p2)), e ?? ""];
  });
  await safe("destinazione non valida: nel ramo da eliminare o in un altro magazzino → EC_DATI", async () => {
    const other = await loc(WH_DEPOSITO, null, "VER23 Altrove");
    await as("admin");
    const inBranch = await del({ operation_key: "ver23:dest:ramo", location_id: p2, confirm_branch: true, articles: "move", target_location_id: pc, ...impatto(2, linked) });
    const otherWh = await del({ operation_key: "ver23:dest:altro", location_id: p2, confirm_branch: true, articles: "move", target_location_id: other, ...impatto(2, linked) });
    return [code(inBranch) === "EC_DATI" && code(otherWh) === "EC_DATI", `${inBranch} | ${otherWh}`];
  });

  // --- 0033: impatto aggiornato e tutto-o-niente ---------------------------------------------
  const snap = async () => {
    await su();
    return JSON.stringify((await db.query("select (select count(*) from warehouse_locations)::int l, (select md5(coalesce(string_agg(product_id::text || location_id::text, ',' order by product_id), '')) from product_locations) p")).rows[0]);
  };
  await safe("impatto mancante: EC_DATI; impatto cambiato (sotto-ubicazioni o articoli diversi): EC_STATO e nessuna modifica", async () => {
    await as("admin");
    const before = await snap();
    await as("admin");
    const base = { location_id: p2, confirm_branch: true, articles: "move", target_location_id: dest };
    const missing = await del({ operation_key: "ver30:manca", ...base });
    const subs = await del({ operation_key: "ver30:subs", ...base, ...impatto(1, linked) });
    const arts = await del({ operation_key: "ver30:arts", ...base, ...impatto(2, linked - 1) });
    const after = await snap();
    return [code(missing) === "EC_DATI" && code(subs) === "EC_STATO" && code(arts) === "EC_STATO" && before === after && (await exists(p2)),
      `${missing} | ${subs} | ${arts}`];
  });
  await safe("tutto o niente: destinazione disattivata → rifiutato, ubicazioni e articoli invariati", async () => {
    const off = await loc(WH_CENTRAL, null, "VER30 Spenta");
    await as("admin");
    await val<boolean>("select public.set_location_active($1, false) as v", [off]);
    const before = await snap();
    await as("admin");
    const e = await del({ operation_key: "ver30:destinazione-spenta", location_id: p2, confirm_branch: true, articles: "move", target_location_id: off, ...impatto(2, linked) });
    const after = await snap();
    return [code(e) === "EC_STATO" && before === after && (await exists(p2)) && (await exists(p4)), `${e}`];
  });

  // Eliminazione consentita anche con giacenza, dopo «Sposta in…»: storico e giacenza invariati.
  const stockBefore = await stockOf(db, WH_CENTRAL, "CEM-001");
  let res: Record<string, unknown> = {};
  await safe("con giacenza: eliminazione del ramo consentita dopo «Sposta in…»; articoli nella destinazione; registro invariato", async () => {
    await as("admin");
    res = await delOk({ operation_key: "ver23:elimina:ramo", location_id: p2, confirm_branch: true, articles: "move", target_location_id: dest, ...impatto(2, linked) });
    await su();
    const moved = Number(await val<number>("select count(*)::int as v from product_locations where location_id = $1", [dest]));
    const gone = !(await exists(p2)) && !(await exists(pc)) && !(await exists(p4));
    const stockAfter = await stockOf(db, WH_CENTRAL, "CEM-001");
    return [res.deleted === 3 && res.articles === linked && moved === linked && gone && stockAfter === stockBefore && (await ledger()) === ledger0,
      JSON.stringify({ res, moved, gone, stockBefore, stockAfter })];
  });
  await safe("audit: percorso completo, ramo e articoli collegati (con giacenza) conservati", async () => {
    await su();
    const a = await one<{ summary: string; details: { path: string; branch: string[]; articles: { sku: string; stock: string | number }[]; articles_action: string; target_path: string } }>(
      "select summary, details from audit_logs where action = 'ubicazione.eliminata' and entity_id = $1", [p2]);
    const d = a!.details;
    const cemRow = d.articles.find((x) => x.sku === "CEM-001");
    return [d.path === "VER23 Scaffale 1 › Piano 2" && d.branch.length === 3 && d.branch.includes("VER23 Scaffale 1 › Piano 2 › Posizione C › Cassetto 4")
      && d.articles.length === linked && Number(cemRow?.stock) > 0 && d.articles_action === "move" && d.target_path === "VER23 Destinazione",
      a!.summary];
  });
  await safe("idempotenza: stessa chiave e stesso contenuto = stesso risultato (duplicate), contenuto diverso = EC_CHIAVE", async () => {
    await as("admin");
    const again = await delOk({ operation_key: "ver23:elimina:ramo", location_id: p2, confirm_branch: true, articles: "move", target_location_id: dest, ...impatto(2, linked) });
    const other = await del({ operation_key: "ver23:elimina:ramo", location_id: p2, confirm_branch: true, articles: "unlink", ...impatto(2, linked) });
    await su();
    const n = Number(await val<number>("select count(*)::int as v from audit_logs where action = 'ubicazione.eliminata' and entity_id = $1", [p2]));
    return [again.duplicate === true && again.deleted === 3 && code(other) === "EC_CHIAVE" && n === 1, `${JSON.stringify(again)} | ${other} | audit ${n}`];
  });
  await safe("«Scollega gli articoli» e poi elimina (ubicazione singola con articolo in giacenza)", async () => {
    const single = await loc(WH_CENTRAL, null, "VER23 Singola");
    await su();
    await db.query("update product_locations set location_id = $1 where product_id = $2 and warehouse_id = $3", [single, cem, WH_CENTRAL]);
    await as("admin");
    const r = await delOk({ operation_key: "ver23:elimina:scollega", location_id: single, articles: "unlink", ...impatto(0, 1) });
    await su();
    const left = Number(await val<number>("select count(*)::int as v from product_locations where product_id = $1 and warehouse_id = $2", [cem, WH_CENTRAL]));
    return [r.deleted === 1 && r.articles === 1 && left === 0 && !(await exists(single)), JSON.stringify(r)];
  });
  await safe("ramo vuoto: eliminazione riuscita con conferma", async () => {
    const r1 = await loc(WH_CENTRAL, null, "VER23 Vuoto");
    const r2 = await loc(WH_CENTRAL, r1, "Vuoto 1");
    await loc(WH_CENTRAL, r2, "Vuoto 1.1");
    await as("admin");
    const r = await delOk({ operation_key: "ver23:elimina:vuoto", location_id: r1, confirm_branch: true, ...impatto(2, 0) });
    return [r.deleted === 3 && r.articles === 0 && !(await exists(r1)), JSON.stringify(r)];
  });
  await safe("chiave mancante o troppo corta: EC_CHIAVE", async () => {
    const x = await loc(WH_CENTRAL, null, "VER23 Chiave");
    await as("admin");
    const e1 = await del({ location_id: x });
    const e2 = await del({ operation_key: "abc", location_id: x });
    return [code(e1) === "EC_CHIAVE" && code(e2) === "EC_CHIAVE", `${e1} | ${e2}`];
  });

  // --- Spostamento --------------------------------------------------------------------------
  const m1 = await loc(WH_CENTRAL, null, "VER23 Muovi");
  const m2 = await loc(WH_CENTRAL, m1, "Ripiano");
  const m3 = await loc(WH_CENTRAL, m2, "Vano");
  const host = await loc(WH_CENTRAL, null, "VER23 Ospite");
  await safe("spostamento con ciclo (dentro se stesso o in una sua sotto-ubicazione): EC_DATI", async () => {
    await as("admin");
    const self = await move({ operation_key: "ver23:sposta:se-stesso", location_id: m1, parent_id: m1 });
    const child = await move({ operation_key: "ver23:sposta:ciclo", location_id: m1, parent_id: m3 });
    return [code(self) === "EC_DATI" && code(child) === "EC_DATI" && /se stessa/.test(child ?? ""), `${self} | ${child}`];
  });
  await safe("spostamento in un altro magazzino: EC_DATI", async () => {
    const other = await loc(WH_DEPOSITO, null, "VER23 Altro deposito");
    await as("admin");
    const e = await move({ operation_key: "ver23:sposta:altro-mag", location_id: m1, parent_id: other });
    return [code(e) === "EC_DATI", e ?? ""];
  });
  await safe("spostamento oltre 6 livelli: EC_DATI", async () => {
    let d = await loc(WH_CENTRAL, null, "VER23 Profondo");
    for (const n of ["L2", "L3", "L4", "L5"]) d = await loc(WH_CENTRAL, d, n);
    await as("admin");
    const e = await move({ operation_key: "ver23:sposta:profondo", location_id: m1, parent_id: d });
    return [code(e) === "EC_DATI" && /6 livelli/.test(e ?? ""), e ?? ""];
  });
  await safe("trigger: anche un aggiornamento diretto (superuser) con ciclo è rifiutato", async () => {
    await su();
    const e = await fails("update warehouse_locations set parent_id = $1 where id = $2", [m3, m1]);
    return [code(e) === "EC_DATI", e ?? ""];
  });
  await safe("«Sposta sotto…»: ramo intero sotto la nuova ubicazione, percorso aggiornato, audit vecchio/nuovo, ripetizione idempotente", async () => {
    await su();
    await db.query("insert into product_locations (organization_id, product_id, warehouse_id, location_id) values ($1, $2, $3, $4) on conflict (organization_id, product_id, warehouse_id) do update set location_id = excluded.location_id", [ORG, cem, WH_CENTRAL, m3]);
    await as("admin");
    const r = await val<{ changed: boolean; new_path: string }>("select public.move_location($1::jsonb) as v", [JSON.stringify({ operation_key: "ver23:sposta:ok", location_id: m1, parent_id: host })]);
    const again = await val<{ duplicate: boolean }>("select public.move_location($1::jsonb) as v", [JSON.stringify({ operation_key: "ver23:sposta:ok", location_id: m1, parent_id: host })]);
    const p = await pathOf(m3);
    await su();
    const a = await one<{ details: { old_path: string; new_path: string } }>("select details from audit_logs where action = 'ubicazione.spostata' and entity_id = $1", [m1]);
    const placed = await val<string>("select public._location_path(location_id) as v from product_locations where product_id = $1 and warehouse_id = $2", [cem, WH_CENTRAL]);
    return [r.changed && r.new_path === "VER23 Ospite › VER23 Muovi" && again.duplicate === true && p === "VER23 Ospite › VER23 Muovi › Ripiano › Vano"
      && a!.details.old_path === "VER23 Muovi" && placed === p, JSON.stringify({ r, p, a: a?.details, placed })];
  });
  await safe("spostamento in cima (parent null) e nome già presente nella destinazione: EC_DATI", async () => {
    await loc(WH_CENTRAL, null, "Ripiano");
    await as("admin");
    const e = await move({ operation_key: "ver23:sposta:omonimo", location_id: m2, parent_id: null });
    return [code(e) === "EC_DATI" && /esiste già/.test(e ?? ""), e ?? ""];
  });

  // --- Riattivazione del ramo ------------------------------------------------------------------
  await safe("riattivazione: solo le sotto-ubicazioni spente insieme; quelle spente prima restano spente", async () => {
    const r = await loc(WH_CENTRAL, null, "VER23 Riattiva");
    const a = await loc(WH_CENTRAL, r, "A");
    const a1 = await loc(WH_CENTRAL, a, "A1");
    const b = await loc(WH_CENTRAL, r, "B");
    await as("admin");
    await val("select public.set_location_active($1, false) as v", [b]);
    await val("select public.set_location_active($1, false) as v", [r]);
    await val("select public.set_location_active($1, true) as v", [r]);
    await su();
    const st = Object.fromEntries((await db.query<{ id: string; active: boolean }>("select id::text, active from warehouse_locations where id = any($1::uuid[])", [[r, a, a1, b]])).rows.map((x) => [x.id, x.active]));
    const det = await val<{ still_inactive: number }>("select details as v from audit_logs where action = 'ubicazione.riattivata' and entity_id = $1", [r]);
    return [st[r] && st[a] && st[a1] && !st[b] && det.still_inactive === 1, JSON.stringify({ st, det })];
  });

  // --- Import a più livelli ---------------------------------------------------------------------
  await su();
  const imp = (await one<{ id: string }>(
    `insert into warehouses (organization_id, name, code, address, is_main, kind) values ($1, 'Deposito import 23', 'DIMP23', '', false, 'deposito') returning id`, [ORG]))!.id;
  const payload = (articles: Record<string, unknown>[]) => JSON.stringify({
    warehouse_id: imp, operation_key: `import:inventario:${imp}`,
    articles: articles.map((a) => ({ name: "Articolo prova", unit: "pz", min_stock: 0, unit_cost: 0, supplier_id: null, category: "", subcategory: "", ...a })),
    lines: [],
  });
  await safe("import v2 a 3 e 4 livelli (percorso) e a 2 colonne (ubicazione/sotto-ubicazione): ubicazioni create e articoli collocati", async () => {
    await as("admin");
    await one("select public.import_initial_inventory_v2($1::jsonb)", [payload([
      { sku: "ZZ23-003", location_path: ["Scaffale 1", "Piano 2", "Posizione C"] },
      { sku: "ZZ23-004", location_path: ["Scaffale 1", "Piano 2", "Posizione C", "Cassetto 4"] },
      { sku: "ZZ23-002", location: "Scaffale 1", sublocation: "Piano 3" },
      { sku: "ZZ23-000" },
    ])]);
    await su();
    const rows = (await db.query<{ sku: string; p: string | null }>(
      `select p.sku, public._location_path(pl.location_id) p from products p
         left join product_locations pl on pl.product_id = p.id and pl.warehouse_id = $1 where p.sku like 'ZZ23-%' order by p.sku`, [imp])).rows;
    const nodes = Number(await val<number>("select count(*)::int as v from warehouse_locations where warehouse_id = $1", [imp]));
    const got = rows.map((r) => `${r.sku}=${r.p ?? "-"}`).join(", ");
    return [got === "ZZ23-000=-, ZZ23-002=Scaffale 1 › Piano 3, ZZ23-003=Scaffale 1 › Piano 2 › Posizione C, ZZ23-004=Scaffale 1 › Piano 2 › Posizione C › Cassetto 4"
      && nodes === 5, `${got} (${nodes} ubicazioni)`];
  });
  await safe("import v2: 7 livelli, livello vuoto o nome oltre 40 caratteri rifiutati; nulla scritto", async () => {
    await as("admin");
    const e1 = await fails("select public.import_initial_inventory_v2($1::jsonb)", [payload([{ sku: "ZZ23-101", location_path: ["1", "2", "3", "4", "5", "6", "7"] }])]);
    const e2 = await fails("select public.import_initial_inventory_v2($1::jsonb)", [payload([{ sku: "ZZ23-102", location_path: ["Scaffale 1", "", "C"] }])]);
    const e3 = await fails("select public.import_initial_inventory_v2($1::jsonb)", [payload([{ sku: "ZZ23-103", location_path: ["x".repeat(41)] }])]);
    await su();
    const n = Number(await val<number>("select count(*)::int as v from products where sku in ('ZZ23-101','ZZ23-102','ZZ23-103')"));
    return [code(e1) === "EC_DATI" && code(e2) === "EC_DATI" && code(e3) === "EC_DATI" && n === 0, `${e1} | ${e2} | ${e3} | ${n}`];
  });

  await safe("registro dei movimenti invariato da tutta la sezione", async () => [(await ledger()) === ledger0]);
  await su();
}

// -----------------------------------------------------------------------------
// 0024 — Anagrafiche su database (parte B): fornitori, mezzi e attrezzature
// -----------------------------------------------------------------------------
async function anagraficheBChecks({ db, one, as, fails }: Pick<Ctx, "db" | "one" | "as" | "fails">) {
  console.log("\nAnagrafiche su database: fornitori, mezzi e attrezzature (0024)");
  const code = (msg: string | null) => (msg === null ? "nessun errore" : (/(EC_[A-Z]+)/.exec(msg)?.[1] ?? msg));
  const safe = async (name: string, fn: () => Promise<[boolean, string?]>) => {
    try {
      const [ok, detail] = await fn();
      check(name, ok, detail ?? "");
    } catch (e) {
      check(name, false, (e as Error).message);
    }
  };
  const su = async () => { await db.exec("reset role"); await db.query("select set_config('request.jwt.claim.sub', '', false)"); };
  type Res = { id: string; duplicate: boolean };
  const call = async (fn: string, p: Record<string, unknown>) =>
    (await one<{ r: Res }>(`select public.${fn}($1::jsonb) as r`, [JSON.stringify(p)]))!.r;
  const err = async (fn: string, p: Record<string, unknown>) => code(await fails(`select public.${fn}($1::jsonb)`, [JSON.stringify(p)]));
  const k = () => randomUUID();
  const count = async (sql: string, params: unknown[] = []) => { await su(); return Number((await one<{ n: number }>(sql, params))!.n); };
  const ledger = async () => {
    await su();
    return JSON.stringify((await db.query(`select count(*)::int n, md5(coalesce(string_agg(id::text || quantity::text || coalesce(from_warehouse_id::text, '-')
      || coalesce(to_warehouse_id::text, '-'), ',' order by id), '')) h from stock_movements`)).rows[0]);
  };
  const ledger0 = await ledger();
  const SUP1 = "de000000-0006-4000-8000-000000000001";
  // Dati inventati: partite IVA con cifra di controllo corretta ma fittizie; IBAN d'esempio della documentazione bancaria.
  const VAT_A = "12345678903";
  const IBAN = "IT60X0542811101000000123456";
  const sup = (extra: Record<string, unknown> = {}) => ({ name: "Fornitore prova 0024", contact_name: "Referente prova", phone: "000 000",
    email: "Ordini@Fornitore-Prova.example", address: "Via Prova 24", city: "Torino", vat_number: VAT_A, categories: ["laterizi"],
    payment_terms: "Bonifico 60 gg DFFM", iban: IBAN, notes: "", ...extra });
  const eq = (extra: Record<string, unknown> = {}) => ({ code: "ver24-01", name: "Attrezzatura prova 0024", category: "utensili",
    status: "in_uso", purchase_date: "2026-01-10", next_maintenance: null, daily_cost: 12.5, notes: "", ...extra });

  // --- Catalogo e solo titolare ------------------------------------------------------------------
  const FNS = ["supplier_private", "create_supplier", "update_supplier", "set_supplier_active", "create_equipment", "update_equipment", "set_equipment_active"];
  await safe("RPC 0024: SECURITY DEFINER, search_path=public, eseguibili da authenticated e non da anon", async () => {
    await su();
    const rows = (await db.query<{ proname: string; def: boolean; cfg: string; auth: boolean; anon: boolean }>(
      `select p.proname, p.prosecdef def, array_to_string(p.proconfig, ',') cfg,
              has_function_privilege('authenticated', p.oid, 'execute') auth, has_function_privilege('anon', p.oid, 'execute') anon
         from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any($1)`, [FNS])).rows;
    return [rows.length === FNS.length && rows.every((r) => r.def && r.cfg === "search_path=public" && r.auth && !r.anon), JSON.stringify(rows)];
  });
  await safe("funzioni interne 0024 non eseguibili da authenticated; guardia diretta SECURITY INVOKER", async () => {
    await su();
    const r = await one<{ n: number; inv: boolean }>(
      `select count(*) filter (where has_function_privilege('authenticated', p.oid, 'execute'))::int n,
              (select not prosecdef from pg_proc where oid = 'public.guard_fleet_direct_write()'::regprocedure) inv
         from pg_proc p where p.pronamespace = 'public'::regnamespace
          and p.proname in ('_fleet_require_admin', '_vat_key', '_vat_check', '_iban_check', '_iban_mask', '_sup_fields', '_eq_fields',
                            'guard_fleet_direct_write', 'guard_equipment_inactive', 'guard_warehouse_inactive_equipment')`);
    return [r!.n === 0 && r!.inv, JSON.stringify(r)];
  });
  await safe("_fleet_require_admin: passa solo il titolare", async () => {
    const res: string[] = [];
    for (const who of ["admin", "luca", "andrea", "giuseppe"] as const) {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [USERS[who].auth]);
      res.push(code(await fails("select public._fleet_require_admin()")));
    }
    await su();
    return [res.join(",") === "nessun errore,EC_PERMESSO,EC_PERMESSO,EC_PERMESSO", res.join(",")];
  });

  // --- Permessi per ruolo ------------------------------------------------------------------------
  for (const who of ["luca", "andrea", "giuseppe"] as const) {
    await as(who);
    const res = [
      await err("create_supplier", { ...sup({ name: "Ruolo", vat_number: "", iban: "" }), operation_key: k() }),
      await err("update_supplier", { id: SUP1, notes: "x", operation_key: k() }),
      await err("set_supplier_active", { id: SUP1, active: false, operation_key: k() }),
      await err("create_equipment", { ...eq({ code: "VER24-RUOLO" }), operation_key: k() }),
      await err("update_equipment", { id: EQ_BET, notes: "x", operation_key: k() }),
      await err("set_equipment_active", { id: EQ_GRU, active: false, operation_key: k() }),
      code(await fails("select * from public.supplier_private()")),
    ];
    check(`${who}: fornitori, mezzi e dati riservati rifiutati (EC_PERMESSO)`, res.every((r) => r === "EC_PERMESSO"), res.join(","));
  }

  // --- Scrittura diretta rifiutata anche al titolare -------------------------------------------
  await as("admin");
  const direct = [
    await fails("insert into suppliers (organization_id, name) values ($1, 'Diretto')", [ORG]),
    await fails("update suppliers set notes = notes where id = $1", [SUP1]),
    await fails("delete from suppliers where id = $1", [SUP1]),
    await fails("insert into equipment (organization_id, code, name, category) values ($1, 'VER24-DIR', 'x', 'utensili')", [ORG]),
    await fails("update equipment set active = false where id = $1", [EQ_GRU]),
    await fails("update equipment set notes = notes where id = $1", [EQ_GRU]),
    await fails("delete from equipment where id = $1", [EQ_GRU]),
  ];
  check("titolare: INSERT/UPDATE/DELETE diretti su fornitori e mezzi rifiutati", direct.every((e) => e !== null),
    direct.map((e) => (e === null ? "ok" : "rifiutato")).join(","));
  await safe("guardia: anche con GRANT e policy ripristinati per errore, authenticated non scrive fornitori e mezzi (EC_PERMESSO)", async () => {
    await su();
    await db.exec("grant insert, update on public.suppliers, public.equipment to authenticated");
    await db.exec("create policy verifica_0024_tmp_s on public.suppliers for all to authenticated using (true) with check (true)");
    await db.exec("create policy verifica_0024_tmp_e on public.equipment for all to authenticated using (true) with check (true)");
    await as("admin");
    const e = [
      await fails("update suppliers set notes = 'x' where id = $1", [SUP1]),
      await fails("insert into suppliers (organization_id, name) values ($1, 'Diretto')", [ORG]),
      await fails("update equipment set notes = 'x' where id = $1", [EQ_GRU]),
    ];
    await su();
    await db.exec("drop policy verifica_0024_tmp_s on public.suppliers");
    await db.exec("drop policy verifica_0024_tmp_e on public.equipment");
    await db.exec("revoke insert, update on public.suppliers, public.equipment from authenticated");
    return [e.every((x) => code(x) === "EC_PERMESSO"), e.join(" | ")];
  });

  // --- Fornitori ---------------------------------------------------------------------------------
  await as("admin");
  const supKey = k();
  const supP = { ...sup({ code: "for-001" }), operation_key: supKey };
  const s1 = await call("create_supplier", supP);
  await safe("titolare: crea il fornitore (codice maiuscolo, email minuscola, P.IVA e IBAN normalizzati)", async () => {
    await su();
    const r = await one<{ code: string; email: string; vat: string; iban: string; terms: string }>(
      "select code, email, vat_number vat, iban, payment_terms terms from suppliers where id = $1", [s1.id]);
    return [r?.code === "FOR-001" && r.email === "ordini@fornitore-prova.example" && r.vat === VAT_A && r.iban === IBAN
      && r.terms === "Bonifico 60 gg DFFM" && !s1.duplicate, JSON.stringify(r)];
  });
  const nSup = await count("select count(*)::int n from suppliers");
  const ops0 = await count("select count(*)::int n from registry_operations");
  const audit0 = await count("select count(*)::int n from audit_logs");
  await as("admin");
  const dup = await call("create_supplier", supP);
  check("idempotenza: stessa chiave e stessi dati = duplicato, nessuna seconda scrittura né audit",
    dup.duplicate && dup.id === s1.id && (await count("select count(*)::int n from suppliers")) === nSup
      && (await count("select count(*)::int n from registry_operations")) === ops0 && (await count("select count(*)::int n from audit_logs")) === audit0);
  await as("admin");
  check("idempotenza: stessa chiave con dati diversi = EC_CHIAVE; chiave non valida = EC_CHIAVE",
    (await err("create_supplier", { ...supP, name: "Altro nome" })) === "EC_CHIAVE"
      && (await err("create_supplier", { ...supP, operation_key: "abc" })) === "EC_CHIAVE");
  const dupErrs = {
    vat: await err("create_supplier", { ...sup({ name: "Altro 1", vat_number: `IT ${VAT_A.slice(0, 5)} ${VAT_A.slice(5)}`, iban: "" }), operation_key: k() }),
    code: await err("create_supplier", { ...sup({ name: "Altro 2", code: "For-001", vat_number: "", iban: "" }), operation_key: k() }),
    name: await err("create_supplier", { ...sup({ name: " fornitore PROVA 0024 ", vat_number: "", iban: "" }), operation_key: k() }),
    badVat: await err("create_supplier", { ...sup({ name: "Altro 3", vat_number: "12345678901", iban: "" }), operation_key: k() }),
    badForeign: await err("create_supplier", { ...sup({ name: "Altro 4", vat_number: "US123456789", iban: "" }), operation_key: k() }),
    badIban: await err("create_supplier", { ...sup({ name: "Altro 5", vat_number: "", iban: "IT60X0542811101000000123457" }), operation_key: k() }),
    badCat: await err("create_supplier", { ...sup({ name: "Altro 6", vat_number: "", iban: "", categories: ["nessuna"] }), operation_key: k() }),
    longTerms: await err("create_supplier", { ...sup({ name: "Altro 7", vat_number: "", iban: "", payment_terms: "x".repeat(201) }), operation_key: k() }),
  };
  check("duplicati e dati non validi = EC_DATI (P.IVA scritta diversa, codice con maiuscole diverse, ragione sociale, P.IVA/IBAN errati, categoria, pagamento oltre 200)",
    Object.values(dupErrs).every((e) => e === "EC_DATI"), JSON.stringify(dupErrs));
  await as("admin");
  const foreign = await call("create_supplier", { ...sup({ name: "Fornitore estero prova", vat_number: "de 123456789", iban: "" }), operation_key: k() });
  await safe("P.IVA estera UE con prefisso ammessa (normalizzata)", async () => {
    await su();
    return [(await one<{ v: string }>("select vat_number v from suppliers where id = $1", [foreign.id]))?.v === "DE123456789"];
  });
  await safe("altra impresa: stessa partita IVA e stesso codice ammessi (univoci per organizzazione)", async () => {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [ORG_B_ADMIN]);
    await db.exec("set role authenticated");
    const e = await err("create_supplier", { ...sup({ code: "FOR-001" }), operation_key: k() });
    return [e === "nessun errore", e];
  });

  // Dati riservati: lettura per colonna
  for (const who of ["luca", "giuseppe"] as const) {
    await as(who);
    const r = {
      terms: await fails("select payment_terms from suppliers"),
      iban: await fails("select iban from suppliers"),
      star: await fails("select * from suppliers"),
      where: await fails("select id from suppliers where iban <> ''"),
      rows: await one<{ n: number }>("select count(*)::int n from (select id, name from suppliers) x").then((x) => x?.n).catch(() => -1),
      fn: code(await fails("select * from public.supplier_private()")),
    };
    check(`${who}: condizioni di pagamento e IBAN non leggibili (colonne, *, filtri rifiutati; nessuna riga; supplier_private EC_PERMESSO)`,
      r.terms !== null && r.iban !== null && r.star !== null && r.where !== null && r.rows === 0 && r.fn === "EC_PERMESSO", JSON.stringify(r));
  }
  await as(null);
  await db.exec("set role anon");
  check("anon: nessun accesso ai fornitori né a supplier_private",
    (await fails("select name from suppliers")) !== null && (await fails("select * from public.supplier_private()")) !== null);
  await as("admin");
  await safe("titolare: nemmeno lui legge IBAN e pagamento dalla tabella; li legge con supplier_private()", async () => {
    const direct = [await fails("select iban from suppliers"), await fails("select payment_terms from suppliers where id = $1", [s1.id])];
    const p = await one<{ payment_terms: string; iban: string }>("select payment_terms, iban from public.supplier_private() where supplier_id = $1", [s1.id]);
    const names = await one<{ n: number }>("select count(*)::int n from suppliers where id = $1", [s1.id]);
    return [direct.every((e) => e !== null && /permission denied/.test(e)) && p?.iban === IBAN && p.payment_terms === "Bonifico 60 gg DFFM" && names?.n === 1,
      `${direct.join(" | ")} ${JSON.stringify(p)}`];
  });

  // Modifica e audit senza dati riservati in chiaro
  await as("admin");
  const IBAN2 = "IT60X0542811101000000123456".replace("IT60X", "IT60X");
  await call("update_supplier", { id: s1.id, payment_terms: "RiBa 90 gg", iban: "", operation_key: k() });
  await as("admin");
  await call("update_supplier", { id: s1.id, iban: IBAN2, operation_key: k() });
  await safe("update_supplier: campi non inviati invariati; audit senza IBAN né condizioni in chiaro (IBAN mascherato)", async () => {
    await su();
    const r = await one<{ code: string; vat: string; city: string; iban: string; terms: string }>(
      "select code, vat_number vat, city, iban, payment_terms terms from suppliers where id = $1", [s1.id]);
    const leaks = await one<{ n: number }>(
      `select count(*)::int n from audit_logs where coalesce(summary, '') || coalesce(details::text, '') ~* any($1)`,
      [[IBAN, "0542811101", "Bonifico 60", "RiBa 90"]]);
    const masked = await one<{ n: number }>("select count(*)::int n from audit_logs where entity_id = $1 and summary like '%IBAN modificato (…3456)%'", [s1.id]);
    const terms = await one<{ n: number }>("select count(*)::int n from audit_logs where entity_id = $1 and summary like '%condizioni di pagamento modificate%'", [s1.id]);
    return [r?.code === "FOR-001" && r.vat === VAT_A && r.city === "Torino" && r.iban === IBAN2 && r.terms === "RiBa 90 gg"
      && leaks?.n === 0 && masked?.n === 1 && terms?.n === 1, `${JSON.stringify(r)} fughe=${leaks?.n} mascherato=${masked?.n} pagamento=${terms?.n}`];
  });
  await as("admin");
  await safe("fornitore del seed con P.IVA dimostrativa non conforme: si modifica senza toccarla; cambiarla con una non valida = EC_DATI", async () => {
    const ok = await err("update_supplier", { id: SUP1, notes: "nota 0024", operation_key: k() });
    const ko = await err("update_supplier", { id: SUP1, vat_number: "IT00000000102", operation_key: k() });
    await su();
    const v = await one<{ v: string }>("select vat_number v from suppliers where id = $1", [SUP1]);
    return [ok === "nessun errore" && ko === "EC_DATI" && /fittizia/.test(v?.v ?? ""), `${ok} ${ko} ${v?.v}`];
  });
  await as("admin");
  check("modifica con P.IVA già usata da un altro fornitore = EC_DATI",
    (await err("update_supplier", { id: foreign.id, vat_number: VAT_A, operation_key: k() })) === "EC_DATI");

  // Disattivazione
  await as("admin");
  const offOpen = await err("set_supplier_active", { id: SUP1, active: false, operation_key: k() });
  const offNew = await err("set_supplier_active", { id: s1.id, active: false, operation_key: k() });
  const offAgain = await err("set_supplier_active", { id: s1.id, active: false, operation_key: k() });
  const on = await err("set_supplier_active", { id: s1.id, active: true, operation_key: k() });
  check("disattivazione: con ordini aperti EC_STATO; senza ordini ok; ripetuta EC_DATI; riattivazione ok",
    offOpen === "EC_STATO" && offNew === "nessun errore" && offAgain === "EC_DATI" && on === "nessun errore", `${offOpen} ${offNew} ${offAgain} ${on}`);

  // --- Mezzi e attrezzature ----------------------------------------------------------------------
  await as("admin");
  check("creazione con responsabile, commessa o mezzo = EC_DATI (si assegnano con il registro ASS)",
    (await err("create_equipment", { ...eq({ responsible_id: EMP_PAOLO }), operation_key: k() })) === "EC_DATI"
      && (await err("create_equipment", { ...eq({ site_id: SITE_VILLA }), operation_key: k() })) === "EC_DATI");
  await as("admin");
  const eqKey = k();
  const e1 = await call("create_equipment", { ...eq(), operation_key: eqKey });
  await safe("titolare: crea l'attrezzatura (codice maiuscolo, «in uso» → disponibile, attiva, senza assegnazioni); costo con equipment_costs", async () => {
    const c = await one<{ d: string }>("select daily_cost::text d from public.equipment_costs() where equipment_id = $1", [e1.id]);
    await su();
    const r = await one<{ code: string; status: string; active: boolean; r: string | null; s: string | null }>(
      "select code, status, active, responsible_id::text r, site_id::text s from equipment where id = $1", [e1.id]);
    return [r?.code === "VER24-01" && r.status === "disponibile" && r.active && r.r === null && r.s === null && Number(c?.d) === 12.5,
      `${JSON.stringify(r)} ${c?.d}`];
  });
  await as("admin");
  const eqDup = await call("create_equipment", { ...eq(), operation_key: eqKey });
  check("mezzi: stessa chiave = duplicato; codice già usato (maiuscole diverse) = EC_DATI",
    eqDup.duplicate && eqDup.id === e1.id && (await err("create_equipment", { ...eq({ code: "Ver24-01" }), operation_key: k() })) === "EC_DATI");
  await as("admin");
  check("update_equipment: responsabile o commessa diversi = EC_DATI",
    (await err("update_equipment", { id: e1.id, responsible_id: EMP_PAOLO, operation_key: k() })) === "EC_DATI"
      && (await err("update_equipment", { id: EMP_PAOLO, notes: "x", operation_key: k() })) === "EC_DATI");
  await as("luca");
  check("capocantiere: legge la colonna active ma non il costo giornaliero",
    (await fails("select id, active from equipment")) === null && (await fails("select daily_cost from equipment")) !== null);

  // Disattivazione bloccata
  await as("admin");
  const assigned = await su().then(() => one<{ id: string }>("select id from equipment where responsible_id is not null or site_id is not null order by code limit 1"));
  await as("admin");
  const blocked = {
    assegnato: await err("set_equipment_active", { id: assigned!.id, active: false, operation_key: k() }),
    furgone: await err("set_equipment_active", { id: (await su().then(() => one<{ id: string }>(
      "select equipment_id id from warehouses where active and equipment_id is not null limit 1")).then(async (r) => { await as("admin"); return r; }))?.id ?? EQ_FUR,
      active: false, operation_key: k() }),
  };
  check("disattivazione bloccata se assegnato o con magazzino-furgone aperto (EC_STATO «prima riassegna o restituisci»)",
    blocked.assegnato === "EC_STATO" && blocked.furgone === "EC_STATO", JSON.stringify(blocked));

  // Flusso furgone: creazione, chiusura, disattivazione, nuovo furgone rifiutato, riattivazione
  await as("admin");
  const van = await call("create_equipment", { ...eq({ code: "VER24-VAN", name: "Furgone prova 0024", category: "veicoli", status: "disponibile" }), operation_key: k() });
  await as("admin");
  const vanWh = (await one<{ id: string }>("select public.create_warehouse($1::jsonb) as id", [JSON.stringify({
    name: "Furgone prova 0024", code: "FUR-V24", address: "", kind: "furgone", responsible_employee_id: EMP_PAOLO, plate: "AB024CD", equipment_id: van.id })]))!.id;
  const vanOff1 = await err("set_equipment_active", { id: van.id, active: false, operation_key: k() });
  const closeErr = await fails("select public.close_warehouse($1)", [vanWh]);
  const vanOff2 = await err("set_equipment_active", { id: van.id, active: false, operation_key: k() });
  check("furgone: si crea su mezzo attivo; mezzo non disattivabile col furgone aperto; Chiudi magazzino ok; poi si disattiva",
    vanOff1 === "EC_STATO" && closeErr === null && vanOff2 === "nessun errore", `${vanOff1} ${closeErr} ${vanOff2}`);
  await as("admin");
  const vanWh2 = code(await fails("select public.create_warehouse($1::jsonb)", [JSON.stringify({
    name: "Furgone prova 0024 bis", code: "FUR-V24B", address: "", kind: "furgone", responsible_employee_id: EMP_PAOLO, plate: "AB025CD", equipment_id: van.id })]));
  const upd = await err("update_equipment", { id: van.id, notes: "x", operation_key: k() });
  const asg = await err("register_assignment", { equipment_id: van.id, responsible_id: EMP_PAOLO, vehicle_id: null, site_id: null, note: "", operation_key: k() });
  const onBoard = await err("register_assignment", { equipment_id: e1.id, responsible_id: EMP_PAOLO, vehicle_id: van.id, site_id: null, note: "", operation_key: k() });
  check("mezzo disattivato: nuovo furgone, modifica, assegnazione e attrezzatura a bordo rifiutati (EC_STATO)",
    vanWh2 === "EC_STATO" && upd === "EC_STATO" && asg === "EC_STATO" && onBoard === "EC_STATO", `${vanWh2} ${upd} ${asg} ${onBoard}`);
  await as("admin");
  const vanOn = await err("set_equipment_active", { id: van.id, active: true, operation_key: k() });
  const vanWh3 = await fails("select public.create_warehouse($1::jsonb)", [JSON.stringify({
    name: "Furgone prova 0024 ter", code: "FUR-V24C", address: "", kind: "furgone", responsible_employee_id: EMP_PAOLO, plate: "AB026CD", equipment_id: van.id })]);
  check("riattivato: il mezzo riceve di nuovo un furgone", vanOn === "nessun errore" && vanWh3 === null, `${vanOn} ${vanWh3}`);
  await as("admin");
  const catChange = await err("update_equipment", { id: van.id, category: "macchinari", operation_key: k() });
  check("categoria veicolo → attrezzatura con furgone aperto = EC_STATO", catChange === "EC_STATO", catChange);

  // Attrezzatura assegnata e disattivata in sequenza
  await as("admin");
  const e2 = await call("create_equipment", { ...eq({ code: "VER24-02" }), operation_key: k() });
  await as("admin");
  await err("register_assignment", { equipment_id: e2.id, responsible_id: EMP_PAOLO, vehicle_id: null, site_id: null, note: "", operation_key: k() });
  const e2Off = await err("set_equipment_active", { id: e2.id, active: false, operation_key: k() });
  check("attrezzatura assegnata a una persona: disattivazione EC_STATO", e2Off === "EC_STATO", e2Off);
  await safe("guardia di stato: nemmeno il proprietario disattiva un mezzo assegnato", async () => {
    await su();
    const e = await fails("update equipment set active = false where id = $1", [e2.id]);
    return [code(e) === "EC_STATO", e ?? ""];
  });

  // --- Movimenti e giacenze invariati --------------------------------------------------------------
  check("registro dei movimenti e giacenze invariati da tutta la sezione 0024", (await ledger()) === ledger0);
}
