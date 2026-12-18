/**
 * Prova dei rollback di emergenza (docs/rollback) in PGlite, con schemi auth e
 * storage simulati come in db:verify.
 *
 * Per ogni migrazione provata:
 *   1. migrazioni precedenti + seed → istantanea del catalogo S0;
 *   2. migrazione → istantanea S1;
 *   3. rollback → istantanea S2, che deve coincidere con S0;
 *   4. di nuovo la migrazione → istantanea S3, che deve coincidere con S1;
 *   5. dati che la versione precedente non sa rappresentare → il rollback si
 *      rifiuta e il catalogo resta S1 (nessuna modifica a metà).
 *
 * L'istantanea confronta, nello schema public: funzioni (definizione, SECURITY
 * DEFINER, search_path, privilegi), policy, vincoli, trigger, colonne (tipo,
 * default, null, privilegi di colonna), tabelle (RLS, privilegi) e indici.
 *
 * Uso:  npx tsx scripts/verify-rollback.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { SUPABASE_DEFAULT_GRANTS, createSupabaseLikeDb, migrationFiles, readMigration } from "./lib/pglite-supabase";

type Case = {
  /** Prefisso del file della migrazione provata. */
  migration: string;
  rollback: string;
  /** Migrazioni successive da applicare prima del passo 5 (nessuna se vuoto). */
  /** SQL (superuser) che crea dati non rappresentabili nella versione precedente; null se la migrazione non ne crea. */
  data: string | null;
};

const ORG = "de000000-0012-4000-8000-000000000001";
const SITE_VILLA = "de000000-0003-4000-8000-000000000001";
const EMP_GIUSEPPE = "de000000-0002-4000-8000-000000000003";

