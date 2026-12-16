/**
 * db:verify — sezione 0026 (DDT dalle operazioni di magazzino).
 *
 * Gira dopo la sezione 0025, sullo stesso database PGlite (migrazioni + seed dimostrativo). Solo dati fittizi.
 * Le prove con due sessioni vere sono in verify-concurrency.ts su PostgreSQL 16.
 */
import { randomUUID } from "node:crypto";
import type { DdtCtx } from "./verify-ddt";

const ORG = "de000000-0012-4000-8000-000000000001";
const SITE_VILLA = "de000000-0003-4000-8000-000000000001";
const WH_CENTRAL = "de000000-0005-4000-8000-000000000001";
const WH_BERGAMO = "de000000-0005-4000-8000-000000000002";
const WH_VAN = "de000000-0005-4000-8000-000000000003";
const ORG_D_ADMIN = "d0000000-0025-4000-8000-0000000000aa";

type Res = { id: string; number: number | null; year: number | null; status: string; operation_id: string | null; duplicate: boolean; operation_number?: string };

export async function ddtOperazioniChecks({ db, one, as, fails, check }: DdtCtx) {
  console.log("\nDDT dalle operazioni di magazzino (0026)");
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
  const call = async (fn: string, p: Record<string, unknown>) => (await one<{ r: Res }>(`select public.${fn}($1::jsonb) as r`, [JSON.stringify(p)]))!.r;
  const err = async (fn: string, p: Record<string, unknown>) => code(await fails(`select public.${fn}($1::jsonb)`, [JSON.stringify(p)]));
  const msg = async (fn: string, p: Record<string, unknown>) => (await fails(`select public.${fn}($1::jsonb)`, [JSON.stringify(p)])) ?? "nessun errore";
  const n = async (sql: string, params: unknown[] = []) => { await su(); return Number((await one<{ n: number }>(sql, params))!.n); };
  const ledger = async () => { await su(); return JSON.stringify((await db.query("select count(*)::int n, md5(coalesce(string_agg(id::text || quantity::text, ',' order by id), '')) h from stock_movements")).rows[0]); };
  const ops = () => n("select count(*)::int n from stock_operations");
  type Info = { eligible: boolean; site_id: string | null; reason: string; direction: string; causale: string; late: boolean; carrier: string; job_ref: string;
    sender: { name: string; place: string }; recipient: { name: string; address: string; vat: string; place: string };
    lines: { product_id: string; quantity: number; code: string; description: string; unit: string }[]; active_ddt_id: string | null };
  const defaults = async (op: string) => (await one<{ r: Info }>("select public.ddt_operation_defaults($1) as r", [op]))!.r;
  const stockOp = async (p: Record<string, unknown>) => {
    await as("admin");
    return (await one<{ r: { id: string; number: string } }>("select public.register_stock_operation($1::jsonb) as r", [JSON.stringify({ operation_key: randomUUID(), ...p })]))!.r;
  };
  const upload = async (path: string) => { await su(); await db.query("insert into storage.objects (bucket_id, name) values ('documents', $1)", [path]); };
  await su();
  const romeYear = Number((await one<{ y: number }>("select extract(year from (now() at time zone 'Europe/Rome'))::int y"))!.y);
  const yesterday = (await one<{ d: string }>("select to_char((now() at time zone 'Europe/Rome')::date - 1, 'YYYY-MM-DD') d"))!.d;
  const company = (await one<{ n: string }>("select coalesce(nullif(trim(legal_name), ''), name) n from organizations where id = $1", [ORG]))!.n;

  // Due articoli con giacenza nel magazzino centrale.
  const prods = (await db.query<{ id: string; q: string }>(
    `select product_id id, (coalesce(sum(case when to_warehouse_id = $1 then quantity end), 0)
                          - coalesce(sum(case when from_warehouse_id = $1 then quantity end), 0))::text q
       from stock_movements group by product_id
     having coalesce(sum(case when to_warehouse_id = $1 then quantity end), 0)
          - coalesce(sum(case when from_warehouse_id = $1 then quantity end), 0) >= 20
      order by product_id limit 3`, [WH_CENTRAL])).rows;
  const [P1, P2, P3] = prods.map((r) => r.id);
  const supplier = (await one<{ id: string }>("select id from suppliers where organization_id = $1 order by name limit 1", [ORG]))!.id;
  const lines = (a = 3, b = 2) => [{ product_id: P1, quantity: a }, { product_id: P2, quantity: b }];
  const party = { sender_name: company, sender_address: "Via Magazzino 2, 00100 Città", recipient_name: company,
    recipient_address: "Via Magazzino 2, 00100 Città", causale: "Consegna a cantiere/commessa", transport_by: "Mittente", port: "Franco" };

  // --- Catalogo ---------------------------------------------------------------------------------------
  const FNS = ["ddt_operation_defaults", "save_operation_ddt", "issue_operation_ddt", "register_operation_client_ddt",
    "register_stock_operation_with_ddt", "ddt_site_products"];
  await safe("RPC 0026: SECURITY DEFINER, search_path=public, eseguibili da authenticated e non da anon", async () => {
    await su();
    const rows = (await db.query<{ proname: string; def: boolean; cfg: string; auth: boolean; anon: boolean }>(
      `select p.proname, p.prosecdef def, array_to_string(p.proconfig, ',') cfg,
              has_function_privilege('authenticated', p.oid, 'execute') auth, has_function_privilege('anon', p.oid, 'execute') anon
         from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any($1)`, [FNS])).rows;
    return [rows.length === FNS.length && rows.every((r) => r.def && r.cfg === "search_path=public" && r.auth && !r.anon), JSON.stringify(rows)];
  });
  await safe("ddt_operation_links: nessuna scrittura per authenticated; cancellazione rifiutata anche in contesto privilegiato", async () => {
    await su();
    const priv = await n(`select (has_table_privilege('authenticated', 'public.ddt_operation_links', 'INSERT')
      or has_table_privilege('authenticated', 'public.ddt_operation_links', 'UPDATE')
      or has_table_privilege('authenticated', 'public.ddt_operation_links', 'DELETE'))::int n`);
    const del = await fails("delete from ddt_operation_links");
    const upd = await fails("update ddt_operation_links set active = true where not active");
    return [priv === 0 && del !== null, `${priv} | ${del} | ${upd}`];
  });
  await safe("resi della 0025: collegamento all'operazione presente; nuovo DDT per quell'operazione → EC_STATO", async () => {
    await su();
    const r = await one<{ id: string; op: string }>("select id, operation_id op from ddt_documents where kind = 'reso_fornitore' and status = 'emesso' and organization_id = $1 limit 1", [ORG]);
    const linked = await n("select count(*)::int n from ddt_operation_links where ddt_id = $1 and active", [r!.id]);
    await as("admin");
    const e = await err("save_operation_ddt", { id: randomUUID(), operation_id: r!.op, ...party, operation_key: randomUUID() });
    return [linked === 1 && e === "EC_STATO", `${linked} | ${e}`];
  });

  // --- Proposte per tipo ------------------------------------------------------------------------------
  const toSite = await stockOp({ kind: "affidamento", from_warehouse_id: WH_CENTRAL, site_id: SITE_VILLA, lines: lines() });
  await safe("proposte: affidamento al cantiere → «Consegna a cantiere/commessa», destinatario azienda, luogo = cantiere, rif. commessa con committente", async () => {
    await as("admin");
    const d = await defaults(toSite.id);
    return [d.eligible && d.direction === "uscita" && d.causale === "Consegna a cantiere/commessa" && d.recipient.name === company
      && d.recipient.place === "Via delle Ginestre 12, Brescia" && d.site_id === SITE_VILLA && d.job_ref.startsWith("Committente: Famiglia Rossi")
      && d.lines.length === 2 && !d.late, JSON.stringify(d)];
  });
  await safe("proposte: furgone (targa nel vettore), trasferimento tra magazzini (luogo dal magazzino), acquisto e rettifica qualsiasi non generano", async () => {
    // Furgone o squadra attivi (le sezioni precedenti possono aver chiuso il furgone del seed).
    await su();
    const tmp = (await one<{ id: string; name: string; plate: string | null }>(
      `select id, name, plate from warehouses where organization_id = $1 and active and kind in ('furgone', 'squadra') and responsible_employee_id is not null
        order by (id = $2) desc, kind, name limit 1`, [ORG, WH_VAN]))!;
    const bergamoAddress = (await one<{ a: string }>("select address a from warehouses where id = $1", [WH_BERGAMO]))!.a.trim();
    const van = await stockOp({ kind: "affidamento", from_warehouse_id: WH_CENTRAL, to_warehouse_id: tmp.id, lines: [{ product_id: P3, quantity: 1 }] });
    const tr = await stockOp({ kind: "trasferimento", from_warehouse_id: WH_CENTRAL, to_warehouse_id: WH_BERGAMO, lines: [{ product_id: P3, quantity: 1 }] });
    const ret = await stockOp({ kind: "rettifica", adjustment: "diminuzione", from_warehouse_id: WH_CENTRAL, reason: "Differenza da inventario", lines: [{ product_id: P3, quantity: 1 }] });
    await as("admin");
    const a = await defaults(van.id);
    const b = await defaults(tr.id);
    const c = await defaults(ret.id);
    const e = await err("save_operation_ddt", { id: randomUUID(), operation_id: ret.id, ...party, operation_key: randomUUID() });
    return [a.causale === "Trasferimento a furgone/squadra" && a.carrier.includes(tmp.plate ?? tmp.name) && b.causale === "Trasferimento tra magazzini"
      && b.recipient.place === bergamoAddress && !c.eligible && e === "EC_STATO", JSON.stringify({ a: a.carrier, b: b.recipient, c: c.reason, e })];
  });
  const clientReturn = await stockOp({ kind: "rettifica", adjustment: "diminuzione", from_warehouse_id: WH_CENTRAL,
    reason: "Reso al cliente – Famiglia Rossi", lines: [{ product_id: P3, quantity: 1 }] });
  await safe("reso al cliente provvisorio: solo rettifica in diminuzione col motivo rapido «Reso al cliente» → causale «Reso al cliente»", async () => {
    await as("admin");
    const d = await defaults(clientReturn.id);
    return [d.eligible && d.causale === "Reso al cliente" && d.recipient.name === "", JSON.stringify(d)];
  });

  // --- DDT da operazione: nessun doppio scarico, un solo DDT, limiti, idempotenza -----------------------
  const ddt1 = randomUUID();
  const draftKey = randomUUID();
  const draft = (extra: Record<string, unknown> = {}) => ({ id: ddt1, operation_id: toSite.id, ...party, recipient_place: "Via delle Ginestre 12, Brescia",
    site_id: SITE_VILLA, job_ref: "CNT-001", lines: lines(), operation_key: draftKey, ...extra });
  await safe("bozza ed emissione: nessun movimento (registro identico), numero successivo, righe dall'operazione", async () => {
    const l0 = await ledger();
    const o0 = await ops();
    const c0 = await n("select coalesce((select value from document_counters where organization_id = $1 and key = 'ddt:U' and year = $2), 0)::int n", [ORG, romeYear]);
    await as("admin");
    const s = await call("save_operation_ddt", draft());
    const again = await call("save_operation_ddt", draft());
    const i = await call("issue_operation_ddt", { id: ddt1, operation_key: randomUUID() });
    await su();
    const d = await one<{ kind: string; status: string; op: string; lines: number; desc: string }>(
      `select kind, status, operation_id op, (select count(*)::int from ddt_lines where ddt_id = d.id) lines,
              (select description from ddt_lines where ddt_id = d.id order by position limit 1) "desc" from ddt_documents d where id = $1`, [ddt1]);
    const audit = await one<{ d: { magazzino: string } }>("select details d from audit_logs where action = 'ddt.emesso' and entity_id = $1", [ddt1]);
    return [s.status === "bozza" && again.duplicate && i.number === c0 + 1 && d!.kind === "operazione" && d!.status === "emesso" && d!.op === toSite.id
      && d!.lines === 2 && (await ledger()) === l0 && (await ops()) === o0 && audit!.d.magazzino === "già aggiornato",
      JSON.stringify({ s, i, d, c0 })];
  });
  await safe("idempotenza: stessa chiave con contenuto diverso → EC_CHIAVE; emissione ripetuta con la stessa chiave = duplicato", async () => {
    await as("admin");
    const e = await err("save_operation_ddt", draft({ notes: "diverso" }));
    const k = randomUUID();
    const s2 = await stockOp({ kind: "affidamento", from_warehouse_id: WH_CENTRAL, site_id: SITE_VILLA, lines: [{ product_id: P1, quantity: 1 }] });
    await as("admin");
    const id = randomUUID();
    await call("save_operation_ddt", { id, operation_id: s2.id, ...party, operation_key: randomUUID() });
    const a = await call("issue_operation_ddt", { id, operation_key: k });
    const b = await call("issue_operation_ddt", { id, operation_key: k });
    return [e === "EC_CHIAVE" && b.duplicate && a.number === b.number, `${e} ${a.number}/${b.number}`];
  });
  await safe("un solo DDT per operazione: secondo DDT (altra chiave e altro id) → EC_STATO; anche via indice unico", async () => {
    await as("admin");
    const e = await err("save_operation_ddt", { id: randomUUID(), operation_id: toSite.id, ...party, operation_key: randomUUID() });
    await su();
    const direct = await fails(`insert into ddt_documents (organization_id, direction, kind, status, operation_id) values ($1, 'uscita', 'operazione', 'bozza', $2)`, [ORG, toSite.id]);
    return [e === "EC_STATO" && direct !== null, `${e} | ${direct}`];
  });
  await safe("quantità oltre l'operazione o articolo estraneo → EC_DATI; nessuna riga → EC_DATI", async () => {
    const op = await stockOp({ kind: "affidamento", from_warehouse_id: WH_CENTRAL, site_id: SITE_VILLA, lines: lines(2, 1) });
    await as("admin");
    const over = await msg("save_operation_ddt", { id: randomUUID(), operation_id: op.id, ...party, lines: lines(2.001, 1), operation_key: randomUUID() });
    const alien = await err("save_operation_ddt", { id: randomUUID(), operation_id: op.id, ...party, lines: [{ product_id: P3, quantity: 1 }], operation_key: randomUUID() });
    const twice = await err("save_operation_ddt", { id: randomUUID(), operation_id: op.id, ...party, lines: [{ product_id: P1, quantity: 1 }, { product_id: P1, quantity: 1 }], operation_key: randomUUID() });
    const none = await err("save_operation_ddt", { id: randomUUID(), operation_id: op.id, ...party, lines: [], operation_key: randomUUID() });
    const partial = await call("save_operation_ddt", { id: randomUUID(), operation_id: op.id, ...party, lines: [{ product_id: P1, quantity: 1.5 }], operation_key: randomUUID() });
    return [/EC_DATI.*al massimo 2/.test(over) && alien === "EC_DATI" && twice === "EC_DATI" && none === "EC_DATI" && partial.status === "bozza",
      `${over} | ${alien} | ${twice} | ${none}`];
  });
  await safe("annullamento del DDT da operazione: nessun movimento, collegamento disattivato, poi si rigenera", async () => {
    const l0 = await ledger();
    await as("admin");
    await call("cancel_ddt", { id: ddt1, reason: "Errore nel destinatario", operation_key: randomUUID() });
    await su();
    const active = await n("select count(*)::int n from ddt_operation_links where ddt_id = $1 and active", [ddt1]);
    const num = await one<{ number: number; status: string }>("select number, status from ddt_documents where id = $1", [ddt1]);
    await as("admin");
    const again = await call("save_operation_ddt", { id: randomUUID(), operation_id: toSite.id, ...party, operation_key: randomUUID() });
    return [(await ledger()) === l0 && active === 0 && num!.status === "annullato" && num!.number !== null && again.status === "bozza",
      JSON.stringify({ active, num, again })];
  });
  await safe("operazione di un giorno precedente: senza conferma → EC_DATI con l'avviso; con conferma emesso e registrato nell'audit", async () => {
    const op = await stockOp({ kind: "affidamento", from_warehouse_id: WH_CENTRAL, site_id: SITE_VILLA, lines: [{ product_id: P2, quantity: 1 }] });
    await su();
    // Simulazione di un'operazione di due giorni fa: solo in prova, i trigger di immutabilità si saltano per questa riga.
    await db.exec("set session_replication_role = replica");
    await db.query("update stock_operations set occurred_at = occurred_at - interval '2 days' where id = $1", [op.id]);
    await db.exec("set session_replication_role = origin");
    await as("admin");
    const late = (await defaults(op.id)).late;
    const id = randomUUID();
    await call("save_operation_ddt", { id, operation_id: op.id, ...party, operation_key: randomUUID() });
    const m = await msg("issue_operation_ddt", { id, operation_key: randomUUID() });
    const ok = await call("issue_operation_ddt", { id, confirm_late: true, operation_key: randomUUID() });
    await su();
    const audit = await one<{ d: { dopo_la_partenza: boolean; conferma_dopo_la_partenza: boolean } }>(
      "select details d from audit_logs where action = 'ddt.emesso' and entity_id = $1", [id]);
    return [late && /EC_DATI.*generarlo dopo la partenza può non essere regolare/.test(m) && ok.status === "emesso"
      && audit!.d.dopo_la_partenza && audit!.d.conferma_dopo_la_partenza, `${late} | ${m} | ${JSON.stringify(audit)}`];
  });

  // --- Operazione + DDT nella stessa transazione --------------------------------------------------------
  const resoKey = randomUUID();
  const resoOpKey = randomUUID();
  const reso = () => ({ operation: { kind: "reso_fornitore", from_warehouse_id: WH_CENTRAL, supplier_id: supplier, reason: "Reso a fornitore",
    lines: [{ product_id: P1, quantity: 1 }], operation_key: resoOpKey },
    ddt: { ...party, causale: "Reso a fornitore", recipient_name: "Fornitore di prova", recipient_address: "Via Fornitore 9" }, issue: true, operation_key: resoKey });
  await safe("reso a fornitore con DDT: operazione + DDT emesso insieme; ripetizione = duplicato, nessun secondo scarico", async () => {
    const l0 = JSON.parse(await ledger()).n;
    await as("admin");
    const a = await call("register_stock_operation_with_ddt", reso());
    const b = await call("register_stock_operation_with_ddt", reso());
    await su();
    const l1 = JSON.parse(await ledger()).n;
    const d = await one<{ kind: string; op: string; status: string }>("select kind, operation_id op, status from ddt_documents where id = $1", [a.id]);
    return [a.status === "emesso" && a.number !== null && b.duplicate && b.id === a.id && l1 === l0 + 1 && d!.kind === "operazione" && d!.op === a.operation_id,
      JSON.stringify({ a, b, l0, l1 })];
  });
  await safe("tutto o niente: DDT non valido → nessuna operazione e nessun movimento", async () => {
    const l0 = await ledger();
    const o0 = await ops();
    await as("admin");
    const e = await err("register_stock_operation_with_ddt", { ...reso(), operation: { ...reso().operation, operation_key: randomUUID() },
      ddt: { ...reso().ddt, recipient_vat: "it 1" }, operation_key: randomUUID() });
    const e2 = await err("register_stock_operation_with_ddt", { ...reso(), operation: { ...reso().operation, operation_key: randomUUID() },
      ddt: { ...reso().ddt, lines: [{ product_id: P1, quantity: 5 }] }, operation_key: randomUUID() });
    return [e === "EC_DATI" && e2 === "EC_DATI" && (await ledger()) === l0 && (await ops()) === o0, `${e} | ${e2}`];
  });

  // --- Carico cliente: DDT del cliente -------------------------------------------------------------------
  const att = `${ORG}/ddt/${romeYear}/${randomUUID()}.pdf`;
  await upload(att);
  const carico = (num: string, extra: Record<string, unknown> = {}) => ({
    operation: { kind: "carico", to_warehouse_id: WH_CENTRAL, document_ref: `DDT n. ${num}`, lines: [{ product_id: P2, quantity: 4 }], operation_key: randomUUID() },
    ddt: { ddt_number: num, ddt_date: yesterday, attachment_path: att, sender_name: "Famiglia Rossi (cliente dimostrativo)", sender_address: "Via delle Ginestre 12, Brescia",
      site_id: SITE_VILLA, job_ref: "CNT-001", ...extra }, operation_key: randomUUID() });
  await safe("carico cliente con DDT del cliente: entrata registrata (numero, data, allegato), righe dall'operazione, nessun fornitore", async () => {
    await as("admin");
    const r = await call("register_stock_operation_with_ddt", carico("CL-7/26"));
    await su();
    const d = await one<{ direction: string; supplier: string | null; num: string; att: string; lines: number; sender: string }>(
      `select direction, supplier_id supplier, supplier_number num, attachment_path att, sender_name sender,
              (select count(*)::int from ddt_lines where ddt_id = d.id) lines from ddt_documents d where id = $1`, [r.id]);
    return [d!.direction === "entrata" && d!.supplier === null && d!.num === "CL-7/26" && d!.att === att && d!.lines === 1, JSON.stringify(d)];
  });
  await safe("DDT del cliente: stesso numero dello stesso cliente nello stesso anno → EC_DATI (e nessuna operazione); senza numero o cliente → EC_DATI", async () => {
    const o0 = await ops();
    await as("admin");
    const dup = await err("register_stock_operation_with_ddt", carico(" cl-7/26 ", { attachment_path: null }));
    const noNum = await err("register_stock_operation_with_ddt", carico("", { attachment_path: null }));
    const noClient = await err("register_stock_operation_with_ddt", carico("CL-8/26", { attachment_path: null, sender_name: "" }));
    return [dup === "EC_DATI" && noNum === "EC_DATI" && noClient === "EC_DATI" && (await ops()) === o0, `${dup} ${noNum} ${noClient}`];
  });
  await safe("carico cliente già registrato: DDT del cliente dopo, una volta sola; il DDT in uscita non si genera per un carico", async () => {
    const op = await stockOp({ kind: "carico", to_warehouse_id: WH_CENTRAL, lines: [{ product_id: P3, quantity: 2 }] });
    await as("admin");
    const p = { operation_id: op.id, ddt_number: "CL-9/26", ddt_date: yesterday, sender_name: "Cliente di prova", sender_address: "Via Cliente 1" };
    const a = await call("register_operation_client_ddt", { ...p, operation_key: randomUUID() });
    const b = await err("register_operation_client_ddt", { ...p, ddt_number: "CL-10/26", operation_key: randomUUID() });
    const c = await err("save_operation_ddt", { id: randomUUID(), operation_id: op.id, ...party, operation_key: randomUUID() });
    return [a.status === "emesso" && b === "EC_STATO" && c === "EC_STATO", `${b} ${c}`];
  });

  // --- Articoli della commessa ---------------------------------------------------------------------------
  await safe("articoli della commessa: consegnati al cantiere proposti; cantiere di un'altra impresa → EC_DATI", async () => {
    await as("admin");
    const rows = (await db.query<{ product_id: string; delivered: string }>("select * from public.ddt_site_products($1, '')", [SITE_VILLA])).rows;
    const p1 = rows.find((r) => r.product_id === P1);
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [ORG_D_ADMIN]);
    await db.exec("set role authenticated");
    const other = code(await fails("select * from public.ddt_site_products($1, '')", [SITE_VILLA]));
    return [p1 !== undefined && Number(p1.delivered) >= 3 && other === "EC_DATI", `${rows.length} ${p1?.delivered} ${other}`];
  });

  // --- Ruoli ---------------------------------------------------------------------------------------------
  await safe("capocantiere e operaio: tutte le funzioni 0026 → EC_PERMESSO; nessun collegamento visibile", async () => {
    const res: string[] = [];
    for (const who of ["luca", "andrea", "giuseppe"] as const) {
      await as(who);
      res.push(await err("save_operation_ddt", { id: randomUUID(), operation_id: toSite.id, ...party, operation_key: randomUUID() }));
      res.push(await err("issue_operation_ddt", { id: ddt1, operation_key: randomUUID() }));
      res.push(await err("register_operation_client_ddt", { operation_id: toSite.id, operation_key: randomUUID() }));
      res.push(await err("register_stock_operation_with_ddt", { ...reso(), operation_key: randomUUID() }));
      res.push(code(await fails("select public.ddt_operation_defaults($1)", [toSite.id])));
      res.push(code(await fails("select * from public.ddt_site_products($1, '')", [SITE_VILLA])));
      res.push(String(Number((await one<{ n: number }>("select count(*)::int n from ddt_operation_links"))!.n)));
    }
    return [res.every((x) => x === "EC_PERMESSO" || x === "0"), res.join(",")];
  });

  // --- Numerazione ----------------------------------------------------------------------------------------
  await safe("numerazione condivisa con la 0025: numeri in uscita consecutivi da 1, senza buchi né doppioni", async () => {
    await su();
    const nums = (await db.query<{ number: number }>(
      "select number from ddt_documents where organization_id = $1 and direction = 'uscita' and year = $2 and number is not null order by number", [ORG, romeYear])).rows.map((r) => r.number);
    const c = await n("select value::int n from document_counters where organization_id = $1 and key = 'ddt:U' and year = $2", [ORG, romeYear]);
    return [nums.every((x, i) => x === i + 1) && nums.length === c, nums.join(",")];
  });
}
