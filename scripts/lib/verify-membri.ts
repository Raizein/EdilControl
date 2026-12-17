/**
 * db:verify — sezione 0030 (membri di furgoni e squadre).
 *
 * Gira sullo stesso database PGlite delle altre sezioni (migrazioni + seed dimostrativo), dopo la sezione API ERP.
 * Utenti del seed: admin (titolare), luca (capocantiere di Villa), giuseppe (operaio di Villa).
 * La squadra di prova sta sul cantiere Condominio e ha come responsabile Andrea (capocantiere di Condominio):
 * Giuseppe e Luca possono usarlo SOLO come membri, e Luca non ne gestisce i membri. Una seconda squadra sta su
 * Villa: lì Luca gestisce i membri.
 */
import { randomUUID } from "node:crypto";
import type { DdtCtx } from "./verify-ddt";

const ORG = "de000000-0012-4000-8000-000000000001";
const SITE_VILLA = "de000000-0003-4000-8000-000000000001";
const SITE_CONDOMINIO = "de000000-0003-4000-8000-000000000002";
const WH_CENTRAL = "de000000-0005-4000-8000-000000000001";
const EMP_LUCA = "de000000-0002-4000-8000-000000000001";
const EMP_ANDREA = "de000000-0002-4000-8000-000000000002";
const EMP_GIUSEPPE = "de000000-0002-4000-8000-000000000003";

const code = (e: string | null) => /EC_[A-Z]+/.exec(e ?? "")?.[0] ?? null;

