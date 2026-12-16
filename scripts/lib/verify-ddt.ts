/**
 * db:verify — sezione 0025 (DDT: ricevimento, reso al fornitore, emissione, numerazione annuale).
 *
 * Gira dopo le altre sezioni, sullo stesso database PGlite (migrazioni + seed dimostrativo). Usa solo dati
 * fittizi. Le prove di concorrenza vere (due sessioni) sono in verify-concurrency.ts su PostgreSQL 16.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { createSupabaseLikeDb } from "./pglite-supabase";

type Db = Awaited<ReturnType<typeof createSupabaseLikeDb>>;
type Who = "admin" | "luca" | "andrea" | "giuseppe";
export type DdtCtx = {
  db: Db;
  one: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T | undefined>;
  as: (who: Who | null) => Promise<void>;
  fails: (sql: string, params?: unknown[]) => Promise<string | null>;
  check: (name: string, ok: boolean, detail?: string) => void;
};

const ORG = "de000000-0012-4000-8000-000000000001";
const SITE_VILLA = "de000000-0003-4000-8000-000000000001";
const WH_CENTRAL = "de000000-0005-4000-8000-000000000001";
// Organizzazione di prova per i suggerimenti tra aziende e per la numerazione (dati fittizi).
const ORG_D = "d0000000-0025-4000-8000-000000000001";
const ORG_D_ADMIN = "d0000000-0025-4000-8000-0000000000aa";
const ORG_E = "d0000000-0025-4000-8000-000000000002";

type Res = { id: string; number: number | null; year: number | null; doc_date: string | null; status: string; operation_id: string | null; delivery_id: string | null; duplicate: boolean };

/** Query del contatore iniziale, letta così com'è da docs/ddt.md. */
export function initialCounterSql(org: string, year: number, last: number): string {
  const md = readFileSync(join(process.cwd(), "docs", "ddt.md"), "utf8");
  const m = /<!-- sql:contatore-iniziale -->\s*```sql\n([\s\S]*?)```/.exec(md);
  if (!m) throw new Error("docs/ddt.md: blocco sql:contatore-iniziale non trovato");
  return m[1]
    .replace("'00000000-0000-0000-0000-000000000000'", `'${org}'`)
    .replace(":= 2026;", `:= ${year};`)
    .replace(":= 57;", `:= ${last};`);
}

