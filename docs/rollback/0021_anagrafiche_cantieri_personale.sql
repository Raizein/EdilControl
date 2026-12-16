-- =============================================================================
-- ROLLBACK DI EMERGENZA della migrazione 0021 (Anagrafiche: cantieri, personale, account)
-- =============================================================================
-- NON è una migrazione: si esegue a mano nel SQL Editor.
--
-- Cosa fa:
--   - elimina create_site, update_site, set_site_status, create_employee, update_employee,
--     assign_employee_site, link_account, set_profile_role, set_profile_active e le funzioni interne _anag_*;
--   - elimina le guardie sulla scrittura diretta di sites, site_assignments, employees e profiles;
--   - rimette update_site_status com'era nella 0003;
--   - ricrea le policy di scrittura diretta del titolare (0002/0006) e i privilegi di tabella di prima:
--     sites INSERT, UPDATE, DELETE; site_assignments SELECT, INSERT, UPDATE, DELETE; employees INSERT, UPDATE;
--     profiles SELECT, INSERT, UPDATE (la lettura di sites ed employees resta per colonne);
--   - elimina il registro registry_operations.
--
-- Dati: cantieri, persone, assegnazioni e account creati con le funzioni RESTANO (sono righe valide
-- anche prima della 0021). Il registro delle operazioni invece è immutabile: se contiene righe lo script
-- si RIFIUTA e non cambia nulla (correggere in avanti).
--
-- Per la CLI: npx supabase migration repair --status reverted 20261215000021
-- =============================================================================

begin;

do $$
declare
  v_rows bigint;
begin
  select count(*) into v_rows from public.registry_operations;
  if v_rows > 0 then
    raise exception 'Rollback 0021 rifiutato: % operazioni registrate. Il registro non si cancella: correggere in avanti.', v_rows;
  end if;
end $$;

drop function if exists public.create_site(jsonb);
drop function if exists public.update_site(jsonb);
drop function if exists public.set_site_status(jsonb);
drop function if exists public.create_employee(jsonb);
drop function if exists public.update_employee(jsonb);
drop function if exists public.assign_employee_site(jsonb);
drop function if exists public.link_account(jsonb);
drop function if exists public.set_profile_role(jsonb);
drop function if exists public.set_profile_active(jsonb);
drop function if exists public._anag_site_fields(jsonb, uuid, uuid);
drop function if exists public._anag_sync_workers(uuid, uuid, jsonb);
drop function if exists public._anag_employee_fields(jsonb, uuid, uuid);
drop function if exists public._anag_check_deactivation(uuid, uuid);
drop function if exists public._anag_keep_admin(uuid, uuid);
drop function if exists public._anag_site_status(uuid, text, integer);
drop function if exists public._anag_assign(uuid, uuid, uuid, text);
drop function if exists public._anag_warehouse_has_stock(uuid);
drop function if exists public._anag_text(jsonb, text, text, integer, boolean);
drop function if exists public._anag_date(jsonb, text, text);
drop function if exists public._anag_amount(jsonb, text, text, boolean);
drop function if exists public._anag_replay(uuid, text, text, text);
drop function if exists public._anag_record(uuid, text, text, text, uuid);
drop function if exists public._anag_lock(uuid);
drop function if exists public._anag_require_admin();

-- update_site_status come nella 0003 (i privilegi restano quelli della 0004)
create or replace function public.update_site_status(p_site uuid, p_status text, p_progress integer)
returns void language plpgsql security definer set search_path = public as $$
declare
  s public.sites;
begin
  select * into s from public.sites where id = p_site and organization_id = public.auth_org_id() for update;
  if not found or not public.can_access_site(p_site) or not public.has_role('admin', 'capocantiere') then
    raise exception 'Cantiere non accessibile';
  end if;
  if not public.has_role('admin') and (p_status in ('completato', 'archiviato') or s.status = 'archiviato') then
    raise exception 'Solo il titolare può completare o archiviare un cantiere';
  end if;
  if p_progress < 0 or p_progress > 100 then
    raise exception 'Avanzamento: valore tra 0 e 100';
  end if;
  update public.sites
     set status = p_status, progress = case when p_status = 'completato' then 100 else p_progress end
   where id = p_site;
  perform public.write_audit(s.organization_id, 'cantiere.stato', 'site', s.id, format('%s: %s, %s%%', s.name, p_status, p_progress));
end $$;

drop trigger if exists sites_00_guard_direct on public.sites;
drop trigger if exists site_assignments_00_guard_direct on public.site_assignments;
drop trigger if exists employees_00_guard_direct on public.employees;
drop trigger if exists profiles_00_guard_direct on public.profiles;
drop function if exists public.guard_registry_direct_write();

drop table if exists public.registry_operations;

-- Scrittura diretta del titolare come prima della 0021
-- (la lettura di sites ed employees resta per colonne, come nella 0009/0011)
grant insert, update, delete on public.sites to authenticated;
grant select, insert, update, delete on public.site_assignments to authenticated;
grant insert, update on public.employees to authenticated;
grant select, insert, update on public.profiles to authenticated;
create policy sites_admin_write on public.sites for all to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy site_assignments_admin_write on public.site_assignments for all to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy profiles_admin_insert on public.profiles for insert to authenticated
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy profiles_admin_update on public.profiles for update to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy employees_admin_insert on public.employees for insert to authenticated
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy employees_admin_update on public.employees for update to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));

commit;