const CASES: Case[] = [
  {
    migration: "20261210000017",
    rollback: "docs/rollback/0017_consumi_affidati.sql",
    // Una riga «affidato» in una bozza: basta a rendere il rollback non rappresentabile.
    data: `
      insert into public.daily_reports (id, organization_id, site_id, date, author_id, weather)
      values ('f0000000-0017-4000-8000-000000000001', '${ORG}', '${SITE_VILLA}', current_date, 'de000000-0001-4000-8000-000000000002', 'sereno');
      insert into public.daily_report_materials (report_id, organization_id, product_id, quantity, source, warehouse_id, employee_id)
      select 'f0000000-0017-4000-8000-000000000001', '${ORG}', p.id, 1, 'affidato', public._site_warehouse('${ORG}', '${SITE_VILLA}'), '${EMP_GIUSEPPE}'
        from public.products p where p.organization_id = '${ORG}' and p.sku = 'CEM-001';`,
  },
  {
    migration: "20261210000018",
    rollback: "docs/rollback/0018_lavori_operai.sql",
    // Un lavoro registrato: la cronologia non si cancella, il rollback deve rifiutarsi.
    data: `
      insert into public.work_entries (organization_id, number, site_id, activity_id, employee_id, author_id, description, hours,
                                       progress_before, progress_after, operation_key, content_hash)
      values ('${ORG}', 'LAV-PROVA-001', '${SITE_VILLA}', 'de000000-0007-4000-8000-000000000003', '${EMP_GIUSEPPE}',
              'de000000-0001-4000-8000-000000000004', 'Lavoro di prova', 4, 80, 85, 'lav:prova-rollback', 'x');`,
  },
  {
    migration: "20261210000019",
    rollback: "docs/rollback/0019_rinomina_disattiva.sql",
    // Un magazzino rinominato: lo storico dei nomi non si cancella, il rollback deve rifiutarsi.
    data: `update public.warehouses set address = 'Via rollback 1' where organization_id = '${ORG}' and kind = 'deposito';`,
  },
  {
    migration: "20261214000020",
    rollback: "docs/rollback/0020_assegnazioni.sql",
    // Una riga nel registro delle assegnazioni: è immutabile, il rollback deve rifiutarsi.
    data: `
      insert into public.equipment_assignment_log (organization_id, number, kind, equipment_id, operation_key, content_hash)
      values ('${ORG}', 'ASS-PROVA-001', 'assegnazione', 'de000000-000b-4000-8000-000000000006', 'ass:prova-rollback', 'x');`,
  },
  {
    migration: "20261215000021",
    rollback: "docs/rollback/0021_anagrafiche_cantieri_personale.sql",
    // Un'operazione nel registro delle anagrafiche: è immutabile, il rollback deve rifiutarsi.
    data: `
      insert into public.registry_operations (organization_id, operation_key, kind, content_hash)
      values ('${ORG}', 'site:prova-rollback', 'create_site', 'x');`,
  },
  {
    migration: "20261216000022",
    rollback: "docs/rollback/0022_materiali_affidati.sql",
    // Solo trigger e funzioni: nessun dato nuovo, il rollback non ha motivo di rifiutarsi.
    data: null,
  },
  {
    migration: "20261216000023",
    rollback: "docs/rollback/0023_ubicazioni_livelli.sql",
    // Un'ubicazione al terzo livello: la versione precedente ne ammette due, il rollback deve rifiutarsi.
    data: `
      insert into public.warehouse_locations (organization_id, warehouse_id, parent_id, name)
      select l.organization_id, l.warehouse_id, l.id, 'Terzo livello' from public.warehouse_locations l
       where l.organization_id = '${ORG}' and l.parent_id is not null limit 1;`,
  },
  {
    migration: "20261217000024",
    rollback: "docs/rollback/0024_anagrafiche_mezzi_fornitori.sql",
    // Un fornitore con IBAN e un mezzo disattivato: prima della 0024 non esistono, il rollback deve rifiutarsi.
    data: `
      update public.suppliers set iban = 'IT60X0542811101000000123456' where organization_id = '${ORG}' and id = 'de000000-0006-4000-8000-000000000001';
      update public.equipment set active = false where id = 'de000000-000b-4000-8000-000000000007' and responsible_id is null and site_id is null;`,
  },
  {
    migration: "20261217000025",
    rollback: "docs/rollback/0025_ddt.sql",
    // Un DDT emesso (come superuser, dentro il contesto privilegiato): i DDT non si cancellano, il rollback deve rifiutarsi.
    data: `
      insert into public.document_counters (organization_id, key, year, value) values ('${ORG}', 'ddt:U', 2026, 1);
      insert into public.ddt_documents (organization_id, direction, kind, status, series, year, number, doc_date, causale,
                                        sender_name, sender_address, recipient_name, recipient_address, issued_at)
      values ('${ORG}', 'uscita', 'generico', 'emesso', 'U', 2026, 1, date '2026-12-16', 'Prova',
              'Mittente di prova', 'Via Prova 1', 'Destinatario di prova', 'Via Prova 2', timestamptz '2026-12-16 10:00:00+01');`,
  },
  {
    migration: "20261218000026",
    rollback: "docs/rollback/0026_ddt_operazioni.sql",
    // Un DDT da operazione (bozza, come superuser): i DDT non si cancellano, il rollback deve rifiutarsi.
    data: `
      insert into public.stock_operations (organization_id, number, kind, to_warehouse_id, operation_key)
      values ('${ORG}', 'MOV-TEST-0026', 'carico', 'de000000-0005-4000-8000-000000000001', 'op:test-0026');
      insert into public.ddt_documents (organization_id, direction, kind, status, series, operation_id)
      select '${ORG}', 'uscita', 'operazione', 'bozza', 'U', id from public.stock_operations where operation_key = 'op:test-0026';`,
  },
  {
    migration: "20261219000027",
    rollback: "docs/rollback/0027_api_erp.sql",
    // Una chiave API (dati finti): il rollback deve rifiutarsi.
    data: `
      insert into public.api_keys (organization_id, name, prefix, key_hash, scopes)
      values ('${ORG}', 'Prova rollback', 'rollback', sha256(convert_to('ec_rollback_finta', 'UTF8')), '{read}');`,
  },
  {
    migration: "20261219000028",
    rollback: "docs/rollback/0028_guardia_lock_movimenti.sql",
    // Solo trigger e funzione: nessun dato nuovo, il rollback non ha motivo di rifiutarsi.
    data: null,
  },
  {
    migration: "20261219000029",
    rollback: "docs/rollback/0029_api_erp_disponibilita.sql",
    // Un'operazione con origine ERP (dati finti): il registro non si cancella, il rollback deve rifiutarsi.
    data: `
      insert into public.stock_operations (organization_id, number, kind, from_warehouse_id, operation_key, origin, erp)
      values ('${ORG}', 'MOV-TEST-0029', 'consumo', 'de000000-0005-4000-8000-000000000003', 'op:test-0029', 'erp',
              '{"source": "erp", "event_id": "PROVA-0029"}'::jsonb);`,
  },
  {
    migration: "20261220000030",
    rollback: "docs/rollback/0030_membri_furgoni_squadre.sql",
    // Un membro di un furgone: cambierebbe chi può scaricare, il rollback deve rifiutarsi.
    data: `
      insert into public.warehouse_members (organization_id, warehouse_id, employee_id)
      values ('${ORG}', 'de000000-0005-4000-8000-000000000003', 'de000000-0002-4000-8000-000000000001');`,
  },
  {
    migration: "20261220000033",
    rollback: "docs/rollback/0033_elimina_ubicazione_impatto.sql",
    // Solo la funzione delete_location: nessun dato nuovo, il rollback non ha motivo di rifiutarsi.
    data: null,
  },
  {
    migration: "20261221000031",
    rollback: "docs/rollback/0031_perimetro_capocantiere.sql",
    // Solo regole di lettura e due funzioni: nessun dato nuovo, il rollback non ha motivo di rifiutarsi.
    data: null,
  },
  {
    migration: "20261222000032",
    rollback: "docs/rollback/0032_api_erp_commesse.sql",
    // Una chiave con l'ambito «commesse:write» (dati finti): il rollback deve rifiutarsi.
    data: `
      insert into public.api_keys (organization_id, name, prefix, key_hash, scopes)
      values ('${ORG}', 'Prova rollback 0032', 'rb0032aa', sha256(convert_to('ec_rb0032aa_finta', 'UTF8')), '{commesse:write}');`,
  },
];

