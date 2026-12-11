-- =============================================================================
-- 0009 — Dati economici riservati: cantieri e mezzi
-- =============================================================================
-- Stesso modello della 0006 (products.unit_cost, stock_movements.unit_cost,
-- employees.hourly_cost):
--
--  1. `authenticated` non ha più SELECT sull'intera tabella `sites` né `equipment`:
--     legge le colonne una per una, escluse sites.budget, sites.contract_value ed
--     equipment.daily_cost. Vale per TUTTI i ruoli applicativi (titolare compreso),
--     che usano lo stesso ruolo tecnico: anche filtri e ordinamenti su queste
--     colonne falliscono (42501), via PostgREST come in SQL.
--  2. Il titolare legge i valori con site_financials() ed equipment_costs()
--     (SECURITY DEFINER, has_role('admin'), solo la propria organizzazione).
--  3. Scritture invariate: INSERT/UPDATE restano concessi sulla tabella e le
--     policy sites_admin_write ed equipment_admin_write li limitano al titolare.
--     Le scritture non chiedono la riga indietro (return=minimal).
--  4. Controllo finale: la migrazione fallisce (e non lascia nulla) se una delle
--     tre colonne resta leggibile da authenticated o anon.
--
-- Nessun dato spostato o modificato; policy e visibilità operativa invariate
-- (equipment_select ed ea_select: Fase B).
-- Conseguenza: le colonne aggiunte in futuro a sites ed equipment vanno concesse
-- esplicitamente; le letture usano elenchi espliciti di colonne, mai `select *`.

-- -----------------------------------------------------------------------------
-- 1. Privilegi di colonna
-- -----------------------------------------------------------------------------
do $$
declare
  r    record;
  cols text;
begin
  for r in select * from (values
      ('sites',     array['budget', 'contract_value']),
      ('equipment', array['daily_cost'])) v(t, c) loop
    execute format('revoke select on public.%I from authenticated, anon', r.t);
    select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns
    where table_schema = 'public' and table_name = r.t and column_name <> all (r.c);
    execute format('grant select (%s) on public.%I to authenticated', cols, r.t);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 2. Lettura riservata al titolare
-- -----------------------------------------------------------------------------
create or replace function public.site_financials()
returns table (site_id uuid, budget numeric, contract_value numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role('admin') then
    perform public._fail('EC_PERMESSO', 'i dati economici sono riservati al titolare');
  end if;
  return query select s.id, s.budget::numeric, s.contract_value::numeric
               from public.sites s
               where s.organization_id = public.auth_org_id()
               order by s.id;
end $$;

create or replace function public.equipment_costs()
returns table (equipment_id uuid, daily_cost numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role('admin') then
    perform public._fail('EC_PERMESSO', 'i costi sono riservati al titolare');
  end if;
  return query select e.id, e.daily_cost::numeric
               from public.equipment e
               where e.organization_id = public.auth_org_id()
               order by e.id;
end $$;

revoke all on function public.site_financials(), public.equipment_costs() from public, anon;
grant execute on function public.site_financials(), public.equipment_costs() to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Controllo dei privilegi effettivi (PUBLIC compreso)
-- -----------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in select * from (values
      ('authenticated', 'public.sites', 'budget'),
      ('authenticated', 'public.sites', 'contract_value'),
      ('authenticated', 'public.equipment', 'daily_cost'),
      ('anon', 'public.sites', 'budget'),
      ('anon', 'public.sites', 'contract_value'),
      ('anon', 'public.equipment', 'daily_cost')) v(rolname, tbl, col) loop
    if has_column_privilege(r.rolname, r.tbl, r.col, 'SELECT') then
      raise exception '0009: %.% ancora leggibile da %', r.tbl, r.col, r.rolname;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.site_financials()', 'EXECUTE')
     or has_function_privilege('anon', 'public.equipment_costs()', 'EXECUTE') then
    raise exception '0009: funzioni economiche eseguibili da anon';
  end if;
end $$;
