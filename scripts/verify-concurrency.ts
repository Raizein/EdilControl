/**
 * Concorrenza su PostgreSQL 16 REALE (non PGlite: PGlite ha una sola connessione).
 *
 * Crea un cluster temporaneo (initdb) con le stesse migrazioni, gli stub di
 * auth/storage di db:verify e il seed dimostrativo, poi apre più sessioni psql
 * in parallelo. Se i binari di PostgreSQL 16 mancano, si ferma con un avviso
 * (codice 2): la verifica NON risulta eseguita.
 *
 * Scenari (pacchetto 7a, migrazione 0017):
 *   1. due invii di rapportino sullo stesso articolo e magazzino temporaneo, con
 *      totale oltre la giacenza: il secondo attende il lock e riceve EC_GIACENZA;
 *      la giacenza non scende mai sotto zero;
 *   2. reinvio concorrente dello stesso rapportino con quantità ridotta: un solo reso;
 *   3. regolarizzazioni concorrenti: stessa chiave con destinazione diversa → EC_CHIAVE;
 *      chiavi diverse sulla stessa riga → un solo reso;
 *   4. register_stock_operation con la stessa chiave e contenuti diversi → EC_CHIAVE;
 *   5. assign_and_consume con la stessa chiave: un'operazione, l'altra «duplicato»;
 *   6. carico misto da più sessioni (invii, affida e consuma, operazioni): nessun
 *      deadlock (40P01), giacenze mai negative; ordine dei lock dichiarato
 *      (`lav:` prima di `mov:`) controllato sul catalogo.
 *
 * Scenari (pacchetto 7b, migrazione 0018):
 *   7. doppio collegamento concorrente dello stesso lavoro a due rapportini: uno riesce,
 *      l'altro attende `lav:` e riceve EC_STATO; il suo rapportino non viene creato;
 *   8. retry concorrente dello stesso salvataggio atomico: un effetto, l'altro «duplicato»;
 *   9. retry concorrente della stessa chiave evento (conferma) e della stessa registrazione:
 *      un solo evento, un solo lavoro;
 *  10. ordine dei lock dal vivo: con `lav:` tenuto da un salvataggio, un invio (`mov:`) non
 *      attende, una registrazione di lavoro sì; carico misto lavori + invii senza deadlock.
 *
 * Scenari (migrazione 0020, registro delle assegnazioni ASS-AAAA-NNN):
 *  12. assegnazioni concorrenti da più sessioni e una transazione che fallisce DOPO aver preso il numero:
 *      numeri consecutivi, nessun buco, nessun doppione;
 *  13. reinvii concorrenti con la stessa chiave: una registrazione, gli altri «duplicato», contatore +1;
 *  14. due annullamenti concorrenti della stessa riga: uno riesce, l'altro EC_STATO.
 *
 * Scenari (migrazione 0021, anagrafiche):
 *  15. due creazioni concorrenti di cantieri con lo stesso codice: una sola riesce (EC_DATI);
 *  16. ultimo titolare: due titolari si declassano o disattivano a vicenda: resta sempre un titolare attivo.
 *
 * Scenari (migrazione 0024, fornitori e mezzi):
 *  18. due creazioni concorrenti di fornitori con la stessa partita IVA (scritta in modo diverso): ne passa uno (EC_DATI);
 *  19. disattivazione di un furgone e assegnazione di un'attrezzatura su quel furgone nello stesso momento, nei due
 *      ordini: mai un'attrezzatura a bordo di un mezzo disattivato.
 * Scenari (migrazione 0025, DDT):
 *  20. emissioni concorrenti di DDT e una transazione che fallisce dopo aver preso il numero: 1..N senza buchi né doppioni;
 *  21. due resi concorrenti sulla stessa riga oltre il ricevuto: uno riesce, l'altro attende e riceve EC_DATI;
 *  22. reinvii concorrenti dello stesso reso: un DDT, un numero, uno scarico;
 *  23. reso (mov: → ddt:), emissione (ddt:) e operazione di magazzino (mov:) insieme: nessun deadlock.
 *
 * Uso:  npx tsx scripts/verify-concurrency.ts
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { SUPABASE_DEFAULT_GRANTS, SUPABASE_STUBS, migrationFiles, readMigration } from "./lib/pglite-supabase";

const BIN = process.env.PG16_BIN ?? "/usr/lib/postgresql/16/bin";
const PORT = 54917;
const ORG = "de000000-0012-4000-8000-000000000001";
const SITE_VILLA = "de000000-0003-4000-8000-000000000001";
const WH_CENTRAL = "de000000-0005-4000-8000-000000000001";
const WH_DEPOSITO = "de000000-0005-4000-8000-000000000002";
const EMP_GIUSEPPE = "de000000-0002-4000-8000-000000000003";
const EMP_DAVIDE = "de000000-0002-4000-8000-000000000006";
const USERS = {
  admin: { auth: "a0000000-0000-4000-8000-000000000001", profile: "de000000-0001-4000-8000-000000000001" },
  luca: { auth: "a0000000-0000-4000-8000-000000000002", profile: "de000000-0001-4000-8000-000000000002" },
  giuseppe: { auth: "a0000000-0000-4000-8000-000000000004", profile: "de000000-0001-4000-8000-000000000004" },
  // Titolare di un'organizzazione di prova senza magazzino principale (scenario 11, 0019).
  orgc: { auth: "c0000000-0000-4000-8000-0000000000aa", profile: "c0000000-0000-4000-8000-0000000000ab" },
} as const;
const ORG_C = "c0000000-0000-4000-8000-000000000001";
const ACT_GIUSEPPE = "de000000-0007-4000-8000-000000000003";
type Who = keyof typeof USERS | null;

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
}

if (!existsSync(join(BIN, "initdb"))) {
  console.warn(`PostgreSQL 16 non trovato in ${BIN}: verifica di concorrenza NON eseguita.`);
  process.exit(2);
}

const dir = mkdtempSync(join(tmpdir(), "edil-pg16-"));
const asRoot = process.getuid?.() === 0;
const runPg = (cmd: string, args: string[]) => {
  const r = asRoot ? spawnSync("runuser", ["-u", "postgres", "--", join(BIN, cmd), ...args], { encoding: "utf8" })
    : spawnSync(join(BIN, cmd), args, { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${cmd}: ${r.stderr || r.stdout}`);
  return r.stdout;
};

type Run = { code: number; out: string; err: string; ms: number };
/** Una sessione psql: esegue lo script e termina. `who` imposta utente e ruolo API come in db:verify. */
function psql(sql: string, who: Who = null, delayMs = 0): Promise<Run> {
  const prefix = who
    ? `do $$ begin perform set_config('request.jwt.claim.sub', '${USERS[who].auth}', false); end $$;\nset role authenticated;\n`
    : "";
  return new Promise((resolve) => {
    setTimeout(() => {
      const t0 = Date.now();
      const p = spawn("psql", ["-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-h", dir, "-p", String(PORT), "-U", "postgres", "-d", "edil"], {
        env: { ...process.env, PGOPTIONS: "-c client_min_messages=warning" },
      });
      let out = "";
      let err = "";
      p.stdout.on("data", (d) => (out += d));
      p.stderr.on("data", (d) => (err += d));
      p.on("close", (code) => resolve({ code: code ?? -1, out: out.trim(), err: err.trim(), ms: Date.now() - t0 }));
      p.stdin.end(prefix + sql);
    }, delayMs);
  });
}
const ok = async (sql: string, who: Who = null) => {
  const r = await psql(sql, who);
  if (r.code !== 0) throw new Error(`${sql.slice(0, 120)}… → ${r.err}`);
  return r.out;
};
const ecode = (r: Run) => (r.code === 0 ? "ok" : (/(EC_[A-Z]+|deadlock detected)/.exec(r.err)?.[1] ?? r.err));
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const stockSql = (wh: string, sku = "CEM-001") =>
  `select (coalesce(sum(case when m.to_warehouse_id = '${wh}' then m.quantity end), 0) - coalesce(sum(case when m.from_warehouse_id = '${wh}' then m.quantity end), 0))::text
     from stock_movements m join products p on p.id = m.product_id where p.organization_id = '${ORG}' and p.sku = '${sku}';`;
const stock = async (wh: string) => Number(await ok(stockSql(wh)));
const negatives = async () => Number(await ok(`
  select count(*) from (select product_id, w, sum(q) from (
    select product_id, to_warehouse_id w, quantity q from stock_movements where to_warehouse_id is not null
    union all select product_id, from_warehouse_id, -quantity from stock_movements where from_warehouse_id is not null) x
    group by product_id, w having sum(q) < 0) y;`));