/** Rollback in catena (0032 → 0031 → 0033 → 0030 → 0029 → 0028 → 0027) su tutte le migrazioni: il catalogo torna a quello della 0026. */
const CHAIN = { from: "20261219000027", rollbacks: ["docs/rollback/0032_api_erp_commesse.sql", "docs/rollback/0031_perimetro_capocantiere.sql", "docs/rollback/0033_elimina_ubicazione_impatto.sql", "docs/rollback/0030_membri_furgoni_squadre.sql", "docs/rollback/0029_api_erp_disponibilita.sql",
  "docs/rollback/0028_guardia_lock_movimenti.sql", "docs/rollback/0027_api_erp.sql"] };

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` — ${detail}` : ""}`);
}

async function snapshot(db: PGlite): Promise<Record<string, string[]>> {
  const q = async (sql: string) => (await db.query<{ x: string }>(sql)).rows.map((r) => r.x);
  return {
    functions: await q(`
      select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') definer=' || p.prosecdef
             || ' config=' || coalesce(p.proconfig::text, '') || ' acl=' || coalesce(p.proacl::text, '') || E'\\n' || pg_get_functiondef(p.oid) as x
        from pg_proc p where p.pronamespace = 'public'::regnamespace order by 1`),
    policies: await q(`
      select tablename || '.' || policyname || ' ' || permissive || ' ' || roles::text || ' ' || cmd::text
             || ' using=' || coalesce(qual, '') || ' check=' || coalesce(with_check, '') as x
        from pg_policies where schemaname = 'public' order by 1`),
    constraints: await q(`
      select c.conrelid::regclass::text || '.' || c.conname || ' ' || pg_get_constraintdef(c.oid) as x
        from pg_constraint c join pg_namespace n on n.oid = c.connamespace where n.nspname = 'public' order by 1`),
    triggers: await q(`
      select pg_get_triggerdef(t.oid) as x from pg_trigger t join pg_class c on c.oid = t.tgrelid
       where c.relnamespace = 'public'::regnamespace and not t.tgisinternal order by 1`),
    columns: await q(`
      select c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' notnull=' || a.attnotnull
             || ' default=' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') || ' acl=' || coalesce(a.attacl::text, '') as x
        from pg_attribute a join pg_class c on c.oid = a.attrelid
        left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
       where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'p') and a.attnum > 0 and not a.attisdropped
       order by 1`),
    tables: await q(`
      select c.relname || ' kind=' || c.relkind::text || ' rls=' || c.relrowsecurity || ' acl=' || coalesce(c.relacl::text, '') as x
        from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'p', 'S') order by 1`),
    indexes: await q(`select indexdef as x from pg_indexes where schemaname = 'public' order by 1`),
  };
}

function diff(a: Record<string, string[]>, b: Record<string, string[]>): string {
  const out: string[] = [];
  for (const k of Object.keys(a)) {
    const sa = new Set(a[k]);
    const sb = new Set(b[k]);
    const onlyA = a[k].filter((x) => !sb.has(x));
    const onlyB = b[k].filter((x) => !sa.has(x));
    if (onlyA.length || onlyB.length) {
      out.push(`${k}: -${onlyA.length} +${onlyB.length} [${[...onlyA, ...onlyB].map((x) => x.split("\n")[0].slice(0, 90)).join(" | ")}]`);
    }
  }
  return out.join("; ");
}

async function main() {
  const files = migrationFiles();
  for (const c of CASES) {
    console.log(`\nRollback della migrazione ${c.migration} (${c.rollback})`);
    const target = files.find((f) => f.startsWith(c.migration));
    if (!target) {
      check(`migrazione ${c.migration} presente`, false);
      continue;
    }
    const db = await createSupabaseLikeDb();
    await db.exec(SUPABASE_DEFAULT_GRANTS);
    for (const f of files.filter((f) => f < target)) await db.exec(readMigration(f));
    await db.exec(readFileSync(join(process.cwd(), "supabase", "seed.sql"), "utf8"));
    const s0 = await snapshot(db);
    await db.exec(readMigration(target));
    const s1 = await snapshot(db);
    check("la migrazione cambia il catalogo", diff(s0, s1) !== "", "nessuna differenza");
    const rollback = readFileSync(join(process.cwd(), c.rollback), "utf8");
    let err: string | null = null;
    try {
      await db.exec(rollback);
    } catch (e) {
      err = (e as Error).message;
    }
    check("rollback eseguito senza errori", err === null, err ?? "");
    const s2 = await snapshot(db);
    const d02 = diff(s0, s2);
    check("dopo il rollback il catalogo è identico a prima della migrazione", d02 === "", d02);
    await db.exec(readMigration(target));
    const s3 = await snapshot(db);
    const d13 = diff(s1, s3);
    check("migrazione riapplicata dopo il rollback: catalogo identico alla prima applicazione", d13 === "", d13);
    if (c.data === null) {
      await db.close();
      continue;
    }
    await db.exec(c.data);
    let refused: string | null = null;
    try {
      await db.exec(rollback);
    } catch (e) {
      refused = (e as Error).message;
    }
    // Fuori da un blocco transazionale riuscito: chiude l'eventuale transazione rimasta aperta.
    await db.exec("rollback").catch(() => undefined);
    const s4 = await snapshot(db);
    const d34 = diff(s3, s4);
    check("con dati della migrazione il rollback si rifiuta", refused !== null && /rifiutato/.test(refused), refused ?? "eseguito");
    check("rollback rifiutato: nessuna modifica a metà", d34 === "", d34);
    await db.close();
  }
  {
    console.log(`\nRollback in catena: ${CHAIN.rollbacks.map((r) => r.split("/").pop()).join(" → ")}`);
    const db = await createSupabaseLikeDb();
    await db.exec(SUPABASE_DEFAULT_GRANTS);
    const before = files.filter((f) => f < CHAIN.from);
    for (const f of before) await db.exec(readMigration(f));
    await db.exec(readFileSync(join(process.cwd(), "supabase", "seed.sql"), "utf8"));
    const s0 = await snapshot(db);
    for (const f of files.filter((f) => f >= CHAIN.from)) await db.exec(readMigration(f));
    let err: string | null = null;
    for (const r of CHAIN.rollbacks) {
      try {
        await db.exec(readFileSync(join(process.cwd(), r), "utf8"));
      } catch (e) {
        err = `${r}: ${(e as Error).message}`;
        break;
      }
    }
    check("rollback 0032, 0031, 0033, 0030, 0029, 0028 e 0027 in sequenza senza errori", err === null, err ?? "");
    const d = diff(s0, await snapshot(db));
    check("dopo la catena il catalogo è identico a quello della 0026", d === "", d);
    await db.close();
  }
  console.log(`\n${passed} controlli superati, ${failed} falliti`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error("Verifica interrotta:", (e as Error).message);
  process.exit(1);
});