export async function ddtChecks({ db, one, as, fails, check }: DdtCtx) {
  console.log("\nDDT: ricevimento, reso al fornitore, emissione, numerazione (0025)");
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
  const asOrgD = async () => {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [ORG_D_ADMIN]);
    await db.exec("set role authenticated");
  };
  const call = async (fn: string, p: Record<string, unknown>) => (await one<{ r: Res }>(`select public.${fn}($1::jsonb) as r`, [JSON.stringify(p)]))!.r;
  const err = async (fn: string, p: Record<string, unknown>) => code(await fails(`select public.${fn}($1::jsonb)`, [JSON.stringify(p)]));
  const n = async (sql: string, params: unknown[] = []) => { await su(); return Number((await one<{ n: number }>(sql, params))!.n); };
  const ledger = async () => { await su(); return JSON.stringify((await db.query("select count(*)::int n, md5(coalesce(string_agg(id::text || quantity::text, ',' order by id), '')) h from stock_movements")).rows[0]); };
  const counter = async (org = ORG, year?: number) => {
    await su();
    const r = await one<{ v: string | null }>("select (select value::text from document_counters where organization_id = $1 and key = 'ddt:U' and year = $2) as v", [org, year ?? romeYear]);
    return r!.v === null ? 0 : Number(r!.v);
  };
  const stock = async (product: string) => {
    await su();
    return Number((await one<{ q: string }>(
      `select (coalesce(sum(case when to_warehouse_id = $1 then quantity end), 0) - coalesce(sum(case when from_warehouse_id = $1 then quantity end), 0))::text q
         from stock_movements where product_id = $2`, [WH_CENTRAL, product]))!.q);
  };
  const upload = async (path: string) => { await su(); await db.query("insert into storage.objects (bucket_id, name) values ('documents', $1)", [path]); };
  await su();
  const romeYear = Number((await one<{ y: number }>("select extract(year from (now() at time zone 'Europe/Rome'))::int y"))!.y);
  const yesterday = (await one<{ d: string }>("select to_char((now() at time zone 'Europe/Rome')::date - 1, 'YYYY-MM-DD') d"))!.d;
  const tomorrow = (await one<{ d: string }>("select to_char((now() at time zone 'Europe/Rome')::date + 1, 'YYYY-MM-DD') d"))!.d;

  // Organizzazioni di prova (fittizie): D con un titolare, E senza utenti (numerazione).
  await db.query("insert into organizations (id, name) values ($1, 'Impresa D (test)'), ($2, 'Impresa E (test)') on conflict (id) do nothing", [ORG_D, ORG_E]);
  await db.query("insert into auth.users (id) values ($1) on conflict (id) do nothing", [ORG_D_ADMIN]);
  await db.query("insert into profiles (user_id, organization_id, full_name, role) values ($1, $2, 'Titolare D (test)', 'admin')", [ORG_D_ADMIN, ORG_D]);

  // Riga d'ordine aperta con almeno 10 unità da ricevere.
  const open = (await one<{ order: string; item: string; product: string; left: string; supplier: string }>(
    `select o.id as order, i.id as item, i.product_id as product, (i.quantity - i.quantity_received)::text as left, o.supplier_id as supplier
       from purchase_orders o join purchase_order_items i on i.order_id = o.id
      where o.organization_id = $1 and o.status in ('inviato','confermato','parzialmente_consegnato') and i.quantity - i.quantity_received >= 10
      order by i.quantity - i.quantity_received desc, i.id limit 1`, [ORG]))!;
  const other = await one<{ item: string; product: string }>(
    `select i.id as item, i.product_id as product from purchase_order_items i
      where i.order_id = $1 and i.id <> $2 and i.quantity - i.quantity_received >= 2 order by i.id limit 1`, [open.order, open.item]);

  // --- Catalogo ------------------------------------------------------------------------------------
  const FNS = ["update_company_profile", "receive_purchase_order_ddt", "register_incoming_ddt", "set_ddt_attachment", "save_ddt_draft",
    "issue_ddt", "return_to_supplier", "cancel_ddt", "set_ddt_credit_note", "ddt_party_suggestions", "ddt_field_suggestions"];
  await safe("RPC 0025: SECURITY DEFINER, search_path=public, eseguibili da authenticated e non da anon", async () => {
    await su();
    const rows = (await db.query<{ proname: string; def: boolean; cfg: string; auth: boolean; anon: boolean }>(
      `select p.proname, p.prosecdef def, array_to_string(p.proconfig, ',') cfg,
              has_function_privilege('authenticated', p.oid, 'execute') auth, has_function_privilege('anon', p.oid, 'execute') anon
         from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any($1)`, [FNS])).rows;
    return [rows.length === FNS.length && rows.every((r) => r.def && r.cfg === "search_path=public" && r.auth && !r.anon),
      JSON.stringify(rows.filter((r) => !r.def || !r.auth || r.anon))];
  });
  await safe("funzioni interne _ddt_* non eseguibili da authenticated; guardie SECURITY INVOKER", async () => {
    await su();
    const r = await one<{ exec: number; def: number }>(
      `select (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like '\\_ddt\\_%'
                 and has_function_privilege('authenticated', oid, 'execute'))::int exec,
              (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and prosecdef
                 and proname in ('guard_ddt_document', 'guard_ddt_insert_only', 'guard_ddt_credit_note', 'guard_company_profile'))::int def`);
    return [r!.exec === 0 && r!.def === 0, JSON.stringify(r)];
  });
  await safe("tabelle DDT: nessuna policy né privilegio di scrittura per authenticated/anon", async () => {
    const bad = await n(`select count(*)::int n from (select unnest(array['ddt_series','ddt_documents','ddt_lines','ddt_credit_notes']) t) x
      where exists (select 1 from pg_policies where schemaname = 'public' and tablename = x.t and cmd <> 'SELECT')
         or has_table_privilege('authenticated', 'public.' || x.t, 'INSERT') or has_table_privilege('authenticated', 'public.' || x.t, 'UPDATE')
         or has_table_privilege('authenticated', 'public.' || x.t, 'DELETE') or has_table_privilege('anon', 'public.' || x.t, 'SELECT')`);
    return [bad === 0, `${bad} tabelle`];
  });

  // --- Dati dell'azienda -----------------------------------------------------------------------------
  const company = { legal_name: "Impresa Edile Demo S.r.l.", vat_number: "IT00000000000", fiscal_code: "00000000000",
    legal_address: "Via Esempio 1, 00100 Città (dimostrativo)", operating_address: "Via Magazzino 2, 00100 Città (dimostrativo)",
    phone: "000 0000000", email: "ufficio@demo.edilcontrol.example" };
  await safe("dati azienda: il titolare li salva; ripetizione con la stessa chiave = duplicato", async () => {
    await as("admin");
    const key = randomUUID();
    const a = await call("update_company_profile", { ...company, logo_path: null, operation_key: key });
    const b = await call("update_company_profile", { ...company, logo_path: null, operation_key: key });
    const c = await err("update_company_profile", { ...company, legal_name: "Altro nome", logo_path: null, operation_key: key });
    await su();
    const o = await one<{ legal_name: string; operating_address: string }>("select legal_name, operating_address from organizations where id = $1", [ORG]);
    return [!a.duplicate && b.duplicate && c === "EC_CHIAVE" && o!.legal_name === company.legal_name, `${a.duplicate}/${b.duplicate}/${c}`];
  });
  await safe("dati azienda: capocantiere e operaio → EC_PERMESSO; ragione sociale vuota → EC_DATI", async () => {
    await as("luca");
    const l = await err("update_company_profile", { ...company, operation_key: randomUUID() });
    await as("giuseppe");
    const g = await err("update_company_profile", { ...company, operation_key: randomUUID() });
    await as("admin");
    const e = await err("update_company_profile", { ...company, legal_name: "  ", operation_key: randomUUID() });
    return [l === "EC_PERMESSO" && g === "EC_PERMESSO" && e === "EC_DATI", `${l}/${g}/${e}`];
  });
  await safe("dati azienda: anche il titolare non li cambia scrivendo sulla tabella (guardia)", async () => {
    await as("admin");
    const e = await fails("update organizations set legal_name = 'Diretto' where id = $1", [ORG]);
    const old = await fails("update organizations set phone = '111' where id = $1", [ORG]);
    await su();
    await db.query("update organizations set phone = $2 where id = $1", [ORG, company.phone]);
    return [code(e) === "EC_PERMESSO" && old === null, `${e} | colonna esistente: ${old}`];
  });
  const logo = `${ORG}/azienda/logo-${randomUUID()}.png`;
  await safe("logo: percorso di un'altra azienda o file mancante → EC_DATI; file caricato → salvato", async () => {
    await as("admin");
    const foreign = await err("update_company_profile", { ...company, logo_path: `${ORG_D}/azienda/logo-${randomUUID()}.png`, operation_key: randomUUID() });
    const missing = await err("update_company_profile", { ...company, logo_path: logo, operation_key: randomUUID() });
    await upload(logo);
    await as("admin");
    const ok = await err("update_company_profile", { ...company, logo_path: logo, operation_key: randomUUID() });
    return [foreign === "EC_DATI" && missing === "EC_DATI" && ok === "nessun errore", `${foreign}/${missing}/${ok}`];
  });
  await safe("logo in uso: il titolare non lo cancella dal bucket", async () => {
    await as("admin");
    await db.query("delete from storage.objects where name = $1", [logo]);
    return [(await n("select count(*)::int n from storage.objects where name = $1", [logo])) === 1];
  });

  // --- Ricevimento con DDT del fornitore ------------------------------------------------------------
  const attach = `${ORG}/ddt/${romeYear}/${randomUUID()}.pdf`;
  await upload(attach);
  const recvKey = randomUUID();
  const recvBody = (extra: Record<string, unknown> = {}) => ({ order_id: open.order, warehouse_id: WH_CENTRAL, ddt_number: "VER-25/01",
    ddt_date: yesterday, attachment_path: attach, lines: [{ item_id: open.item, quantity: 6 }], note: "", operation_key: recvKey, ...extra });
  await safe("ricevimento: numero o data del DDT mancanti, data futura, allegato altrui o mancante → EC_DATI, nessun movimento", async () => {
    const l0 = await ledger();
    await as("admin");
    const a = await err("receive_purchase_order_ddt", recvBody({ ddt_number: "", operation_key: randomUUID() }));
    const b = await err("receive_purchase_order_ddt", recvBody({ ddt_date: "", operation_key: randomUUID() }));
    const c = await err("receive_purchase_order_ddt", recvBody({ ddt_date: tomorrow, operation_key: randomUUID() }));
    const d = await err("receive_purchase_order_ddt", recvBody({ attachment_path: `${ORG_D}/ddt/${romeYear}/${randomUUID()}.pdf`, operation_key: randomUUID() }));
    const e = await err("receive_purchase_order_ddt", recvBody({ attachment_path: `${ORG}/ddt/${romeYear}/${randomUUID()}.pdf`, operation_key: randomUUID() }));
    return [[a, b, c, d, e].every((x) => x === "EC_DATI") && (await ledger()) === l0, [a, b, c, d, e].join("/")];
  });
  await safe("ricevimento: capocantiere e operaio → EC_PERMESSO", async () => {
    await as("luca");
    const l = await err("receive_purchase_order_ddt", recvBody({ operation_key: randomUUID() }));
    await as("giuseppe");
    const g = await err("receive_purchase_order_ddt", recvBody({ operation_key: randomUUID() }));
    return [l === "EC_PERMESSO" && g === "EC_PERMESSO", `${l}/${g}`];
  });
  let inDdt = "";
  let inLine = "";
  const stock0 = await stock(open.product);
  await safe("ricevimento + DDT in entrata collegato (stessa transazione): righe copiate, allegato, fornitore", async () => {
    await as("admin");
    const r = await call("receive_purchase_order_ddt", recvBody());
    inDdt = r.id;
    await su();
    const d = await one<{ direction: string; status: string; supplier_number: string; doc_date: string; supplier_id: string; attachment_path: string; recipient_name: string; delivery: string }>(
      "select direction, status, supplier_number, to_char(doc_date, 'YYYY-MM-DD') doc_date, supplier_id, attachment_path, recipient_name, purchase_order_delivery_id delivery from ddt_documents where id = $1", [r.id]);
    const l = await one<{ id: string; q: string; product_id: string; code: string }>("select id, quantity::text q, product_id, code from ddt_lines where ddt_id = $1", [r.id]);
    inLine = l!.id;
    const delivery = await one<{ ddt: string }>("select ddt_number ddt from purchase_order_deliveries where id = $1", [d!.delivery]);
    return [d!.direction === "entrata" && d!.status === "emesso" && d!.supplier_number === "VER-25/01" && d!.doc_date === yesterday
      && d!.supplier_id === open.supplier && d!.attachment_path === attach && d!.recipient_name === company.legal_name
      && Number(l!.q) === 6 && l!.product_id === open.product && delivery!.ddt === "VER-25/01" && (await stock(open.product)) === stock0 + 6,
      JSON.stringify(d)];
  });
  await safe("ricevimento: stessa chiave = stesso DDT, nessun movimento in più; contenuto diverso = EC_CHIAVE", async () => {
    const l0 = await ledger();
    await as("admin");
    const again = await call("receive_purchase_order_ddt", recvBody());
    const diff = await err("receive_purchase_order_ddt", recvBody({ lines: [{ item_id: open.item, quantity: 7 }] }));
    return [again.id === inDdt && again.duplicate && diff === "EC_CHIAVE" && (await ledger()) === l0, `${again.duplicate}/${diff}`];
  });
  let secondDelivery = "";
  await safe("due ricevimenti dello stesso ordine: ognuno ritrova il SUO ricevimento (recupero deterministico)", async () => {
    await as("admin");
    const k2 = randomUUID();
    const r2 = await call("receive_purchase_order_ddt", recvBody({ ddt_number: "VER-25/02", attachment_path: null, operation_key: k2,
      lines: [{ item_id: open.item, quantity: 2 }, ...(other ? [{ item_id: other.item, quantity: 1 }] : [])] }));
    await su();
    const rows = (await db.query<{ id: string; delivery: string; lines: number; q: string; dl: number }>(
      `select d.id, d.purchase_order_delivery_id delivery, (select count(*)::int from ddt_lines where ddt_id = d.id) lines,
              (select sum(quantity)::text from ddt_lines where ddt_id = d.id) q,
              (select count(*)::int from purchase_order_delivery_lines where delivery_id = d.purchase_order_delivery_id) dl
         from ddt_documents d where d.id = any($1) order by d.supplier_number`, [[inDdt, r2.id]])).rows;
    secondDelivery = rows[1]?.delivery ?? "";
    const keyOk = await n(`select count(*)::int n from purchase_order_delivery_lines dl join stock_movements m on m.id = dl.movement_id
       where dl.delivery_id = $1 and m.operation_key = format('order:%s:delivery:%s:%s', $2::text, $3::text, dl.item_id)`, [secondDelivery, open.order, k2]);
    const expected = other ? 2 : 1;
    return [rows.length === 2 && rows[0].delivery !== rows[1].delivery && rows[0].lines === 1 && Number(rows[0].q) === 6
      && rows[1].lines === expected && rows[1].dl === expected && keyOk === expected, JSON.stringify(rows)];
  });
  await safe("stesso numero del fornitore nello stesso anno (anche scritto diverso) → EC_DATI e nessun ricevimento", async () => {
    const l0 = await ledger();
    const d0 = await n("select count(*)::int n from purchase_order_deliveries");
    await as("admin");
    const e = await err("receive_purchase_order_ddt", recvBody({ ddt_number: " ver-25 / 01 ", attachment_path: null, operation_key: randomUUID(),
      lines: [{ item_id: open.item, quantity: 1 }] }));
    return [e === "EC_DATI" && (await ledger()) === l0 && (await n("select count(*)::int n from purchase_order_deliveries")) === d0, e];
  });
  await safe("«DDT non registrato»: register_incoming_ddt su un ricevimento del seed; la seconda volta EC_STATO", async () => {
    await su();
    const del = await one<{ id: string }>(
      `select d.id from purchase_order_deliveries d where d.organization_id = $1
          and not exists (select 1 from ddt_documents x where x.purchase_order_delivery_id = d.id) order by d.delivered_at limit 1`, [ORG]);
    await as("admin");
    const r = await call("register_incoming_ddt", { delivery_id: del!.id, ddt_number: "VER-SEED-1", ddt_date: "2026-06-13", operation_key: randomUUID() });
    const again = await err("register_incoming_ddt", { delivery_id: del!.id, ddt_number: "VER-SEED-2", ddt_date: "2026-06-13", operation_key: randomUUID() });
    const lines = await n("select count(*)::int n from ddt_lines where ddt_id = $1", [r.id]);
    const expected = await n("select count(*)::int n from purchase_order_delivery_lines where delivery_id = $1", [del!.id]);
    return [again === "EC_STATO" && lines === expected && lines > 0, `${again} ${lines}/${expected}`];
  });

  // --- Reso al fornitore ---------------------------------------------------------------------------
  const party = { sender_name: "Impresa Edile Demo S.r.l.", sender_address: "Via Magazzino 2, 00100 Città",
    recipient_name: "Fornitore di prova S.p.A.", recipient_address: "Via Fornitore 9, 00200 Città", port: "Franco",
    transport_by: "Mittente", goods_appearance: "Scatole", packages: 1 };
  const ret = (extra: Record<string, unknown> = {}) => ({ original_ddt_id: inDdt, lines: [{ original_line_id: inLine, quantity: 2 }],
    return_reason: "difettoso", return_reason_text: "", ...party, operation_key: randomUUID(), ...extra });
  const c0 = await counter();
  await safe("reso: oltre il ricevuto → EC_DATI; nessun numero consumato, nessun movimento", async () => {
    const l0 = await ledger();
    await as("admin");
    const e = await err("return_to_supplier", ret({ lines: [{ original_line_id: inLine, quantity: 7 }] }));
    return [e === "EC_DATI" && (await ledger()) === l0 && (await counter()) === c0, e];
  });
  await safe("reso: senza mittente o destinatario, motivo mancante o «altro» senza testo → EC_DATI", async () => {
    await as("admin");
    const a = await err("return_to_supplier", ret({ recipient_name: "" }));
    const b = await err("return_to_supplier", ret({ sender_address: " " }));
    const c = await err("return_to_supplier", ret({ return_reason: "" }));
    const d = await err("return_to_supplier", ret({ return_reason: "altro", return_reason_text: "" }));
    return [[a, b, c, d].every((x) => x === "EC_DATI") && (await counter()) === c0, [a, b, c, d].join("/")];
  });
  await safe("reso: capocantiere e operaio → EC_PERMESSO", async () => {
    await as("luca");
    const l = await err("return_to_supplier", ret());
    await as("giuseppe");
    const g = await err("return_to_supplier", ret());
    return [l === "EC_PERMESSO" && g === "EC_PERMESSO", `${l}/${g}`];
  });
  let ret1: Res | null = null;
  const retKey = randomUUID();
  await safe("reso: scarico + DDT numerato 1 (primo dell'anno), collegato all'arrivo, nota di credito in attesa", async () => {
    const m0 = await n("select count(*)::int n from stock_movements");
    const s0 = await stock(open.product);
    await as("admin");
    ret1 = await call("return_to_supplier", ret({ operation_key: retKey }));
    await su();
    const d = await one<{ original: string; kind: string; causale: string; op: string; cn: string; doc_date: string; issued_by: string }>(
      `select original_ddt_id original, kind, causale, operation_id op, (select status from ddt_credit_notes where ddt_id = d.id) cn,
              to_char(doc_date, 'YYYY-MM-DD') doc_date, issued_by from ddt_documents d where id = $1`, [ret1.id]);
    const movs = (await db.query<{ type: string; q: string; doc: string }>("select type, quantity::text q, document_ref doc from stock_movements where operation_id = $1", [d!.op])).rows;
    const today = (await one<{ d: string }>("select to_char((now() at time zone 'Europe/Rome')::date, 'YYYY-MM-DD') d"))!.d;
    return [ret1.number === 1 && ret1.year === romeYear && d!.doc_date === today && d!.original === inDdt && d!.kind === "reso_fornitore"
      && d!.causale === "Reso a fornitore" && d!.cn === "attesa" && movs.length === 1 && movs[0].type === "reso_fornitore" && Number(movs[0].q) === 2
      && movs[0].doc === `DDT 1/${romeYear}` && (await n("select count(*)::int n from stock_movements")) === m0 + 1 && (await stock(open.product)) === s0 - 2,
      JSON.stringify({ ret1, d, movs })];
  });
  await safe("reso: stessa chiave = stesso DDT (numero e contatore invariati); contenuto diverso = EC_CHIAVE", async () => {
    const l0 = await ledger();
    const c1 = await counter();
    await as("admin");
    const again = await call("return_to_supplier", ret({ operation_key: retKey }));
    const diff = await err("return_to_supplier", ret({ operation_key: retKey, lines: [{ original_line_id: inLine, quantity: 1 }] }));
    return [again.id === ret1!.id && again.duplicate && again.number === 1 && diff === "EC_CHIAVE" && (await ledger()) === l0 && (await counter()) === c1,
      `${again.duplicate}/${diff}`];
  });
  await safe("reso: fino al massimo (ricevuto − già reso), poi EC_DATI", async () => {
    await as("admin");
    const r2 = await call("return_to_supplier", ret({ lines: [{ original_line_id: inLine, quantity: 4 }], return_reason: "eccedenza" }));
    const over = await err("return_to_supplier", ret({ lines: [{ original_line_id: inLine, quantity: 0.001 }] }));
    return [r2.number === 2 && over === "EC_DATI", `${r2.number}/${over}`];
  });
  await safe("riferimento all'originale sempre presente: ogni reso ha original_ddt_id e righe collegate alle righe di arrivo", async () => {
    const bad = await n(`select count(*)::int n from ddt_documents d where d.kind = 'reso_fornitore'
       and (d.original_ddt_id is null or exists (select 1 from ddt_lines l where l.ddt_id = d.id and l.original_line_id is null))`);
    await su();
    const noOrig = await fails(`insert into ddt_documents (organization_id, direction, kind, status, return_reason, warehouse_id)
      values ($1, 'uscita', 'reso_fornitore', 'bozza', 'difettoso', $2)`, [ORG, WH_CENTRAL]);
    return [bad === 0 && noOrig !== null, noOrig ?? "inserito senza originale"];
  });

  // --- DDT generico -------------------------------------------------------------------------------
  const draftId = randomUUID();
  const draft = (extra: Record<string, unknown> = {}) => ({ id: draftId, causale: "Conto lavorazione", ...party,
    recipient_name: "Cliente  DI prova", recipient_address: "via   Cliente 5", site_id: SITE_VILLA, job_ref: "",
    lines: [{ code: "LIB-1", description: "Ponteggio a noleggio", quantity: 3, unit: "pz" }], operation_key: randomUUID(), ...extra });
  await safe("generico: bozza salvata e modificabile, senza numero", async () => {
    const l0 = await ledger();
    await as("admin");
    await call("save_ddt_draft", draft({ recipient_name: "" }));
    await call("save_ddt_draft", draft({ recipient_name: "", notes: "bozza 2" }));
    await su();
    const d = await one<{ status: string; number: number | null; notes: string }>("select status, number, notes from ddt_documents where id = $1", [draftId]);
    return [d!.status === "bozza" && d!.number === null && d!.notes === "bozza 2" && (await ledger()) === l0, JSON.stringify(d)];
  });
  await safe("generico: emissione senza destinatario → EC_DATI; senza conferma «non modifica il magazzino» → EC_DATI", async () => {
    await as("admin");
    const noRecipient = await err("issue_ddt", { id: draftId, confirm_no_stock: true, operation_key: randomUUID() });
    await call("save_ddt_draft", draft());
    const noConfirm = await err("issue_ddt", { id: draftId, operation_key: randomUUID() });
    const falseConfirm = await err("issue_ddt", { id: draftId, confirm_no_stock: false, operation_key: randomUUID() });
    return [noRecipient === "EC_DATI" && noConfirm === "EC_DATI" && falseConfirm === "EC_DATI" && (await counter()) === 2, `${noRecipient}/${noConfirm}/${falseConfirm}`];
  });
  const issueKey = randomUUID();
  await safe("generico: emesso con numero 3, righe copiate, magazzino invariato, audit con la conferma", async () => {
    const l0 = await ledger();
    await as("admin");
    const r = await call("issue_ddt", { id: draftId, confirm_no_stock: true, operation_key: issueKey });
    const again = await call("issue_ddt", { id: draftId, confirm_no_stock: true, operation_key: issueKey });
    await su();
    const lines = await n("select count(*)::int n from ddt_lines where ddt_id = $1", [draftId]);
    const audit = await one<{ d: { magazzino: string; conferma: boolean } }>("select details d from audit_logs where action = 'ddt.emesso' and entity_id = $1", [draftId]);
    return [r.number === 3 && again.duplicate && again.number === 3 && lines === 1 && (await ledger()) === l0
      && audit!.d.magazzino === "invariato" && audit!.d.conferma === true, JSON.stringify(r)];
  });
  await safe("generico: bozza già emessa non si risalva né si riemette (EC_STATO)", async () => {
    await as("admin");
    const s = await err("save_ddt_draft", draft());
    const i = await err("issue_ddt", { id: draftId, confirm_no_stock: true, operation_key: randomUUID() });
    return [s === "EC_STATO" && i === "EC_STATO", `${s}/${i}`];
  });

  // --- Immutabilità -------------------------------------------------------------------------------
  await safe("DDT emesso: il titolare non scrive né cancella direttamente (nessun privilegio)", async () => {
    await as("admin");
    const u = await fails("update ddt_documents set notes = 'x' where id = $1", [draftId]);
    const d = await fails("delete from ddt_documents where id = $1", [draftId]);
    const l = await fails("update ddt_lines set quantity = 99 where ddt_id = $1", [draftId]);
    const i = await fails("insert into ddt_documents (organization_id, direction, kind, status) values ($1, 'uscita', 'generico', 'bozza')", [ORG]);
    return [u !== null && d !== null && l !== null && i !== null, [u, d, l, i].map(code).join("/")];
  });
  await safe("DDT emesso: anche dal SQL Editor (superuser) né modifica né cancellazione né ritorno in bozza", async () => {
    await su();
    const u = await fails("update ddt_documents set recipient_name = 'Cambiato' where id = $1", [draftId]);
    const num = await fails("update ddt_documents set number = 99 where id = $1", [draftId]);
    const back = await fails("update ddt_documents set status = 'bozza', number = null, doc_date = null, issued_at = null where id = $1", [draftId]);
    const d = await fails("delete from ddt_documents where id = $1", [draftId]);
    const l = await fails("delete from ddt_lines where ddt_id = $1", [draftId]);
    const cn = await fails("delete from ddt_credit_notes where ddt_id = $1", [ret1!.id]);
    const tr = await fails("truncate ddt_lines");
    return [[u, num, back, d, l, cn, tr].every((x) => x !== null), [u, num, back, d, l, cn, tr].map(code).join("/")];
  });

  // --- Annullamento ------------------------------------------------------------------------------
  await safe("annullamento senza motivo → EC_DATI; generico annullato tiene il numero, nessun movimento", async () => {
    const l0 = await ledger();
    await as("admin");
    const noReason = await err("cancel_ddt", { id: draftId, reason: " ", operation_key: randomUUID() });
    await call("cancel_ddt", { id: draftId, reason: "Destinatario errato", operation_key: randomUUID() });
    const again = await err("cancel_ddt", { id: draftId, reason: "Di nuovo", operation_key: randomUUID() });
    await su();
    const d = await one<{ status: string; number: number }>("select status, number from ddt_documents where id = $1", [draftId]);
    return [noReason === "EC_DATI" && again === "EC_STATO" && d!.status === "annullato" && d!.number === 3 && (await ledger()) === l0, JSON.stringify(d)];
  });
  await safe("dopo un annullato il numero successivo è 4 (nessun riuso, nessun buco)", async () => {
    await as("admin");
    const id = randomUUID();
    await call("save_ddt_draft", { ...draft(), id, operation_key: randomUUID() });
    const r = await call("issue_ddt", { id, confirm_no_stock: true, operation_key: randomUUID() });
    return [r.number === 4, String(r.number)];
  });
  await safe("DDT in entrata con resi emessi: annullamento rifiutato (EC_STATO)", async () => {
    await as("admin");
    const e = await err("cancel_ddt", { id: inDdt, reason: "Numero errato", operation_key: randomUUID() });
    return [e === "EC_STATO", e];
  });
  await safe("reso annullato (merce non partita): rettifica in aumento registrata, nota di credito «non dovuta», quantità di nuovo restituibili", async () => {
    const m0 = await n("select count(*)::int n from stock_movements");
    const s0 = await stock(open.product);
    await as("admin");
    await call("cancel_ddt", { id: ret1!.id, reason: "Il corriere non ha ritirato", operation_key: randomUUID() });
    await su();
    const d = await one<{ status: string; number: number; cop: string; cn: string }>(
      "select status, number, cancel_operation_id cop, (select status from ddt_credit_notes where ddt_id = d.id) cn from ddt_documents d where id = $1", [ret1!.id]);
    const mv = await one<{ type: string; q: string; dest: string; src: string | null }>(
      "select type, quantity::text q, to_warehouse_id::text dest, from_warehouse_id::text src from stock_movements where operation_id = $1", [d!.cop]);
    const orig = await n("select count(*)::int n from stock_movements where operation_id = (select operation_id from ddt_documents where id = $1)", [ret1!.id]);
    await as("admin");
    const again = await call("return_to_supplier", ret({ lines: [{ original_line_id: inLine, quantity: 2 }], return_reason: "non_conforme" }));
    return [d!.status === "annullato" && d!.number === 1 && d!.cn === "non_dovuta" && mv!.type === "rettifica" && Number(mv!.q) === 2
      && mv!.dest === WH_CENTRAL && mv!.src === null && orig === 1 && (await n("select count(*)::int n from stock_movements")) === m0 + 2
      && (await stock(open.product)) === s0 + 2 - 2 && again.number === 5, JSON.stringify({ d, mv, again: again.number })];
  });
  await safe("nota di credito: ricevuta senza numero o data → EC_DATI; ricevuta → il reso non si annulla più", async () => {
    await su();
    const last = await one<{ id: string }>("select id from ddt_documents where kind = 'reso_fornitore' and status = 'emesso' and number = 5 and organization_id = $1", [ORG]);
    await as("admin");
    const e = await err("set_ddt_credit_note", { ddt_id: last!.id, status: "ricevuta", number: "", date: "", operation_key: randomUUID() });
    await call("set_ddt_credit_note", { ddt_id: last!.id, status: "ricevuta", number: "NC-1", date: yesterday, amount: 10.5, operation_key: randomUUID() });
    const closed = await err("set_ddt_credit_note", { ddt_id: last!.id, status: "non_dovuta", operation_key: randomUUID() });
    const cancel = await err("cancel_ddt", { id: last!.id, reason: "Ripensamento", operation_key: randomUUID() });
    return [e === "EC_DATI" && closed === "EC_STATO" && cancel === "EC_STATO", `${e}/${closed}/${cancel}`];
  });
  await safe("nessun effetto sui movimenti oltre a scarichi dei resi e rettifiche degli annullamenti", async () => {
    const bad = await n(`select count(*)::int n from stock_movements m
       where m.operation_id in (select operation_id from ddt_documents where operation_id is not null union select cancel_operation_id from ddt_documents where cancel_operation_id is not null)
         and m.type not in ('reso_fornitore', 'rettifica')`);
    const ops = await n(`select count(*)::int n from ddt_documents where kind <> 'reso_fornitore' and (operation_id is not null or cancel_operation_id is not null)`);
    return [bad === 0 && ops === 0, `${bad}/${ops}`];
  });

  // --- Permessi per ruolo e lettura -----------------------------------------------------------
  await safe("capocantiere e operaio: nessun DDT, riga, nota di credito o serie visibile", async () => {
    const out: number[] = [];
    for (const who of ["luca", "giuseppe"] as const) {
      await as(who);
      for (const t of ["ddt_documents", "ddt_lines", "ddt_credit_notes", "ddt_series"]) {
        out.push(Number((await one<{ n: number }>(`select count(*)::int n from ${t}`))!.n));
      }
    }
    await as("admin");
    const admin = Number((await one<{ n: number }>("select count(*)::int n from ddt_documents"))!.n);
    return [out.every((x) => x === 0) && admin > 0, `${out.join(",")} / titolare ${admin}`];
  });
  await safe("capocantiere e operaio: tutte le funzioni DDT e i suggerimenti → EC_PERMESSO", async () => {
    const res: string[] = [];
    for (const who of ["luca", "giuseppe"] as const) {
      await as(who);
      res.push(await err("save_ddt_draft", draft({ id: randomUUID() })));
      res.push(await err("issue_ddt", { id: draftId, confirm_no_stock: true, operation_key: randomUUID() }));
      res.push(await err("cancel_ddt", { id: inDdt, reason: "prova", operation_key: randomUUID() }));
      res.push(await err("set_ddt_credit_note", { ddt_id: ret1!.id, status: "non_dovuta", operation_key: randomUUID() }));
      res.push(await err("register_incoming_ddt", { delivery_id: secondDelivery, ddt_number: "X", ddt_date: yesterday, operation_key: randomUUID() }));
      res.push(await err("set_ddt_attachment", { id: inDdt, attachment_path: attach, operation_key: randomUUID() }));
      res.push(code(await fails("select * from public.ddt_party_suggestions('mittente', '')")));
      res.push(code(await fails("select * from public.ddt_party_suggestions('destinatario', 'prova')")));
      res.push(code(await fails("select * from public.ddt_field_suggestions('port', '')")));
    }
    return [res.every((x) => x === "EC_PERMESSO"), res.join(",")];
  });

  // --- Suggerimenti -----------------------------------------------------------------------------
  await safe("suggerimenti mittente: prima l'azienda, poi i valori usati, senza doppioni", async () => {
    await as("admin");
    const rows = (await db.query<{ name: string; source: string }>("select * from public.ddt_party_suggestions('mittente', '')")).rows;
    return [rows[0]?.source === "azienda" && rows[0]?.name === company.legal_name && rows.length <= 10,
      JSON.stringify(rows)];
  });
  await safe("suggerimenti destinatario: maiuscole e spazi diversi = una sola voce; la ricerca li ignora", async () => {
    await as("admin");
    // Due DDT con lo stesso destinatario scritto in modo diverso.
    for (const [name, addr] of [["CLIENTE di  Prova", "Via  Cliente 5"], ["cliente di prova", "via cliente 5"]]) {
      const id = randomUUID();
      await call("save_ddt_draft", { ...draft(), id, recipient_name: name, recipient_address: addr, operation_key: randomUUID() });
      await call("issue_ddt", { id, confirm_no_stock: true, operation_key: randomUUID() });
    }
    const all = (await db.query<{ name: string; address: string }>("select * from public.ddt_party_suggestions('destinatario', '')")).rows;
    const q1 = (await db.query<{ name: string }>("select * from public.ddt_party_suggestions('destinatario', '  CLIENTE   DI ')")).rows;
    const q2 = (await db.query<{ name: string }>("select * from public.ddt_party_suggestions('destinatario', 'VIA CLIENTE')")).rows;
    const keys = all.map((r) => `${r.name}|${r.address}`.toLowerCase().replace(/\s+/g, " "));
    const dup = keys.length !== new Set(keys).size;
    return [!dup && q1.length === 1 && q1[0].name === "cliente di prova" && q2.length === 1 && all.length <= 10,
      JSON.stringify({ all, q1, q2 })];
  });
  await safe("suggerimenti: al massimo 10, dal più recente", async () => {
    await as("admin");
    for (let i = 0; i < 11; i++) {
      const id = randomUUID();
      await call("save_ddt_draft", { ...draft(), id, recipient_name: `Destinatario ${String(i).padStart(2, "0")}`, recipient_address: `Via ${i}`, operation_key: randomUUID() });
      await call("issue_ddt", { id, confirm_no_stock: true, operation_key: randomUUID() });
    }
    const rows = (await db.query<{ name: string }>("select * from public.ddt_party_suggestions('destinatario', '')")).rows;
    return [rows.length === 10 && rows[0].name === "Destinatario 10" && rows[9].name === "Destinatario 01", rows.map((r) => r.name).join(",")];
  });
  // --- P.IVA / Codice fiscale nei riquadri -------------------------------------------------------------------
  await safe("P.IVA / C.F.: facoltativo, fino a 20 lettere maiuscole e cifre (P.IVA o codice fiscale, senza cifra di controllo)", async () => {
    await as("admin");
    const saved: string[] = [];
    for (const vat of ["", "12345678901", "RSSMRA80A01H501U", "ABCDEFGHIJ0123456789", "00000000000"]) {
      const id = randomUUID();
      await call("save_ddt_draft", { ...draft(), id, sender_vat: vat, recipient_vat: vat, operation_key: randomUUID() });
      await su();
      const r = await one<{ s: string; r: string }>("select sender_vat s, recipient_vat r from ddt_documents where id = $1", [id]);
      await as("admin");
      if (r!.s === vat && r!.r === vat) saved.push(vat);
    }
    return [saved.length === 5, saved.join(",")];
  });
  await safe("P.IVA / C.F.: minuscole, spazi, simboli o oltre 20 caratteri → EC_DATI (mittente e destinatario); vincolo in tabella", async () => {
    await as("admin");
    const res: string[] = [];
    for (const vat of ["rssmra80a01h501u", "IT 12345678901", "IT-123", "ABCDEFGHIJ01234567890"]) {
      res.push(await err("save_ddt_draft", { ...draft(), id: randomUUID(), recipient_vat: vat, operation_key: randomUUID() }));
      res.push(await err("save_ddt_draft", { ...draft(), id: randomUUID(), sender_vat: vat, operation_key: randomUUID() }));
    }
    const msg = await fails("select public.save_ddt_draft($1::jsonb)", [JSON.stringify({ ...draft(), id: randomUUID(), recipient_vat: "it 1", operation_key: randomUUID() })]);
    await su();
    const direct = await fails("update ddt_documents set recipient_vat = 'it 1' where id = $1", [draftId]);
    return [res.every((x) => x === "EC_DATI") && /P\.IVA \/ C\.F\./.test(msg ?? "") && direct !== null, `${res.join(",")} | ${msg} | ${direct}`];
  });
  await safe("P.IVA / C.F. copiata da azienda o fornitore: maiuscole, senza separatori, testo tra parentesi ignorato; non valida → vuota", async () => {
    await su();
    const r = await one<{ a: string; b: string; c: string; d: string; e: string }>(`select public._ddt_tax_id_norm('IT00000000000 (fittizia)') a,
      public._ddt_tax_id_norm('it 012.345-678/90') b, public._ddt_tax_id_norm('P.IVA: 0123') c, public._ddt_tax_id_norm(repeat('A', 21)) d,
      public._ddt_tax_id_norm(null) e`);
    return [r!.a === "IT00000000000" && r!.b === "IT01234567890" && r!.c === "" && r!.d === "" && r!.e === "", JSON.stringify(r)];
  });
  await safe("P.IVA / C.F.: il mittente proposto prende la P.IVA dell'azienda; i suggerimenti compilano anche questo campo", async () => {
    await as("admin");
    const id = randomUUID();
    await call("save_ddt_draft", { ...draft(), id, recipient_name: "Cliente fiscale", recipient_address: "Via Fiscale 1", recipient_vat: "RSSMRA80A01H501U", operation_key: randomUUID() });
    await call("issue_ddt", { id, confirm_no_stock: true, operation_key: randomUUID() });
    const m = (await db.query<{ vat: string; source: string }>("select * from public.ddt_party_suggestions('mittente', '')")).rows;
    const d = (await db.query<{ name: string; vat: string }>("select * from public.ddt_party_suggestions('destinatario', 'cliente fiscale')")).rows;
    return [m[0]?.source === "azienda" && m[0]?.vat === company.vat_number && d.length === 1 && d[0].vat === "RSSMRA80A01H501U",
      JSON.stringify({ m: m[0], d })];
  });
  await safe("suggerimenti: nessuna fuga tra organizzazioni (titolare di un'altra impresa)", async () => {
    await asOrgD();
    const a = (await db.query("select * from public.ddt_party_suggestions('destinatario', '')")).rows.length;
    const b = (await db.query("select * from public.ddt_party_suggestions('destinatario', 'cliente')")).rows.length;
    const f = (await db.query<{ value: string }>("select * from public.ddt_field_suggestions('port', '')")).rows.map((r) => r.value);
    const docs = Number((await one<{ n: number }>("select count(*)::int n from ddt_documents"))!.n);
    return [a === 0 && b === 0 && docs === 0 && f.join(",") === "Franco,Assegnato", `${a}/${b}/${docs}/${f}`];
  });
  await safe("porto e trasporto a cura di: testo libero, suggerimenti dai valori usati più le proposte di base", async () => {
    await as("admin");
    const id = randomUUID();
    await call("save_ddt_draft", { ...draft(), id, port: "Franco destino", transport_by: "Vettore: Trasporti Prova", operation_key: randomUUID() });
    await call("issue_ddt", { id, confirm_no_stock: true, operation_key: randomUUID() });
    const port = (await db.query<{ value: string }>("select * from public.ddt_field_suggestions('port', '')")).rows.map((r) => r.value);
    const by = (await db.query<{ value: string }>("select * from public.ddt_field_suggestions('transport_by', 'VETTORE')")).rows.map((r) => r.value);
    return [port[0] === "Franco destino" && port.includes("Assegnato") && port.filter((x) => x.toLowerCase() === "franco").length === 1
      && by[0] === "Vettore: Trasporti Prova" && by.includes("Vettore"), `${port} | ${by}`];
  });
  await safe("titolare di un'altra impresa: non legge, non annulla e non usa come originale i DDT altrui", async () => {
    await asOrgD();
    const c = await err("cancel_ddt", { id: draftId, reason: "prova", operation_key: randomUUID() });
    const r = await err("return_to_supplier", ret());
    const a = await err("set_ddt_attachment", { id: inDdt, attachment_path: attach, operation_key: randomUUID() });
    return [c === "EC_DATI" && r === "EC_DATI" && a === "EC_DATI", `${c}/${r}/${a}`];
  });

  // --- Numerazione ---------------------------------------------------------------------------
  await safe("numerazione: riparte da 1 al cambio d'anno a Roma (31/12 23:30 → 2026; 1/1 00:10 Roma = 31/12 23:10 UTC → 2027)", async () => {
    await su();
    const q = async (ts: string) => (await one<{ year: number; number: number }>("select * from public._ddt_next_number($1, 'U', $2::timestamptz)", [ORG_E, ts]))!;
    const a = await q("2026-12-31 23:00:00 Europe/Rome");
    const b = await q("2026-12-31 23:30:00 Europe/Rome");
    const c = await q("2026-12-31 23:10:00+00");
    const d = await q("2027-01-01 08:00:00 Europe/Rome");
    const e = await q("2027-12-31 23:00:00+00");
    return [a.year === 2026 && a.number === 1 && b.year === 2026 && b.number === 2 && c.year === 2027 && c.number === 1
      && d.year === 2027 && d.number === 2 && e.year === 2028 && e.number === 1, JSON.stringify([a, b, c, d, e])];
  });
  await safe("numerazione: un errore dopo la presa del numero non lascia buchi (EC_GIACENZA nel reso)", async () => {
    if (!other) return [true, "nessuna seconda riga nell'ordine: prova non applicabile"];
    await su();
    const otherLine = await one<{ id: string; q: string; ddt: string }>(
      "select l.id, l.quantity::text q, l.ddt_id ddt from ddt_lines l join ddt_documents d on d.id = l.ddt_id where d.purchase_order_delivery_id = $1 and l.delivery_item_id = $2", [secondDelivery, other.item]);
    const avail = await stock(other.product);
    // Si porta la giacenza a zero con una rettifica registrata (come farebbe il titolare), poi si prova il reso.
    await as("admin");
    await one("select public.register_stock_operation($1::jsonb)", [JSON.stringify({ kind: "rettifica", adjustment: "diminuzione",
      operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL, reason: "Verifica numerazione DDT: giacenza a zero",
      lines: [{ product_id: other.product, quantity: avail }] })]);
    const c1 = await counter();
    await as("admin");
    const e = await err("return_to_supplier", ret({ original_ddt_id: otherLine!.ddt, lines: [{ original_line_id: otherLine!.id, quantity: Number(otherLine!.q) }] }));
    // Si ripristina la giacenza (rettifica registrata) e il reso successivo prende il numero subito dopo.
    await one("select public.register_stock_operation($1::jsonb)", [JSON.stringify({ kind: "rettifica", adjustment: "aumento",
      operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL, reason: "Verifica numerazione DDT: giacenza ripristinata",
      lines: [{ product_id: other.product, quantity: avail }] })]);
    const ok = await call("return_to_supplier", ret({ original_ddt_id: otherLine!.ddt, lines: [{ original_line_id: otherLine!.id, quantity: Number(otherLine!.q) }] }));
    return [e === "EC_GIACENZA" && (await counter()) === c1 + 1 && ok.number === c1 + 1, `${e} contatore ${c1} → ${await counter()}, nuovo ${ok.number}`];
  });
  await safe("numerazione: numeri in uscita consecutivi da 1, senza buchi né doppioni (annullati compresi)", async () => {
    await su();
    const rows = (await db.query<{ number: number }>("select number from ddt_documents where organization_id = $1 and direction = 'uscita' and year = $2 and number is not null order by number", [ORG, romeYear])).rows;
    const nums = rows.map((r) => r.number);
    return [nums.length > 0 && nums.every((x, i) => x === i + 1) && nums.length === (await counter()), nums.join(",")];
  });
  await safe("contatore iniziale (query di docs/ddt.md): ultimo 57 → primo DDT 58; seconda esecuzione e dopo un DDT rifiutate", async () => {
    await su();
    const first = await fails(initialCounterSql(ORG_D, romeYear, 57));
    const twice = await fails(initialCounterSql(ORG_D, romeYear, 60));
    await asOrgD();
    const id = randomUUID();
    await call("save_ddt_draft", { ...draft(), id, site_id: null, operation_key: randomUUID() });
    const r = await call("issue_ddt", { id, confirm_no_stock: true, operation_key: randomUUID() });
    await su();
    const otherYear = await fails(initialCounterSql(ORG_D, romeYear + 1, 10));
    await db.query("delete from document_counters where organization_id = $1 and key = 'ddt:U' and year = $2", [ORG_D, romeYear + 1]);
    await db.query("delete from document_counters where organization_id = $1 and key = 'ddt:U' and year = $2", [ORG_D, romeYear]);
    const afterDdt = await fails(initialCounterSql(ORG_D, romeYear, 57));
    return [first === null && twice !== null && r.number === 58 && otherYear === null && afterDdt !== null,
      `${first} | ${twice?.slice(0, 60)} | ${r.number} | ${afterDdt?.slice(0, 60)}`];
  });

  // --- Storage -----------------------------------------------------------------------------------
  await safe("storage: capocantiere e operaio continuano a caricare e leggere foto e documenti dei propri cantieri", async () => {
    // Regole invariate dalla 0002: foto caricate da chi ha accesso al cantiere; documenti caricati dal titolare e letti dal capocantiere.
    const photoLuca = `${ORG}/${SITE_VILLA}/${randomUUID()}.jpg`;
    const docLuca = `${ORG}/${SITE_VILLA}/${randomUUID()}-verbale.pdf`;
    await as("admin");
    const b = await fails("insert into storage.objects (bucket_id, name) values ('documents', $1)", [docLuca]);
    await as("luca");
    const a = await fails("insert into storage.objects (bucket_id, name) values ('site-photos', $1)", [photoLuca]);
    const readL = Number((await one<{ n: number }>("select count(*)::int n from storage.objects where name = any($1)", [[photoLuca, docLuca]]))!.n);
    await su();
    const site = await one<{ id: string }>(
      "select sa.site_id id from site_assignments sa join profiles p on p.employee_id = sa.employee_id where p.user_id = 'a0000000-0000-4000-8000-000000000004' and sa.end_date is null limit 1");
    const photoG = `${ORG}/${site?.id ?? SITE_VILLA}/${randomUUID()}.jpg`;
    await as("giuseppe");
    const c = site ? await fails("insert into storage.objects (bucket_id, name) values ('site-photos', $1)", [photoG]) : "operaio senza cantiere";
    const readG = Number((await one<{ n: number }>("select count(*)::int n from storage.objects where name = $1", [photoG]))!.n);
    await as("admin");
    const readA = Number((await one<{ n: number }>("select count(*)::int n from storage.objects where name = any($1)", [[photoLuca, docLuca, photoG]]))!.n);
    return [a === null && b === null && readL === 2 && c === null && readG === 1 && readA === 3, `${a} | ${b} | ${readL} | ${c} | ${readG} | ${readA}`];
  });
  await safe("storage: capocantiere e operaio non leggono né caricano allegati DDT e logo", async () => {
    const res: string[] = [];
    for (const who of ["luca", "giuseppe"] as const) {
      await as(who);
      res.push(String((await one<{ n: number }>("select count(*)::int n from storage.objects where name = any($1)", [[attach, logo]]))!.n));
      res.push(code(await fails("insert into storage.objects (bucket_id, name) values ('documents', $1)", [`${ORG}/ddt/${romeYear}/${randomUUID()}.pdf`])));
    }
    return [res.filter((_, i) => i % 2 === 0).every((x) => x === "0") && res.filter((_, i) => i % 2 === 1).every((x) => x !== "nessun errore"), res.join(",")];
  });
  await safe("storage: titolare di un'altra impresa non legge né carica nella cartella ddt altrui", async () => {
    await asOrgD();
    const r = Number((await one<{ n: number }>("select count(*)::int n from storage.objects where name = $1", [attach]))!.n);
    const w = await fails("insert into storage.objects (bucket_id, name) values ('documents', $1)", [`${ORG}/ddt/${romeYear}/${randomUUID()}.pdf`]);
    const own = await fails("insert into storage.objects (bucket_id, name) values ('documents', $1)", [`${ORG_D}/ddt/${romeYear}/${randomUUID()}.pdf`]);
    return [r === 0 && w !== null && own === null, `${r} | ${w} | ${own}`];
  });
  await safe("storage: allegato collegato a un DDT non cancellabile; file non collegato cancellabile dal titolare", async () => {
    const loose = `${ORG}/ddt/${romeYear}/${randomUUID()}.pdf`;
    await upload(loose);
    await as("admin");
    await db.query("delete from storage.objects where name = any($1)", [[attach, loose]]);
    const left = await n("select count(*)::int n from storage.objects where name = any($1)", [[attach, loose]]);
    return [left === 1 && (await n("select count(*)::int n from storage.objects where name = $1", [attach])) === 1, String(left)];
  });
  await safe("allegato aggiunto dopo: una volta sola, solo al DDT in entrata", async () => {
    await su();
    const target = await one<{ id: string }>("select id from ddt_documents where organization_id = $1 and direction = 'entrata' and attachment_path is null limit 1", [ORG]);
    const p1 = `${ORG}/ddt/${romeYear}/${randomUUID()}.jpg`;
    await upload(p1);
    await as("admin");
    const ok = await err("set_ddt_attachment", { id: target!.id, attachment_path: p1, operation_key: randomUUID() });
    const twice = await err("set_ddt_attachment", { id: target!.id, attachment_path: p1, operation_key: randomUUID() });
    const out = await err("set_ddt_attachment", { id: draftId, attachment_path: p1, operation_key: randomUUID() });
    return [ok === "nessun errore" && twice === "EC_STATO" && out === "EC_STATO", `${ok}/${twice}/${out}`];
  });

  // --- Cancellazione di un'organizzazione con DDT (consenso esplicito, come 0006) ---------------------
  await safe("cancellazione di un'organizzazione con DDT: rifiutata senza consenso, completa con consenso", async () => {
    await su();
    const no = await fails("delete from organizations where id = $1", [ORG_D]);
    await db.exec("begin");
    await db.exec("select set_config('edilcontrol.allow_org_delete', 'on', true)");
    const yes = await fails("delete from organizations where id = $1", [ORG_D]);
    const left = yes ? -1 : await n("select count(*)::int n from ddt_documents where organization_id = $1", [ORG_D]);
    await db.exec("rollback");
    return [no !== null && yes === null && left === 0, `${no?.slice(0, 50)} | ${yes} | ${left}`];
  });
}