async function main() {
  console.log(`Cluster PostgreSQL 16 temporaneo in ${dir}`);
  if (asRoot) spawnSync("chown", ["-R", "postgres:postgres", dir]);
  runPg("initdb", ["-D", join(dir, "data"), "-U", "postgres", "--auth=trust", "-E", "UTF8", "--locale=C.UTF-8"]);
  runPg("pg_ctl", ["-D", join(dir, "data"), "-o", `-p ${PORT} -k ${dir} -c listen_addresses='' -c deadlock_timeout=200ms`, "-w", "-l", join(dir, "log.txt"), "start"]);
  const created = spawnSync("psql", ["-X", "-q", "-h", dir, "-p", String(PORT), "-U", "postgres", "-d", "postgres", "-c", "create database edil"], { encoding: "utf8" });
  if (created.status !== 0) throw new Error(created.stderr);
  console.log(`PostgreSQL ${await ok("show server_version;")}`);

  // Schema come in db:verify: stub Supabase, privilegi predefiniti, migrazioni, seed, account collegati.
  await ok(SUPABASE_STUBS);
  await ok(SUPABASE_DEFAULT_GRANTS);
  for (const f of migrationFiles()) await ok(readMigration(f));
  await ok(readFileSync(join(process.cwd(), "supabase", "seed.sql"), "utf8"));
  await ok(`insert into organizations (id, name) values ('${ORG_C}', 'Impresa C (prova)');
    insert into profiles (id, organization_id, full_name, role) values ('${USERS.orgc.profile}', '${ORG_C}', 'Titolare impresa C', 'admin');`);
  for (const u of Object.values(USERS)) {
    await ok(`insert into auth.users (id) values ('${u.auth}'); update profiles set user_id = '${u.auth}' where id = '${u.profile}';`);
  }
  check(`${migrationFiles().length} migrazioni e seed applicati su PostgreSQL 16`, true);

  // Dati di prova (inventati): squadre temporanee con giacenza, persone del seed dimostrativo.
  const squad = async (code: string, resp: string, qty: number) => {
    const id = await ok(`select public.create_warehouse(${q(JSON.stringify({ name: `Squadra ${code} (concorrenza)`, code, kind: "squadra", responsible_employee_id: resp }))}::jsonb)::text;`, "admin");
    await ok(`do $$ begin perform set_config('request.jwt.claim.sub', '', false); end $$;
      begin;
      select pg_advisory_xact_lock(hashtext('mov:${ORG}'));
      select public._post_movement('${ORG}', jsonb_build_object('product_id', p.id::text, 'quantity', ${qty}, 'type', 'affidamento',
        'from_warehouse_id', '${WH_CENTRAL}', 'to_warehouse_id', '${id}', 'employee_id', '${resp}', 'source_type', 'manuale',
        'reason', 'Affidamento di prova', 'operation_key', 'concorrenza:' || gen_random_uuid()::text))
        from products p where p.organization_id = '${ORG}' and p.sku = 'CEM-001';
      commit;`);
    return id;
  };
  const productCem = await ok(`select id::text from products where organization_id = '${ORG}' and sku = 'CEM-001';`);
  const reportBody = (id: string, lines: { id: string; wh: string; q: number }[]) => JSON.stringify({
    id, site_id: SITE_VILLA, date: "2026-12-04", weather: "sereno", temperature: "4", problems: "", delays: "", notes: "Concorrenza",
    incident: { occurred: false, description: "" }, workers: [{ employee_id: EMP_GIUSEPPE, hours: "8" }],
    works: [{ id: randomUUID(), description: "Posa", activity_id: null, quantity: "1", unit: "m²" }],
    materials: lines.map((l) => ({ id: l.id, product_id: productCem, quantity: String(l.q), source: "affidato", warehouse_id: l.wh, employee_id: EMP_GIUSEPPE })),
  });
  const saveReport = (id: string, lines: { id: string; wh: string; q: number }[]) => ok(`select public.save_daily_report(${q(reportBody(id, lines))}::jsonb);`, "luca");
  const rejectReopen = async (r: string) => {
    await ok(`select public.review_daily_report('${r}', 'respingi', 'Concorrenza');`, "admin");
    await ok(`select public.reopen_daily_report('${r}');`, "luca");
  };
  const hold = (sql: string, ms = 1500) => `begin;\n${sql}\nselect pg_sleep(${ms / 1000});\ncommit;`;

  // 1. Scarichi concorrenti oltre la giacenza ------------------------------------------------
  console.log("\n1. Due invii sullo stesso articolo e magazzino temporaneo, oltre la giacenza");
  const sq1 = await squad("CONC-1", EMP_GIUSEPPE, 5);
  const ra = randomUUID();
  const rb = randomUUID();
  await saveReport(ra, [{ id: randomUUID(), wh: sq1, q: 4 }]);
  await saveReport(rb, [{ id: randomUUID(), wh: sq1, q: 4 }]);
  const [a1, b1] = await Promise.all([psql(hold(`select public.submit_daily_report('${ra}');`), "luca"), psql(`select public.submit_daily_report('${rb}');`, "luca", 300)]);
  check("il primo invio riesce, il secondo attende il lock e riceve EC_GIACENZA", ecode(a1) === "ok" && ecode(b1) === "EC_GIACENZA" && b1.ms >= 900,
    `${ecode(a1)} / ${ecode(b1)} dopo ${b1.ms} ms`);
  check("giacenza della squadra = 1, mai negativa; il secondo rapportino resta bozza",
    (await stock(sq1)) === 1 && (await negatives()) === 0 && (await ok(`select status from daily_reports where id = '${rb}';`)) === "bozza");

  // 2. Reinvio concorrente con quantità ridotta ----------------------------------------------
  console.log("\n2. Reinvio concorrente dello stesso rapportino con quantità ridotta");
  const sq2 = await squad("CONC-2", EMP_GIUSEPPE, 10);
  const rc = randomUUID();
  const lc = randomUUID();
  await saveReport(rc, [{ id: lc, wh: sq2, q: 4 }]);
  await ok(`select public.submit_daily_report('${rc}');`, "luca");
  await rejectReopen(rc);
  await saveReport(rc, [{ id: lc, wh: sq2, q: 1 }]);
  const [a2, b2] = await Promise.all([psql(hold(`select public.submit_daily_report('${rc}');`), "luca"), psql(`select public.submit_daily_report('${rc}');`, "luca", 300)]);
  const resi2 = Number(await ok(`select count(*) from stock_movements where source_id = '${rc}' and type = 'reso_cantiere';`));
  check("un invio registra il reso, l'altro attende e trova il rapportino già inviato (EC_STATO)", ecode(a2) === "ok" && ecode(b2) === "EC_STATO", `${ecode(a2)} / ${ecode(b2)}`);
  check("un solo reso, verso l'origine: giacenza della squadra 10 − 4 + 3 = 9", resi2 === 1 && (await stock(sq2)) === 9, `${resi2} resi, giacenza ${await stock(sq2)}`);

  // 3. Regolarizzazioni concorrenti ---------------------------------------------------------
  console.log("\n3. Regolarizzazioni concorrenti (origine chiusa)");
  const sq3 = await squad("CONC-3", EMP_GIUSEPPE, 2);
  const rd = randomUUID();
  const ld = randomUUID();
  await saveReport(rd, [{ id: ld, wh: sq3, q: 2 }]);
  await ok(`select public.submit_daily_report('${rd}');`, "luca");
  await ok(`select public.close_warehouse('${sq3}');`, "admin");
  await rejectReopen(rd);
  await saveReport(rd, []);
  const regSql = (key: string, to: string) =>
    `select public.regularize_report_return(${q(JSON.stringify({ operation_key: key, report_id: rd, line_id: ld, to_warehouse_id: to, quantity: 2, reason: "Squadra sciolta (prova)" }))}::jsonb);`;
  const k3 = randomUUID();
  const [a3, b3] = await Promise.all([psql(hold(regSql(k3, WH_CENTRAL)), "admin"), psql(regSql(k3, WH_DEPOSITO), "admin", 300)]);
  check("stessa chiave, destinazione diversa: la prima registra, la seconda attende e riceve EC_CHIAVE", ecode(a3) === "ok" && ecode(b3) === "EC_CHIAVE", `${ecode(a3)} / ${ecode(b3)}`);
  const again3 = await psql(regSql(k3, WH_CENTRAL), "admin");
  check("stessa chiave e stesso contenuto, dopo: duplicato", ecode(again3) === "ok" && /"duplicate": true/.test(again3.out), again3.out || again3.err);
  // Chiavi diverse sulla stessa riga: un'altra riga con origine chiusa.
  const sq4 = await squad("CONC-4", EMP_GIUSEPPE, 3);
  const re = randomUUID();
  const le = randomUUID();
  await saveReport(re, [{ id: le, wh: sq4, q: 3 }]);
  await ok(`select public.submit_daily_report('${re}');`, "luca");
  await ok(`select public.close_warehouse('${sq4}');`, "admin");
  await rejectReopen(re);
  await saveReport(re, []);
  const regE = (key: string) =>
    `select public.regularize_report_return(${q(JSON.stringify({ operation_key: key, report_id: re, line_id: le, to_warehouse_id: WH_CENTRAL, quantity: 3, reason: "Squadra sciolta (prova)" }))}::jsonb);`;
  const [a4, b4] = await Promise.all([psql(hold(regE(randomUUID())), "admin"), psql(regE(randomUUID()), "admin", 300)]);
  const resi4 = Number(await ok(`select count(*) from stock_movements where source_id = '${re}' and type = 'reso_cantiere';`));
  check("chiavi diverse sulla stessa riga: un solo reso (la seconda trova il netto già allineato: EC_STATO)",
    ecode(a4) === "ok" && ecode(b4) === "EC_STATO" && resi4 === 1, `${ecode(a4)} / ${ecode(b4)}, ${resi4} resi`);
  const sub4 = await psql(`select public.submit_daily_report('${re}');`, "luca");
  check("reinvio dopo la regolarizzazione: nessun movimento", ecode(sub4) === "ok" && sub4.out.split("\n").pop() === "0", sub4.out || sub4.err);

  // 4. Operazioni con la stessa chiave e contenuti diversi ---------------------------------------
  console.log("\n4. register_stock_operation: stessa chiave, contenuti diversi");
  const k5 = randomUUID();
  const opSql = (note: string) => `select public.register_stock_operation(${q(JSON.stringify({ kind: "carico", operation_key: k5, to_warehouse_id: WH_CENTRAL, note,
    lines: [{ product_id: productCem, quantity: 1 }] }))}::jsonb);`;
  const [a5, b5] = await Promise.all([psql(hold(opSql("Nota A")), "admin"), psql(opSql("Nota B"), "admin", 300)]);
  const ops5 = Number(await ok(`select count(*) from stock_operations where operation_key = 'op:${k5}';`));
  check("la prima registra, la seconda attende e riceve EC_CHIAVE; una sola operazione", ecode(a5) === "ok" && ecode(b5) === "EC_CHIAVE" && ops5 === 1, `${ecode(a5)} / ${ecode(b5)}, ${ops5}`);

  // 5. Affida e consuma con la stessa chiave ------------------------------------------------------
  console.log("\n5. assign_and_consume: stessa chiave da due sessioni");
  const sq6 = await squad("CONC-6", EMP_DAVIDE, 1);
  const k6 = randomUUID();
  const aacSql = `select public.assign_and_consume(${q(JSON.stringify({ operation_key: k6, from_warehouse_id: WH_CENTRAL, to_warehouse_id: sq6, site_id: SITE_VILLA,
    employee_id: EMP_DAVIDE, reason: "Materiale preso al volo (prova)", lines: [{ product_id: productCem, quantity: 2 }] }))}::jsonb);`;
  const [a6, b6] = await Promise.all([psql(hold(aacSql), "admin"), psql(aacSql, "admin", 300)]);
  const ops6 = Number(await ok(`select count(*) from stock_operations where operation_key in ('affcons:${k6}:aff', 'affcons:${k6}:con');`));
  check("una registra, l'altra attende e risulta «duplicato»; due testate in tutto",
    ecode(a6) === "ok" && ecode(b6) === "ok" && /"duplicate": false/.test(a6.out) && /"duplicate": true/.test(b6.out) && ops6 === 2, `${a6.out.slice(-60)} / ${b6.out.slice(-60)} / ${ops6}`);

  // 6. Carico misto: nessun deadlock --------------------------------------------------------------
  console.log("\n6. Carico misto da tre sessioni: nessun deadlock, giacenze mai negative");
  const sq7 = await squad("CONC-7", EMP_GIUSEPPE, 30);
  const reports: string[] = [];
  for (let i = 0; i < 6; i++) {
    const r = randomUUID();
    await saveReport(r, [{ id: randomUUID(), wh: sq7, q: 3 }]);
    reports.push(r);
  }
  const sessions: Promise<Run>[] = [
    psql(reports.slice(0, 3).map((r) => `select public.submit_daily_report('${r}');`).join("\n"), "luca"),
    psql(reports.slice(3).map((r) => `select public.submit_daily_report('${r}');`).join("\n"), "luca", 50),
    psql(Array.from({ length: 3 }, () => `select public.assign_and_consume(${q(JSON.stringify({ operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL,
      to_warehouse_id: sq7, site_id: SITE_VILLA, employee_id: EMP_GIUSEPPE, reason: "Carico misto (prova)", lines: [{ product_id: productCem, quantity: 1 }] }))}::jsonb);`).join("\n"), "admin", 20),
    psql(Array.from({ length: 3 }, () => `select public.register_stock_operation(${q(JSON.stringify({ kind: "trasferimento", operation_key: randomUUID(),
      from_warehouse_id: WH_CENTRAL, to_warehouse_id: WH_DEPOSITO, lines: [{ product_id: productCem, quantity: 1 }] }))}::jsonb);`).join("\n"), "admin", 10),
  ];
  const mixed = await Promise.all(sessions);
  check("tutte le sessioni concluse senza errori né deadlock (40P01)", mixed.every((r) => r.code === 0), mixed.map(ecode).join(" / "));
  check("giacenza della squadra = 30 − 6×3 = 12; nessuna giacenza negativa", (await stock(sq7)) === 12 && (await negatives()) === 0, String(await stock(sq7)));
  // `lav:` si prende con hashtext('lav:' …) o con _lav_lock(…); `mov:` con hashtext('mov:' …).
  const order = await ok(`select count(*) from (
      select least(nullif(position('hashtext(''lav:''' in prosrc), 0), nullif(position('_lav_lock(' in prosrc), 0)) as lav,
             nullif(position('hashtext(''mov:''' in prosrc), 0) as mov
        from pg_proc where pronamespace = 'public'::regnamespace and proname <> '_lav_lock') x
    where lav is not null and mov is not null and lav > mov;`);
  check("ordine dei lock sul catalogo: nessuna funzione prende `lav:` dopo `mov:`", order === "0", order);
  // 7-10. Lavori degli operai (0018) -------------------------------------------------------------
  await ok(`update employees set site_id = '${SITE_VILLA}' where id = '${EMP_GIUSEPPE}';`);
  const work = (key = randomUUID()) => JSON.stringify({ operation_key: key, activity_id: ACT_GIUSEPPE, progress: 90, hours: 4,
    description: "Lavoro di prova (concorrenza)", notes: "", warehouse_id: null, materials: [], photo_ids: [] });
  const newWork = async () => {
    const out = await ok(`select (public.register_work_entry(${q(work())}::jsonb))->>'id';`, "giuseppe");
    await ok(`select public.review_work_entry(${q(JSON.stringify({ id: out, action: "conferma", operation_key: randomUUID() }))}::jsonb);`, "luca");
    return out;
  };
  const saveWith = (rep: string, ids: string[], key = randomUUID()) =>
    `select public.save_daily_report_with_work(${q(reportBody(rep, []))}::jsonb, array[${ids.map((x) => `'${x}'`).join(",")}]::uuid[], '${key}');`;
  const linkEvents = (e: string) => ok(`select count(*) from work_entry_events where work_entry_id = '${e}' and action = 'collegato';`);

  console.log("\n7. Doppio collegamento concorrente dello stesso lavoro a due rapportini");
  const e7 = await newWork();
  const r7a = randomUUID();
  const r7b = randomUUID();
  const [a7, b7] = await Promise.all([psql(hold(saveWith(r7a, [e7])), "luca"), psql(saveWith(r7b, [e7]), "luca", 300)]);
  const exists7 = await ok(`select count(*) from daily_reports where id = '${r7b}';`);
  check("il primo collega, il secondo attende `lav:` e riceve EC_STATO", ecode(a7) === "ok" && ecode(b7) === "EC_STATO" && b7.ms >= 900, `${ecode(a7)} / ${ecode(b7)} (${b7.ms} ms)`);
  check("il secondo rapportino non esiste (rollback completo); un solo evento «collegato»", exists7 === "0" && (await linkEvents(e7)) === "1",
    `${exists7} / ${await linkEvents(e7)}`);

  console.log("\n8. Retry concorrente dello stesso salvataggio atomico");
  const e8 = await newWork();
  const r8 = randomUUID();
  const k8 = randomUUID();
  const call8 = saveWith(r8, [e8], k8); // stesso contenuto (gli id delle righe sono generati una volta)
  const [a8, b8] = await Promise.all([psql(hold(call8), "luca"), psql(call8, "luca", 300)]);
  const req8 = await ok(`select count(*) from report_save_requests where operation_key = 'rsave:${k8}';`);
  check("uno salva, l'altro attende e risulta «duplicato»; una richiesta e un evento «collegato»",
    ecode(a8) === "ok" && ecode(b8) === "ok" && /"duplicate": false/.test(a8.out) && /"duplicate": true/.test(b8.out) && req8 === "1" && (await linkEvents(e8)) === "1",
    `${ecode(a8)} / ${ecode(b8)} / ${req8}`);

  console.log("\n9. Retry concorrente della stessa chiave evento e della stessa registrazione");
  const reg9 = await ok(`select (public.register_work_entry(${q(work())}::jsonb))->>'id';`, "giuseppe");
  const rev9 = `select public.review_work_entry(${q(JSON.stringify({ id: reg9, action: "conferma", operation_key: randomUUID() }))}::jsonb);`;
  const [a9, b9] = await Promise.all([psql(hold(rev9), "luca"), psql(rev9, "luca", 300)]);
  const ev9 = await ok(`select count(*) from work_entry_events where work_entry_id = '${reg9}' and action = 'confermato';`);
  check("conferma con la stessa chiave: una registra, l'altra «duplicato»; un solo evento", ecode(a9) === "ok" && ecode(b9) === "ok" && /"duplicate": true/.test(b9.out) && ev9 === "1",
    `${ecode(a9)} / ${ecode(b9)} / ${ev9}`);
  const key9 = randomUUID();
  const [c9, d9] = await Promise.all([psql(hold(`select public.register_work_entry(${q(work(key9))}::jsonb);`), "giuseppe"),
    psql(`select public.register_work_entry(${q(work(key9))}::jsonb);`, "giuseppe", 300)]);
  const n9 = await ok(`select count(*) from work_entries where operation_key = 'lav:${key9}';`);
  check("registrazione con la stessa chiave: un solo lavoro, l'altra «duplicato»", ecode(c9) === "ok" && /"duplicate": true/.test(d9.out) && n9 === "1", `${ecode(c9)} / ${ecode(d9)} / ${n9}`);

  console.log("\n10. Ordine dei lock dal vivo: `lav:` e `mov:` indipendenti, nessun deadlock");
  const sq10 = await squad("CONC-10", EMP_GIUSEPPE, 10);
  const r10 = randomUUID();
  await saveReport(r10, [{ id: randomUUID(), wh: sq10, q: 2 }]);
  const e10 = await newWork();
  const [a10, b10, c10] = await Promise.all([
    psql(hold(saveWith(randomUUID(), [e10]), 2000), "luca"),
    psql(`select public.submit_daily_report('${r10}');`, "luca", 300),
    psql(`select public.register_work_entry(${q(work())}::jsonb);`, "giuseppe", 300),
  ]);
  check("con `lav:` tenuto, l'invio (`mov:`) non attende; la registrazione del lavoro sì", ecode(a10) === "ok" && ecode(b10) === "ok" && b10.ms < 1200 && ecode(c10) === "ok" && c10.ms >= 1400,
    `invio ${b10.ms} ms, registrazione ${c10.ms} ms`);
  const mixedReports: string[] = [];
  for (let i = 0; i < 4; i++) {
    const r = randomUUID();
    await saveReport(r, [{ id: randomUUID(), wh: sq10, q: 1 }]);
    mixedReports.push(r);
  }
  const works10 = [await newWork(), await newWork(), await newWork()];
  const mixed10 = await Promise.all([
    psql(mixedReports.map((r) => `select public.submit_daily_report('${r}');`).join("\n"), "luca"),
    psql(works10.map((w) => saveWith(randomUUID(), [w])).join("\n"), "luca", 20),
    psql(Array.from({ length: 3 }, () => `select public.register_work_entry(${q(work())}::jsonb);`).join("\n"), "giuseppe", 10),
  ]);
  check("carico misto (invii, salvataggi con lavori, registrazioni): nessun errore né deadlock", mixed10.every((r) => r.code === 0), mixed10.map(ecode).join(" / "));
  check("nessuna giacenza negativa", (await negatives()) === 0);

  // 11. Chiusure concorrenti degli ultimi due magazzini fissi (0019) ---------------------------------
  console.log("\n11. Due chiusure concorrenti degli ultimi due magazzini fissi (organizzazione senza principale)");
  const c1 = await ok(`select public.create_warehouse('{"kind":"deposito","name":"C Deposito 1","code":"C-1"}'::jsonb);`, "orgc");
  const c2 = await ok(`select public.create_warehouse('{"kind":"deposito","name":"C Deposito 2","code":"C-2"}'::jsonb);`, "orgc");
  const [a11, b11] = await Promise.all([
    psql(`begin; select public.close_warehouse('${c1}'); select pg_sleep(1.5); commit;`, "orgc"),
    psql(`select public.close_warehouse('${c2}');`, "orgc", 300),
  ]);
  const active11 = Number(await ok(`select count(*) from warehouses where organization_id = '${ORG_C}' and active;`));
  check("una chiusura riesce, l'altra attende il lock e riceve EC_STATO; resta un magazzino fisso attivo",
    ecode(a11) === "ok" && ecode(b11) === "EC_STATO" && b11.ms >= 1000 && active11 === 1, `${ecode(a11)} / ${ecode(b11)} (${b11.ms} ms), attivi ${active11}`);

  // 12–14. Registro delle assegnazioni ASS-AAAA-NNN (0020) ------------------------------------------
  const EQ = (n: number) => `de000000-000b-4000-8000-00000000000${n}`;
  const counter = async () => Number(await ok(`select coalesce((select value from document_counters where organization_id = '${ORG}' and key = 'assegnazione'), 0);`));
  const assign = (eq: number, resp: string | null, site: string | null, key = randomUUID()) =>
    `select public.register_assignment(${q(JSON.stringify({ equipment_id: EQ(eq), responsible_id: resp, vehicle_id: null, site_id: site, note: "Concorrenza", operation_key: key }))}::jsonb)->>'number';`;
  const numbers = async () => (await ok(`select string_agg(number, ',' order by seq) from equipment_assignment_log where organization_id = '${ORG}';`)).split(",").filter(Boolean);
  const year = Number(await ok("select extract(year from (now() at time zone 'Europe/Rome'))::int;"));
  const num = (n: number) => `ASS-${year}-${String(n).padStart(3, "0")}`;

  console.log("\n12. Assegnazioni concorrenti da più sessioni, una annullata a metà dopo aver preso il numero");
  const c12 = await counter();
  const runs12 = await Promise.all([
    ...[1, 2, 3, 4, 5, 6, 7].map((eq, i) => psql(assign(eq, EMP_DAVIDE, null), "admin", i * 5)),
    // Registra, poi la transazione fallisce (divisione per zero) prima del commit: il numero preso torna libero.
    psql(`begin;\n${assign(6, null, SITE_VILLA)}\nselect 1/0;\ncommit;`, "admin", 3),
  ]);
  const ok12 = runs12.slice(0, 7);
  const nums12 = await numbers();
  check("7 assegnazioni riuscite, quella annullata a metà fallisce; nessun deadlock", ok12.every((r) => r.code === 0) && runs12[7].code !== 0,
    runs12.map(ecode).join(" / "));
  check("numeri consecutivi senza buchi né doppioni (il numero della transazione fallita non resta consumato)",
    (await counter()) === c12 + 7 && JSON.stringify(nums12) === JSON.stringify(nums12.map((_, i) => num(i + 1))) && new Set(nums12).size === nums12.length,
    `${nums12.join(", ")} · contatore ${await counter()}`);

  console.log("\n13. Reinvii concorrenti con la stessa chiave: un numero solo");
  const c13 = await counter();
  const k13 = randomUUID();
  const runs13 = await Promise.all([0, 1, 2, 3].map((d) => psql(`select public.register_assignment(${q(JSON.stringify({ equipment_id: EQ(6), responsible_id: EMP_GIUSEPPE, vehicle_id: null, site_id: null, note: "Stessa chiave", operation_key: k13 }))}::jsonb)::text;`, "admin", d * 3)));
  const res13 = runs13.map((r) => (r.code === 0 ? (JSON.parse(r.out) as { number: string; duplicate: boolean }) : null));
  check("4 invii con la stessa chiave: uno registra, tre «duplicato» con lo stesso numero; il contatore sale di 1",
    res13.every(Boolean) && res13.filter((r) => !r!.duplicate).length === 1 && new Set(res13.map((r) => r!.number)).size === 1 && (await counter()) === c13 + 1,
    runs13.map((r) => r.out || ecode(r)).join(" / "));

  console.log("\n14. Due annullamenti concorrenti della stessa assegnazione");
  const last14 = await ok(`select id from equipment_assignment_log where organization_id = '${ORG}' and equipment_id = '${EQ(6)}' order by seq desc limit 1;`);
  const cancel14 = () => `select public.cancel_assignment(${q(JSON.stringify({ id: last14, note: "Errore di prova", operation_key: randomUUID() }))}::jsonb)->>'number';`;
  const [a14, b14] = await Promise.all([psql(hold(cancel14()), "admin"), psql(cancel14(), "admin", 300)]);
  const nums14 = await numbers();
  check("uno annulla, l'altro attende il lock e riceve EC_STATO (già annullata); numeri ancora consecutivi",
    ecode(a14) === "ok" && ecode(b14) === "EC_STATO" && b14.ms >= 900 && JSON.stringify(nums14) === JSON.stringify(nums14.map((_, i) => num(i + 1))),
    `${ecode(a14)} / ${ecode(b14)} (${b14.ms} ms) · ${nums14.length} numeri`);
  check("nessuna giacenza negativa; una riga di audit per ogni numero ASS",
    (await negatives()) === 0 && Number(await ok(`select count(*) from audit_logs where action like 'assegnazione.%' and organization_id = '${ORG}';`)) === nums14.length);

  // 15. Giacenza al salvataggio (0022) + invii paralleli ------------------------------------------
  console.log("\n15. Bozze salvate in parallelo sullo stesso materiale affidato, poi invii paralleli (0022)");
  const sq15 = await squad("CONC-15", EMP_GIUSEPPE, 5);
  const [r15a, r15b, r15c] = [randomUUID(), randomUUID(), randomUUID()];
  const body15 = (id: string, n: number) => `select public.save_daily_report(${q(reportBody(id, [{ id: randomUUID(), wh: sq15, q: n }]))}::jsonb);`;
  const [s15a, s15b, s15c] = await Promise.all([psql(body15(r15a, 4), "luca"), psql(body15(r15b, 4), "luca"), psql(body15(r15c, 6), "luca")]);
  check("due bozze da 4 su 5 si salvano (la bozza non prenota); quella da 6 su 5 → EC_GIACENZA",
    ecode(s15a) === "ok" && ecode(s15b) === "ok" && ecode(s15c) === "EC_GIACENZA", `${ecode(s15a)} / ${ecode(s15b)} / ${ecode(s15c)}`);
  const [i15a, i15b] = await Promise.all([psql(hold(`select public.submit_daily_report('${r15a}');`), "luca"), psql(`select public.submit_daily_report('${r15b}');`, "luca", 300)]);
  const sc15 = Number(await ok(`select count(*) from stock_movements where from_warehouse_id = '${sq15}' and type = 'scarico_cantiere';`));
  check("un solo scarico: il secondo invio attende il lock e riceve EC_GIACENZA; giacenza 1, mai negativa",
    ecode(i15a) === "ok" && ecode(i15b) === "EC_GIACENZA" && sc15 === 1 && (await stock(sq15)) === 1 && (await negatives()) === 0,
    `${ecode(i15a)} / ${ecode(i15b)} · ${sc15} scarichi · giacenza ${await stock(sq15)}`);

  // 16–17. Anagrafiche (dopo la 15: il titolare demo può risultare declassato) (0021) ------------------------------------------------------------------
  console.log("\n16. Due creazioni concorrenti di cantieri con lo stesso codice (chiavi diverse)");
  const site15 = () => `select public.create_site(${q(JSON.stringify({ operation_key: randomUUID(), code: "CONC-21", name: "Concorrenza", client: "Prova",
    address: "Via Prova", city: "Torino", start_date: "2026-05-01", expected_end_date: "2026-06-01" }))}::jsonb)->>'id';`;
  const [a15, b15] = await Promise.all([psql(hold(site15()), "admin"), psql(site15(), "admin", 300)]);
  check("uno crea il cantiere, l'altro attende il lock e riceve EC_DATI (codice già usato); un solo cantiere",
    ecode(a15) === "ok" && ecode(b15) === "EC_DATI" && b15.ms >= 900 && Number(await ok("select count(*) from sites where code = 'CONC-21';")) === 1,
    `${ecode(a15)} / ${ecode(b15)} (${b15.ms} ms)`);

  console.log("\n17. Ultimo titolare: due titolari si declassano (o disattivano) a vicenda nello stesso momento");
  const admin2Auth = "a0000000-0000-4000-8000-000000000021";
  await ok(`insert into auth.users (id, email) values ('${admin2Auth}', 'secondo.titolare@esempio.invalid');`);
  const emp16 = await ok(`select public.create_employee(${q(JSON.stringify({ operation_key: randomUUID(), first_name: "Secondo", last_name: "Titolare", job_title: "Titolare" }))}::jsonb)->>'id';`, "admin");
  const admin2 = await ok(`select public.link_account(${q(JSON.stringify({ operation_key: randomUUID(), employee_id: emp16, email: "secondo.titolare@esempio.invalid", role: "admin", confirm_admin: true }))}::jsonb)->>'id';`, "admin");
  const asAdmin2 = (sql: string, delay = 0) => psql(`do $$ begin perform set_config('request.jwt.claim.sub', '${admin2Auth}', false); end $$;\nset role authenticated;\n${sql}`, null, delay);
  const activeAdmins = async () => Number(await ok(`select count(*) from profiles where organization_id = '${ORG}' and role = 'admin' and active;`));
  const role16 = (profile: string) => `select public.set_profile_role(${q(JSON.stringify({ operation_key: randomUUID(), profile_id: profile, role: "capocantiere" }))}::jsonb);`;
  const [a16, b16] = await Promise.all([psql(hold(role16(admin2)), "admin"), asAdmin2(role16(USERS.admin.profile), 300)]);
  const after16 = await activeAdmins();
  check("declassamento: uno riesce, l'altro attende e viene rifiutato; resta esattamente un titolare attivo",
    ecode(a16) === "ok" && ["EC_PERMESSO", "EC_STATO"].includes(ecode(b16)) && b16.ms >= 900 && after16 === 1,
    `${ecode(a16)} / ${ecode(b16)} (${b16.ms} ms) · titolari attivi ${after16}`);
  await ok(`select public.set_profile_role(${q(JSON.stringify({ operation_key: randomUUID(), profile_id: admin2, role: "admin", confirm_admin: true }))}::jsonb);`, "admin");
  const off16 = (profile: string) => `select public.set_profile_active(${q(JSON.stringify({ operation_key: randomUUID(), profile_id: profile, active: false }))}::jsonb);`;
  const [c16, d16] = await Promise.all([asAdmin2(hold(off16(USERS.admin.profile))), psql(off16(admin2), "admin", 300)]);
  const after16b = await activeAdmins();
  check("disattivazione: una riesce, l'altra attende e viene rifiutata; resta esattamente un titolare attivo",
    ecode(c16) === "ok" && ["EC_PERMESSO", "EC_STATO"].includes(ecode(d16)) && d16.ms >= 900 && after16b === 1,
    `${ecode(c16)} / ${ecode(d16)} (${d16.ms} ms) · titolari attivi ${after16b}`);

  // 18–19. Fornitori e mezzi (0024). Dopo la 17 il titolare attivo è il secondo. ------------------------------------
  console.log("\n18. Due creazioni concorrenti di fornitori con la stessa partita IVA (chiavi diverse, scrittura diversa)");
  const sup18 = (name: string, vat: string) => `select public.create_supplier(${q(JSON.stringify({ operation_key: randomUUID(), name, vat_number: vat }))}::jsonb)->>'id';`;
  const [a18, b18] = await Promise.all([asAdmin2(hold(sup18("Concorrenza A", "12345678903"))), asAdmin2(sup18("Concorrenza B", "IT 12345678903"), 300)]);
  const n18 = Number(await ok("select count(*) from suppliers where public._vat_key(vat_number) = '12345678903';"));
  check("uno crea il fornitore, l'altro attende il lock e riceve EC_DATI (partita IVA già usata); un solo fornitore",
    ecode(a18) === "ok" && ecode(b18) === "EC_DATI" && b18.ms >= 900 && n18 === 1, `${ecode(a18)} / ${ecode(b18)} (${b18.ms} ms) · ${n18} fornitori`);

  console.log("\n19. Disattivazione di un furgone e attrezzatura assegnata su quel furgone, in contemporanea (due ordini)");
  const eq19 = async (code: string, category: string) => {
    const r = await asAdmin2(`select public.create_equipment(${q(JSON.stringify({ operation_key: randomUUID(), code, name: code,
      category, status: "disponibile", daily_cost: 0 }))}::jsonb)->>'id';`);
    if (r.code !== 0) throw new Error(r.err);
    return r.out;
  };
  const off19 = (id: string) => `select public.set_equipment_active(${q(JSON.stringify({ operation_key: randomUUID(), id, active: false }))}::jsonb);`;
  const asg19 = (eq: string, veh: string) => `select public.register_assignment(${q(JSON.stringify({ operation_key: randomUUID(), equipment_id: eq,
    responsible_id: EMP_DAVIDE, vehicle_id: veh, site_id: null, note: "" }))}::jsonb);`;
  const onInactive = async () => Number(await ok("select count(*) from equipment x join equipment v on v.id = x.vehicle_id where not v.active;"));
  // a) prima la disattivazione (tiene il lock), poi l'assegnazione
  const van19a = (await eq19("CONC-24-VA", "veicoli")).trim();
  const tool19a = (await eq19("CONC-24-TA", "utensili")).trim();
  const [a19, b19] = await Promise.all([asAdmin2(hold(off19(van19a))), asAdmin2(asg19(tool19a, van19a), 300)]);
  check("disattivazione prima: l'assegnazione attende e riceve EC_STATO; nessuna attrezzatura su mezzo disattivato",
    ecode(a19) === "ok" && ecode(b19) === "EC_STATO" && b19.ms >= 900 && (await onInactive()) === 0, `${ecode(a19)} / ${ecode(b19)} (${b19.ms} ms)`);
  // b) prima l'assegnazione (tiene il lock), poi la disattivazione
  const van19b = (await eq19("CONC-24-VB", "veicoli")).trim();
  const tool19b = (await eq19("CONC-24-TB", "utensili")).trim();
  const [c19, d19] = await Promise.all([asAdmin2(hold(asg19(tool19b, van19b))), asAdmin2(off19(van19b), 300)]);
  check("assegnazione prima: la disattivazione attende e riceve EC_STATO; nessuna attrezzatura su mezzo disattivato",
    ecode(c19) === "ok" && ecode(d19) === "EC_STATO" && d19.ms >= 900 && (await onInactive()) === 0, `${ecode(c19)} / ${ecode(d19)} (${d19.ms} ms)`);
  await ddtScenarios(hold);
  await ddtOperazioniScenarios(hold);
}

