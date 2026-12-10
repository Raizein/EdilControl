-- =============================================================================
-- ROLLBACK DI EMERGENZA della migrazione 0011 (privacy dei dipendenti)
-- =============================================================================
-- NON è una migrazione: non metterlo in supabase/migrations e non eseguirlo
-- automaticamente. Si esegue a mano nel SQL Editor solo se la 0011 causa un
-- problema che non si può risolvere correggendo l'app.
--
-- ATTENZIONE: questo script RIAPRE le letture della 0010:
--  * il capocantiere torna a leggere tutti i dipendenti dell'organizzazione, con
--    stato (malattia compresa), data di assunzione e note; l'operaio i propri;
--  * il capocantiere torna a leggere tutte le assegnazioni ai cantieri;
--  * l'assegnatario delle attività non è più controllato dal database;
--  * save_daily_report torna alla versione 0008 (presenti non attivi accettati).
--
-- Dati: la 0011 non ha modificato dati. La colonna `availability` è calcolata
-- da `status` e viene eliminata senza perdita. L'app di questo branch, dopo il
-- rollback, non trova `availability` né employee_private(): serve la versione
-- precedente dell'app.
--
-- Per la CLI: dopo il rollback registrare la 0011 come non applicata,
--   npx supabase migration repair --status reverted 20261210000011
-- =============================================================================

begin;

-- 1. Assegnatario delle attività
drop trigger if exists activities_00_guard_assignee on public.activities;
drop function if exists public.guard_activity_assignee();

-- 2. Policy di lettura della 0002
drop policy if exists employees_select on public.employees;
create policy employees_select on public.employees for select to authenticated
  using (organization_id = public.auth_org_id()
         and (public.has_role('admin','capocantiere') or id = public.auth_employee_id()));

drop policy if exists site_assignments_select on public.site_assignments;
create policy site_assignments_select on public.site_assignments for select to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin','capocantiere'));

-- 3. Colonne: di nuovo leggibili come dopo la 0006 (hourly_cost resta riservato)
drop function if exists public.employee_private();
revoke select (availability) on public.employees from authenticated;
alter table public.employees drop column availability;
grant select (status, notes, hire_date) on public.employees to authenticated;

