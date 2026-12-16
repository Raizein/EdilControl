-- =============================================================================
-- Rollback della 0026 (DDT dalle operazioni di magazzino)
-- =============================================================================
-- Da eseguire a mano SOLO se serve tornare alla versione precedente. Non è una migrazione.
-- * Si RIFIUTA (nessuna modifica) se esiste anche un solo DDT da operazione (tipo «operazione») o un DDT del
--   cliente (in entrata senza fornitore): i DDT non si cancellano. In quel caso si corregge in avanti.
-- * ddt_operation_links si elimina: è un dato derivato (ddt_documents.operation_id resta).
-- * Restano, perché immutabili: le righe di registry_operations con kind ddt_op_* e le righe di audit.
-- * I movimenti e le operazioni di magazzino non si toccano mai.
-- =============================================================================
begin;

do $$
declare
  n bigint;
begin
  select count(*) into n from public.ddt_documents
   where kind = 'operazione' or (direction = 'entrata' and supplier_id is null);
  if n > 0 then
    raise exception 'Rollback 0026 rifiutato: esistono % DDT da operazione o del cliente. I DDT non si cancellano: correggere in avanti.', n;
  end if;
end $$;

drop function if exists public.ddt_operation_defaults(uuid);
drop function if exists public.save_operation_ddt(jsonb);
drop function if exists public.issue_operation_ddt(jsonb);
drop function if exists public.register_operation_client_ddt(jsonb);
drop function if exists public.register_stock_operation_with_ddt(jsonb);
drop function if exists public.ddt_site_products(uuid, text);
drop function if exists public._ddt_op_client(uuid, uuid, jsonb);
drop function if exists public._ddt_op_issue(uuid, uuid, boolean);
drop function if exists public._ddt_op_draft(uuid, uuid, uuid, jsonb);
drop function if exists public._ddt_op_lines(jsonb, jsonb);
drop function if exists public._ddt_op_info(uuid, uuid);
drop function if exists public._ddt_is_client_return(public.stock_operations);
drop function if exists public._ddt_site_job_ref(public.sites);
drop function if exists public._ddt_site_address(public.sites);

drop trigger if exists ddt_documents_10_unlink on public.ddt_documents;
drop trigger if exists ddt_documents_10_link on public.ddt_documents;
drop function if exists public.ddt_unlink_cancelled();
drop function if exists public.ddt_link_operation();
drop table if exists public.ddt_operation_links;
drop function if exists public.guard_ddt_operation_link();

drop index if exists public.ddt_documents_client_number_key;
drop index if exists public.ddt_documents_operation_key;
alter table public.ddt_documents drop constraint if exists ddt_documents_operation_kind;
alter table public.ddt_documents drop constraint ddt_documents_in_number;
alter table public.ddt_documents add constraint ddt_documents_in_number check (direction <> 'entrata'
  or (length(trim(supplier_number)) > 0 and doc_date is not null and year is not null and supplier_id is not null));
alter table public.ddt_documents drop constraint ddt_documents_kind_check;
alter table public.ddt_documents add constraint ddt_documents_kind_check check (kind in ('entrata', 'reso_fornitore', 'generico'));

commit;
