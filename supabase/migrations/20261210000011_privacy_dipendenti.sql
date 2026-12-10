-- =============================================================================
-- 0011 — Privacy dei dipendenti, assegnatari delle attività, presenti nel rapportino
-- =============================================================================
-- Registro, movimenti e idempotenza invariati; nessun dato modificato.
--
--  1. employees, righe: titolare tutti; capocantiere sé stesso e il personale dei
--     cantieri che gestisce (can_access_site(site_id)); operaio sé stesso.
--  2. employees, colonne: status, notes e hire_date non leggibili da authenticated
--     (nessun ruolo, nemmeno il diretto interessato). Al loro posto la colonna
--     generata `availability` (attivo / assente / non_attivo): ferie e malattia
--     diventano entrambe «assente». Il titolare legge stato, data di assunzione e
--     note con employee_private(); le scritture restano dirette (policy solo titolare).
--     Telefono ed email restano leggibili (capocantiere: solo il suo personale).
--  3. site_assignments: il capocantiere legge solo le assegnazioni dei suoi cantieri.
--  4. Attività: l'assegnatario deve poter accedere al cantiere dell'attività
--     (dipendente di quel cantiere o suo capocantiere), altrimenti con la 0010
--     non la vedrebbe. Controllato da trigger quando cambiano assegnatario o cantiere.
--  5. save_daily_report: i presenti possono essere di altri cantieri (prestito),
--     ma devono essere dell'organizzazione del chiamante e attivi.
--  6. Controllo finale su catalogo e privilegi.

-- -----------------------------------------------------------------------------
-- 1–2. Dipendenti: disponibilità, colonne riservate, righe
-- -----------------------------------------------------------------------------
alter table public.employees
  add column availability text generated always as (
    case status when 'attivo' then 'attivo' when 'non_attivo' then 'non_attivo' else 'assente' end
  ) stored;

-- Dalla 0006 employees ha grant per colonna (hourly_cost escluso): si tolgono le
-- tre colonne riservate e si concede la nuova.
revoke select (status, notes, hire_date) on public.employees from authenticated;
revoke select (status, notes, hire_date) on public.employees from anon;
grant select (availability) on public.employees to authenticated;

drop policy employees_select on public.employees;
create policy employees_select on public.employees for select to authenticated
  using (organization_id = public.auth_org_id()
         and (public.has_role('admin')
              or id = public.auth_employee_id()
              or (public.has_role('capocantiere') and site_id is not null and public.can_access_site(site_id))));

create or replace function public.employee_private()
returns table (employee_id uuid, status text, hire_date date, notes text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role('admin') then
    perform public._fail('EC_PERMESSO', 'stato, data di assunzione e note del personale sono riservati al titolare');
  end if;
  return query select e.id, e.status, e.hire_date, e.notes
                 from public.employees e
                where e.organization_id = public.auth_org_id()
                order by e.id;
end $$;

-- -----------------------------------------------------------------------------
-- 3. Assegnazioni ai cantieri
-- -----------------------------------------------------------------------------
drop policy site_assignments_select on public.site_assignments;
create policy site_assignments_select on public.site_assignments for select to authenticated
  using (organization_id = public.auth_org_id()
         and (public.has_role('admin')
              or (public.has_role('capocantiere') and public.can_access_site(site_id))));

-- -----------------------------------------------------------------------------
-- 4. Assegnatario delle attività
-- -----------------------------------------------------------------------------
create or replace function public.guard_activity_assignee() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('edilcontrol.seeding', true) = 'on' or new.assignee_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.assignee_id is not distinct from old.assignee_id
     and new.site_id is not distinct from old.site_id then
    return new;
  end if;
  if not exists (
    select 1 from public.employees e
     where e.id = new.assignee_id and e.organization_id = new.organization_id
       and (e.site_id = new.site_id
            or exists (select 1 from public.sites s where s.id = new.site_id and s.foreman_id = e.id))
  ) then
    perform public._fail('EC_DATI', 'l''assegnatario deve lavorare nel cantiere dell''attività (o esserne il capocantiere)');
  end if;
  return new;
end $$;

create trigger activities_00_guard_assignee before insert or update on public.activities
  for each row execute function public.guard_activity_assignee();

-- -----------------------------------------------------------------------------
-- 5. Rapportino: presenti di altri cantieri, purché attivi e della stessa organizzazione
-- -----------------------------------------------------------------------------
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
    -- 0011: anche operai di altri cantieri (prestito, scelti dall'elenco dei nomi), purché dell'organizzazione
    -- del chiamante e attivi (stato diverso da non_attivo, la stessa regola di _active_employee).
    if v_emp is null or not exists (select 1 from public.employees where id = v_emp and organization_id = v_org) then
      perform public._fail('EC_DATI', 'dipendente non valido: sceglilo dall''elenco');
    end if;
    if exists (select 1 from public.employees where id = v_emp and organization_id = v_org and status = 'non_attivo') then
      perform public._fail('EC_STATO', 'una delle persone indicate non è attiva: toglila dai presenti');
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

-- -----------------------------------------------------------------------------
-- Privilegi delle funzioni
-- -----------------------------------------------------------------------------
revoke all on function public.employee_private(), public.guard_activity_assignee(),
  public.save_daily_report(jsonb) from public, anon;
revoke all on function public.guard_activity_assignee() from authenticated;
grant execute on function public.employee_private(), public.save_daily_report(jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Controllo su catalogo
-- -----------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in select * from (values ('authenticated'), ('anon')) v(rolname) loop
    if has_column_privilege(r.rolname, 'public.employees', 'status', 'SELECT')
       or has_column_privilege(r.rolname, 'public.employees', 'notes', 'SELECT')
       or has_column_privilege(r.rolname, 'public.employees', 'hire_date', 'SELECT')
       or has_column_privilege(r.rolname, 'public.employees', 'hourly_cost', 'SELECT') then
      raise exception '0011: colonne riservate di employees leggibili da %', r.rolname;
    end if;
  end loop;
  if not has_column_privilege('authenticated', 'public.employees', 'availability', 'SELECT') then
    raise exception '0011: availability non leggibile';
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'employees'
                   and policyname = 'employees_select' and qual like '%can_access_site%')
     or not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'site_assignments'
                   and policyname = 'site_assignments_select' and qual like '%can_access_site%') then
    raise exception '0011: policy di lettura non conformi';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public'
              and tablename in ('employees', 'site_assignments') and cmd in ('SELECT', 'ALL')
              and policyname not in ('employees_select', 'site_assignments_select', 'site_assignments_admin_write')) then
    raise exception '0011: altre policy di lettura su dipendenti o assegnazioni';
  end if;
  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace
              and proname in ('employee_private', 'guard_activity_assignee', 'save_daily_report')
              and not (prosecdef and proconfig @> array['search_path=public']))
     or has_function_privilege('anon', 'public.employee_private()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.guard_activity_assignee()', 'EXECUTE') then
    raise exception '0011: funzioni non conformi';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'activities_00_guard_assignee' and not tgisinternal) then
    raise exception '0011: trigger dell''assegnatario mancante';
  end if;
end $$;
