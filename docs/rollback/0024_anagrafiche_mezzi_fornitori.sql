-- =============================================================================
-- ROLLBACK DI EMERGENZA della migrazione 0024 (Anagrafiche: fornitori, mezzi e attrezzature)
-- =============================================================================
-- NON è una migrazione: si esegue a mano nel SQL Editor.
--
-- Cosa fa:
--   - elimina create_supplier, update_supplier, set_supplier_active, supplier_private,
--     create_equipment, update_equipment, set_equipment_active e le funzioni interne;
--   - elimina le guardie (scrittura diretta, mezzo non attivo, furgone su mezzo non attivo);
--   - rimette l'audit dei fornitori con audit_row (0006);
--   - elimina le colonne suppliers.code, payment_terms, iban ed equipment.active e gli indici unici;
--   - ricrea le policy di scrittura diretta del titolare (suppliers 0006, equipment 0002) e i privilegi
--     di prima: suppliers SELECT (tabella intera), INSERT, UPDATE; equipment INSERT, UPDATE, DELETE
--     (la lettura di equipment resta per colonne, come nella 0009).
--
-- Dati: fornitori e mezzi creati o modificati con le funzioni RESTANO (sono righe valide anche prima).
-- Si RIFIUTA e non cambia nulla se ci sono dati che la versione precedente non sa rappresentare:
-- fornitori con codice, condizioni di pagamento o IBAN; mezzi disattivati.
-- Le righe di registry_operations (0021) restano: il registro è immutabile.
--
-- Per la CLI: npx supabase migration repair --status reverted 20261217000024
-- =============================================================================

begin;

do $$
declare
  v_sup bigint;
  v_eq  bigint;
begin
  select count(*) into v_sup from public.suppliers where code <> '' or payment_terms <> '' or iban <> '';
  select count(*) into v_eq from public.equipment where not active;
  if v_sup > 0 or v_eq > 0 then
    raise exception 'Rollback 0024 rifiutato: % fornitori con codice, condizioni di pagamento o IBAN e % mezzi disattivati. Correggere in avanti.', v_sup, v_eq;
  end if;
end $$;

drop function if exists public.create_supplier(jsonb);
drop function if exists public.update_supplier(jsonb);
drop function if exists public.set_supplier_active(jsonb);
drop function if exists public.supplier_private();
drop function if exists public.create_equipment(jsonb);
drop function if exists public.update_equipment(jsonb);
drop function if exists public.set_equipment_active(jsonb);
drop function if exists public._sup_fields(jsonb, uuid, uuid, text);
drop function if exists public._eq_fields(jsonb, uuid, uuid, uuid);
drop function if exists public._vat_check(text);
drop function if exists public._iban_check(text);
drop function if exists public._fleet_require_admin();

drop trigger if exists suppliers_00_guard_direct on public.suppliers;
drop trigger if exists equipment_00_guard_direct on public.equipment;
drop function if exists public.guard_fleet_direct_write();
drop trigger if exists equipment_01_guard_inactive on public.equipment;
drop function if exists public.guard_equipment_inactive();
drop trigger if exists warehouses_02_guard_inactive_equipment on public.warehouses;
drop function if exists public.guard_warehouse_inactive_equipment();

drop trigger if exists suppliers_audit on public.suppliers;
create trigger suppliers_audit after insert or update or delete on public.suppliers
  for each row execute function public.audit_row();
drop function if exists public.audit_supplier_row();
drop function if exists public._iban_mask(text);

drop index if exists public.suppliers_code_uq;
drop index if exists public.suppliers_vat_uq;
drop function if exists public._vat_key(text);

-- Lettura dei fornitori: di nuovo sulla tabella intera (prima della 0024 non era per colonna).
do $$
declare
  cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'suppliers' and column_name not in ('code', 'payment_terms', 'iban');
  execute format('revoke select (%s) on public.suppliers from authenticated', cols);
end $$;
alter table public.suppliers drop column code, drop column payment_terms, drop column iban;
alter table public.equipment drop column active;
grant select, insert, update on public.suppliers to authenticated;
grant insert, update, delete on public.equipment to authenticated;

create policy suppliers_admin_insert on public.suppliers for insert to authenticated
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy suppliers_admin_update on public.suppliers for update to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy equipment_admin_write on public.equipment for all to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));

commit;