// 20–23. DDT (0025): numerazione annuale, resi concorrenti, stessa chiave, ordine dei lock ----------------
async function ddtScenarios(hold: (sql: string, ms?: number) => string) {
  // Lo scenario 17 lascia attivo uno solo dei due titolari: si riattiva quello di prova (superuser, come il SQL Editor).
  await ok(`update profiles set role = 'admin', active = true where id = '${USERS.admin.profile}';`);
  const year = Number(await ok("select extract(year from (now() at time zone 'Europe/Rome'))::int;"));
  const counter = async () => Number(await ok(`select coalesce((select value from document_counters where organization_id = '${ORG}' and key = 'ddt:U' and year = ${year}), 0);`));
  const numbers = async () => (await ok(`select string_agg(number::text, ',' order by number) from ddt_documents where organization_id = '${ORG}' and direction = 'uscita' and year = ${year} and number is not null;`)).split(",").filter(Boolean).map(Number);
  const consecutive = (xs: number[]) => xs.every((x, i) => x === i + 1) && new Set(xs).size === xs.length;
  const party = { sender_name: "Impresa di prova", sender_address: "Via Prova 1", recipient_name: "Destinatario di prova", recipient_address: "Via Prova 2" };
  const draft = async () => {
    const id = randomUUID();
    await ok(`select public.save_ddt_draft(${q(JSON.stringify({ id, operation_key: randomUUID(), causale: "Conto lavorazione", ...party,
      lines: [{ code: "P-1", description: "Materiale di prova", quantity: 1, unit: "pz" }] }))}::jsonb);`, "admin");
    return id;
  };
  const issue = (id: string, key = randomUUID()) =>
    `select public.issue_ddt(${q(JSON.stringify({ id, confirm_no_stock: true, operation_key: key }))}::jsonb)::text;`;

  console.log("\n20. Emissioni DDT concorrenti da più sessioni, una annullata a metà dopo aver preso il numero");
  const c18 = await counter();
  const drafts = await Promise.all([0, 1, 2, 3, 4, 5, 6].map(() => draft()));
  const runs18 = await Promise.all([
    ...drafts.slice(0, 6).map((id, i) => psql(issue(id), "admin", i * 5)),
    psql(`begin;\n${issue(drafts[6])}\nselect 1/0;\ncommit;`, "admin", 2),
  ]);
  const nums18 = await numbers();
  check("6 emissioni riuscite, quella fallita dopo il numero non lascia traccia; nessun deadlock",
    runs18.slice(0, 6).every((r) => r.code === 0) && runs18[6].code !== 0, runs18.map(ecode).join(" / "));
  check("numeri 1..N consecutivi, senza buchi né doppioni; contatore = ultimo numero",
    (await counter()) === c18 + 6 && consecutive(nums18) && nums18.length === (await counter()), `${nums18.join(",")} · contatore ${await counter()}`);
  const draftLeft = Number(await ok(`select count(*) from ddt_documents where id = '${drafts[6]}' and status = 'bozza';`));
  check("la bozza della transazione fallita resta bozza, senza numero", draftLeft === 1);

  // Ricevimento con DDT del fornitore su una riga d'ordine aperta (4 unità), poi resi concorrenti.
  const row = (await ok(`select o.id || ',' || i.id from purchase_orders o join purchase_order_items i on i.order_id = o.id
      where o.organization_id = '${ORG}' and o.status in ('inviato','confermato','parzialmente_consegnato') and i.quantity - i.quantity_received >= 4
      order by i.id limit 1;`)).split(",");
  const today = await ok("select to_char((now() at time zone 'Europe/Rome')::date, 'YYYY-MM-DD');");
  const inId = JSON.parse(await ok(`select public.receive_purchase_order_ddt(${q(JSON.stringify({ order_id: row[0], warehouse_id: WH_CENTRAL,
    ddt_number: "CONC-25", ddt_date: today, lines: [{ item_id: row[1], quantity: 4 }], note: "", operation_key: randomUUID() }))}::jsonb)::text;`, "admin")).id as string;
  const inLine = await ok(`select id from ddt_lines where ddt_id = '${inId}';`);
  const ret = (qty: number, key = randomUUID()) => `select public.return_to_supplier(${q(JSON.stringify({ original_ddt_id: inId,
    lines: [{ original_line_id: inLine, quantity: qty }], return_reason: "difettoso", ...party, operation_key: key }))}::jsonb)::text;`;

  console.log("\n21. Due resi concorrenti sulla stessa riga che insieme superano il ricevuto");
  const [a19, b19] = await Promise.all([psql(hold(ret(3)), "admin"), psql(ret(3), "admin", 300)]);
  const returned = Number(await ok(`select coalesce(sum(l.quantity), 0) from ddt_lines l join ddt_documents d on d.id = l.ddt_id
      where l.original_line_id = '${inLine}' and d.status = 'emesso';`));
  check("uno riesce, l'altro attende il lock e riceve EC_DATI; reso totale ≤ ricevuto; numeri consecutivi",
    ecode(a19) === "ok" && ecode(b19) === "EC_DATI" && b19.ms >= 900 && returned === 3 && consecutive(await numbers()),
    `${ecode(a19)} / ${ecode(b19)} (${b19.ms} ms) · reso ${returned}`);

  console.log("\n22. Reinvii concorrenti dello stesso reso (stessa chiave)");
  const c20 = await counter();
  const k20 = randomUUID();
  const runs20 = await Promise.all([0, 1, 2].map((d) => psql(ret(0.5, k20), "admin", d * 3)));
  const res20 = runs20.map((r) => (r.code === 0 ? (JSON.parse(r.out) as { id: string; number: number; duplicate: boolean }) : null));
  check("un DDT solo: uno registra, gli altri «duplicato» con lo stesso numero; contatore +1; un solo scarico",
    res20.every(Boolean) && res20.filter((r) => !r!.duplicate).length === 1 && new Set(res20.map((r) => r!.number)).size === 1
      && (await counter()) === c20 + 1
      && Number(await ok(`select count(*) from stock_movements where operation_id = (select operation_id from ddt_documents where id = '${res20[0]?.id}');`)) === 1,
    runs20.map((r) => r.out || ecode(r)).join(" / "));

  console.log("\n23. Ordine dei lock: reso (mov: → ddt:), emissione (ddt:) e operazione di magazzino (mov:) insieme");
  const d21 = await draft();
  const prod = await ok(`select id from products where organization_id = '${ORG}' and sku = 'CEM-001';`);
  const carico = `select public.register_stock_operation(${q(JSON.stringify({ kind: "carico", operation_key: randomUUID(), to_warehouse_id: WH_CENTRAL,
    lines: [{ product_id: prod, quantity: 1 }] }))}::jsonb)->>'number';`;
  const runs21 = await Promise.all([psql(hold(issue(d21), 800), "admin"), psql(hold(ret(0.25), 800), "admin", 50), psql(carico, "admin", 100), psql(issue((await draft())), "admin", 150)]);
  check("nessun deadlock, tutte riescono, numeri ancora consecutivi, nessuna giacenza negativa",
    runs21.every((r) => r.code === 0) && consecutive(await numbers()) && (await negatives()) === 0, runs21.map(ecode).join(" / "));
  const lockOrder = Number(await ok(`select count(*) from pg_proc where pronamespace = 'public'::regnamespace
      and proname in ('return_to_supplier', 'cancel_ddt', 'receive_purchase_order_ddt')
      and substring(lower(prosrc) from '\\mbegin\\M\\s+([^;]*);') like 'perform pg_advisory_xact_lock(hashtext(''mov:''%';`));
  check("resi, annullamenti e ricevimenti con DDT prendono `mov:` come prima istruzione (poi `ddt:`)", lockOrder === 3, String(lockOrder));
}

