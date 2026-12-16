/**
 * Verifica dell'AVVIO PULITO (pacchetto «Partenza»), senza un progetto Supabase: applica TUTTE le migrazioni in ordine
 * su un database vuoto (PGlite), senza seed, e controlla che non resti nessun dato di prova. Poi esegue i file di
 * `supabase/avvio/` con dati finti e prova l'import dell'inventario iniziale (`import_initial_inventory_v2`, come l'app dalla 0023) sui file CSV
 * finti di `tests/fixtures/`.
 *
 * Uso:  npm run db:verify:clean
 * Controprova: EDIL_SKIP_MIGRATIONS=<migrazione> npm run db:verify:clean  (deve fallire; provato con 0020, 0021, 0022, 0024).
 *
 * Limiti: PGlite non è Supabase (niente Auth, PostgREST, Storage reali). Dati: solo finti.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SUPABASE_DEFAULT_GRANTS, createSupabaseLikeDb, migrationFiles, readMigration } from "./lib/pglite-supabase";
import {
  buildImportInput, decodeCsvBytes, importPayload, parseCsv, validateArticles, validateInventory,
} from "../src/features/inventory/import-csv";
import type { Warehouse } from "../src/types/domain";

const root = process.cwd();
const AVVIO = join(root, "supabase", "avvio");
const FIX = join(root, "tests", "fixtures");
let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
}

const AUTH = { titolare: "b0000000-0000-4000-8000-000000000001", capo: "b0000000-0000-4000-8000-000000000002", operaio: "b0000000-0000-4000-8000-000000000003" };
const fix = (n: string) => parseCsv(decodeCsvBytes(readFileSync(join(FIX, n))).text, ";");

/** Funzioni che DEVONO esistere se tutte le migrazioni sono state applicate (la controprova ne salta una). */
const EXPECTED_FUNCTIONS = ["import_initial_inventory", "import_initial_inventory_v2", "register_stock_operation", "save_daily_report_with_work", "register_work_entry", "rename_warehouse", "close_warehouse", "set_product_category_active", "register_assignment", "cancel_assignment", "my_equipment", "create_site", "update_site", "set_site_status", "create_employee", "update_employee", "assign_employee_site", "link_account", "set_profile_role", "set_profile_active", "guard_work_entry_stock", "guard_report_material_stock"];
const DEMO_MARKERS = [/de000000-/i, /\bdemo\b/i, /@[a-z0-9.-]*\.example/i, /fittizi/i];

