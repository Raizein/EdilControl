/**
 * Prova del BACKUP e del RIPRISTINO su PostgreSQL 16 REALE (non PGlite): cluster temporaneo, migrazioni, avvio con dati
 * FINTI, inventario iniziale finto, poi gli script di `scripts/backup/` eseguiti davvero (pg_dump, age, rsync).
 *
 * Uso:  npm run db:verify:backup
 * Richiede: PostgreSQL 16 (come db:verify:concurrency), age, flock, sha256sum; rsync per la prova della seconda copia
 * (se manca, quel gruppo è dichiarato «NON PROVATO» e non conta come superato).
 *
 * Limiti: non è Supabase (nessun Auth, pooler, rete reale); la destinazione del ripristino è un PostgreSQL semplice con
 * ruoli e schema `auth` simulati, non un progetto Supabase. Nessuna password o chiave vera: tutto generato qui.
 */
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { SUPABASE_DEFAULT_GRANTS, SUPABASE_STUBS, migrationFiles, readMigration } from "./lib/pglite-supabase";
import { buildImportInput, decodeCsvBytes, importPayload, parseCsv, validateArticles, validateInventory } from "../src/features/inventory/import-csv";
import type { Warehouse } from "../src/types/domain";

const BIN = process.env.PG16_BIN ?? "/usr/lib/postgresql/16/bin";
const PORT = 54329;
const ROOT = process.cwd();
const SCRIPTS = join(ROOT, "scripts", "backup");
let passed = 0;
let failed = 0;
let notTried = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
}
const need = (cmd: string) => spawnSync("sh", ["-c", `command -v ${cmd}`]).status === 0;

if (!existsSync(join(BIN, "initdb"))) {
  console.warn(`PostgreSQL 16 non trovato in ${BIN}: verifica del backup NON eseguita.`);
  process.exit(2);
}
for (const c of ["age", "age-keygen", "flock", "sha256sum"]) {
  if (!need(c)) {
    console.warn(`Manca '${c}': verifica del backup NON eseguita.`);
    process.exit(2);
  }
}

