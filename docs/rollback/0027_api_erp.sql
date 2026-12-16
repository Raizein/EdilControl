-- =============================================================================
-- Rollback della 0027 (API per l'ERP)
-- =============================================================================
-- Da eseguire a mano SOLO se serve tornare alla versione precedente. Non è una migrazione.
-- * Si RIFIUTA (nessuna modifica) se esiste anche un solo scarico ricevuto dall'ERP
--   (api_scarichi è un registro immutabile collegato ai movimenti), una chiave API
--   o un codice ERP su persone o cantieri. In quel caso si corregge in avanti.
-- * Il registro delle chiamate, i contatori e le impostazioni sono dati di servizio: si eliminano.
-- * Restano, perché immutabili: le righe di registry_operations (create_api_key, ecc.) e l'audit.
-- * I movimenti e le operazioni di magazzino non si toccano mai.
-- =============================================================================
begin;

do $$
declare
  n bigint;
begin
  select (select count(*) from public.api_scarichi) + (select count(*) from public.api_keys)
       + (select count(*) from public.employees where erp_code is not null)
       + (select count(*) from public.sites where erp_code is not null)
    into n;
  if n > 0 then
    raise exception 'Rollback 0027 rifiutato: esistono % tra scarichi ERP, chiavi API o codici ERP. Correggere in avanti.', n;
  end if;
end $$;

drop function if exists public.api_v1_articoli(text, uuid, integer);
drop function if exists public.api_v1_magazzini(text);
drop function if exists public.api_v1_cantieri(text, uuid, integer);
drop function if exists public.api_v1_giacenze(text, timestamptz, bigint);
drop function if exists public.api_v1_movimenti(text, bigint, integer);
drop function if exists public.api_v1_scarichi(text, jsonb);
drop function if exists public.create_api_key(jsonb);
drop function if exists public.revoke_api_key(jsonb);
drop function if exists public.set_api_writes(jsonb);
drop function if exists public.api_overview();
drop function if exists public.erp_codes();
drop function if exists public.set_employee_erp_code(jsonb);
drop function if exists public.set_site_erp_code(jsonb);
drop function if exists public._erp_code_arg(jsonb);
drop function if exists public._api_consume(uuid, uuid, jsonb);
drop function if exists public._api_consume_result(public.api_scarichi, boolean);
drop function if exists public._api_fail_stock(text, numeric);
drop function if exists public._api_auth(text, text, text);
drop function if exists public._api_limit_arg(integer, integer);
drop function if exists public._api_response(integer, text, text, jsonb);
drop function if exists public._api_log(uuid, uuid, text, integer, text, text);
drop function if exists public._api_key_hash(text);
drop function if exists public._api_rate_limit(text);
drop function if exists public._api_unknown_limit();
drop function if exists public._api_unknown_log_cap();
drop function if exists public._api_log_retention();

drop table if exists public.api_scarichi;
drop table if exists public.api_call_log;
drop table if exists public.api_auth_failures;
drop table if exists public.api_rate_counters;
drop table if exists public.api_keys;
drop table if exists public.api_settings;

drop index if exists public.employees_org_erp_code_key;
drop index if exists public.sites_org_erp_code_key;
alter table public.employees drop column if exists erp_code;
alter table public.sites drop column if exists erp_code;

commit;
