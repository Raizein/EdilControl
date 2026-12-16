/**
 * db:verify — sezione 0027 (API per l'ERP) e 0028 (guardia sul lock «mov:<org>»).
 *
 * Gira sullo stesso database PGlite delle altre sezioni (migrazioni + seed dimostrativo).
 * Solo dati fittizi: le chiavi API sono generate a ogni esecuzione e non finiscono nel repository.
 * Le chiamate «dall'ERP» sono fatte con il ruolo anon, come farebbe PostgREST con la chiave pubblica.
 * Le prove con più sessioni vere (stesso event_id in parallelo, cursore e ordine di commit) sono in
 * verify-concurrency.ts su PostgreSQL 16.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { DdtCtx } from "./verify-ddt";

const ORG = "de000000-0012-4000-8000-000000000001";
const ORG_F = "f0000000-0027-4000-8000-000000000001";
const SITE_VILLA = "de000000-0003-4000-8000-000000000001";
const WH_CENTRAL = "de000000-0005-4000-8000-000000000001";
const EMP_GIUSEPPE = "de000000-0002-4000-8000-000000000003";

type Resp = { status: number; body: Record<string, unknown> & { error?: { code: string; message: string; available?: number } } };

/** Chiave nel formato dell'app: ec_<prefisso 8>_<segreto 32 byte base64url>. */
export function newApiKey(): string {
  const prefix = Array.from(randomBytes(8), (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
  return `ec_${prefix}_${randomBytes(32).toString("base64url")}`;
}

export async function apiErpChecks({ db, one, as, fails, check }: DdtCtx) {
  console.log("\nAPI per l'ERP (0027)");
  const safe = async (name: string, fn: () => Promise<[boolean, string?]>) => {
    try {
      const [ok, detail] = await fn();
      check(name, ok, detail ?? "");
    } catch (e) {
      check(name, false, (e as Error).message);
    }
  };
  const su = async () => { await db.exec("reset role"); await db.query("select set_config('request.jwt.claim.sub', '', false)"); };
  const anon = async () => { await su(); await db.exec("set role anon"); };
  const n = async (sql: string, params: unknown[] = []) => { await su(); return Number((await one<{ n: number }>(sql, params))!.n); };
  const ledger = async () => { await su(); return JSON.stringify((await db.query("select count(*)::int n, md5(coalesce(string_agg(id::text || quantity::text, ',' order by id), '')) h from stock_movements")).rows[0]); };
  const api = async (fn: string, args: unknown[]): Promise<Resp> => {
    await anon();
    const ph = args.map((_, i) => `$${i + 1}`).join(", ");
    const r = (await one<{ r: Resp }>(`select public.${fn}(${ph}) as r`, args))!.r;
    await su();
    return r;
  };
  const scarico = (key: string, p: Record<string, unknown>) => api("api_v1_scarichi", [key, JSON.stringify(p)]);
  const adminCall = async (fn: string, p: Record<string, unknown>) => {
    await as("admin");
    const r = (await one<{ r: Record<string, unknown> }>(`select public.${fn}($1::jsonb) as r`, [JSON.stringify({ operation_key: randomUUID(), ...p })]))!.r;
    await su();
    return r;
  };
  const createKey = async (name: string, scopes: string[]) => {
    const key = newApiKey();
    await adminCall("create_api_key", { name, scopes, key });
    return key;
  };
  const resetCounters = async () => { await su(); await db.exec("delete from api_rate_counters; delete from api_auth_failures;"); };
  const stock = async (wh: string, product: string) => { await su(); return Number((await one<{ q: string }>("select public._stock_of($1, $2)::text q", [product, wh]))!.q); };

  // --- Catalogo e privilegi ------------------------------------------------------------------
  await safe("anon esegue solo le api_v1_*; authenticated non le esegue; interne e gestione non eseguibili da anon", async () => {
    await su();
    const rows = (await db.query<{ f: string; anon: boolean; auth: boolean }>(
      `select p.oid::regprocedure::text f, has_function_privilege('anon', p.oid, 'execute') anon, has_function_privilege('authenticated', p.oid, 'execute') auth
         from pg_proc p where p.pronamespace = 'public'::regnamespace
          and (p.proname like 'api\\_v1\\_%' or p.proname like '\\_api\\_%' or p.proname in ('create_api_key', 'revoke_api_key', 'set_api_writes', 'api_overview', 'erp_codes', 'set_employee_erp_code', 'set_site_erp_code'))`)).rows;
    const bad = rows.filter((r) => (r.f.startsWith("api_v1_") ? !r.anon || r.auth : r.anon));
    return [rows.length >= 20 && bad.length === 0, JSON.stringify(bad)];
  });
  await safe("tabelle API (chiavi, registro, contatori, scarichi) non leggibili né scrivibili da anon e authenticated", async () => {
    await su();
    const t = ["api_settings", "api_keys", "api_rate_counters", "api_auth_failures", "api_call_log", "api_scarichi"];
    const bad = (await db.query<{ t: string }>(
      `select t from unnest($1::text[]) t where has_table_privilege('anon', 'public.' || t, 'select') or has_table_privilege('authenticated', 'public.' || t, 'select')
          or has_table_privilege('anon', 'public.' || t, 'insert') or has_table_privilege('authenticated', 'public.' || t, 'insert')
          or has_table_privilege('authenticated', 'public.' || t, 'update') or has_table_privilege('authenticated', 'public.' || t, 'delete')`, [t])).rows;
    return [bad.length === 0, JSON.stringify(bad)];
  });

  // --- Codici ERP -------------------------------------------------------------------------------
  await safe("codice commessa ERP sul cantiere e codice operatore sulla persona (solo titolare, normalizzati)", async () => {
    const s = await adminCall("set_site_erp_code", { id: SITE_VILLA, erp_code: " comm-villa " });
    const e = await adminCall("set_employee_erp_code", { id: EMP_GIUSEPPE, erp_code: "op-001" });
    await as("luca");
    const denied = await fails("select public.set_employee_erp_code($1::jsonb)", [JSON.stringify({ operation_key: randomUUID(), id: EMP_GIUSEPPE, erp_code: "X" })]);
    const deniedRead = await fails("select public.erp_codes()");
    await as("admin");
    const codes = (await one<{ r: { employees: Record<string, string>; sites: Record<string, string> } }>("select public.erp_codes() r"))!.r;
    await su();
    return [s.erp_code === "COMM-VILLA" && e.erp_code === "OP-001" && /EC_PERMESSO/.test(denied ?? "") && /EC_PERMESSO/.test(deniedRead ?? "")
      && codes.employees[EMP_GIUSEPPE] === "OP-001" && codes.sites[SITE_VILLA] === "COMM-VILLA", `${s.erp_code} ${e.erp_code} ${denied} ${JSON.stringify(codes)}`];
  });
  await safe("codice ERP duplicato nella stessa azienda rifiutato; formato non valido rifiutato", async () => {
    await as("admin");
    const dup = await fails("select public.set_employee_erp_code($1::jsonb)", [JSON.stringify({ operation_key: randomUUID(), id: "de000000-0002-4000-8000-000000000002", erp_code: "OP-001" })]);
    const badFmt = await fails("select public.set_site_erp_code($1::jsonb)", [JSON.stringify({ operation_key: randomUUID(), id: SITE_VILLA, erp_code: "con spazio" })]);
    await su();
    return [/EC_DATI/.test(dup ?? "") && /EC_DATI/.test(badFmt ?? ""), `${dup} | ${badFmt}`];
  });

  // --- Chiavi -----------------------------------------------------------------------------------
  const readKey = await createKey("ERP lettura (test)", ["read"]);
  const writeKey = await createKey("ERP scrittura (test)", ["read", "write"]);
  const writeKey2 = await createKey("ERP scrittura bis (test)", ["write"]);
  await safe("chiave salvata solo come sha256: nessuna colonna contiene la chiave o il segreto", async () => {
    await su();
    const prefix = readKey.slice(3, 11);
    const row = (await one<{ t: string; h: string }>("select row_to_json(k)::text t, encode(key_hash, 'hex') h from api_keys k where prefix = $1", [prefix]))!;
    const expected = createHash("sha256").update(readKey, "utf8").digest("hex");
    return [row.h === expected && !row.t.includes(readKey.slice(12)) && !row.t.includes(readKey), row.h];
  });
  await safe("creazione chiave: solo titolare; idempotente con la stessa operation_key", async () => {
    await as("luca");
    const denied = await fails("select public.create_api_key($1::jsonb)", [JSON.stringify({ operation_key: randomUUID(), name: "x", scopes: ["read"], key: newApiKey() })]);
    await as("admin");
    const k = newApiKey();
    const body = { operation_key: randomUUID(), name: "Doppio invio (test)", scopes: ["read"], key: k };
    const a = (await one<{ r: { id: string; duplicate: boolean } }>("select public.create_api_key($1::jsonb) r", [JSON.stringify(body)]))!.r;
    const b = (await one<{ r: { id: string; duplicate: boolean } }>("select public.create_api_key($1::jsonb) r", [JSON.stringify(body)]))!.r;
    await su();
    const rows = await n("select count(*)::int n from api_keys where prefix = $1", [k.slice(3, 11)]);
    return [/EC_PERMESSO/.test(denied ?? "") && a.id === b.id && !a.duplicate && b.duplicate && rows === 1, `${denied} ${JSON.stringify([a, b])}`];
  });
  await safe("api_overview: elenco chiavi senza hash, interruttore spento di default", async () => {
    await as("admin");
    const o = (await one<{ r: { writes_enabled: boolean; keys: Record<string, unknown>[] } }>("select public.api_overview() r"))!.r;
    await su();
    const txt = JSON.stringify(o);
    return [o.writes_enabled === false && o.keys.length >= 3 && !/key_hash|hash/.test(txt) && !txt.includes(writeKey.slice(12)), txt.slice(0, 200)];
  });

  // --- Autenticazione ---------------------------------------------------------------------------
  await resetCounters();
  await safe("lettura con chiave valida → 200; ultimo uso aggiornato", async () => {
    const r = await api("api_v1_magazzini", [readKey]);
    const used = await n("select (last_used_at is not null)::int n from api_keys where prefix = $1", [readKey.slice(3, 11)]);
    return [r.status === 200 && Array.isArray(r.body.data) && used === 1, JSON.stringify(r).slice(0, 200)];
  });
  await safe("401 uniforme: segreto errato, prefisso sconosciuto, formato errato, chiave vuota", async () => {
    const wrong = readKey.slice(0, 12) + randomBytes(32).toString("base64url");
    const rs = [await api("api_v1_magazzini", [wrong]), await api("api_v1_magazzini", [newApiKey()]),
      await api("api_v1_magazzini", ["Bearer qualcosa"]), await api("api_v1_magazzini", [""])];
    return [rs.every((r) => r.status === 401 && r.body.error?.code === "chiave_non_valida"), JSON.stringify(rs.map((r) => r.status))];
  });
  await safe("l'hash salvato non è una credenziale: usato come chiave → 401", async () => {
    await su();
    const h = (await one<{ h: string }>("select encode(key_hash, 'hex') h from api_keys where prefix = $1", [readKey.slice(3, 11)]))!.h;
    const b64 = Buffer.from(h, "hex").toString("base64url");
    const rs = [await api("api_v1_magazzini", [h]), await api("api_v1_magazzini", [`ec_${readKey.slice(3, 11)}_${b64}`])];
    return [rs.every((r) => r.status === 401), JSON.stringify(rs.map((r) => r.status))];
  });
  await safe("chiave revocata e chiave scaduta → 401", async () => {
    const rk = await createKey("Da revocare (test)", ["read"]);
    const ek = await createKey("In scadenza (test)", ["read"]);
    const ok1 = (await api("api_v1_magazzini", [rk])).status;
    await su();
    const id = (await one<{ id: string }>("select id from api_keys where prefix = $1", [rk.slice(3, 11)]))!.id;
    await adminCall("revoke_api_key", { id });
    await db.query("update api_keys set expires_at = now() - interval '1 second' where prefix = $1", [ek.slice(3, 11)]);
    const r1 = await api("api_v1_magazzini", [rk]);
    const r2 = await api("api_v1_magazzini", [ek]);
    return [ok1 === 200 && r1.status === 401 && r2.status === 401, `${ok1} ${r1.status} ${r2.status}`];
  });
  await safe("ambito: chiave di sola lettura su POST /scarichi → 403; chiave di sola scrittura su GET → 403", async () => {
    const r1 = await scarico(readKey, { event_id: "x" });
    const r2 = await api("api_v1_articoli", [writeKey2, null, 10]);
    return [r1.status === 403 && r1.body.error?.code === "ambito_non_concesso" && r2.status === 403, `${r1.status} ${r2.status}`];
  });

  // --- Tentativi non validi: nessuna riga per tentativo ------------------------------------------
  await resetCounters();
  await safe("100 tentativi con chiavi false: al più 1 riga di contatore per minuto e al più 5 righe di registro per minuto", async () => {
    const f0 = await n("select count(*)::int n from api_auth_failures");
    const l0 = await n("select count(*)::int n from api_call_log where key_id is null");
    const r0 = await n("select count(*)::int n from api_rate_counters");
    for (let i = 0; i < 100; i++) await api("api_v1_movimenti", [newApiKey(), 0, 10]);
    const f1 = await n("select count(*)::int n from api_auth_failures");
    const l1 = await n("select count(*)::int n from api_call_log where key_id is null");
    const r1 = await n("select count(*)::int n from api_rate_counters");
    const minutes = await n("select count(*)::int n from api_auth_failures");
    return [f1 - f0 <= 2 && l1 - l0 <= 5 * minutes && r1 === r0, `contatori ${f0}→${f1}, registro ${l0}→${l1}, limiti ${r0}→${r1}`];
  });
  await safe("oltre la soglia globale (600/min) i tentativi non validi ricevono 429; la chiave valida continua a funzionare", async () => {
    await su();
    await db.query("insert into api_auth_failures (window_start, hits) values (date_trunc('minute', now()), 600) on conflict (window_start) do update set hits = 600");
    const bad = await api("api_v1_magazzini", [newApiKey()]);
    const good = await api("api_v1_magazzini", [readKey]);
    return [bad.status === 429 && good.status === 200, `${bad.status} ${good.status}`];
  });
  await resetCounters();

  // --- Limite per chiave -----------------------------------------------------------------------
  await safe("limite per chiave: 120 letture al minuto, la 121ª → 429 con una sola riga di registro", async () => {
    const lk = await createKey("Limite (test)", ["read"]);
    let last: Resp | null = null;
    for (let i = 0; i < 121; i++) last = await api("api_v1_magazzini", [lk]);
    const extra = await api("api_v1_magazzini", [lk]);
    const logs = await n("select count(*)::int n from api_call_log l join api_keys k on k.id = l.key_id where k.prefix = $1 and l.status = 429", [lk.slice(3, 11)]);
    return [last!.status === 429 && extra.status === 429 && logs === 1, `${last!.status} ${extra.status} righe429=${logs}`];
  });
  await resetCounters();

  // --- Letture senza dati riservati ------------------------------------------------------------
  await safe("letture: nessun prezzo, costo, fornitore, IBAN, budget, committente o dato personale", async () => {
    const all = [await api("api_v1_articoli", [readKey, null, 500]), await api("api_v1_magazzini", [readKey]),
      await api("api_v1_cantieri", [readKey, null, 500]), await api("api_v1_giacenze", [readKey, null, null]),
      await api("api_v1_movimenti", [readKey, 0, 500])];
    const txt = JSON.stringify(all.map((r) => r.body));
    const exact = ["client", "phone", "email", "address", "plate", "responsible_employee_id", "reason", "document_ref", "first_name", "last_name",
      "notes", "description", "foreman_id", "user_id"];
    const hit = [...exact.filter((f) => txt.includes(`"${f}":`)),
      ...(txt.match(/"[a-z_]*(cost|price|prezzo|iban|budget|contract|vat|hourly|supplier|salary)[a-z_]*":/g) ?? [])];
    return [all.every((r) => r.status === 200) && hit.length === 0, hit.join(",")];
  });
  await safe("articoli: campi attesi (sku, nome, unità, categoria, scorta minima) e paginazione con next_cursor", async () => {
    const p1 = await api("api_v1_articoli", [readKey, null, 3]);
    const data = p1.body.data as Record<string, unknown>[];
    const p2 = await api("api_v1_articoli", [readKey, p1.body.next_cursor, 3]);
    const keys = Object.keys(data[0]).sort().join(",");
    const d2 = p2.body.data as Record<string, unknown>[];
    return [data.length === 3 && keys === "active,category,id,min_stock,name,sku,subcategory,unit,updated_at" && d2.length > 0
      && String(d2[0].id) > String(data[2].id), keys];
  });
  await safe("magazzini e cantieri: l'altra azienda non si vede (isolamento per chiave)", async () => {
    await su();
    await db.query("insert into organizations (id, name) values ($1, 'Impresa F (test API)') on conflict (id) do nothing", [ORG_F]);
    const fk = newApiKey();
    await db.query("insert into api_keys (organization_id, name, prefix, key_hash, scopes) values ($1, 'F (test)', $2, sha256(convert_to($3, 'UTF8')), '{read,write}')",
      [ORG_F, fk.slice(3, 11), fk]);
    const w = await api("api_v1_magazzini", [fk]);
    const m = await api("api_v1_movimenti", [fk, 0, 500]);
    const s = await api("api_v1_cantieri", [fk, null, 500]);
    const ok = (w.body.data as unknown[]).length === 0 && (m.body.data as unknown[]).length === 0 && (s.body.data as unknown[]).length === 0;
    (globalThis as Record<string, unknown>).__edilForeignKey = fk;
    return [ok, JSON.stringify([w.body, s.body]).slice(0, 120)];
  });

  // --- Scarichi: interruttore ------------------------------------------------------------------
  const productCem = (await one<{ id: string }>("select id::text id from products where organization_id = $1 and sku = 'CEM-001'", [ORG]))!.id;
  const villaWh = (await one<{ id: string }>("select public._site_warehouse($1, $2)::text id", [ORG, SITE_VILLA]))!.id;
  const base = (over: Record<string, unknown> = {}) => ({ event_id: `ERP-${randomUUID()}`, product_id: productCem, quantity: 2, site_code: "COMM-VILLA",
    operator_code: "OP-001", warehouse: "commessa", occurred_at: "2026-12-16T10:30:00+01:00", ...over });

  await safe("scritture spente di default: 403 scritture_disabilitate, nessun movimento", async () => {
    const l0 = await ledger();
    const r = await scarico(writeKey, base());
    return [r.status === 403 && r.body.error?.code === "scritture_disabilitate" && (await ledger()) === l0, JSON.stringify(r)];
  });
  await safe("interruttore: solo il titolare lo cambia (capocantiere → EC_PERMESSO)", async () => {
    await as("luca");
    const denied = await fails("select public.set_api_writes($1::jsonb)", [JSON.stringify({ operation_key: randomUUID(), enabled: true })]);
    await su();
    const r = await adminCall("set_api_writes", { enabled: true });
    return [/EC_PERMESSO/.test(denied ?? "") && r.writes_enabled === true, `${denied} ${JSON.stringify(r)}`];
  });

  // Materiale affidato al magazzino del cantiere Villa (da usare per gli scarichi «commessa»).
  await adminCall("register_stock_operation", { kind: "affidamento", from_warehouse_id: WH_CENTRAL, to_warehouse_id: villaWh, lines: [{ product_id: productCem, quantity: 10 }] });

  // --- Scarichi: esito, idempotenza, errori ---------------------------------------------------
  const ev = base();
  let first: Resp | null = null;
  await safe("commessa: 201, un consumo dal magazzino del cantiere, persona = operatore, giacenza -2", async () => {
    const before = await stock(villaWh, productCem);
    const mov0 = await n("select count(*)::int n from stock_movements");
    first = await scarico(writeKey, ev);
    const after = await stock(villaWh, productCem);
    const mov1 = await n("select count(*)::int n from stock_movements");
    await su();
    const m = (await one<{ type: string; employee_id: string; from_warehouse_id: string; site_id: string }>(
      "select type, employee_id::text, from_warehouse_id::text, site_id::text from stock_movements where operation_id = $1", [first.body.operation_id]))!;
    return [first.status === 201 && before - after === 2 && mov1 - mov0 === 1 && m.type === "scarico_cantiere" && m.employee_id === EMP_GIUSEPPE
      && m.from_warehouse_id === villaWh && m.site_id === SITE_VILLA, `${JSON.stringify(first)} ${before}→${after}`];
  });
  await safe("stesso event_id ripetuto → 200, stesso risultato, nessun doppio scarico", async () => {
    const l0 = await ledger();
    const r = await scarico(writeKey, ev);
    return [r.status === 200 && r.body.duplicate === true && r.body.operation_id === first!.body.operation_id && (await ledger()) === l0, JSON.stringify(r).slice(0, 200)];
  });
  await safe("idempotenza per organizzazione + event_id: un'altra chiave della stessa azienda ottiene lo stesso risultato", async () => {
    const l0 = await ledger();
    const r = await scarico(writeKey2, ev);
    return [r.status === 200 && r.body.operation_id === first!.body.operation_id && (await ledger()) === l0, JSON.stringify(r).slice(0, 160)];
  });
  await safe("stesso event_id con dati diversi → 409, nulla cambia", async () => {
    const l0 = await ledger();
    const r = await scarico(writeKey, { ...ev, quantity: 3 });
    return [r.status === 409 && r.body.error?.code === "event_id_in_conflitto" && (await ledger()) === l0, JSON.stringify(r)];
  });
  await safe("giacenza insufficiente → 422 con quantità disponibile; nessun movimento, operazione, scarico o numero consumato", async () => {
    const avail = await stock(villaWh, productCem);
    const l0 = await ledger();
    const ops0 = await n("select count(*)::int n from stock_operations");
    const sc0 = await n("select count(*)::int n from api_scarichi");
    const cnt0 = await n("select coalesce(sum(value), 0)::int n from document_counters where organization_id = $1", [ORG]);
    const r = await scarico(writeKey, base({ quantity: avail + 1 }));
    const ok = r.status === 422 && r.body.error?.code === "giacenza_insufficiente" && r.body.error?.available === avail
      && (await ledger()) === l0 && (await n("select count(*)::int n from stock_operations")) === ops0
      && (await n("select count(*)::int n from api_scarichi")) === sc0
      && (await n("select coalesce(sum(value), 0)::int n from document_counters where organization_id = $1", [ORG])) === cnt0;
    return [ok, JSON.stringify(r)];
  });
  await safe("centrale: 201, affidamento dal principale al cantiere + consumo; principale -1, cantiere invariato", async () => {
    const c0 = await stock(WH_CENTRAL, productCem);
    const v0 = await stock(villaWh, productCem);
    const r = await scarico(writeKey, base({ quantity: 1, warehouse: "centrale" }));
    const c1 = await stock(WH_CENTRAL, productCem);
    const v1 = await stock(villaWh, productCem);
    const mv = r.body.movements as { type: string }[];
    return [r.status === 201 && c0 - c1 === 1 && v0 === v1 && mv.length === 2 && mv.map((m) => m.type).join(",") === "affidamento,scarico_cantiere"
      && typeof r.body.affidamento_id === "string", `${JSON.stringify(r).slice(0, 200)} ${c0}→${c1} ${v0}→${v1}`];
  });
  await safe("centrale con giacenza insufficiente nel principale → 422 con disponibile del principale", async () => {
    const c0 = await stock(WH_CENTRAL, productCem);
    const l0 = await ledger();
    const r = await scarico(writeKey, base({ quantity: c0 + 1, warehouse: "centrale" }));
    return [r.status === 422 && r.body.error?.available === c0 && (await ledger()) === l0, JSON.stringify(r)];
  });
  await safe("404: articolo, site_code, operator_code sconosciuti; articolo di un'altra azienda", async () => {
    const l0 = await ledger();
    const fk = (globalThis as Record<string, unknown>).__edilForeignKey as string;
    await adminCall("set_api_writes", { enabled: true });
    await su();
    await db.query("insert into api_settings (organization_id, writes_enabled) values ($1, true) on conflict (organization_id) do update set writes_enabled = true", [ORG_F]);
    const rs = [await scarico(writeKey, base({ product_id: randomUUID() })), await scarico(writeKey, base({ site_code: "NON-ESISTE" })),
      await scarico(writeKey, base({ operator_code: "NON-ESISTE" })), await scarico(fk, base())];
    return [rs.every((r) => r.status === 404 && r.body.error?.code === "non_trovato") && (await ledger()) === l0, rs.map((r) => r.status).join(",")];
  });
  await safe("422: quantità non positiva o testuale, magazzino non valido, data mancante o futura, event_id non valido", async () => {
    const l0 = await ledger();
    const future = new Date(Date.now() + 3600_000).toISOString();
    const rs = [await scarico(writeKey, base({ quantity: -1 })), await scarico(writeKey, base({ quantity: "2" })), await scarico(writeKey, base({ quantity: 0 })),
      await scarico(writeKey, base({ warehouse: "altro" })), await scarico(writeKey, base({ occurred_at: null })), await scarico(writeKey, base({ occurred_at: future })),
      await scarico(writeKey, base({ event_id: "con spazio" })), await scarico(writeKey, base({ event_id: "x".repeat(101) }))];
    return [rs.every((r) => r.status === 422 && r.body.error?.code === "dati_non_validi") && (await ledger()) === l0, rs.map((r) => r.status).join(",")];
  });
  await safe("registro delle chiamate: esiti e event_id, senza corpo, chiave o indirizzo", async () => {
    await su();
    const cols = (await db.query<{ c: string }>("select column_name c from information_schema.columns where table_schema = 'public' and table_name = 'api_call_log' order by 1")).rows.map((r) => r.c).join(",");
    const rows = await n("select count(*)::int n from api_call_log where endpoint = 'POST /scarichi' and event_id = $1 and status in (200, 201, 409)", [ev.event_id]);
    const leak = await n("select count(*)::int n from api_call_log l where row_to_json(l)::text like '%' || $1 || '%'", [writeKey.slice(12, 30)]);
    return [cols === "created_at,duration_ms,endpoint,error_code,event_id,id,key_id,organization_id,status" && rows >= 4 && leak === 0, `${cols} righe=${rows} fughe=${leak}`];
  });
  await safe("audit: lo scarico da ERP è scritto nel registro attività", async () => {
    const a = await n("select count(*)::int n from audit_logs where action = 'api.scarico' and entity_id = $1", [first!.body.operation_id]);
    return [a === 1, String(a)];
  });
  await safe("api_scarichi immutabile anche in contesto privilegiato", async () => {
    await su();
    const u = await fails("update api_scarichi set quantity = quantity + 1");
    const d = await fails("delete from api_scarichi");
    return [u !== null && d !== null, `${u} | ${d}`];
  });

  // --- Cursore e giacenze --------------------------------------------------------------------
  await safe("movimenti: pagine col cursore senza buchi né doppioni, seq crescente, event_id sugli scarichi ERP", async () => {
    const total = await n("select count(*)::int n from stock_movements where organization_id = $1", [ORG]);
    const seen: number[] = [];
    let cursor = 0;
    for (let i = 0; i < 1000; i++) {
      const r = await api("api_v1_movimenti", [readKey, cursor, 37]);
      const d = r.body.data as { seq: number }[];
      seen.push(...d.map((x) => Number(x.seq)));
      cursor = Number(r.body.next_cursor);
      if (!r.body.has_more) break;
    }
    const sorted = seen.every((s, i) => i === 0 || s > seen[i - 1]);
    const tagged = (await api("api_v1_movimenti", [readKey, 0, 500])).body.data as { event_id: string | null }[];
    return [seen.length === total && new Set(seen).size === total && sorted && tagged.some((m) => m.event_id === ev.event_id), `${seen.length}/${total}`];
  });
  await safe("giacenze: con after_seq solo le righe toccate dopo il cursore; quantità uguali al registro", async () => {
    const r0 = await api("api_v1_giacenze", [readKey, null, null]);
    const cursor = Number(r0.body.cursor_seq);
    await scarico(writeKey, base({ quantity: 1 }));
    const r1 = await api("api_v1_giacenze", [readKey, null, cursor]);
    const d = r1.body.data as { product_id: string; warehouse_id: string; quantity: number }[];
    const v = await stock(villaWh, productCem);
    return [d.length === 1 && d[0].warehouse_id === villaWh && Number(d[0].quantity) === v && Number(r1.body.cursor_seq) > cursor, JSON.stringify(r1.body).slice(0, 200)];
  });

  // --- Guardia 0028 ---------------------------------------------------------------------------
  console.log("\nGuardia sul lock «mov:<org>» (0028)");
  await safe("insert diretto senza lock (anche da superuser) → EC_INTERNO", async () => {
    await su();
    const l0 = await ledger();
    const e = await fails(`insert into stock_movements (organization_id, product_id, quantity, type, to_warehouse_id, source_type, operation_key)
                           values ($1, $2, 1, 'carico_iniziale', $3, 'manuale', 'guardia-' || gen_random_uuid())`, [ORG, productCem, WH_CENTRAL]);
    return [/EC_INTERNO/.test(e ?? "") && (await ledger()) === l0, e ?? "nessun errore"];
  });
  await safe("insert con il lock di un'ALTRA azienda → EC_INTERNO", async () => {
    await su();
    await db.exec("begin");
    await db.query("select pg_advisory_xact_lock(hashtext('mov:' || $1::text))", [ORG_F]);
    const e = await fails(`insert into stock_movements (organization_id, product_id, quantity, type, to_warehouse_id, source_type, operation_key)
                           values ($1, $2, 1, 'carico_iniziale', $3, 'manuale', 'guardia-' || gen_random_uuid())`, [ORG, productCem, WH_CENTRAL]);
    await db.exec("rollback");
    return [/EC_INTERNO/.test(e ?? ""), e ?? "nessun errore"];
  });
  await safe("insert con il lock dell'azienda tenuto nella transazione → accettato", async () => {
    await su();
    await db.exec("begin");
    await db.query("select pg_advisory_xact_lock(hashtext('mov:' || $1::text))", [ORG]);
    const e = await fails(`insert into stock_movements (organization_id, product_id, quantity, type, to_warehouse_id, source_type, operation_key)
                           values ($1, $2, 1, 'carico_iniziale', $3, 'manuale', 'guardia-' || gen_random_uuid())`, [ORG, productCem, WH_CENTRAL]);
    await db.exec("rollback");
    return [e === null, e ?? ""];
  });
}

/**
 * Copertura della guardia 0028: ogni funzione che scrive movimenti (direttamente o tramite un'altra),
 * ricavata dal catalogo, deve essere stata eseguita almeno una volta durante db:verify con la guardia attiva.
 * Richiede `set track_functions = 'all'` all'inizio della sessione. Una funzione nuova non provata fa fallire il controllo.
 */
export async function movementWritersCoverage({ db, check }: Pick<DdtCtx, "db" | "check">) {
  console.log("\nCopertura della guardia 0028 (funzioni che scrivono movimenti)");
  await db.exec("reset role");
  await db.query("select pg_stat_force_next_flush()");
  const writers = (await db.query<{ proname: string; calls: number | null }>(`
    with recursive w(proname) as (
      select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname not in ('_post_movement', 'guard_movement_lock')
         and (p.prosrc ~ '_post_movement\\(' or p.prosrc ~* 'insert\\s+into\\s+(public\\.)?stock_movements')
      union
      select p.proname from pg_proc p join w on p.prosrc ~ ('(public\\.)?' || w.proname || '\\(')
       where p.pronamespace = 'public'::regnamespace and p.proname <> w.proname and p.prokind = 'f'
    )
    select w.proname, (select sum(s.calls) from pg_stat_user_functions s where s.schemaname = 'public' and s.funcname = w.proname)::int calls
      from (select distinct proname from w) w order by 1`)).rows;
  const guard = (await db.query<{ calls: number | null }>("select calls::int from pg_stat_user_functions where schemaname = 'public' and funcname = 'guard_movement_lock'")).rows[0];
  const missing = writers.filter((w) => !w.calls);
  check(`guardia attiva durante la verifica (${guard?.calls ?? 0} inserimenti controllati)`, (guard?.calls ?? 0) > 0);
  check(`ogni funzione che scrive movimenti è stata eseguita con la guardia attiva (${writers.length}: ${writers.map((w) => w.proname).join(", ")})`,
    writers.length >= 10 && missing.length === 0, `mai eseguite: ${missing.map((w) => w.proname).join(", ")}`);
}
