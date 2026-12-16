-- =============================================================================
-- Rollback della 0025 (DDT: ricevimento, reso al fornitore, emissione, numerazione annuale)
-- =============================================================================
-- Da eseguire a mano SOLO se serve tornare alla versione precedente. Non è una migrazione.
-- * Si RIFIUTA (nessuna modifica) se esiste anche un solo DDT, riga, nota di credito o serie, un contatore
--   «ddt:%», un logo o dati dell'azienda nelle colonne nuove: i DDT emessi non si cancellano e i dati
--   dell'azienda andrebbero persi. In quel caso non c'è rollback: si corregge in avanti.
-- * Restano, perché immutabili: le righe di registry_operations con kind ddt_* / company_profile (solo se
--   qualcosa era stato registrato, ma allora il rollback si rifiuta prima) e le righe di audit.
-- * I movimenti di magazzino non si toccano mai.
-- =============================================================================
begin;

do $$
declare
  n bigint;
begin
  select (select count(*) from public.ddt_documents) + (select count(*) from public.ddt_lines)
       + (select count(*) from public.ddt_credit_notes) + (select count(*) from public.ddt_series)
       + (select count(*) from public.document_counters where key like 'ddt:%')
       + (select count(*) from public.organizations
           where logo_path is not null or legal_name <> '' or fiscal_code <> '' or legal_address <> '' or operating_address <> '')
    into n;
  if n > 0 then
    raise exception 'Rollback 0025 rifiutato: esistono DDT, note di credito, contatori DDT o dati dell''azienda (% righe). I DDT non si cancellano: correggere in avanti.', n;
  end if;
end $$;

-- Storage: torna la funzione della 0006.
create or replace function public.storage_object_linked(p_bucket text, p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select (p_bucket = 'documents' and exists (select 1 from public.documents d where d.storage_path = p_name))
      or (p_bucket = 'site-photos' and exists (select 1 from public.photos p where p.storage_path = p_name))
$$;

drop function if exists public.update_company_profile(jsonb);
drop function if exists public.receive_purchase_order_ddt(jsonb);
drop function if exists public.register_incoming_ddt(jsonb);
drop function if exists public.set_ddt_attachment(jsonb);
drop function if exists public.save_ddt_draft(jsonb);
drop function if exists public.issue_ddt(jsonb);
drop function if exists public.return_to_supplier(jsonb);
drop function if exists public.cancel_ddt(jsonb);
drop function if exists public.set_ddt_credit_note(jsonb);
drop function if exists public.ddt_party_suggestions(text, text);
drop function if exists public.ddt_field_suggestions(text, text);

drop table if exists public.ddt_credit_notes;
drop table if exists public.ddt_lines;
drop table if exists public.ddt_documents;
drop table if exists public.ddt_series;

drop function if exists public._ddt_derived_key(text, uuid);
drop function if exists public._ddt_result(uuid, boolean);
drop function if exists public._ddt_create_incoming(uuid, uuid, text, date, text);
drop function if exists public._ddt_copy_delivery_lines(uuid, uuid, uuid);
drop function if exists public._ddt_company(uuid);
drop function if exists public._ddt_check_attachment(uuid, text);
drop function if exists public._ddt_require_parties(jsonb);
drop function if exists public._ddt_form_fields(jsonb, uuid);
drop function if exists public._ddt_time(jsonb, text);
drop function if exists public._ddt_date(jsonb, text, text);
drop function if exists public._ddt_text(jsonb, text, text, integer);
drop function if exists public._ddt_tax_id(jsonb, text, text);
drop function if exists public._ddt_tax_id_norm(text);
drop function if exists public._ddt_qty_text(numeric);
drop function if exists public._ddt_next_number(uuid, text, timestamptz);
drop function if exists public._ddt_supplier_number_norm(text);
drop function if exists public._ddt_norm(text);
drop function if exists public._ddt_require_admin();
drop function if exists public._ddt_lock(uuid);
drop function if exists public.guard_ddt_credit_note();
drop function if exists public.guard_ddt_insert_only();
drop function if exists public.guard_ddt_document();

drop trigger if exists organizations_00_guard_company on public.organizations;
drop function if exists public.guard_company_profile();
alter table public.organizations
  drop column if exists logo_path,
  drop column if exists operating_address,
  drop column if exists legal_address,
  drop column if exists fiscal_code,
  drop column if exists legal_name;

commit;
