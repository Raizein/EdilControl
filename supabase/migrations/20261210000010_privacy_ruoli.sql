-- =============================================================================
-- 0010 — Privacy per ruolo: attività, profili, mezzi e assegnamenti
-- =============================================================================
-- Solo policy di LETTURA e funzioni nuove; scritture, dati, registro, movimenti,
-- idempotenza e funzioni esistenti invariati. `employees` non è toccata (0011).
--
--  1. activities: l'operaio legge solo le attività assegnate a lui
--     (assignee_id = auth_employee_id()); capocantiere e titolare come prima
--     (can_access_site: cantieri gestiti / tutta l'organizzazione).
--  2. profiles: ognuno legge il proprio profilo, il titolare tutti quelli della
--     sua organizzazione. I nomi dei colleghi arrivano da people_directory():
--     solo profile_id, employee_id, display_name, role (anche i dipendenti
--     senza account), per tutti i ruoli, solo la propria organizzazione.
--  3. equipment: titolare tutti; capocantiere quelli sui suoi cantieri e quelli
--     di cui è responsabile (equipment.responsible_id); operaio nessuno.
--     equipment_assignments: titolare tutte; capocantiere quelle sui suoi
--     cantieri e lo storico completo dei mezzi di cui è responsabile; operaio
--     nessuna.
--  4. Controllo finale su catalogo: la migrazione fallisce (e non lascia nulla)
--     se policy, funzioni o privilegi non sono quelli attesi.

-- -----------------------------------------------------------------------------
-- 1. Attività
-- -----------------------------------------------------------------------------
drop policy activities_select on public.activities;
create policy activities_select on public.activities for select to authenticated
  using (organization_id = public.auth_org_id()
         and public.can_access_site(site_id)
         and (not public.has_role('operaio') or assignee_id = public.auth_employee_id()));
-- activities_manage (titolare e capocantiere, cantieri accessibili) resta invariata.

-- -----------------------------------------------------------------------------
-- 2. Profili ed elenco dei nomi
-- -----------------------------------------------------------------------------
drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (organization_id = public.auth_org_id()
         and (id = public.auth_profile_id() or public.has_role('admin')));

-- Nomi per le schermate (registro, rapportini, assegnazioni…): niente email,
-- telefono, costi, stato, note né id dell'account. Profili disattivati compresi
-- (restano autori di registrazioni passate). Dipendenti senza account: profile_id
-- e role null.
create or replace function public.people_directory()
returns table (profile_id uuid, employee_id uuid, display_name text, role text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_org uuid := public.auth_org_id();
begin
  if public.auth_profile_id() is null or v_org is null then
    perform public._fail('EC_PERMESSO', 'profilo non attivo');
  end if;
  return query
    select p.id, p.employee_id, p.full_name, p.role
      from public.profiles p
     where p.organization_id = v_org
    union all
    select null::uuid, e.id, trim(e.first_name || ' ' || e.last_name), null::text
      from public.employees e
     where e.organization_id = v_org
       and not exists (select 1 from public.profiles p2
                        where p2.organization_id = v_org and p2.employee_id = e.id)
    order by 1 nulls last, 2;
end $$;

-- -----------------------------------------------------------------------------
-- 3. Mezzi e assegnamenti
-- -----------------------------------------------------------------------------
create or replace function public.can_access_equipment(p_equipment uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from public.equipment e
      join public.profiles p on p.user_id = auth.uid() and p.active
     where e.id = p_equipment
       and e.organization_id = p.organization_id
       and (
         p.role = 'admin'
         or (p.role = 'capocantiere'
             and ((e.site_id is not null and public.can_access_site(e.site_id))
                  or (p.employee_id is not null and e.responsible_id = p.employee_id)))
       )
  )
$$;

-- Assegnamento: titolare tutti; capocantiere se il cantiere dell'assegnamento è
-- suo oppure se è responsabile del mezzo (storico completo); operaio mai.
create or replace function public.can_access_equipment_assignment(p_equipment uuid, p_site uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from public.equipment e
      join public.profiles p on p.user_id = auth.uid() and p.active
     where e.id = p_equipment
       and e.organization_id = p.organization_id
       and (
         p.role = 'admin'
         or (p.role = 'capocantiere'
             and ((p_site is not null and public.can_access_site(p_site))
                  or (p.employee_id is not null and e.responsible_id = p.employee_id)))
       )
  )
$$;

drop policy equipment_select on public.equipment;
create policy equipment_select on public.equipment for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_equipment(id));

drop policy ea_select on public.equipment_assignments;
create policy ea_select on public.equipment_assignments for select to authenticated
  using (organization_id = public.auth_org_id()
         and public.can_access_equipment_assignment(equipment_id, site_id));
-- equipment_admin_write ed ea_admin_write (FOR ALL, solo titolare) restano
-- invariate: per il titolare valgono anche in lettura.

-- -----------------------------------------------------------------------------
-- 4. Privilegi delle funzioni
-- -----------------------------------------------------------------------------
revoke all on function public.people_directory(), public.can_access_equipment(uuid),
  public.can_access_equipment_assignment(uuid, uuid) from public, anon;
grant execute on function public.people_directory(), public.can_access_equipment(uuid),
  public.can_access_equipment_assignment(uuid, uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Controllo su catalogo
-- -----------------------------------------------------------------------------
do $$
declare
  r record;
begin
  -- Policy di lettura attese (testo della condizione)
  for r in select * from (values
      ('activities', 'activities_select', 'auth_employee_id'),
      ('profiles', 'profiles_select', 'auth_profile_id'),
      ('equipment', 'equipment_select', 'can_access_equipment'),
      ('equipment_assignments', 'ea_select', 'can_access_equipment_assignment')) v(tbl, pol, needle) loop
    if not exists (select 1 from pg_policies
                    where schemaname = 'public' and tablename = r.tbl and policyname = r.pol
                      and cmd = 'SELECT' and qual like '%' || r.needle || '%') then
      raise exception '0010: policy %.% non conforme', r.tbl, r.pol;
    end if;
  end loop;
  -- Nessun'altra policy che conceda SELECT su queste tabelle oltre a quelle attese
  -- e alle FOR ALL di scrittura (solo titolare) già esistenti.
  if exists (select 1 from pg_policies
              where schemaname = 'public'
                and tablename in ('activities', 'profiles', 'equipment', 'equipment_assignments')
                and cmd in ('SELECT', 'ALL')
                and policyname not in ('activities_select', 'activities_manage', 'profiles_select',
                                       'equipment_select', 'equipment_admin_write', 'ea_select', 'ea_admin_write')) then
    raise exception '0010: altre policy di lettura su attività, profili o mezzi';
  end if;
  -- Funzioni: SECURITY DEFINER, search_path fisso, niente anon
  if exists (select 1 from pg_proc
              where pronamespace = 'public'::regnamespace
                and proname in ('people_directory', 'can_access_equipment', 'can_access_equipment_assignment')
                and not (prosecdef and proconfig @> array['search_path=public'])) then
    raise exception '0010: funzioni non SECURITY DEFINER o senza search_path';
  end if;
  if has_function_privilege('anon', 'public.people_directory()', 'EXECUTE')
     or has_function_privilege('anon', 'public.can_access_equipment(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.can_access_equipment_assignment(uuid, uuid)', 'EXECUTE') then
    raise exception '0010: funzioni eseguibili da anon';
  end if;
end $$;