async function main() {
  const db = await createSupabaseLikeDb();
  await db.exec(SUPABASE_DEFAULT_GRANTS);
  const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
  const all = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
  const fails = async (sql: string, params: unknown[] = []) => {
    try { await db.query(sql, params); return null; } catch (e) { return (e as Error).message; }
  };
  /** Esegue uno script con più istruzioni; se fallisce annulla la transazione rimasta aperta e restituisce il messaggio. */
  const execFails = async (sql: string) => {
    try { await db.exec(sql); return null; } catch (e) { await db.exec("rollback").catch(() => undefined); return (e as Error).message; }
  };
  /** Istruzioni di un file SQL, senza commenti. */
  const statements = (sql: string) => sql.replace(/--.*$/gm, "").split(";").map((x) => x.trim()).filter(Boolean);
  const as = async (who: keyof typeof AUTH | null) => {
    await db.exec("reset role");
    if (who) {
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [AUTH[who]]);
      await db.exec("set role authenticated");
    } else await db.query("select set_config('request.jwt.claim.sub', '', false)");
  };

  console.log("\n1. Migrazioni su database vuoto, in ordine (da incollare nel SQL Editor)");
  const skip = (process.env.EDIL_SKIP_MIGRATIONS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const files = migrationFiles();
  check("l'ordine dei file è quello alfabetico (data e numero)", JSON.stringify(files) === JSON.stringify([...files].sort()));
  check("nessun numero di migrazione ripetuto", new Set(files.map((f) => f.slice(0, 14))).size === files.length);
  let n = 0;
  for (const f of files) {
    n++;
    if (skip.some((x) => f.startsWith(x))) {
      console.log(`  · ${String(n).padStart(2, "0")}. ${f} SALTATA (EDIL_SKIP_MIGRATIONS, controprova)`);
      continue;
    }
    try {
      await db.exec(readMigration(f));
      console.log(`  ✓ ${String(n).padStart(2, "0")}. ${f}`);
      passed++;
    } catch (e) {
      check(`migrazione ${f}`, false, (e as Error).message);
      throw e;
    }
  }
  const have = new Set((await all<{ proname: string }>("select proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public'")).map((r) => r.proname));
  for (const fn of EXPECTED_FUNCTIONS) check(`funzione ${fn} presente`, have.has(fn));

  console.log("\n2. Nessun dato di prova dopo le sole migrazioni");
  const tables = (await all<{ table_name: string }>("select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1")).map((r) => r.table_name);
  const nonEmpty: string[] = [];
  for (const t of tables) {
    const c = Number((await one<{ c: string }>(`select count(*)::text as c from public."${t}"`))!.c);
    if (c > 0) nonEmpty.push(`${t}=${c}`);
  }
  check(`tutte le ${tables.length} tabelle di public sono vuote`, nonEmpty.length === 0, nonEmpty.join(", "));
  check("auth.users è vuota", Number((await one<{ c: string }>("select count(*)::text as c from auth.users"))!.c) === 0);
  const buckets = (await all<{ id: string }>("select id from storage.buckets order by id")).map((r) => r.id);
  check("storage: solo i due bucket privati previsti, vuoti", JSON.stringify(buckets) === JSON.stringify(["documents", "site-photos"]) && Number((await one<{ c: string }>("select count(*)::text as c from storage.objects"))!.c) === 0, buckets.join(","));
  const polluted = files.filter((f) => DEMO_MARKERS.some((re) => re.test(readMigration(f))));
  check("nessuna migrazione contiene marcatori di dati di prova (de000000-, demo, .example, fittizi)", polluted.length === 0, polluted.join(", "));
  const cfg = readFileSync(join(root, "supabase", "config.jsonc"), "utf8");
  console.log(`  · config.jsonc: seed ${/"enabled":\s*true/.test(cfg.slice(cfg.indexOf('"seed"'))) ? "ATTIVO (db reset caricherebbe supabase/seed.sql: in produzione non usare db reset)" : "disattivo"}`);

  console.log("\n3. File di avvio (dati finti)");
  const f00 = readFileSync(join(AVVIO, "00-controllo-progetto-pulito.sql"), "utf8");
  const f01 = readFileSync(join(AVVIO, "01-azienda-e-titolare.sql"), "utf8");
  const f02 = readFileSync(join(AVVIO, "02-utenti.sql"), "utf8");
  const placeholders = (s: string) => (s.match(/<<[^>]+>>/g) ?? []).length;
  check("i file 01 e 02 hanno segnaposto da sostituire", placeholders(f01) >= 3 && placeholders(f02) >= 5);
  check("nessun file di avvio contiene password, chiavi o e-mail vere", ![f00, f01, f02].some((s) => /password\s*[:=]\s*'[^<]/i.test(s) || /eyJ[A-Za-z0-9_-]{20,}/.test(s) || /@(gmail|outlook|hotmail|libero)\./i.test(s)));
  const [q1, q2, q3] = statements(f00);
  const clean = await all(q1);
  check("00: il conteggio per tabella funziona e dà tutto zero", clean.length === tables.length && clean.every((r) => Number((r as { righe: number }).righe) === 0));
  check("00: nessun marcatore di dati dimostrativi", (await all(q2)).length === 0);
  check("00: conta gli utenti di Authentication", Number((await one<{ utenti_auth: string }>(q3))!.utenti_auth) === 0);

  const placeholderRun = await execFails(f01.replace(/^select[\s\S]*$/m, ""));
  check("01 con i segnaposto: si ferma e non scrive nulla", Boolean(placeholderRun && /Sostituisci i valori/.test(placeholderRun)) && Number((await one<{ c: string }>("select count(*)::text as c from organizations"))!.c) === 0);
  const fill01 = (email: string) => f01.replace("<<NOME_AZIENDA>>", "Impresa Prova S.r.l.").replace("<<NOME_E_COGNOME_DEL_TITOLARE>>", "Titolare di Prova").replace("<<EMAIL_DEL_TITOLARE>>", email).replace(/^select[\s\S]*$/m, "");
  const noUser = await execFails(fill01("nessuno@esempio.invalid"));
  check("01: senza utente in Authentication si ferma con un messaggio chiaro", Boolean(noUser && /Nessun utente con l'e-mail/.test(noUser)), noUser ?? "");
  for (const [k, id] of Object.entries(AUTH)) await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${k}@esempio.invalid`]);
  await db.exec(fill01("titolare@esempio.invalid"));
  check("01: crea azienda, titolare collegato e magazzino principale", (await one<{ ok: boolean }>(`select (select count(*) from organizations) = 1 and (select count(*) from profiles where role = 'admin' and user_id is not null) = 1
     and (select count(*) from warehouses where kind = 'principale' and is_main and active) = 1 and (select count(*) from stock_movements) = 0 as ok`))!.ok);
  const twice = await execFails(fill01("titolare@esempio.invalid"));
  check("01: una seconda esecuzione è rifiutata", Boolean(twice && /Esiste già/.test(twice)));

  const fill02 = (role: string, first: string, email: string) => f02.replace("<<capocantiere oppure operaio>>", role).replace("<<NOME>>", first).replace("<<COGNOME>>", "Prova").replace("<<EMAIL>>", email).replace(/^select[\s\S]*$/m, "");
  const badRole = await execFails(fill02("titolare", "Mario", "capo@esempio.invalid"));
  check("02: il ruolo titolare è rifiutato (si crea con il file 01)", Boolean(badRole && /capocantiere oppure operaio/.test(badRole)));
  await db.exec(fill02("capocantiere", "Capo", "capo@esempio.invalid"));
  await db.exec(fill02("operaio", "Operaio", "operaio@esempio.invalid"));
  const dup = await execFails(fill02("operaio", "Operaio", "operaio@esempio.invalid"));
  check("02: la stessa e-mail non si collega due volte", Boolean(dup && /già collegata/.test(dup)));
  const roles = await all<{ role: string }>("select role from profiles order by role");
  check("tre profili: admin, capocantiere, operaio", JSON.stringify(roles.map((r) => r.role)) === JSON.stringify(["admin", "capocantiere", "operaio"]));
  await as("titolare");
  const me = await one<{ org: string | null; role: string | null }>("select public.auth_org_id()::text as org, public.auth_role() as role");
  check("il titolare entra: auth_org_id() e auth_role() = admin", Boolean(me?.org) && me?.role === "admin");
  await as("capo");
  check("il capocantiere entra con il suo ruolo", (await one<{ r: string }>("select public.auth_role() as r"))!.r === "capocantiere");
  await as("operaio");
  check("l'operaio entra con il suo ruolo", (await one<{ r: string }>("select public.auth_role() as r"))!.r === "operaio");

  // 0021: 01 e 02 scrivono direttamente su profiles/employees ma girano come postgres (SQL Editor): la guardia li lascia passare.
  await db.exec("reset role");
  // 0024: altre due guardie (suppliers, equipment): sei in tutto.
  check("0021/0024: guardie sulla scrittura diretta presenti (6) e 01/02 eseguiti lo stesso (contesto privilegiato)",
    Number((await one<{ n: number }>("select count(*)::int n from pg_trigger where tgname like '%\\_00\\_guard\\_direct'"))!.n) === 6
      && Number((await one<{ n: number }>("select count(*)::int n from profiles where user_id is not null"))!.n) === 3);
  check("nessun trigger su auth.users (Authentication non dipende dalle migrazioni)",
    Number((await one<{ n: number }>("select count(*)::int n from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal"))!.n) === 0);
  await as("capo");
  check("0021: il capocantiere non scrive direttamente sui profili", (await fails("update profiles set role = 'admin'")) !== null
    || Number((await one<{ n: number }>("select count(*)::int n from profiles where role = 'admin'"))!.n) === 1);
  const extraAuth = "a9000000-0000-4000-8000-000000000021";
  await db.exec("reset role");
  await db.query("insert into auth.users (id, email) values ($1, 'Nuovo.Collega@Esempio.invalid')", [extraAuth]);
  await as("titolare");
  const empNew = await one<{ r: { id: string } }>("select public.create_employee($1::jsonb) as r", [JSON.stringify({ operation_key: "21000000-0000-4000-8000-000000000001",
    first_name: "Nuovo", last_name: "Collega", job_title: "Operaio", status: "attivo", hourly_cost: 0 })]);
  const linkNew = await fails("select public.link_account($1::jsonb)", [JSON.stringify({ operation_key: "21000000-0000-4000-8000-000000000002",
    employee_id: empNew?.r.id, email: "nuovo.collega@esempio.invalid", role: "operaio" })]);
  check("0021: su database pulito il titolare crea una persona e collega l'account (email senza maiuscole)", linkNew === null, linkNew ?? "");
  await db.exec("reset role");
  await db.query("update auth.users set email = 'cambiata@esempio.invalid' where id = $1", [extraAuth]);
  const delAuth = await fails("delete from auth.users where id = $1", [extraAuth]);
  check("auth.users: modifica e cancellazione di un account funzionano (il profilo resta, scollegato)", delAuth === null
    && Number((await one<{ n: number }>("select count(*)::int n from profiles where email = 'nuovo.collega@esempio.invalid' and user_id is null"))!.n) === 1, delAuth ?? "");

  // 0024: fornitori e mezzi su database pulito, solo con le funzioni del titolare.
  await as("titolare");
  const supNew = await fails("select public.create_supplier($1::jsonb)", [JSON.stringify({ operation_key: "24000000-0000-4000-8000-000000000001",
    name: "Fornitore finto", vat_number: "12345678903", iban: "IT60X0542811101000000123456", payment_terms: "Bonifico 30 gg" })]);
  const eqNew = await fails("select public.create_equipment($1::jsonb)", [JSON.stringify({ operation_key: "24000000-0000-4000-8000-000000000002",
    code: "fur-01", name: "Furgone finto", category: "veicoli", status: "disponibile", daily_cost: 0 })]);
  check("0024: su database pulito il titolare crea un fornitore e un mezzo", supNew === null && eqNew === null, `${supNew ?? ""} ${eqNew ?? ""}`);
  await as("capo");
  check("0024: il capocantiere non crea fornitori né mezzi e non legge l'IBAN",
    /EC_PERMESSO/.test((await fails("select public.create_supplier($1::jsonb)", [JSON.stringify({ operation_key: "24000000-0000-4000-8000-000000000003", name: "X" })])) ?? "")
      && /EC_PERMESSO/.test((await fails("select public.create_equipment($1::jsonb)", [JSON.stringify({ operation_key: "24000000-0000-4000-8000-000000000004", code: "X1", name: "X", category: "utensili" })])) ?? "")
      && (await fails("select iban from suppliers")) !== null);
  await as("titolare");
  check("0024: nemmeno il titolare scrive direttamente su fornitori e mezzi",
    (await fails("update suppliers set name = name")) !== null && (await fails("update equipment set name = name")) !== null);

  console.log("\n4. Import dell'inventario iniziale su database pulito (file CSV finti)");
  await as("titolare");
  const wh = (await one<{ id: string; name: string; code: string }>("select id, name, code from warehouses where kind = 'principale'"))!;
  const warehouse = { id: wh.id, name: wh.name, code: wh.code } as Warehouse;
  const empty = { products: [], suppliers: [], movements: [] };
  const arts = validateArticles(empty, fix("inventario-finto-articoli-ok.csv"), warehouse);
  const inv = validateInventory(empty, fix("inventario-finto-quantita-ok.csv"), warehouse, arts.rows);
  check("i file finti corretti passano i controlli del client", arts.rows.every((r) => r.status === "nuovo") && inv.rows.every((r) => r.status === "ok" || r.status === "zero"));
  const input = buildImportInput(warehouse, arts.rows, inv.rows);
  const payload = importPayload(input);
  const counts = async () => (await one<{ p: number; m: number; o: number; l: number; c: number }>(`select (select count(*) from products)::int p, (select count(*) from stock_movements)::int m,
     (select count(*) from stock_operations)::int o, (select count(*) from warehouse_locations)::int l, (select count(*) from product_categories)::int c`))!;
  const call = (p: unknown) => db.query<{ r: Record<string, unknown> }>("select public.import_initial_inventory_v2($1::jsonb) as r", [JSON.stringify(p)]);

  // Tutto o niente: una riga con codice sconosciuto in fondo fa annullare anche gli articoli e le ubicazioni già creati.
  const broken = { ...payload, lines: [...(payload.lines as unknown[]), { sku: "ESE-999", quantity: "1" }] };
  const brokenErr = await fails("select public.import_initial_inventory_v2($1::jsonb)", [JSON.stringify(broken)]);
  const afterBroken = await counts();
  check("un errore a metà non lascia nulla (articoli, categorie, ubicazioni, movimenti: tutti 0)", brokenErr !== null && Object.values(afterBroken).every((v) => v === 0), `${brokenErr ?? "nessun errore"} · ${JSON.stringify(afterBroken)}`);
  check("la chiave sbagliata è rifiutata (EC_CHIAVE)", /EC_CHIAVE/.test((await fails("select public.import_initial_inventory_v2($1::jsonb)", [JSON.stringify({ ...payload, operation_key: "import:inventario:x" })])) ?? ""));
  await as("capo");
  check("il capocantiere non può importare (EC_PERMESSO)", /EC_PERMESSO/.test((await fails("select public.import_initial_inventory_v2($1::jsonb)", [JSON.stringify(payload)])) ?? ""));
  await as("titolare");

  const first = (await call(payload)).rows[0].r;
  check("l'import riesce: 5 articoli nuovi e un'operazione", first.duplicate === false && first.created_products === 5 && typeof first.number === "string", JSON.stringify(first));
  const c1 = await counts();
  check("4 movimenti (la quantità 0 è saltata), 1 operazione, 5 articoli", c1.m === 4 && c1.o === 1 && c1.p === 5, JSON.stringify(c1));
  check("categorie e ubicazioni create una sola volta (nomi con maiuscole diverse = la stessa)", c1.c >= 4 && c1.l === 6, `categorie ${c1.c}, ubicazioni ${c1.l}`);
  const stock = await all<{ sku: string; q: string }>(`select p.sku, s.quantity::text as q from public.stock_levels() s join products p on p.id = s.product_id where s.warehouse_id = $1 order by p.sku`, [wh.id]);
  const expected = fix("inventario-finto-quantita-ok.csv").slice(1).map((r) => [r[0], Number(r[2].replace(",", "."))] as const).filter(([, q]) => q > 0);
  check("le giacenze del server coincidono con il CSV", JSON.stringify(stock.map((s) => [s.sku, Number(s.q)])) === JSON.stringify(expected), JSON.stringify(stock));
  const again = (await call(payload)).rows[0].r;
  check("lo stesso file inviato di nuovo: duplicate=true, nessuna riga in più", again.duplicate === true && JSON.stringify(await counts()) === JSON.stringify(c1));
  const changed = { ...payload, lines: (payload.lines as { sku: string; quantity: string }[]).map((l, i) => (i === 0 ? { ...l, quantity: "241" } : l)) };
  check("un file con una quantità diversa è rifiutato (EC_STATO: usa una rettifica)", /EC_STATO/.test((await fails("select public.import_initial_inventory_v2($1::jsonb)", [JSON.stringify(changed)])) ?? "") && JSON.stringify(await counts()) === JSON.stringify(c1));
  const ledger = await one<{ n: number }>("select count(*)::int as n from stock_movements where type = 'carico_iniziale' and reason like 'Inventario iniziale%'");
  check("i movimenti sono «carico iniziale» legati all'operazione", ledger!.n === 4);
  await db.exec("reset role");
  const upd = await fails("update stock_movements set quantity = quantity + 1");
  check("il registro resta immutabile anche per il proprietario (UPDATE rifiutato)", upd !== null, upd ?? "nessun errore");
  check("…e le giacenze non sono cambiate", (await one<{ q: string }>("select sum(quantity)::text as q from stock_movements"))!.q === String(240 + 1250.5 + 37 + 48) + ".000" || Number((await one<{ q: string }>("select sum(quantity)::text as q from stock_movements"))!.q) === 240 + 1250.5 + 37 + 48);

  console.log("\n5. Controllo di fine giornata (03, sola lettura)");
  const f03 = readFileSync(join(AVVIO, "03-controllo-fine-giornata.sql"), "utf8");
  const [e1, e2, e3, e4, e5, e6] = statements(f03);
  const sum = (await one<{ movimenti: string; operazioni: string; articoli: string }>(e1))!;
  check("03: il riepilogo conta 4 movimenti, 1 operazione, 5 articoli", Number(sum.movimenti) === 4 && Number(sum.operazioni) === 1 && Number(sum.articoli) === 5, JSON.stringify(sum));
  check("03: nessuna giacenza negativa, nessun movimento senza operazione, nessun inventario doppio, nessun rapportino doppio",
    (await all(e2)).length === 0 && Number((await one<{ movimenti_senza_operazione: string }>(e3))!.movimenti_senza_operazione) === 0 && (await all(e4)).length === 0 && (await all(e6)).length === 0);
  const tot = await all<{ magazzino: string; somma_quantita: string }>(e5);
  check("03: la somma per magazzino coincide con il CSV", tot.length === 1 && Number(tot[0].somma_quantita) === 240 + 1250.5 + 37 + 48, JSON.stringify(tot));

  console.log(`\n${passed} controlli superati, ${failed} falliti`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
