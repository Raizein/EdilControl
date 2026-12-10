-- =============================================================================
-- ROLLBACK DI EMERGENZA della migrazione 0009 (dati economici riservati)
-- =============================================================================
-- NON è una migrazione: non metterlo in supabase/migrations e non eseguirlo
-- automaticamente. Si esegue a mano nel SQL Editor solo se la 0009 causa un
-- problema che non si può risolvere correggendo l'app.
--
-- ATTENZIONE: questo script RIAPRE l'esposizione. Dopo l'esecuzione capocantiere
-- e operaio tornano a poter leggere via API sites.budget, sites.contract_value
-- (cantieri a cui hanno accesso) ed equipment.daily_cost (capocantiere). Usarlo
-- solo sul progetto di prova o in emergenza, e ripristinare la protezione appena
-- possibile.
--
-- Dati: la 0009 non ha spostato né modificato dati, quindi non c'è nulla da
-- ripristinare. Questo script riporta solo privilegi e funzioni allo stato 0008.
-- Dopo il rollback l'app di questo branch non legge più i valori economici
-- (chiama site_financials/equipment_costs): serve la versione precedente dell'app.
--
-- Per la CLI: dopo il rollback registrare la 0009 come non applicata,
--   npx supabase migration repair --status reverted 20261210000009
-- ===========================================================================

begin;

-- 1. Funzioni del titolare
drop function if exists public.site_financials();
drop function if exists public.equipment_costs();

-- 2. SELECT di nuovo sull'intera tabella (stato della 0004). I grant per colonna
--    della 0009 si rimuovono prima, così non restano privilegi residui.
do $$
declare
  r    record;
  cols text;
begin
  for r in select * from (values ('sites'), ('equipment')) v(t) loop
    select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns
    where table_schema = 'public' and table_name = r.t;
    execute format('revoke select (%s) on public.%I from authenticated', cols, r.t);
    execute format('grant select on public.%I to authenticated', r.t);
  end loop;
end $$;

-- 3. Controllo: stato 0008 ripristinato
do $$
begin
  if not has_table_privilege('authenticated', 'public.sites', 'SELECT')
     or not has_table_privilege('authenticated', 'public.equipment', 'SELECT')
     or has_column_privilege('anon', 'public.sites', 'budget', 'SELECT')
     or to_regprocedure('public.site_financials()') is not null
     or to_regprocedure('public.equipment_costs()') is not null then
    raise exception 'rollback 0009 non completo';
  end if;
end $$;

commit;
