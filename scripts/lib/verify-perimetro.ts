/**
 * db:verify — sezione 0031 (perimetro del capocantiere).
 *
 * Gira sullo stesso database PGlite delle altre sezioni (migrazioni + seed dimostrativo), dopo la sezione dei membri.
 * Utenti del seed: admin (titolare), luca (capocantiere di Villa), giuseppe (operaio di Villa).
 */
import { randomUUID } from "node:crypto";
import type { DdtCtx } from "./verify-ddt";

const ORG = "de000000-0012-4000-8000-000000000001";
const SITE_VILLA = "de000000-0003-4000-8000-000000000001";
const WH_CENTRAL = "de000000-0005-4000-8000-000000000001";
const WH_FURGONE = "de000000-0005-4000-8000-000000000003";
const ORG_X = "f0000000-0031-4000-8000-000000000001";
const WH_X = "f0000000-0031-4000-8000-000000000002";

const code = (e: string | null) => /EC_[A-Z]+/.exec(e ?? "")?.[0] ?? null;

export async function perimetroChecks({ db, one, as, fails, check }: DdtCtx) {
  console.log("\nPerimetro del capocantiere (0031)");
  const su = async () => { await db.exec("reset role"); await db.query("select set_config('request.jwt.claim.sub', '', false)"); };
  const n = async (sql: string, params: unknown[] = []) => Number((await one<{ n: number }>(sql, params))!.n);
  const op = (o: Record<string, unknown>) => fails("select public.register_stock_operation($1::jsonb)", [JSON.stringify(o)]);
  const safe = async (name: string, fn: () => Promise<[boolean, string?]>) => {
    try {
      const [ok, detail] = await fn();
      check(name, ok, detail ?? "");
    } catch (e) {
      await su();
      check(name, false, (e as Error).message);
    }
  };

  await su();
  const fixed = (await db.query<{ id: string }>("select id from warehouses where organization_id = $1 and active and kind in ('principale', 'deposito')", [ORG])).rows.map((r) => r.id);
  // Un articolo uscito verso Villa e non ancora rientrato del tutto: il reso è possibile.
  const art = await one<{ id: string; net: string }>(
    `select p.id, public._site_net($1, $2, p.id)::text net from products p
      where p.organization_id = $1 and p.active and public._site_net($1, $2, p.id) >= 1 order by p.sku limit 1`, [ORG, SITE_VILLA]);
  // Magazzino fisso di un'altra azienda (dati fittizi).
  await db.query("insert into organizations (id, name) values ($1, 'Impresa X (test 0031)') on conflict (id) do nothing", [ORG_X]);
  await db.query(`insert into warehouses (id, organization_id, name, code, address, is_main, kind) values ($1, $2, 'Centrale X', 'CX-31', '', true, 'principale')
                  on conflict (id) do nothing`, [WH_X, ORG_X]);

  // --- 1. Destinazioni del reso: nomi sì, contenuti no --------------------------------------
  await safe("capocantiere: return_destinations dà solo id, nome e tipo dei magazzini fissi della sua azienda", async () => {
    await as("luca");
    const res = await db.query<Record<string, unknown>>("select * from public.return_destinations()");
    const cols = res.fields.map((f) => f.name).join(",");
    const ids = res.rows.map((r) => r.id as string);
    await su();
    return [cols === "id,name,kind" && ids.length === fixed.length && fixed.every((id) => ids.includes(id)) && !ids.includes(WH_X)
      && res.rows.every((r) => r.kind === "principale" || r.kind === "deposito"), `${cols} · ${JSON.stringify(res.rows)}`];
  });
  await safe("capocantiere: dei magazzini fissi non vede righe, giacenze, ubicazioni né movimenti", async () => {
    await as("luca");
    const rows = await n("select count(*)::int n from warehouses where id = any($1)", [fixed]);
    const levels = await n("select count(*)::int n from public.stock_levels() where warehouse_id = any($1)", [fixed]);
    const locs = await n("select count(*)::int n from warehouse_locations where warehouse_id = any($1)", [fixed]);
    const mov = await n("select count(*)::int n from stock_movements where from_warehouse_id = any($1) or to_warehouse_id = any($1)", [fixed]);
    const ops = await n("select count(*)::int n from stock_operations where from_warehouse_id = any($1) or to_warehouse_id = any($1)", [fixed]);
    await su();
    return [rows + levels + locs + mov + ops === 0, `magazzini ${rows}, giacenze ${levels}, ubicazioni ${locs}, movimenti ${mov}, operazioni ${ops}`];
  });
  await safe("operaio: return_destinations rifiutata (EC_PERMESSO)", async () => {
    await as("giuseppe");
    const e = await fails("select * from public.return_destinations()");
    await su();
    return [code(e) === "EC_PERMESSO", e ?? "eseguita"];
  });

  // --- 1b. Il reso verso il principale va a buon fine, come reso dal suo cantiere ----------------
  await safe("capocantiere: reso dal suo cantiere verso il principale registrato (reso_cantiere, cantiere Villa)", async () => {
    if (!art) return [false, "nessun articolo con netto ≥ 1 verso Villa"];
    const key = randomUUID();
    await as("luca");
    const e = await op({ kind: "reso_cantiere", operation_key: key, site_id: SITE_VILLA, to_warehouse_id: WH_CENTRAL, lines: [{ product_id: art.id, quantity: 1 }] });
    await su();
    const m = await one<{ type: string; site_id: string; to_warehouse_id: string }>(
      "select m.type, m.site_id, m.to_warehouse_id from stock_movements m join stock_operations o on o.id = m.operation_id where o.operation_key = $1", [`op:${key}`]);
    return [e === null && m?.type === "reso_cantiere" && m.site_id === SITE_VILLA && m.to_warehouse_id === WH_CENTRAL, `${e} · ${JSON.stringify(m)}`];
  });
  await safe("capocantiere: reso verso un magazzino non ammesso rifiutato (furgone; magazzino di un'altra azienda)", async () => {
    if (!art) return [false, "nessun articolo"];
    await as("luca");
    const toVan = await op({ kind: "reso_cantiere", operation_key: randomUUID(), site_id: SITE_VILLA, to_warehouse_id: WH_FURGONE, lines: [{ product_id: art.id, quantity: 1 }] });
    const toOther = await op({ kind: "reso_cantiere", operation_key: randomUUID(), site_id: SITE_VILLA, to_warehouse_id: WH_X, lines: [{ product_id: art.id, quantity: 1 }] });
    await su();
    return [toVan !== null && toOther !== null, `${toVan} | ${toOther}`];
  });
  await safe("capocantiere: dopo il reso continua a non vedere il movimento verso il principale", async () => {
    await as("luca");
    const v = await n("select count(*)::int n from stock_movements where type = 'reso_cantiere' and to_warehouse_id = $1", [WH_CENTRAL]);
    await as("admin");
    const a = await n("select count(*)::int n from stock_movements where type = 'reso_cantiere' and to_warehouse_id = $1", [WH_CENTRAL]);
    await su();
    return [v === 0 && a >= 1, `capocantiere ${v}, titolare ${a}`];
  });

  // --- 3. Scorta minima ----------------------------------------------------------------------
  await safe("scorta minima: il titolare la legge con product_min_stock; capocantiere e operaio no (EC_PERMESSO)", async () => {
    await as("admin");
    const rows = await n("select count(*)::int n from public.product_min_stock()");
    const total = await n("select count(*)::int n from products");
    await as("luca");
    const l = await fails("select * from public.product_min_stock()");
    const lt = await fails("select min_stock from products limit 1");
    await as("giuseppe");
    const g = await fails("select * from public.product_min_stock()");
    const gt = await fails("select min_stock from products limit 1");
    await su();
    return [rows === total && rows > 0 && code(l) === "EC_PERMESSO" && code(g) === "EC_PERMESSO" && lt !== null && gt !== null,
      `${rows}/${total} · ${l} · ${g}`];
  });
  await safe("avvisi «scorta bassa»: nessuno visibile al capocantiere né all'operaio", async () => {
    await as("luca");
    const l = await n("select count(*)::int n from notifications where type = 'scorta_bassa'");
    await as("giuseppe");
    const g = await n("select count(*)::int n from notifications where type = 'scorta_bassa'");
    await su();
    return [l === 0 && g === 0, `${l} ${g}`];
  });

  // --- 5. Titolare e operaio invariati --------------------------------------------------------
  await safe("titolare: vede ancora principale, depositi, i loro movimenti e le giacenze", async () => {
    await as("admin");
    const rows = await n("select count(*)::int n from warehouses where id = any($1)", [fixed]);
    const mov = await n("select count(*)::int n from stock_movements where from_warehouse_id = any($1) or to_warehouse_id = any($1)", [fixed]);
    const lv = await n("select count(*)::int n from public.stock_levels() where warehouse_id = $1", [WH_CENTRAL]);
    await su();
    return [rows === fixed.length && mov > 0 && lv > 0, `${rows} ${mov} ${lv}`];
  });
  await safe("operaio: vede ancora l'affidamento dal principale al suo furgone", async () => {
    await as("giuseppe");
    const v = await n("select count(*)::int n from stock_movements where from_warehouse_id = $1 and to_warehouse_id = $2", [WH_CENTRAL, WH_FURGONE]);
    await su();
    return [v > 0, String(v)];
  });
  await su();
}
