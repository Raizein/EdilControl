-- =============================================================================
-- ROLLBACK DI EMERGENZA della migrazione 0020 (Mezzi e attrezzature: assegnazioni)
-- =============================================================================
-- NON è una migrazione: si esegue a mano nel SQL Editor.
--
-- Cosa fa:
--   - elimina register_assignment, cancel_assignment, my_equipment e le funzioni interne;
--   - elimina la guardia su equipment (responsabile, commessa e mezzo tornano modificabili dal titolare);
--   - elimina il registro equipment_assignment_log e la colonna equipment.vehicle_id;
--   - rimette lo storico precedente come nella 0002/0004: policy ea_admin_write (FOR ALL, solo titolare)
--     e i privilegi diretti SELECT, INSERT, UPDATE, DELETE per authenticated.
--
-- Dati: responsabile e commessa già assegnati RESTANO sui mezzi (sono dati validi anche prima della 0020).
-- Il registro delle assegnazioni invece è immutabile e il mezzo di un'attrezzatura non esiste prima della 0020:
-- se equipment_assignment_log contiene righe o un'attrezzatura ha un mezzo, lo script si RIFIUTA e non cambia
-- nulla (correggere in avanti).
--
-- Per la CLI: npx supabase migration repair --status reverted 20261214000020
-- =============================================================================

begin;

do $$
declare
  v_rows     bigint;
  v_vehicles bigint;
begin
  select count(*) into v_rows from public.equipment_assignment_log;
  select count(*) into v_vehicles from public.equipment where vehicle_id is not null;
  if v_rows > 0 or v_vehicles > 0 then
    raise exception 'Rollback 0020 rifiutato: % assegnazioni registrate e % attrezzature con un mezzo. Il registro non si cancella: correggere in avanti.',
      v_rows, v_vehicles;
  end if;
end $$;

drop function if exists public.register_assignment(jsonb);
drop function if exists public.cancel_assignment(jsonb);
drop function if exists public.my_equipment();
drop function if exists public._ass_write(uuid, uuid, text, public.equipment, uuid, uuid, uuid, uuid, text, text, text);
drop function if exists public._ass_check_role(text, uuid, uuid);
drop function if exists public._ass_lock(uuid);
drop function if exists public._employee_label(uuid);
drop function if exists public._equipment_label(uuid);
drop function if exists public._site_label(uuid);

drop trigger if exists equipment_00_guard_assignment on public.equipment;
drop function if exists public.guard_equipment_assignment();

drop table if exists public.equipment_assignment_log;
drop function if exists public.can_access_assignment_row(uuid, uuid, uuid, uuid, uuid);

alter table public.equipment drop column if exists vehicle_id;
drop function if exists public._is_vehicle_category(text);

-- Storico precedente come prima della 0020
grant select, insert, update, delete on public.equipment_assignments to authenticated;
create policy ea_admin_write on public.equipment_assignments for all to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));

commit;