async function ddtOperazioniScenarios(hold: (sql: string, ms?: number) => string) {
  const year = Number(await ok("select extract(year from (now() at time zone 'Europe/Rome'))::int;"));
  const numbers = async () => (await ok(`select string_agg(number::text, ',' order by number) from ddt_documents where organization_id = '${ORG}' and direction = 'uscita' and year = ${year} and number is not null;`)).split(",").filter(Boolean).map(Number);
  const consecutive = (xs: number[]) => xs.every((x, i) => x === i + 1) && new Set(xs).size === xs.length;
  const party = { sender_name: "Impresa di prova", sender_address: "Via Prova 1", recipient_name: "Impresa di prova", recipient_address: "Via Prova 1",
    causale: "Consegna a cantiere/commessa" };
  const prod = await ok(`select id from products where organization_id = '${ORG}' and sku = 'CEM-001';`);
  const site = await ok(`select id from sites where organization_id = '${ORG}' and code = 'CNT-001';`);
  const affida = async () => JSON.parse(await ok(`select public.register_stock_operation(${q(JSON.stringify({ kind: "affidamento", operation_key: randomUUID(),
    from_warehouse_id: WH_CENTRAL, site_id: site, lines: [{ product_id: prod, quantity: 1 }] }))}::jsonb)::text;`, "admin")).id as string;
  const save = (op: string, id = randomUUID(), key = randomUUID()) =>
    `select public.save_operation_ddt(${q(JSON.stringify({ id, operation_id: op, ...party, operation_key: key }))}::jsonb)::text;`;

  console.log("\n24. Due DDT concorrenti per la stessa operazione (id e chiavi diversi)");
  const op24 = await affida();
  const runs24 = await Promise.all([psql(hold(save(op24)), "admin"), psql(save(op24), "admin", 300)]);
  const active24 = Number(await ok(`select count(*) from ddt_documents where operation_id = '${op24}' and status <> 'annullato';`));
  check("uno crea la bozza, l'altro attende il lock e riceve EC_STATO; un solo DDT attivo",
    ecode(runs24[0]) === "ok" && ecode(runs24[1]) === "EC_STATO" && active24 === 1, `${ecode(runs24[0])} / ${ecode(runs24[1])} · attivi ${active24}`);

  console.log("\n25. Operazione + DDT emesso insieme a emissioni 0025 e DDT da operazione, da più sessioni");
  const withDdt = () => `select public.register_stock_operation_with_ddt(${q(JSON.stringify({ operation: { kind: "affidamento", operation_key: randomUUID(),
    from_warehouse_id: WH_CENTRAL, site_id: site, lines: [{ product_id: prod, quantity: 1 }] }, ddt: party, issue: true, operation_key: randomUUID() }))}::jsonb)::text;`;
  const ops25 = await Promise.all([affida(), affida()]);
  const ids25 = await Promise.all(ops25.map(async (op) => JSON.parse(await ok(save(op), "admin")).id as string));
  const issueOp = (id: string) => `select public.issue_operation_ddt(${q(JSON.stringify({ id, operation_key: randomUUID() }))}::jsonb)::text;`;
  const mov0 = Number(await ok("select count(*) from stock_movements;"));
  const runs25 = await Promise.all([psql(hold(withDdt(), 600), "admin"), psql(withDdt(), "admin", 50), psql(issueOp(ids25[0]), "admin", 100), psql(issueOp(ids25[1]), "admin", 150)]);
  const mov1 = Number(await ok("select count(*) from stock_movements;"));
  check("tutte riescono senza deadlock; numeri consecutivi; movimenti solo delle 2 nuove operazioni (nessun doppio scarico)",
    runs25.every((r) => r.code === 0) && consecutive(await numbers()) && mov1 === mov0 + 2 && (await negatives()) === 0,
    `${runs25.map(ecode).join(" / ")} · movimenti +${mov1 - mov0}`);
  const lockOrder = Number(await ok(`select count(*) from pg_proc where pronamespace = 'public'::regnamespace
      and proname = 'register_stock_operation_with_ddt'
      and substring(lower(prosrc) from '\\mbegin\\M\\s+([^;]*);') like 'perform pg_advisory_xact_lock(hashtext(''mov:''%';`));
  check("operazione + DDT prende `mov:` come prima istruzione (poi `ddt:`)", lockOrder === 1, String(lockOrder));

  // 0027/0028: API per l'ERP --------------------------------------------------------------------
  // Chiave finta generata a ogni esecuzione (nessuna credenziale nel repository); chiamate come anon, come PostgREST.
  const key = `ec_conc0027_${randomBytes(32).toString("base64url")}`;
  await ok(`insert into api_keys (organization_id, name, prefix, key_hash, scopes)
            values ('${ORG}', 'Concorrenza (test)', 'conc0027', sha256(convert_to(${q(key)}, 'UTF8')), '{read,write}');`);
  for (const [fn, body] of [["set_site_erp_code", { id: site, erp_code: "CONC-SITE" }], ["set_employee_erp_code", { id: EMP_GIUSEPPE, erp_code: "CONC-OP" }],
    ["set_api_writes", { enabled: true }]] as const) {
    await ok(`select public.${fn}(${q(JSON.stringify({ operation_key: randomUUID(), ...body }))}::jsonb);`, "admin");
  }
  const siteWh = await ok(`select public._site_warehouse('${ORG}', '${site}');`);
  const scarico = (event: string, qty: number) => `set role anon;\nselect public.api_v1_scarichi(${q(key)}, ${q(JSON.stringify({ event_id: event, product_id: prod, quantity: qty,
    site_code: "CONC-SITE", operator_code: "CONC-OP", warehouse: "commessa", occurred_at: "2026-12-16T10:00:00+01:00" }))}::jsonb)->>'status';`;
  const stockSite = async () => Number(await ok(`select public._stock_of('${prod}', '${siteWh}');`));
  // Porta la giacenza del magazzino del cantiere a 5.
  const s0 = await stockSite();
  if (s0 < 5) {
    await ok(`select public.register_stock_operation(${q(JSON.stringify({ kind: "affidamento", operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL,
      to_warehouse_id: siteWh, lines: [{ product_id: prod, quantity: 5 - s0 }] }))}::jsonb);`, "admin");
  }

  console.log("\n26. API ERP: 8 invii paralleli con lo stesso event_id");
  const ev26 = `CONC-${randomUUID()}`;
  const mv26 = Number(await ok("select count(*) from stock_movements;"));
  const runs26 = await Promise.all(Array.from({ length: 8 }, (_, i) => psql(scarico(ev26, 1), null, i * 10)));
  const st26 = runs26.map((r) => r.out).sort();
  const mv26b = Number(await ok("select count(*) from stock_movements;"));
  check("un solo 201, gli altri 200 (stesso risultato), un solo movimento", st26.filter((x) => x === "201").length === 1 && st26.filter((x) => x === "200").length === 7
    && mv26b === mv26 + 1, `${st26.join(",")} · movimenti +${mv26b - mv26}`);

  console.log("\n27. API ERP: 6 scarichi paralleli da 2 su una giacenza di 4");
  const runs27 = await Promise.all(Array.from({ length: 6 }, (_, i) => psql(scarico(`CONC-${randomUUID()}`, 2), null, i * 10)));
  const st27 = runs27.map((r) => r.out);
  check("esattamente 2 registrati, 4 rifiutati con 422, giacenza 0 e mai negativa",
    st27.filter((x) => x === "201").length === 2 && st27.filter((x) => x === "422").length === 4 && (await stockSite()) === 0 && (await negatives()) === 0, st27.join(","));

  console.log("\n28. Cursore dei movimenti e ordine di commit");
  const reader = (after: number) => `set role anon;\nselect coalesce(string_agg((m->>'seq') || ':' || (m->>'type'), ',' order by (m->>'seq')::bigint), '')
    from jsonb_array_elements(public.api_v1_movimenti(${q(key)}, ${after}, 500)->'body'->'data') m;`;
  const before28 = Number(await ok(`select coalesce(max(seq), 0) from stock_movements where organization_id = '${ORG}';`));
  await ok(`select public.register_stock_operation(${q(JSON.stringify({ kind: "affidamento", operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL,
    to_warehouse_id: siteWh, lines: [{ product_id: prod, quantity: 1 }] }))}::jsonb);`, "admin");
  const base28 = Number(await ok(`select coalesce(max(seq), 0) from stock_movements where organization_id = '${ORG}';`));
  const carico28 = `select public.register_stock_operation(${q(JSON.stringify({ kind: "carico", operation_key: randomUUID(), to_warehouse_id: WH_CENTRAL,
    lines: [{ product_id: prod, quantity: 1 }] }))}::jsonb)->>'number';`;
  const [a28, b28, mid28] = await Promise.all([
    psql(`begin;\n${scarico(`CONC-${randomUUID()}`, 1)}\nselect pg_sleep(1.5);\ncommit;`),
    psql(carico28, "admin", 300),
    psql(reader(base28), null, 800),
  ]);
  const after28 = await ok(reader(base28));
  const seqs = after28.split(",").filter(Boolean).map((x) => ({ seq: Number(x.split(":")[0]), type: x.split(":")[1] }));
  check("mentre lo scarico non è confermato il lettore non vede nulla e il carico concorrente aspetta il lock",
    a28.code === 0 && b28.code === 0 && mid28.out === "" && b28.ms >= 1000, `lettura intermedia «${mid28.out}» · attesa carico ${b28.ms} ms · ${before28}`);
  check("dopo i commit: scarico prima del carico in seq, nessun buco dal cursore",
    seqs.length === 2 && seqs[0].type === "scarico_cantiere" && seqs[1].type !== "scarico_cantiere" && seqs[0].seq < seqs[1].seq, after28);

  console.log("\n28b. API ERP (0029): 6 scarichi «auto» paralleli da 2 sul furgone dell'operatore con giacenza 4");
  const WH_FUR = "de000000-0005-4000-8000-000000000003";
  // Articolo che l'operatore non ha in nessuna provenienza (le prove precedenti lasciano squadre con giacenza),
  // con almeno 4 nel magazzino centrale: lo si affida solo al furgone.
  const prod28 = await ok(`select p.id from products p where p.organization_id = '${ORG}' and p.active and p.unit <> 'kg'
      and not exists (select 1 from public._api_operator_sources('${ORG}', '${site}', '${EMP_GIUSEPPE}', p.id))
      and public._stock_of(p.id, '${WH_CENTRAL}') >= 4 order by p.sku limit 1;`);
  const stockFur = async () => Number(await ok(`select public._stock_of('${prod28}', '${WH_FUR}');`));
  await ok(`select public.register_stock_operation(${q(JSON.stringify({ kind: "affidamento", operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL,
    to_warehouse_id: WH_FUR, lines: [{ product_id: prod28, quantity: 4 }] }))}::jsonb);`, "admin");
  const auto = (event: string, qty: number) => `set role anon;\nselect public.api_v1_scarichi(${q(key)}, ${q(JSON.stringify({ event_id: event, product_id: prod28, quantity: qty,
    site_code: "CONC-SITE", operator_code: "CONC-OP", occurred_at: "2026-12-16T10:00:00+01:00" }))}::jsonb)->>'status';`;
  const runs28b = await Promise.all(Array.from({ length: 6 }, (_, i) => psql(auto(`CONC-${randomUUID()}`, 2), null, i * 10)));
  const st28b = runs28b.map((r) => r.out);
  const erpOps = Number(await ok(`select count(*) from stock_operations o join stock_movements m on m.operation_id = o.id
      where o.origin = 'erp' and m.product_id = '${prod28}' and m.from_warehouse_id = '${WH_FUR}' and o.erp->>'operator_code' = 'CONC-OP';`));
  check("esattamente 2 registrati dal furgone, 4 rifiutati con 422, furgone a 0 e mai negativo, origine ERP sulle operazioni",
    prod28 !== "" && st28b.filter((x) => x === "201").length === 2 && st28b.filter((x) => x === "422").length === 4 && (await stockFur()) === 0
      && erpOps === 2 && (await negatives()) === 0, `${st28b.join(",")} · furgone ${await stockFur()} · operazioni ERP ${erpOps}`);

  console.log("\n28c. API ERP (0032): commesse in bozza, 8 invii paralleli con lo stesso event_id e 6 con lo stesso site_code");
  const ckey = `ec_conc0032_${randomBytes(32).toString("base64url")}`;
  await ok(`insert into api_keys (organization_id, name, prefix, key_hash, scopes)
            values ('${ORG}', 'Concorrenza commesse (test)', 'conc0032', sha256(convert_to(${q(ckey)}, 'UTF8')), '{commesse:write}');`);
  const commessa = (event: string, code: string) => `set role anon;\nselect public.api_v1_commesse(${q(ckey)}, ${q(JSON.stringify({ event_id: event,
    site_code: code, name: "Commessa concorrenza (prova)", client: "Cliente di prova", address: "Via Prova 1", city: "Città di prova" }))}::jsonb)->>'status';`;
  const code28c = `CONC32-${randomBytes(4).toString("hex").toUpperCase()}`;
  const ev28c = `CONC32-${randomUUID()}`;
  const runs28c = await Promise.all(Array.from({ length: 8 }, (_, i) => psql(commessa(ev28c, code28c), null, i * 10)));
  const st28c = runs28c.map((r) => r.out).sort();
  const n28c = Number(await ok(`select count(*) from sites where organization_id = '${ORG}' and erp_code = '${code28c}';`));
  check("stesso event_id: un solo 201, gli altri 200, una sola commessa", st28c.filter((x) => x === "201").length === 1
    && st28c.filter((x) => x === "200").length === 7 && n28c === 1, `${st28c.join(",")} · commesse ${n28c}`);
  const code28d = `CONC32-${randomBytes(4).toString("hex").toUpperCase()}`;
  const runs28d = await Promise.all(Array.from({ length: 6 }, (_, i) => psql(commessa(`CONC32-${randomUUID()}`, code28d), null, i * 10)));
  const st28d = runs28d.map((r) => r.out).sort();
  const n28d = Number(await ok(`select count(*) from sites where organization_id = '${ORG}' and erp_code = '${code28d}';`));
  const codes = Number(await ok(`select count(*) - count(distinct code) from sites where organization_id = '${ORG}';`));
  check("stesso site_code con event_id diversi: un solo 201, gli altri 409, una sola commessa, codici interni unici",
    st28d.filter((x) => x === "201").length === 1 && st28d.filter((x) => x === "409").length === 5 && n28d === 1 && codes === 0,
    `${st28d.join(",")} · commesse ${n28d}`);

  console.log("\n29. Guardia 0028 su PostgreSQL 16");
  const direct = await psql(`insert into stock_movements (organization_id, product_id, quantity, type, to_warehouse_id, source_type, operation_key)
    values ('${ORG}', '${prod}', 1, 'carico_iniziale', '${WH_CENTRAL}', 'manuale', 'guardia-pg16-${randomUUID()}');`);
  check("insert diretto senza lock, anche da superuser → EC_INTERNO", ecode(direct) === "EC_INTERNO", ecode(direct));

  console.log("\n30. Costo della guardia 0028: import iniziale di 300 righe (misura, transazioni annullate)");
  const skus = Array.from({ length: 300 }, (_, i) => `BENCH-${String(i + 1).padStart(3, "0")}`);
  const body30 = JSON.stringify({ warehouse_id: WH_DEPOSITO, operation_key: `import:inventario:${WH_DEPOSITO}`,
    articles: skus.map((sku, i) => ({ sku, name: `Articolo di prova ${i + 1}`, unit: "pz", min_stock: 0, unit_cost: 1, supplier_id: null, category: "Prova prestazioni", subcategory: "", location_path: [] })),
    lines: skus.map((sku) => ({ sku, quantity: "10" })) });
  const timed = async (guard: boolean) => Number(await ok(`begin;
    ${guard ? "" : "alter table stock_movements disable trigger stock_movements_00_lock;"}
    select set_config('request.jwt.claim.sub', '${USERS.admin.auth}', true);
    set local role authenticated;
    create temp table if not exists t30 (t timestamptz) on commit drop;
    insert into t30 values (clock_timestamp());
    select public.import_initial_inventory_v2(${q(body30)}::jsonb) is not null;
    select round(extract(epoch from clock_timestamp() - (select t from t30)) * 1000, 1);
    rollback;`).then((o) => o.split("\n").pop()));
  const t30: Record<string, number[]> = { senza: [], con: [] };
  for (let i = 0; i < 7; i++) { t30.senza.push(await timed(false)); t30.con.push(await timed(true)); }
  const med = (a: number[]) => [...a].sort((x, y) => x - y)[3];
  const still = Number(await ok("select count(*) from pg_trigger where tgname = 'stock_movements_00_lock' and tgenabled = 'O';"));
  console.log(`  senza guardia: mediana ${med(t30.senza)} ms [${t30.senza.join(", ")}]`);
  console.log(`  con guardia:   mediana ${med(t30.con)} ms [${t30.con.join(", ")}]`);
  console.log(`  differenza: ${(med(t30.con) - med(t30.senza)).toFixed(1)} ms (${(((med(t30.con) - med(t30.senza)) / med(t30.senza)) * 100).toFixed(1)}%)`);
  check("misura completata, nessun dato rimasto e guardia di nuovo attiva", still === 1 && Number(await ok("select count(*) from products where sku like 'BENCH-%';")) === 0);
}

main()
  .catch((e) => {
    console.error("Verifica interrotta:", (e as Error).message);
    failed++;
  })
  .finally(() => {
    try {
      runPg("pg_ctl", ["-D", join(dir, "data"), "-m", "fast", "-w", "stop"]);
    } catch {
      /* già fermo */
    }
    rmSync(dir, { recursive: true, force: true });
    console.log(`\n${passed} controlli superati, ${failed} falliti (PostgreSQL 16 reale)`);
    process.exit(failed > 0 ? 1 : 0);
  });