const dir = mkdtempSync(join(tmpdir(), "edil-backup-"));
const asRoot = process.getuid?.() === 0;
const runPg = (cmd: string, args: string[]) => {
  const r = asRoot ? spawnSync("runuser", ["-u", "postgres", "--", join(BIN, cmd), ...args], { encoding: "utf8" }) : spawnSync(join(BIN, cmd), args, { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${cmd}: ${r.stderr || r.stdout}`);
  return r.stdout;
};
const url = (db: string, password = "") => `postgresql://postgres${password ? ":" + password : ""}@/${db}?host=${dir}&port=${PORT}`;

/** Esegue SQL con psql; `who` imposta l'utente applicativo come in db:verify. */
function psql(db: string, sql: string, who: string | null = null): { code: number; out: string; err: string } {
  const prefix = who ? `do $$ begin perform set_config('request.jwt.claim.sub', '${who}', false); end $$;\nset role authenticated;\n` : "";
  const r = spawnSync(join(BIN, "psql"), ["-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", url(db)], { input: prefix + sql, encoding: "utf8", env: { ...process.env, PGOPTIONS: "-c client_min_messages=warning" } });
  return { code: r.status ?? -1, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
}
const ok = (db: string, sql: string, who: string | null = null) => {
  const r = psql(db, sql, who);
  if (r.code !== 0) throw new Error(`${sql.slice(0, 100)}… → ${r.err}`);
  return r.out;
};

// ---------------------------------------------------------------------------------------------------------------------------------
const AUTH = { titolare: "b0000000-0000-4000-8000-000000000001", operaio: "b0000000-0000-4000-8000-000000000003" };
const SECRET = "SEGRETO-DI-PROVA-1234";
const work = join(dir, "work");
mkdirSync(work);
const backupDir = join(work, "backup");
const alertsFile = join(work, "alerts.txt");
const identity = join(work, "chiave-privata.txt");
const wrongIdentity = join(work, "chiave-sbagliata.txt");
const keygen = (file: string) => {
  const r = spawnSync("age-keygen", ["-o", file], { encoding: "utf8" });
  const text = `${r.stdout}\n${r.stderr}\n${readFileSync(file, "utf8")}`;
  return /public key:\s*(age1[a-z0-9]+)/.exec(text)![1];
};
const recipient = keygen(identity);
keygen(wrongIdentity);

const baseEnv: Record<string, string | undefined> = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  PG_BIN: BIN,
  BACKUP_ENV_FILE: join(work, "non-esiste.env"),
  BACKUP_DIR: backupDir,
  BACKUP_DATABASE_URL: url("edil", SECRET),
  BACKUP_AGE_RECIPIENT: recipient,
  BACKUP_AUTH_TABLES: "auth.users",
  BACKUP_ALERT_CMD: `printf '%s | %s\\n' "$ALERT_SUBJECT" "$ALERT_BODY" >> '${alertsFile}'`,
};
type Run = { code: number; out: string };
const sh = (script: string, args: string[] = [], env: Record<string, string | undefined> = {}): Run => {
  const r = spawnSync("bash", [join(SCRIPTS, script), ...args], { env: { ...baseEnv, ...env } as unknown as NodeJS.ProcessEnv, encoding: "utf8" });
  return { code: r.status ?? -1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ls = (sub: string, ext = ".sha256") => (existsSync(join(backupDir, sub)) ? readdirSync(join(backupDir, sub)).filter((f) => f.endsWith(ext)).sort() : []);
const alerts = () => (existsSync(alertsFile) ? readFileSync(alertsFile, "utf8") : "");
const fix = (n: string) => parseCsv(decodeCsvBytes(readFileSync(join(ROOT, "tests", "fixtures", n))).text, ";");

/** Destinazione vuota: stesso schema minimo di un progetto Supabase nuovo (ruoli, schema auth, privilegi predefiniti). */
function prepareTarget(db: string) {
  const r = spawnSync(join(BIN, "psql"), ["-X", "-q", "-h", dir, "-p", String(PORT), "-U", "postgres", "-d", "postgres", "-c", `create database ${db}`], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  ok(db, `create schema auth; create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;
    create schema storage; create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    ${SUPABASE_DEFAULT_GRANTS}`);
}
const tablesIn = (db: string) => Number(ok(db, "select count(*) from information_schema.tables where table_schema = 'public'"));
/** Permessi su tabelle e funzioni del progetto (le funzioni di pgcrypto appartengono all'estensione, non al dump di public). */
const privList = (db: string) => ok(db, `select x from (
  select 'tabella ' || table_name || ' ' || grantee || ' ' || privilege_type as x from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon','authenticated','service_role')
  union all select 'funzione ' || routine_name || ' ' || grantee || ' ' || privilege_type from information_schema.role_routine_grants
    where routine_schema = 'public' and grantee in ('anon','authenticated','service_role')
      and routine_name not in (select p.proname from pg_proc p join pg_depend d on d.objid = p.oid and d.deptype = 'e' where p.pronamespace = 'public'::regnamespace)
  union all select 'colonna ' || table_name || '.' || column_name || ' ' || grantee || ' ' || privilege_type from information_schema.column_privileges
    where table_schema = 'public' and grantee in ('anon','authenticated','service_role') and table_name not in (select table_name from information_schema.role_table_grants where table_schema = 'public' and grantee = column_privileges.grantee and privilege_type = column_privileges.privilege_type)) y order by x`).split("\n");
const privDiff = (a: string[], b: string[]) => [...a.filter((x) => !b.includes(x)).map((x) => `solo originale: ${x}`), ...b.filter((x) => !a.includes(x)).map((x) => `solo ripristinato: ${x}`)];

async function main() {
  console.log(`Cluster PostgreSQL 16 temporaneo in ${dir}`);
  if (asRoot) spawnSync("chown", ["-R", "postgres:postgres", dir]);
  runPg("initdb", ["-D", join(dir, "data"), "-U", "postgres", "--auth=trust", "-E", "UTF8", "--locale=C.UTF-8"]);
  runPg("pg_ctl", ["-D", join(dir, "data"), "-o", `-p ${PORT} -k ${dir} -c listen_addresses=''`, "-w", "-l", join(dir, "log.txt"), "start"]);
  mkdirSync(work, { recursive: true });
  if (asRoot) spawnSync("chmod", ["-R", "a+rwX", dir]);
  const created = spawnSync(join(BIN, "psql"), ["-X", "-q", "-h", dir, "-p", String(PORT), "-U", "postgres", "-d", "postgres", "-c", "create database edil"], { encoding: "utf8" });
  if (created.status !== 0) throw new Error(created.stderr);
  console.log(`PostgreSQL ${ok("edil", "show server_version")}`);

  console.log("\n1. Database di partenza: migrazioni, avvio (dati finti) e inventario iniziale finto");
  ok("edil", SUPABASE_STUBS);
  ok("edil", SUPABASE_DEFAULT_GRANTS);
  for (const f of migrationFiles()) ok("edil", readMigration(f));
  for (const [k, id] of Object.entries(AUTH)) ok("edil", `insert into auth.users (id, email) values ('${id}', '${k}@esempio.invalid')`);
  const f01 = readFileSync(join(ROOT, "supabase", "avvio", "01-azienda-e-titolare.sql"), "utf8")
    .replace("<<NOME_AZIENDA>>", "Impresa Prova S.r.l.").replace("<<NOME_E_COGNOME_DEL_TITOLARE>>", "Titolare di Prova").replace("<<EMAIL_DEL_TITOLARE>>", "titolare@esempio.invalid");
  ok("edil", f01);
  const wh = ok("edil", "select id || '|' || name || '|' || code from warehouses where kind = 'principale'").split("|");
  const warehouse = { id: wh[0], name: wh[1], code: wh[2] } as Warehouse;
  const empty = { products: [], suppliers: [], movements: [] };
  const arts = validateArticles(empty, fix("inventario-finto-articoli-ok.csv"), warehouse);
  const inv = validateInventory(empty, fix("inventario-finto-quantita-ok.csv"), warehouse, arts.rows);
  const payload = importPayload(buildImportInput(warehouse, arts.rows, inv.rows));
  const imp = ok("edil", `select public.import_initial_inventory('${JSON.stringify(payload).replace(/'/g, "''")}'::jsonb)`, AUTH.titolare);
  check("inventario iniziale finto caricato", /"created_products": 5|"created_products":5/.test(imp), imp.slice(0, 120));
  const src = (db = "edil") => ({
    movements: Number(ok(db, "select count(*) from stock_movements")),
    products: Number(ok(db, "select count(*) from products")),
    stock: ok(db, "select string_agg(p.sku || '=' || s.quantity::numeric(14,3), ',' order by p.sku) from public.stock_levels() s join products p on p.id = s.product_id", AUTH.titolare),
  });
  const before = src();
  check("4 movimenti e 5 articoli nel database di partenza", before.movements === 4 && before.products === 5, JSON.stringify(before));

  console.log("\n2. Backup");
  const b1 = sh("edilcontrol-backup.sh");
  check("il backup riesce (codice 0)", b1.code === 0, b1.out.trim().split("\n").slice(-3).join(" / "));
  const sets1 = ls("recent");
  check("un set completo in recent/, uno in daily/, nessuno in weekly/ (oggi non è domenica) o uno in weekly/ (se lo è)", sets1.length === 1 && ls("daily").length === 1 && ls("weekly").length === (new Date().getUTCDay() === 0 ? 1 : 0));
  const name1 = sets1[0]?.replace(/\.sha256$/, "") ?? "";
  const files = readdirSync(join(backupDir, "recent")).filter((f) => f.startsWith(name1));
  check("file del set: .dump.age, .auth.dump.age, .meta, .sha256", ["dump.age", "auth.dump.age", "meta", "sha256"].every((e) => files.includes(`${name1}.${e}`)), files.join(", "));
  const all = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(join(d, e.name)) : [join(d, e.name)]));
  check("nessun dump in chiaro sul disco (solo .age) e nessuna cartella temporanea", !all(backupDir).some((f) => /\.dump$/.test(f) || /\.tmp/.test(f)));
  const raw = readFileSync(join(backupDir, "recent", `${name1}.dump.age`));
  check("il file cifrato non contiene dati leggibili (codici articolo, nome azienda)", !raw.includes("ESE-101") && !raw.includes("Impresa Prova") && !raw.includes("PostgreSQL database dump"));
  check("la chiave sbagliata non decifra", spawnSync("age", ["-d", "-i", wrongIdentity, join(backupDir, "recent", `${name1}.dump.age`)]).status !== 0);
  const meta1 = readFileSync(join(backupDir, "recent", `${name1}.meta`), "utf8");
  check("meta: righe per tabella, impronta del registro (4 movimenti), struttura e utenti", /TABLE\|stock_movements\|4/.test(meta1) && /^LEDGER\|4\|[0-9a-f]{32}$/m.test(meta1) && /^STRUCT\|triggers=\d+;functions=\d+;policies=\d+$/m.test(meta1) && /AUTHUSERS\|2/.test(meta1), meta1.split("\n").filter((l) => /LEDGER|STRUCT/.test(l)).join(" ; "));
  check("last-success scritto", existsSync(join(backupDir, "last-success")));
  check("la password del database non compare nei log né negli avvisi", !readFileSync(join(backupDir, "backup.log"), "utf8").includes(SECRET) && !b1.out.includes(SECRET) && !alerts().includes(SECRET));
  check("la cartella dei backup è riservata (700)", (statSync(backupDir).mode & 0o777) === 0o700);

  // Nuovi movimenti dopo il primo backup, poi un secondo backup.
  const prod = ok("edil", "select id from products where sku = 'ESE-101'");
  ok("edil", `select public.register_stock_operation('${JSON.stringify({ kind: "rettifica", operation_key: randomUUID(), from_warehouse_id: warehouse.id, adjustment: "aumento", reason: "Differenza inventario", lines: [{ product_id: prod, quantity: 5 }] })}'::jsonb)`, AUTH.titolare);
  await sleep(1100);
  const b2 = sh("edilcontrol-backup.sh");
  const sets2 = ls("recent");
  check("secondo backup: ora ci sono 2 set in recent/ e uno solo in daily/ (l'ultimo del giorno)", b2.code === 0 && sets2.length === 2 && ls("daily").length === 1 && ls("daily")[0] === sets2[1], `${sets2.length} / ${ls("daily").join(",")}`);
  const after = src();
  check("il database ora ha 5 movimenti", after.movements === 5);

  console.log("\n3. Ripristino su database vuoto");
  prepareTarget("restore1");
  check("la destinazione è vuota", tablesIn("restore1") === 0);
  const set1 = join(backupDir, "recent", name1);
  const r1 = sh("edilcontrol-restore.sh", ["--set", set1, "--identity", identity], { RESTORE_DATABASE_URL: url("restore1") });
  check("il ripristino del primo backup riesce e si dichiara verificato", r1.code === 0 && /Ripristino completato e verificato/.test(r1.out), r1.out.trim().split("\n").slice(-3).join(" / "));
  const restored = src("restore1");
  check("dati ripristinati = quelli del momento del primo backup (4 movimenti, 5 articoli, stesse giacenze)", restored.movements === 4 && restored.products === 5 && restored.stock === before.stock, `${restored.movements} / ${restored.stock}`);
  check("gli utenti collegati al profilo sono tornati (il titolare entra: la giacenza si legge)", restored.stock.length > 0 && Number(ok("restore1", "select count(*) from profiles where user_id is not null")) === 1);
  const pd = privDiff(privList("edil"), privList("restore1"));
  check("i permessi (tabelle, colonne e funzioni per anon/authenticated/service_role) sono identici all'originale", pd.length === 0, `${privList("edil").length} voci; ${pd.filter((x) => x.startsWith("solo ripristinato")).slice(0, 12).join(" | ")} || ${pd.filter((x) => x.startsWith("solo originale") && !x.includes("colonna")).slice(0, 8).join(" | ")}`);
  const upd = psql("restore1", "update stock_movements set quantity = quantity + 1");
  check("nel ripristinato il registro resta immutabile (UPDATE rifiutato anche al proprietario)", upd.code !== 0 && /immutabile/.test(upd.err), upd.err.slice(0, 120));
  const again = ok("restore1", `select public.import_initial_inventory('${JSON.stringify(payload).replace(/'/g, "''")}'::jsonb)`, AUTH.titolare);
  check("l'inventario iniziale già fatto è riconosciuto anche dopo il ripristino (duplicate)", /"duplicate": true|"duplicate":true/.test(again), again.slice(0, 100));
  check("l'operatore non titolare non vede il registro (RLS ripristinata)", Number(ok("restore1", "select count(*) from stock_movements", AUTH.operaio)) === 0);

  const nonEmpty = sh("edilcontrol-restore.sh", ["--set", set1, "--identity", identity], { RESTORE_DATABASE_URL: url("restore1") });
  check("su un database NON vuoto il ripristino è rifiutato e non tocca nulla", nonEmpty.code !== 0 && /NON è vuota/.test(nonEmpty.out) && src("restore1").movements === 4);
  const prodUrl = sh("edilcontrol-restore.sh", ["--set", set1, "--identity", identity], { RESTORE_DATABASE_URL: baseEnv.BACKUP_DATABASE_URL });
  check("sul database di produzione il ripristino è rifiutato", prodUrl.code !== 0 && /produzione/.test(prodUrl.out));

  prepareTarget("restore2");
  const r2 = sh("edilcontrol-restore.sh", ["--set", join(backupDir, "recent", sets2[1].replace(/\.sha256$/, "")), "--identity", identity], { RESTORE_DATABASE_URL: url("restore2") });
  check("il secondo backup (più recente) ripristina i 5 movimenti", r2.code === 0 && src("restore2").movements === 5);

  prepareTarget("restore3");
  const tampered = join(work, "tampered");
  mkdirSync(tampered);
  for (const f of readdirSync(join(backupDir, "recent")).filter((x) => x.startsWith(name1))) writeFileSync(join(tampered, f), readFileSync(join(backupDir, "recent", f)));
  const bytes = readFileSync(join(tampered, `${name1}.dump.age`));
  bytes[bytes.length - 10] ^= 0xff;
  writeFileSync(join(tampered, `${name1}.dump.age`), bytes);
  const rt = sh("edilcontrol-restore.sh", ["--set", join(tampered, name1), "--identity", identity], { RESTORE_DATABASE_URL: url("restore3") });
  check("un file alterato di un byte è rifiutato prima di toccare il database", rt.code !== 0 && /danneggiati/.test(rt.out) && tablesIn("restore3") === 0);
  const rw = sh("edilcontrol-restore.sh", ["--set", set1, "--identity", wrongIdentity], { RESTORE_DATABASE_URL: url("restore3") });
  check("con la chiave sbagliata il ripristino si ferma e il database resta vuoto", rw.code !== 0 && /Decifratura non riuscita/.test(rw.out) && tablesIn("restore3") === 0);
  const noMeta = join(work, "senza-meta");
  mkdirSync(noMeta);
  for (const f of readdirSync(join(backupDir, "recent")).filter((x) => x.startsWith(name1) && !x.endsWith(".meta"))) writeFileSync(join(noMeta, f), readFileSync(join(backupDir, "recent", f)));
  const rn = sh("edilcontrol-restore.sh", ["--set", join(noMeta, name1), "--identity", identity], { RESTORE_DATABASE_URL: url("restore3") });
  check("un set incompleto (manca il .meta) è rifiutato", rn.code !== 0 && /File mancante/.test(rn.out) && tablesIn("restore3") === 0);
  const rcorr = sh("edilcontrol-restore.sh", ["--set", set1, "--identity", identity, "--no-auth"], { RESTORE_DATABASE_URL: url("restore3") });
  check("--no-auth su una destinazione senza gli stessi utenti: si ferma senza scrivere nulla e spiega perché", rcorr.code !== 0 && /nulla è stato scritto/.test(rcorr.out) && /--no-auth/.test(rcorr.out) && tablesIn("restore3") === 0, rcorr.out.trim().split("\n").slice(-2).join(" / "));
  ok("restore3", `insert into auth.users (id, email) values ('${AUTH.titolare}', 't@esempio.invalid'), ('${AUTH.operaio}', 'o@esempio.invalid')`);
  const rcorr2 = sh("edilcontrol-restore.sh", ["--set", set1, "--identity", identity, "--no-auth"], { RESTORE_DATABASE_URL: url("restore3") });
  check("--no-auth su una destinazione che ha già gli stessi utenti riesce", rcorr2.code === 0 && src("restore3").movements === 4, rcorr2.out.trim().split("\n").slice(-2).join(" / "));

  console.log("\n4. Errori e avvisi");
  const okSets = ls("recent").length;
  const lastBefore = readFileSync(join(backupDir, "last-success"), "utf8");
  const badDb = sh("edilcontrol-backup.sh", [], { BACKUP_DATABASE_URL: url("non_esiste", SECRET) });
  check("database irraggiungibile: uscita ≠ 0 e avviso «BACKUP NON RIUSCITO»", badDb.code !== 0 && /BACKUP NON RIUSCITO/.test(alerts()));
  check("…nessun set a metà, last-success invariato, cartella temporanea tolta, password non scritta", ls("recent").length === okSets && readFileSync(join(backupDir, "last-success"), "utf8") === lastBefore && !readdirSync(backupDir).some((f) => f.startsWith(".tmp-")) && !alerts().includes(SECRET) && !badDb.out.includes(SECRET));
  const noKey = sh("edilcontrol-backup.sh", [], { BACKUP_AGE_RECIPIENT: "" });
  check("senza chiave di cifratura il backup NON parte (mai un dump in chiaro)", noKey.code !== 0 && ls("recent").length === okSets && !all(backupDir).some((f) => /\.dump$/.test(f)));
  const envFile = join(work, "backup.env");
  writeFileSync(envFile, "BACKUP_DIR=/tmp/x\n");
  chmodSync(envFile, 0o644);
  const openEnv = sh("edilcontrol-backup.sh", [], { BACKUP_ENV_FILE: envFile });
  check("un file di variabili leggibile da altri (644) è rifiutato", openEnv.code !== 0 && /deve essere 600/.test(openEnv.out));
  const lockHolder = spawn("bash", ["-c", `exec 9>'${join(backupDir, ".lock")}'; flock -n 9; sleep 4`]);
  await sleep(500);
  const locked = sh("edilcontrol-backup.sh");
  lockHolder.kill();
  check("con un backup già in corso il secondo non parte", locked.code !== 0 && /ancora in corso/.test(locked.out));
  await sleep(300);

  const chkOk = sh("edilcontrol-backup-check.sh");
  check("controllo: ok se l'ultimo backup è recente", chkOk.code === 0, chkOk.out.trim().split("\n").pop());
  const lastFile = join(backupDir, "last-success");
  const savedLast = readFileSync(lastFile, "utf8");
  writeFileSync(lastFile, `${Math.floor(Date.now() / 1000) - 30 * 3600}\nvecchio\n`);
  const a0 = alerts().length;
  const chkOld = sh("edilcontrol-backup-check.sh");
  check("controllo: avvisa se l'ultimo backup ha più di 26 ore", chkOld.code !== 0 && /ore fa \(limite 26\)/.test(alerts().slice(a0)));
  writeFileSync(lastFile, savedLast);
  const latestFile = join(backupDir, "recent", `${ls("recent").pop()!.replace(/\.sha256$/, "")}.dump.age`);
  const goodBytes = readFileSync(latestFile);
  const badBytes = Buffer.from(goodBytes);
  badBytes[badBytes.length - 5] ^= 0xff;
  writeFileSync(latestFile, badBytes);
  const a1 = alerts().length;
  const chkBad = sh("edilcontrol-backup-check.sh");
  check("controllo: avvisa se l'ultimo set è danneggiato (sha256)", chkBad.code !== 0 && /sha256/.test(alerts().slice(a1)));
  writeFileSync(latestFile, goodBytes);
  const a2 = alerts().length;
  const chkDisk = sh("edilcontrol-backup-check.sh", [], { BACKUP_MIN_FREE_MB: "999999999" });
  check("controllo: avvisa se lo spazio libero è sotto il minimo", chkDisk.code !== 0 && /Spazio libero/.test(alerts().slice(a2)));
  const emptyDir = join(work, "vuota");
  mkdirSync(emptyDir);
  const a3 = alerts().length;
  const chkNone = sh("edilcontrol-backup-check.sh", [], { BACKUP_DIR: emptyDir });
  check("controllo: avvisa se non c'è nessun backup", chkNone.code !== 0 && /Nessun backup riuscito/.test(alerts().slice(a3)));
  const noAlert = spawnSync("bash", [join(SCRIPTS, "edilcontrol-alert.sh"), "prova", "testo"], { env: { PATH: process.env.PATH } as unknown as NodeJS.ProcessEnv, encoding: "utf8" });
  check("senza email né comando configurati lo script di avviso lo dice (uscita 2), non tace", noAlert.status === 2 && /nessun avviso configurato/.test(noAlert.stderr));

  console.log("\n5. Livelli e scadenze (set finti con date diverse)");
  const H = 3600_000;
  const tdir = join(work, "ritenzione");
  Object.assign(baseEnv, {});
  const keepEnv = { BACKUP_DIR: tdir, BACKUP_KEEP_RECENT_HOURS: "24", BACKUP_KEEP_DAILY: "3", BACKUP_KEEP_WEEKLY: "2", BACKUP_WEEKLY_DAY: String(new Date().getUTCDay() || 7) };
  for (const s of ["recent", "daily", "weekly"]) mkdirSync(join(tdir, s), { recursive: true });
  const bd = (sub: string, d: Date) => {
    const stamp = d.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
    for (const e of ["dump.age", "meta", "sha256"]) writeFileSync(join(tdir, sub, `edilcontrol-${stamp}.${e}`), "x");
  };
  const now = Date.now();
  [50, 30, 2].forEach((h) => bd("recent", new Date(now - h * H)));
  [1, 2, 3, 4, 5].forEach((d) => bd("daily", new Date(now - d * 24 * H - 5 * H)));
  [7, 14, 21, 28].forEach((d) => bd("weekly", new Date(now - d * 24 * H)));
  const rr = sh("edilcontrol-backup.sh", [], keepEnv);
  const list = (s: string) => (existsSync(join(tdir, s)) ? readdirSync(join(tdir, s)).filter((f) => f.endsWith(".sha256")) : []);
  check("recent/: restano solo le copie delle ultime 24 ore (quella di 2 ore fa + la nuova)", rr.code === 0 && list("recent").length === 2, `${list("recent").length}`);
  check("daily/: si tengono le ultime 3 giornate (la nuova + 2)", list("daily").length === 3, `${list("daily").length}`);
  check("weekly/: oggi è il giorno settimanale impostato → la nuova + 1 vecchia (massimo 2)", list("weekly").length === 2, `${list("weekly").length}`);
  const keptOld = list("daily").filter((f) => !f.startsWith(`edilcontrol-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`));
  check("daily/: le due rimaste sono le più recenti tra le vecchie", keptOld.length === 2);
  const rr2 = sh("edilcontrol-backup.sh", [], { ...keepEnv, BACKUP_KEEP_DAILY: "0" });
  check("una scadenza non valida (0) è rifiutata: non si cancella nulla per errore", rr2.code !== 0 && list("daily").length === 3);

  console.log("\n6. Seconda copia fuori dal server");
  if (!need("rsync")) {
    notTried++;
    console.log("  · NON PROVATO: rsync non è installato qui (apt-get install rsync); la prova non conta come superata.");
  } else {
    const off = join(work, "offsite");
    mkdirSync(off);
    const offEnv = { BACKUP_OFFSITE_TARGET: `${off}/` };
    const s1 = sh("edilcontrol-offsite-sync.sh", [], offEnv);
    const latest = ls("recent").pop()!.replace(/\.sha256$/, "");
    check("la copia riesce: l'ultimo set è nella destinazione e il suo sha256 torna", s1.code === 0 && existsSync(join(off, "recent", `${latest}.sha256`)) && spawnSync("sha256sum", ["-c", `${latest}.sha256`], { cwd: join(off, "recent") }).status === 0, s1.out.trim().split("\n").pop());
    check("…senza copiare i file temporanei né il blocco", !all(off).some((f) => /\.tmp|\.lock/.test(f)));
    check("…e la copia fuori dal server si può ripristinare (stessi file)", ls("recent").every((f) => existsSync(join(off, "recent", f))));
    const chk = sh("edilcontrol-backup-check.sh", [], offEnv);
    check("il controllo giornaliero vede la copia fuori dal server recente", chk.code === 0, chk.out.trim().split("\n").pop());
    const a4 = alerts().length;
    const s2 = sh("edilcontrol-offsite-sync.sh", [], { BACKUP_OFFSITE_TARGET: "/proc/non-scrivibile/" });
    check("destinazione non raggiungibile: uscita ≠ 0 e avviso «COPIA FUORI DAL SERVER NON RIUSCITA»", s2.code !== 0 && /COPIA FUORI DAL SERVER NON RIUSCITA/.test(alerts().slice(a4)));
    rmSync(join(backupDir, "last-offsite-success"), { force: true });
    const a5 = alerts().length;
    const chk2 = sh("edilcontrol-backup-check.sh", [], offEnv);
    check("controllo: avvisa se la copia fuori dal server non è mai riuscita", chk2.code !== 0 && /fuori dal server/.test(alerts().slice(a5)));
  }

  console.log(`\n${passed} controlli superati, ${failed} falliti${notTried ? `, ${notTried} gruppo NON PROVATO` : ""}`);
}

main()
  .then(() => {
    runPg("pg_ctl", ["-D", join(dir, "data"), "-m", "immediate", "stop"]);
    rmSync(dir, { recursive: true, force: true });
    process.exit(failed ? 1 : 0);
  })
  .catch((e) => {
    console.error(e);
    try {
      runPg("pg_ctl", ["-D", join(dir, "data"), "-m", "immediate", "stop"]);
    } catch {
      /* già fermo */
    }
    rmSync(dir, { recursive: true, force: true });
    process.exit(1);
  });