-- 4. save_daily_report della 0008
create or replace function public.save_daily_report(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org      uuid := public.auth_org_id();
  v_profile  uuid := public.auth_profile_id();
  v_id       uuid;
  v_site     uuid;
  v_date     date;
  v_weather  text;
  v_temp     numeric;
  r          public.daily_reports;
  v_created  boolean := false;
  v_line     jsonb;
  v_pos      integer;
  v_emp      uuid;
  v_hours    numeric;
  v_act      uuid;
  v_prod     uuid;
  v_wh       uuid;
  v_src      text;
  v_qty      numeric;
  v_mid      uuid;
  v_wqty     numeric;
  v_mat_ids  uuid[] := '{}';
  v_emp_ids  uuid[] := '{}';
  old_mat    public.daily_report_materials;
begin
  if v_org is null or v_profile is null then
    perform public._fail('EC_PERMESSO', 'utente non autenticato o profilo non attivo');
  end if;
  if not public.has_role('admin', 'capocantiere') then
    perform public._fail('EC_PERMESSO', 'il rapportino lo compila il titolare o il capocantiere');
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    perform public._fail('EC_DATI', 'rapportino non valido');
  end if;

  v_id := public._as_uuid(p->>'id', 'Rapportino');
  if v_id is null then
    perform public._fail('EC_DATI', 'rapportino senza identificativo');
  end if;
  v_site := public._as_uuid(p->>'site_id', 'Cantiere');
  if v_site is null or not exists (select 1 from public.sites where id = v_site and organization_id = v_org and deleted_at is null) then
    perform public._fail('EC_DATI', 'cantiere non valido: scegline uno dall''elenco');
  end if;
  if not public.can_access_site(v_site) then
    perform public._fail('EC_PERMESSO', 'cantiere non accessibile');
  end if;
  if coalesce(p->>'date', '') !~ '^\d{4}-\d{2}-\d{2}$' then
    perform public._fail('EC_DATI', 'data non valida');
  end if;
  v_date := (p->>'date')::date;
  v_weather := p->>'weather';
  if v_weather is null or v_weather not in ('sereno','nuvoloso','pioggia','neve','vento','nebbia') then
    perform public._fail('EC_DATI', 'meteo non valido');
  end if;
  if nullif(p->>'temperature', '') is not null then
    if (p->>'temperature') !~ '^\s*-?[0-9]+(\.[0-9]+)?\s*$' or abs((p->>'temperature')::numeric) >= 100 then
      perform public._fail('EC_DATI', 'temperatura non valida');
    end if;
    v_temp := round((p->>'temperature')::numeric, 1);
  end if;
  if length(coalesce(p->>'problems', '')) > 2000 or length(coalesce(p->>'delays', '')) > 2000
     or length(coalesce(p->>'notes', '')) > 2000 or length(coalesce(p#>>'{incident,description}', '')) > 2000 then
    perform public._fail('EC_DATI', 'testo troppo lungo (al massimo 2000 caratteri per campo)');
  end if;
  if jsonb_typeof(coalesce(p->'workers', '[]')) <> 'array' or jsonb_typeof(coalesce(p->'works', '[]')) <> 'array'
     or jsonb_typeof(coalesce(p->'materials', '[]')) <> 'array' then
    perform public._fail('EC_DATI', 'righe del rapportino non valide');
  end if;

  -- Testata: nuova bozza dell'utente corrente, oppure una propria bozza esistente.
  select * into r from public.daily_reports where id = v_id for update;
  if not found then
    insert into public.daily_reports (id, organization_id, number, site_id, date, author_id, weather, temperature,
                                      problems, delays, notes, status)
    values (v_id, v_org, '', v_site, v_date, v_profile, v_weather, v_temp,
            coalesce(p->>'problems', ''), coalesce(p->>'delays', ''), coalesce(p->>'notes', ''), 'bozza')
    returning * into r;
    v_created := true;
  else
    if r.organization_id is distinct from v_org or r.author_id is distinct from v_profile then
      perform public._fail('EC_PERMESSO', 'puoi modificare solo i tuoi rapportini in bozza');
    end if;
    if not public.can_access_site(r.site_id) then
      perform public._fail('EC_PERMESSO', 'cantiere non accessibile');
    end if;
    if r.status = 'respinto' then
      -- Stessa regola di reopen_daily_report: il respinto torna bozza dell'autore.
      update public.daily_reports set status = 'bozza' where id = r.id;
      perform public.write_audit(r.organization_id, 'rapportino.riaperto', 'daily_report', r.id,
                                 format('Riaperto il rapportino %s', r.number));
    elsif r.status <> 'bozza' then
      perform public._fail('EC_STATO', 'il rapportino è già stato inviato: non si modifica più');
    end if;
    if r.site_id <> v_site and exists (select 1 from public.daily_report_materials where report_id = r.id and movement_id is not null) then
      perform public._fail('EC_STATO', 'il cantiere non può essere cambiato: alcuni materiali sono già stati scaricati');
    end if;
    update public.daily_reports
       set site_id = v_site, date = v_date, weather = v_weather, temperature = v_temp,
           problems = coalesce(p->>'problems', ''), delays = coalesce(p->>'delays', ''),
           notes = coalesce(p->>'notes', ''), updated_at = now()
     where id = r.id
    returning * into r;
  end if;

  -- Operai presenti: sostituzione completa.
  delete from public.daily_report_workers where report_id = r.id;
  for v_line in select * from jsonb_array_elements(coalesce(p->'workers', '[]')) loop
    v_emp := public._as_uuid(v_line->>'employee_id', 'Dipendente');
    if v_emp is null or not exists (select 1 from public.employees where id = v_emp and organization_id = v_org) then
      perform public._fail('EC_DATI', 'dipendente non valido: sceglilo dall''elenco');
    end if;
    if v_emp = any(v_emp_ids) then
      perform public._fail('EC_DATI', 'una persona compare due volte tra i presenti');
    end if;
    v_emp_ids := v_emp_ids || v_emp;
    if coalesce(v_line->>'hours', '') !~ '^\s*[0-9]+(\.[0-9]+)?\s*$' then
      perform public._fail('EC_DATI', 'ore non valide');
    end if;
    v_hours := (v_line->>'hours')::numeric;
    if v_hours <= 0 or v_hours > 16 or v_hours <> round(v_hours, 1) then
      perform public._fail('EC_DATI', 'le ore di ogni persona vanno da 0,5 a 16 (al massimo un decimale)');
    end if;
    insert into public.daily_report_workers (report_id, employee_id, organization_id, hours)
    values (r.id, v_emp, v_org, v_hours);
  end loop;

  -- Lavorazioni: sostituzione completa, nell'ordine ricevuto.
  delete from public.daily_report_works where report_id = r.id;
  v_pos := 0;
  for v_line in select * from jsonb_array_elements(coalesce(p->'works', '[]')) loop
    v_act := public._as_uuid(v_line->>'activity_id', 'Attività');
    if v_act is not null and not exists (select 1 from public.activities where id = v_act and organization_id = v_org and site_id = v_site) then
      perform public._fail('EC_DATI', 'attività non valida per questo cantiere');
    end if;
    if length(coalesce(v_line->>'description', '')) > 500 or length(coalesce(v_line->>'unit', '')) > 20 then
      perform public._fail('EC_DATI', 'descrizione della lavorazione troppo lunga');
    end if;
    v_wqty := null;
    if nullif(v_line->>'quantity', '') is not null then
      if (v_line->>'quantity') !~ '^\s*[0-9]+(\.[0-9]+)?\s*$' or (v_line->>'quantity')::numeric <> round((v_line->>'quantity')::numeric, 3) then
        perform public._fail('EC_DATI', 'quantità della lavorazione non valida');
      end if;
      v_wqty := (v_line->>'quantity')::numeric;
    end if;
    insert into public.daily_report_works (id, report_id, organization_id, position, description, activity_id, quantity, unit)
    values (coalesce(public._as_uuid(v_line->>'id', 'Lavorazione'), gen_random_uuid()), r.id, v_org, v_pos,
            coalesce(v_line->>'description', ''), v_act, v_wqty, coalesce(v_line->>'unit', ''));
    v_pos := v_pos + 1;
  end loop;

  -- Infortunio: una riga solo se c'è qualcosa da dire.
  delete from public.daily_report_incidents where report_id = r.id;
  if coalesce((p#>>'{incident,occurred}')::boolean, false) or length(trim(coalesce(p#>>'{incident,description}', ''))) > 0 then
    insert into public.daily_report_incidents (report_id, organization_id, occurred, description)
    values (r.id, v_org, coalesce((p#>>'{incident,occurred}')::boolean, false), coalesce(p#>>'{incident,description}', ''));
  end if;

  -- Materiali: aggiornamento per id; le righe già scaricate non cambiano.
  for v_line in select * from jsonb_array_elements(coalesce(p->'materials', '[]')) loop
    v_mid := public._as_uuid(v_line->>'id', 'Riga materiale');
    if v_mid is null then
      perform public._fail('EC_DATI', 'riga materiale senza identificativo');
    end if;
    if v_mid = any(v_mat_ids) then
      perform public._fail('EC_DATI', 'una riga materiale compare due volte');
    end if;
    v_mat_ids := v_mat_ids || v_mid;
    v_prod := public._as_uuid(v_line->>'product_id', 'Articolo');
    if v_prod is null or not exists (select 1 from public.products where id = v_prod and organization_id = v_org) then
      perform public._fail('EC_DATI', 'articolo non valido: sceglilo dall''elenco');
    end if;
    v_qty := public._as_qty(v_line->>'quantity');
    v_src := v_line->>'source';
    if v_src is null or v_src not in ('magazzino', 'cantiere') then
      perform public._fail('EC_DATI', 'origine del materiale non valida');
    end if;
    v_wh := case when v_src = 'magazzino' then public._as_uuid(v_line->>'warehouse_id', 'Magazzino') else null end;
    if v_wh is not null and not exists (select 1 from public.warehouses where id = v_wh and organization_id = v_org) then
      perform public._fail('EC_DATI', 'magazzino non valido: sceglilo dall''elenco');
    end if;

    select * into old_mat from public.daily_report_materials where id = v_mid;
    if found then
      if old_mat.report_id <> r.id then
        perform public._fail('EC_PERMESSO', 'riga materiale di un altro rapportino');
      end if;
      if old_mat.movement_id is not null then
        if old_mat.product_id <> v_prod or old_mat.source <> v_src or old_mat.warehouse_id is distinct from v_wh or old_mat.quantity <> v_qty then
          perform public._fail('EC_STATO', 'un materiale già scaricato dal magazzino non si modifica: per correggere registra un movimento');
        end if;
        continue;
      end if;
      update public.daily_report_materials
         set product_id = v_prod, quantity = v_qty, source = v_src, warehouse_id = v_wh
       where id = v_mid;
    else
      insert into public.daily_report_materials (id, report_id, organization_id, product_id, quantity, source, warehouse_id)
      values (v_mid, r.id, v_org, v_prod, v_qty, v_src, v_wh);
    end if;
  end loop;
  if exists (select 1 from public.daily_report_materials
             where report_id = r.id and movement_id is not null and not (id = any(v_mat_ids))) then
    perform public._fail('EC_STATO', 'un materiale già scaricato dal magazzino non si rimuove: per correggere registra un movimento');
  end if;
  delete from public.daily_report_materials where report_id = r.id and movement_id is null and not (id = any(v_mat_ids));

  perform public.write_audit(v_org, case when v_created then 'rapportino.creato' else 'rapportino.modificato' end,
                             'daily_report', r.id,
                             format('%s la bozza del rapportino %s', case when v_created then 'Creata' else 'Aggiornata' end, r.number));
  return jsonb_build_object('id', r.id, 'number', r.number, 'created', v_created);
end $$;

revoke all on function public.save_daily_report(jsonb) from public, anon;
grant execute on function public.save_daily_report(jsonb) to authenticated;

-- 5. Controllo: stato 0010 ripristinato
do $$
begin
  if to_regprocedure('public.employee_private()') is not null
     or to_regprocedure('public.guard_activity_assignee()') is not null
     or exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'employees' and column_name = 'availability')
     or not has_column_privilege('authenticated', 'public.employees', 'status', 'SELECT')
     or has_column_privilege('authenticated', 'public.employees', 'hourly_cost', 'SELECT') then
    raise exception 'rollback 0011 non completo';
  end if;
end $$;

commit;
