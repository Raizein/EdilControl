-- =============================================================================
-- ROLLBACK DI EMERGENZA della migrazione 0010 (privacy per ruolo)
-- =============================================================================
-- NON è una migrazione: non metterlo in supabase/migrations e non eseguirlo
-- automaticamente. Si esegue a mano nel SQL Editor solo se la 0010 causa un
-- problema che non si può risolvere correggendo l'app.
--
-- ATTENZIONE: questo script RIAPRE le letture della 0002:
--  * l'operaio torna a vedere le attività dei colleghi del suo cantiere;
--  * tutti i ruoli tornano a leggere tutti i profili dell'organizzazione (email comprese);
--  * il capocantiere torna a vedere tutti i mezzi e tutti gli assegnamenti.
--
-- Dati: la 0010 non ha modificato dati; nulla da ripristinare. L'app resta
-- compatibile: senza people_directory() scrive un avviso in console e continua
-- (i nomi arrivano di nuovo dalle tabelle).
--
-- Per la CLI: dopo il rollback registrare la 0010 come non applicata,
--   npx supabase migration repair --status reverted 20261210000010
-- =============================================================================

begin;

-- 1. Policy di lettura della 0002
drop policy if exists activities_select on public.activities;
create policy activities_select on public.activities for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_site(site_id));

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (organization_id = public.auth_org_id());

drop policy if exists equipment_select on public.equipment;
create policy equipment_select on public.equipment for select to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin','capocantiere'));

drop policy if exists ea_select on public.equipment_assignments;
create policy ea_select on public.equipment_assignments for select to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin','capocantiere'));

-- 2. Funzioni della 0010 (dopo le policy che le usavano)
drop function if exists public.people_directory();
drop function if exists public.can_access_equipment(uuid);
drop function if exists public.can_access_equipment_assignment(uuid, uuid);

-- 3. Controllo: stato 0009 ripristinato
do $$
begin
  if to_regprocedure('public.people_directory()') is not null
     or to_regprocedure('public.can_access_equipment(uuid)') is not null
     or to_regprocedure('public.can_access_equipment_assignment(uuid, uuid)') is not null
     or exists (select 1 from pg_policies where schemaname = 'public'
                 and policyname in ('activities_select', 'profiles_select', 'equipment_select', 'ea_select')
                 and (qual like '%auth_employee_id%' or qual like '%auth_profile_id%' or qual like '%can_access_equipment%')) then
    raise exception 'rollback 0010 non completo';
  end if;
end $$;

commit;