export async function membriChecks({ db, one, as, fails, check }: DdtCtx) {
  console.log("\nMembri di furgoni e squadre (0030)");
  const su = async () => { await db.exec("reset role"); await db.query("select set_config('request.jwt.claim.sub', '', false)"); };
  const n = async (sql: string, params: unknown[] = []) => Number((await one<{ n: number }>(sql, params))!.n);
  const op = (o: Record<string, unknown>) => fails("select public.register_stock_operation($1::jsonb)", [JSON.stringify(o)]);

  await su();
  const pid = (await one<{ id: string }>("select id from products where organization_id = $1 and sku = 'CEM-001'", [ORG]))!.id;
  const van = (await one<{ id: string }>(
    `insert into warehouses (organization_id, name, code, address, is_main, kind, responsible_employee_id, site_id)
     values ($1, 'Squadra membri (verifica)', 'SQ-MEMBRI-C', '', false, 'squadra', $2, $3) returning id`, [ORG, EMP_ANDREA, SITE_CONDOMINIO]))!.id;
  const vanVilla = (await one<{ id: string }>(
    `insert into warehouses (organization_id, name, code, address, is_main, kind, responsible_employee_id, site_id)
     values ($1, 'Squadra Villa (verifica)', 'SQ-MEMBRI-V', '', false, 'squadra', $2, $3) returning id`, [ORG, EMP_ANDREA, SITE_VILLA]))!.id;
  await as("admin");
  const load = await op({ kind: "carico", operation_key: randomUUID(), to_warehouse_id: WH_CENTRAL, lines: [{ product_id: pid, quantity: 10 }] });
  const aff = await op({ kind: "affidamento", operation_key: randomUUID(), from_warehouse_id: WH_CENTRAL, to_warehouse_id: van, lines: [{ product_id: pid, quantity: 6 }] });
  check("preparazione: carico e affidamento al furgone di prova", load === null && aff === null, `${load} | ${aff}`);

  // --- Permessi di gestione -------------------------------------------------------------------
  await as("luca");
  const lucaAdd = await fails("select public.add_warehouse_member($1, $2)", [van, EMP_LUCA]);
  const lucaRemove = await fails("select public.remove_warehouse_member($1, $2)", [van, EMP_LUCA]);
  const lucaMainAdd = await fails("select public.add_warehouse_member($1, $2)", [WH_CENTRAL, EMP_GIUSEPPE]);
  check("capocantiere: furgone di un altro cantiere e magazzino principale rifiutati (EC_PERMESSO)",
    code(lucaAdd) === "EC_PERMESSO" && code(lucaRemove) === "EC_PERMESSO" && code(lucaMainAdd) === "EC_PERMESSO",
    `${lucaAdd} | ${lucaRemove} | ${lucaMainAdd}`);
  const lucaVilla = (await one<{ r: { duplicate: boolean } }>("select public.add_warehouse_member($1, $2) as r", [vanVilla, EMP_GIUSEPPE]))!.r;
  const lucaVillaRm = (await one<{ r: { duplicate: boolean } }>("select public.remove_warehouse_member($1, $2) as r", [vanVilla, EMP_GIUSEPPE]))!.r;
  check("capocantiere: aggiunge e toglie membri della squadra del suo cantiere",
    lucaVilla.duplicate === false && lucaVillaRm.duplicate === false, `${JSON.stringify(lucaVilla)} ${JSON.stringify(lucaVillaRm)}`);
  await as("giuseppe");
  const gAdd = await fails("select public.add_warehouse_member($1, $2)", [van, EMP_GIUSEPPE]);
  const gAddVilla = await fails("select public.add_warehouse_member($1, $2)", [vanVilla, EMP_GIUSEPPE]);
  const gRm = await fails("select public.remove_warehouse_member($1, $2)", [vanVilla, EMP_GIUSEPPE]);
  check("operaio: non aggiunge né toglie membri, neanche sul suo cantiere (EC_PERMESSO)",
    code(gAdd) === "EC_PERMESSO" && code(gAddVilla) === "EC_PERMESSO" && code(gRm) === "EC_PERMESSO", `${gAdd} | ${gAddVilla} | ${gRm}`);
  const direct = await fails("insert into warehouse_members (organization_id, warehouse_id, employee_id) values ($1, $2, $3)", [ORG, van, EMP_GIUSEPPE]);
  check("warehouse_members non si scrive direttamente", direct !== null, "inserimento riuscito");

  await as("admin");
  const addMain = await fails("select public.add_warehouse_member($1, $2)", [WH_CENTRAL, EMP_GIUSEPPE]);
  const addResp = await fails("select public.add_warehouse_member($1, $2)", [van, EMP_ANDREA]);
  check("membri solo su furgoni e squadre; il responsabile non si aggiunge (EC_DATI)",
    code(addMain) === "EC_DATI" && code(addResp) === "EC_DATI", `${addMain} | ${addResp}`);

  // --- Operaio: prima, durante e dopo l'appartenenza --------------------------------------------
  await as("giuseppe");
  const before = await op({ kind: "consumo", operation_key: randomUUID(), from_warehouse_id: van, site_id: SITE_VILLA, lines: [{ product_id: pid, quantity: 1 }] });
  const seenBefore = await n("select count(*)::int n from warehouses where id = $1", [van]);
  check("operaio non membro: non vede il furgone e non scarica (EC_PERMESSO)", code(before) === "EC_PERMESSO" && seenBefore === 0, `${before} | visto ${seenBefore}`);

  await as("admin");
  const first = (await one<{ r: { duplicate: boolean } }>("select public.add_warehouse_member($1, $2) as r", [van, EMP_GIUSEPPE]))!.r;
  const again = (await one<{ r: { duplicate: boolean } }>("select public.add_warehouse_member($1, $2) as r", [van, EMP_GIUSEPPE]))!.r;
  await su();
  const audit = await n("select count(*)::int n from audit_logs where action = 'magazzino.membro_aggiunto' and entity_id = $1", [van]);
  check("titolare aggiunge un membro; il reinvio non duplica; una sola riga di registro",
    first.duplicate === false && again.duplicate === true && audit === 1, `${JSON.stringify(first)} ${JSON.stringify(again)} audit ${audit}`);

  await as("giuseppe");
  const sources = (await db.query<{ warehouse_id: string; is_member: boolean }>(
    "select warehouse_id, is_member from public.report_material_sources($1)", [SITE_VILLA])).rows.filter((r) => r.warehouse_id === van);
  check("report_material_sources: il furgone compare per il membro con is_member = vero",
    sources.length > 0 && sources.every((r) => r.is_member), JSON.stringify(sources));
  const during = await op({ kind: "consumo", operation_key: randomUUID(), from_warehouse_id: van, site_id: SITE_VILLA, lines: [{ product_id: pid, quantity: 1 }] });
  check("operaio membro: vede il furgone e scarica sul suo cantiere",
    during === null && (await n("select count(*)::int n from warehouses where id = $1", [van])) === 1, during ?? "");
  const members = await n("select count(*)::int n from warehouse_members where warehouse_id = $1", [van]);
  check("il membro legge l'elenco dei membri del suo furgone", members === 1, String(members));

  await su();
  const apiSources = await n("select count(*)::int n from public._api_operator_sources($1, $2, $3, $4) where warehouse_id = $5", [ORG, SITE_VILLA, EMP_GIUSEPPE, pid, van]);
  check("API ERP (_api_operator_sources, usata da /disponibilita e /scarichi): il furgone del membro è una fonte", apiSources === 1, String(apiSources));

  // --- Capocantiere -----------------------------------------------------------------------------
  await as("luca");
  const lucaBefore = await n("select count(*)::int n from warehouses where id = $1", [van]);
  await as("admin");
  await one("select public.add_warehouse_member($1, $2)", [van, EMP_LUCA]);
  await as("luca");
  const lucaAfter = await n("select count(*)::int n from warehouses where id = $1", [van]);
  const lucaMain = await n("select count(*)::int n from warehouses where kind = 'principale'");
  const lucaLevels = await n("select count(*)::int n from public.stock_levels() where warehouse_id = $1", [WH_CENTRAL]);
  check("capocantiere: vede il furgone solo da membro; mai il principale né le sue giacenze",
    lucaBefore === 0 && lucaAfter === 1 && lucaMain === 0 && lucaLevels === 0, `prima ${lucaBefore}, dopo ${lucaAfter}, principale ${lucaMain}, giacenze ${lucaLevels}`);

  // --- Rimozione --------------------------------------------------------------------------------
  await as("admin");
  const rm = (await one<{ r: { duplicate: boolean } }>("select public.remove_warehouse_member($1, $2) as r", [van, EMP_GIUSEPPE]))!.r;
  const rmAgain = (await one<{ r: { duplicate: boolean } }>("select public.remove_warehouse_member($1, $2) as r", [van, EMP_GIUSEPPE]))!.r;
  await as("giuseppe");
  const after = await op({ kind: "consumo", operation_key: randomUUID(), from_warehouse_id: van, site_id: SITE_VILLA, lines: [{ product_id: pid, quantity: 1 }] });
  check("membro tolto: non scarica più (EC_PERMESSO); togliere di nuovo non è un errore",
    rm.duplicate === false && rmAgain.duplicate === true && code(after) === "EC_PERMESSO", `${JSON.stringify(rm)} ${JSON.stringify(rmAgain)} ${after}`);

  // Pulizia: il resto di db:verify non conta su questi membri.
  await as("admin");
  await one("select public.remove_warehouse_member($1, $2)", [van, EMP_LUCA]);
  await su();
}
