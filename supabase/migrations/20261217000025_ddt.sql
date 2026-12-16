-- =============================================================================
-- EDILCONTROL — 0025 · DDT: ricevimento, reso al fornitore, emissione, numerazione annuale
-- =============================================================================
-- Cosa aggiunge (non modifica 0001–0023 né la 0024 del pacchetto mezzi/fornitori; non tocca
-- _post_movement, i lock esistenti, receive_purchase_order, register_stock_operation, suppliers, equipment):
--   1. Dati dell'azienda su organizations (ragione sociale, codice fiscale, sede legale e operativa, logo),
--      scrivibili solo con update_company_profile (titolare).
--   2. ddt_documents, ddt_lines, ddt_credit_notes, ddt_series: nessuna scrittura diretta, solo funzioni
--      SECURITY DEFINER; guardie SECURITY INVOKER con is_privileged_context().
--   3. Numerazione dei DDT in uscita: intero 1, 2, 3… per (organizzazione, serie, anno), da 1 ogni anno
--      (anno della data del documento, Europe/Rome). Contatore in document_counters, chiave «ddt:<serie>»,
--      preso all'emissione nella stessa transazione e sotto il lock consultivo «ddt:<org>»: nessun buco,
--      nessun doppione. Un DDT annullato tiene il suo numero. Serie unica «U».
--   4. DDT in entrata: numero e data del fornitore, collegato al ricevimento (receive_purchase_order_ddt
--      chiama la receive_purchase_order esistente nella stessa transazione) o registrato dopo
--      (register_incoming_ddt, per i ricevimenti «DDT non registrato»). Unico per (fornitore, numero, anno).
--   5. Reso al fornitore (return_to_supplier): scarico con register_stock_operation (kind reso_fornitore,
--      quindi _post_movement) + DDT in uscita numerato collegato a quello di arrivo, tutto o niente.
--      Quantità per riga ≤ ricevuto − già reso (resi emessi, non annullati).
--   6. Annullamento (cancel_ddt): mai cancellazioni. Reso annullato = «merce non partita»: rettifica in
--      aumento registrata nello stesso magazzino (movimento compensativo), nota di credito «non dovuta».
--   7. Storage: allegati in documents/{org}/ddt/{anno}/…, logo in documents/{org}/azienda/…. Il percorso
--      è già riservato al titolare da storage_path_allowed (0002, invariata: il secondo livello non è un
--      cantiere); storage_object_linked (0006) si estende: allegati e logo in uso non si cancellano.
--   8. Suggerimenti (ddt_party_suggestions, ddt_field_suggestions): sola lettura, solo titolare, solo la
--      propria organizzazione, senza tabella-rubrica.
--
-- Ordine dei lock: «mov:<org>» (se la funzione muove la giacenza) PRIMA di «ddt:<org>»; nessuna funzione
-- prende «ddt:» e poi «mov:».
-- Idempotenza: registry_operations della 0021 (_anag_replay/_anag_record), chiave «ddt:<uuid>», hash md5 del
-- contenuto senza la chiave. Stessa chiave e stesso contenuto = stesso risultato; contenuto diverso = EC_CHIAVE.
-- Riferimenti normativi (DPR 472/1996 art. 1, DPR 441/1997): da validare con il commercialista.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Dati dell'azienda
-- -----------------------------------------------------------------------------
alter table public.organizations
  add column legal_name        text not null default '' check (length(legal_name) <= 150),
  add column fiscal_code       text not null default '' check (length(fiscal_code) <= 20),
  add column legal_address     text not null default '' check (length(legal_address) <= 250),
  add column operating_address text not null default '' check (length(operating_address) <= 250),
  add column logo_path         text check (logo_path is null or length(logo_path) <= 300);

-- Le colonne nuove cambiano solo con update_company_profile (le esistenti restano come prima).
create or replace function public.guard_company_profile() returns trigger
language plpgsql set search_path = public as $$
begin
  if not public.is_privileged_context()
     and (new.legal_name, new.fiscal_code, new.legal_address, new.operating_address, new.logo_path)
         is distinct from (old.legal_name, old.fiscal_code, old.legal_address, old.operating_address, old.logo_path) then
    raise exception using errcode = 'P0001',
      message = 'EC_PERMESSO: i dati dell''azienda si modificano da Impostazioni (update_company_profile)';
  end if;
  return new;
end $$;
create trigger organizations_00_guard_company before update on public.organizations
  for each row execute function public.guard_company_profile();

-- -----------------------------------------------------------------------------
-- 2. Tabelle
-- -----------------------------------------------------------------------------
-- Serie di numerazione. «U» (uscita) esiste sempre, anche senza riga: le altre serie, in futuro, si aggiungono
-- con una riga qui; il contatore è già per serie (document_counters, chiave «ddt:<codice>») e la unique
-- del numero include la serie, quindi una serie nuova non tocca numeri e vincoli esistenti.
create table public.ddt_series (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  code            text not null check (code ~ '^[A-Z0-9]{1,8}$'),
  label           text not null default '' check (length(label) <= 60),
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  primary key (organization_id, code)
);

create table public.ddt_documents (
  id                         uuid primary key default gen_random_uuid(),
  organization_id            uuid not null references public.organizations(id) on delete cascade,
  direction                  text not null check (direction in ('entrata', 'uscita')),
  kind                       text not null check (kind in ('entrata', 'reso_fornitore', 'generico')),
  status                     text not null check (status in ('bozza', 'emesso', 'annullato')),
  series                     text not null default 'U' check (series ~ '^[A-Z0-9]{1,8}$'),
  year                       integer check (year between 2000 and 2999),
  number                     integer check (number > 0),
  supplier_number            text not null default '' check (length(supplier_number) <= 40),
  supplier_number_norm       text not null default '',
  doc_date                   date,
  causale                    text not null default '' check (length(causale) <= 100),
  return_reason              text check (return_reason in ('difettoso', 'non_conforme', 'eccedenza', 'altro')),
  return_reason_text         text not null default '' check (length(return_reason_text) <= 300),
  sender_name                text not null default '' check (length(sender_name) <= 150),
  sender_address             text not null default '' check (length(sender_address) <= 250),
  sender_vat                 text not null default '' check (length(sender_vat) <= 20 and sender_vat ~ '^[A-Z0-9]*$'),
  sender_place               text not null default '' check (length(sender_place) <= 250),
  recipient_name             text not null default '' check (length(recipient_name) <= 150),
  recipient_address          text not null default '' check (length(recipient_address) <= 250),
  recipient_vat              text not null default '' check (length(recipient_vat) <= 20 and recipient_vat ~ '^[A-Z0-9]*$'),
  recipient_place            text not null default '' check (length(recipient_place) <= 250),
  transport_by               text not null default '' check (length(transport_by) <= 60),
  carrier                    text not null default '' check (length(carrier) <= 250),
  goods_appearance           text not null default '' check (length(goods_appearance) <= 100),
  packages                   integer check (packages between 0 and 99999),
  weight_kg                  numeric(12,3) check (weight_kg >= 0),
  port                       text not null default '' check (length(port) <= 60),
  transport_start_date       date,
  transport_start_time       time,
  notes                      text not null default '' check (length(notes) <= 1000),
  site_id                    uuid,
  job_ref                    text not null default '' check (length(job_ref) <= 150),
  supplier_id                uuid,
  original_ddt_id            uuid,
  purchase_order_id          uuid,
  purchase_order_delivery_id uuid,
  warehouse_id               uuid,
  operation_id               uuid,
  attachment_path            text check (attachment_path is null or length(attachment_path) <= 300),
  draft_lines                jsonb not null default '[]'::jsonb,
  cancel_reason              text not null default '' check (length(cancel_reason) <= 500),
  cancel_operation_id        uuid,
  issued_at                  timestamptz,
  issued_by                  uuid,
  cancelled_at               timestamptz,
  cancelled_by               uuid,
  created_by                 uuid,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  constraint ddt_documents_org_id_key unique (organization_id, id),
  constraint ddt_documents_direction_kind check ((direction = 'entrata') = (kind = 'entrata')),
  constraint ddt_documents_entrata_status check (direction <> 'entrata' or status <> 'bozza'),
  -- Bozza: niente numero né data. Uscita emessa o annullata dopo l'emissione: numero, anno e data presenti.
  constraint ddt_documents_draft_unnumbered check (status <> 'bozza' or (number is null and doc_date is null and issued_at is null)),
  constraint ddt_documents_out_numbered check (direction <> 'uscita' or issued_at is null
                                               or (number is not null and year is not null and doc_date is not null)),
  constraint ddt_documents_in_number check (direction <> 'entrata'
                                            or (length(trim(supplier_number)) > 0 and doc_date is not null and year is not null
                                                and supplier_id is not null)),
  constraint ddt_documents_year_of_date check (doc_date is null or year = extract(year from doc_date)::integer),
  -- In uscita, all'emissione: ragione sociale e indirizzo di mittente e destinatario (il DDT in entrata copia il fornitore com'è).
  constraint ddt_documents_parties check (direction <> 'uscita' or issued_at is null
    or (length(trim(sender_name)) > 0 and length(trim(sender_address)) > 0
        and length(trim(recipient_name)) > 0 and length(trim(recipient_address)) > 0)),
  constraint ddt_documents_return_original check (kind <> 'reso_fornitore'
    or (original_ddt_id is not null and return_reason is not null and warehouse_id is not null)),
  constraint ddt_documents_cancel_reason check (status <> 'annullato' or length(trim(cancel_reason)) >= 3),
  constraint ddt_documents_site_same_org foreign key (organization_id, site_id) references public.sites (organization_id, id),
  constraint ddt_documents_supplier_same_org foreign key (organization_id, supplier_id) references public.suppliers (organization_id, id),
  constraint ddt_documents_original_same_org foreign key (organization_id, original_ddt_id) references public.ddt_documents (organization_id, id),
  constraint ddt_documents_warehouse_same_org foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id),
  constraint ddt_documents_operation_fk foreign key (operation_id) references public.stock_operations (id),
  constraint ddt_documents_cancel_operation_fk foreign key (cancel_operation_id) references public.stock_operations (id),
  constraint ddt_documents_order_fk foreign key (purchase_order_id) references public.purchase_orders (id),
  constraint ddt_documents_delivery_fk foreign key (purchase_order_delivery_id) references public.purchase_order_deliveries (id),
  constraint ddt_documents_issued_by_same_org foreign key (organization_id, issued_by) references public.profiles (organization_id, id),
  constraint ddt_documents_cancelled_by_same_org foreign key (organization_id, cancelled_by) references public.profiles (organization_id, id),
  constraint ddt_documents_created_by_same_org foreign key (organization_id, created_by) references public.profiles (organization_id, id)
);
-- Numero in uscita: unico per serie e anno, anche se annullato (l'annullato tiene il numero).
create unique index ddt_documents_number_key on public.ddt_documents (organization_id, series, year, number)
  where direction = 'uscita' and number is not null;
-- Numero del fornitore: unico per (fornitore, numero, anno) tra i DDT in entrata validi.
create unique index ddt_documents_supplier_number_key on public.ddt_documents (organization_id, supplier_id, supplier_number_norm, year)
  where direction = 'entrata' and status <> 'annullato';
-- Un solo DDT in entrata valido per ricevimento.
create unique index ddt_documents_delivery_key on public.ddt_documents (purchase_order_delivery_id)
  where direction = 'entrata' and status <> 'annullato';
create index ddt_documents_list_idx on public.ddt_documents (organization_id, created_at desc);
create index ddt_documents_original_idx on public.ddt_documents (organization_id, original_ddt_id) where original_ddt_id is not null;
-- Suggerimenti: DDT emessi o registrati, dal più recente.
create index ddt_documents_suggest_idx on public.ddt_documents (organization_id, issued_at desc) where issued_at is not null;

create table public.ddt_lines (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  ddt_id           uuid not null,
  position         integer not null check (position between 1 and 500),
  product_id       uuid,
  code             text not null default '' check (length(code) <= 60),
  description      text not null check (length(trim(description)) > 0 and length(description) <= 300),
  quantity         numeric(14,3) not null check (quantity > 0),
  unit             text not null default '' check (length(unit) <= 20),
  original_line_id uuid,
  delivery_item_id uuid,
  constraint ddt_lines_org_id_key unique (organization_id, id),
  constraint ddt_lines_position_key unique (ddt_id, position),
  constraint ddt_lines_ddt_same_org foreign key (organization_id, ddt_id) references public.ddt_documents (organization_id, id),
  constraint ddt_lines_product_same_org foreign key (organization_id, product_id) references public.products (organization_id, id),
  constraint ddt_lines_original_same_org foreign key (organization_id, original_line_id) references public.ddt_lines (organization_id, id),
  constraint ddt_lines_item_fk foreign key (delivery_item_id) references public.purchase_order_items (id)
);
create index ddt_lines_ddt_idx on public.ddt_lines (ddt_id, position);
create index ddt_lines_original_idx on public.ddt_lines (original_line_id) where original_line_id is not null;

create table public.ddt_credit_notes (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  ddt_id          uuid not null,
  status          text not null default 'attesa' check (status in ('attesa', 'ricevuta', 'non_dovuta')),
  number          text not null default '' check (length(number) <= 40),
  date            date,
  amount          numeric(14,2) check (amount >= 0),
  note            text not null default '' check (length(note) <= 500),
  attachment_path text check (attachment_path is null or length(attachment_path) <= 300),
  updated_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint ddt_credit_notes_ddt_key unique (ddt_id),
  constraint ddt_credit_notes_ddt_same_org foreign key (organization_id, ddt_id) references public.ddt_documents (organization_id, id),
  constraint ddt_credit_notes_updated_by_same_org foreign key (organization_id, updated_by) references public.profiles (organization_id, id),
  constraint ddt_credit_notes_received check (status <> 'ricevuta' or (length(trim(number)) > 0 and date is not null))
);

-- -----------------------------------------------------------------------------
-- 3. Guardie (SECURITY INVOKER) e privilegi
-- -----------------------------------------------------------------------------
-- Fuori dalle funzioni DDT nessuna scrittura. Dentro: la bozza cambia; l'emesso passa solo ad annullato
-- (con motivo) o riceve l'allegato del fornitore una volta; l'annullato non cambia più. DELETE mai.
create or replace function public.guard_ddt_document() returns trigger
language plpgsql set search_path = public as $$
declare
  v_old jsonb;
  v_new jsonb;
begin
  if tg_op = 'DELETE' then
    -- Unica eccezione, come guard_ledger_immutable (0006): cascata di un'organizzazione già eliminata con consenso esplicito.
    if coalesce(current_setting('edilcontrol.allow_org_delete', true), '') = 'on'
       and not exists (select 1 from public.organizations o where o.id = old.organization_id) then
      return old;
    end if;
    raise exception using errcode = 'P0001', message = 'EC_STATO: un DDT non si cancella: al massimo si annulla con un motivo';
  end if;
  if not public.is_privileged_context() then
    raise exception using errcode = 'P0001', message = 'EC_PERMESSO: i DDT si scrivono solo con le funzioni dedicate';
  end if;
  if tg_op = 'INSERT' then return new; end if;
  if new.id <> old.id or new.organization_id <> old.organization_id or new.direction <> old.direction or new.kind <> old.kind
     or new.created_by is distinct from old.created_by or new.created_at <> old.created_at then
    raise exception using errcode = 'P0001', message = 'EC_STATO: identità del DDT non modificabile';
  end if;
  if old.status = 'annullato' then
    raise exception using errcode = 'P0001', message = 'EC_STATO: DDT annullato: non si modifica più';
  end if;
  if old.status = 'bozza' then
    return new;
  end if;
  -- Emesso: confronto di tutto tranne le colonne ammesse.
  v_old := to_jsonb(old) - array['status', 'cancel_reason', 'cancel_operation_id', 'cancelled_at', 'cancelled_by', 'attachment_path', 'updated_at'];
  v_new := to_jsonb(new) - array['status', 'cancel_reason', 'cancel_operation_id', 'cancelled_at', 'cancelled_by', 'attachment_path', 'updated_at'];
  if v_old <> v_new then
    raise exception using errcode = 'P0001', message = 'EC_STATO: DDT emesso: non si modifica, al massimo si annulla con un motivo';
  end if;
  if new.status = 'emesso' then
    if (new.cancel_reason, new.cancel_operation_id, new.cancelled_at, new.cancelled_by)
       is distinct from (old.cancel_reason, old.cancel_operation_id, old.cancelled_at, old.cancelled_by) then
      raise exception using errcode = 'P0001', message = 'EC_STATO: dati di annullamento senza annullamento';
    end if;
    if new.attachment_path is distinct from old.attachment_path
       and (old.attachment_path is not null or old.direction <> 'entrata') then
      raise exception using errcode = 'P0001', message = 'EC_STATO: l''allegato del DDT del fornitore si aggiunge una volta sola';
    end if;
  elsif new.status = 'annullato' then
    if new.attachment_path is distinct from old.attachment_path then
      raise exception using errcode = 'P0001', message = 'EC_STATO: annullamento: l''allegato non cambia';
    end if;
  else
    raise exception using errcode = 'P0001', message = 'EC_STATO: un DDT emesso non torna in bozza';
  end if;
  return new;
end $$;

create trigger ddt_documents_00_guard before insert or update or delete on public.ddt_documents
  for each row execute function public.guard_ddt_document();
create trigger ddt_documents_00_guard_truncate before truncate on public.ddt_documents
  for each statement execute function public.guard_ledger_immutable();

-- Righe: inserite solo dalle funzioni, poi immutabili.
create or replace function public.guard_ddt_insert_only() returns trigger
language plpgsql set search_path = public as $$
begin
  if not public.is_privileged_context() then
    raise exception using errcode = 'P0001', message = format('EC_PERMESSO: %s si scrive solo con le funzioni DDT', tg_table_name);
  end if;
  return new;
end $$;

create trigger ddt_lines_00_guard_insert before insert on public.ddt_lines
  for each row execute function public.guard_ddt_insert_only();
create trigger ddt_lines_00_immutable before update or delete on public.ddt_lines
  for each row execute function public.guard_ledger_immutable();
create trigger ddt_lines_00_immutable_truncate before truncate on public.ddt_lines
  for each statement execute function public.guard_ledger_immutable();

-- Nota di credito: si aggiorna solo con set_ddt_credit_note / cancel_ddt; ricevuta o non dovuta = definitiva.
create or replace function public.guard_ddt_credit_note() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if coalesce(current_setting('edilcontrol.allow_org_delete', true), '') = 'on'
       and not exists (select 1 from public.organizations o where o.id = old.organization_id) then
      return old;
    end if;
    raise exception using errcode = 'P0001', message = 'EC_STATO: la nota di credito non si cancella';
  end if;
  if not public.is_privileged_context() then
    raise exception using errcode = 'P0001', message = 'EC_PERMESSO: la nota di credito si aggiorna solo con le funzioni DDT';
  end if;
  if tg_op = 'UPDATE' then
    if old.status <> 'attesa' then
      raise exception using errcode = 'P0001', message = 'EC_STATO: nota di credito già chiusa: non si modifica';
    end if;
    if new.id <> old.id or new.ddt_id <> old.ddt_id or new.organization_id <> old.organization_id then
      raise exception using errcode = 'P0001', message = 'EC_STATO: identità della nota di credito non modificabile';
    end if;
  end if;
  return new;
end $$;

create trigger ddt_credit_notes_00_guard before insert or update or delete on public.ddt_credit_notes
  for each row execute function public.guard_ddt_credit_note();
create trigger ddt_credit_notes_00_guard_truncate before truncate on public.ddt_credit_notes
  for each statement execute function public.guard_ledger_immutable();

create trigger ddt_series_00_guard before insert or update on public.ddt_series
  for each row execute function public.guard_ddt_insert_only();
create trigger ddt_series_00_immutable before delete on public.ddt_series
  for each row execute function public.guard_ledger_immutable();

-- Lettura: solo il titolare della propria organizzazione. Nessuna policy di scrittura.
do $$
declare t text;
begin
  foreach t in array array['ddt_series', 'ddt_documents', 'ddt_lines', 'ddt_credit_notes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (organization_id = public.auth_org_id() and public.has_role(''admin''))',
                   t || '_admin_select', t);
  end loop;
end $$;

-- Colonne nuove di organizations leggibili (0009 concede per colonna dove serve).
grant select (legal_name, fiscal_code, legal_address, operating_address, logo_path) on public.organizations to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Funzioni di appoggio (non eseguibili dal client)
-- -----------------------------------------------------------------------------
create or replace function public._ddt_lock(p_org uuid) returns void
language sql set search_path = public as $$
  select pg_advisory_xact_lock(hashtext('ddt:' || coalesce(p_org::text, '')));
$$;

create or replace function public._ddt_require_admin() returns void
language plpgsql set search_path = public as $$
begin
  if public.auth_org_id() is null or public.auth_profile_id() is null or not public.has_role('admin') then
    perform public._fail('EC_PERMESSO', 'i DDT sono riservati al titolare');
  end if;
end $$;

-- Confronto senza maiuscole e con gli spazi ridotti a uno.
create or replace function public._ddt_norm(p text) returns text
language sql immutable set search_path = public as $$
  select lower(regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g'))
$$;

-- Numero del fornitore: maiuscolo, senza spazi (es. «1234 / a» = «1234/A»).
create or replace function public._ddt_supplier_number_norm(p text) returns text
language sql immutable set search_path = public as $$
  select upper(regexp_replace(coalesce(p, ''), '\s+', '', 'g'))
$$;

-- Numero progressivo per (organizzazione, serie, anno di p_at a Roma). Chi chiama tiene «ddt:<org>».
-- Il contatore è una riga di document_counters (chiave «ddt:<serie>»): l'incremento fa parte della transazione,
-- quindi un errore dopo questa chiamata annulla anche il numero (nessun buco).
create or replace function public._ddt_next_number(p_org uuid, p_series text, p_at timestamptz)
returns table (year integer, number integer)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_year  integer := extract(year from (p_at at time zone 'Europe/Rome'))::integer;
  v_value bigint;
begin
  perform public._ddt_lock(p_org);
  insert into public.document_counters as c (organization_id, key, year, value)
  values (p_org, 'ddt:' || p_series, v_year, 1)
  on conflict (organization_id, key, year) do update set value = c.value + 1
  returning c.value into v_value;
  year := v_year;
  number := v_value::integer;
  return next;
end $$;

-- Quantità leggibile: 6.000 → «6», 2.500 → «2,5».
create or replace function public._ddt_qty_text(p numeric) returns text
language sql immutable set search_path = public as $$
  select replace(case when position('.' in p::text) > 0 then rtrim(rtrim(p::text, '0'), '.') else p::text end, '.', ',')
$$;

-- Testo da un campo jsonb (mai null), lunghezza massima con messaggio chiaro.
create or replace function public._ddt_text(p jsonb, p_field text, p_label text, p_max integer) returns text
language plpgsql set search_path = public as $$
declare
  v text := trim(coalesce(p->>p_field, ''));
begin
  if length(v) > p_max then perform public._fail('EC_DATI', format('%s: al massimo %s caratteri', p_label, p_max)); end if;
  return v;
end $$;

-- P.IVA / Codice fiscale nei riquadri: facoltativo, al massimo 20 caratteri, solo lettere maiuscole e cifre
-- (nessun controllo della cifra di controllo: può essere l'uno o l'altro).
create or replace function public._ddt_tax_id(p jsonb, p_field text, p_label text) returns text
language plpgsql set search_path = public as $$
declare
  v text := trim(coalesce(p->>p_field, ''));
begin
  if length(v) > 20 then perform public._fail('EC_DATI', format('%s: al massimo 20 caratteri', p_label)); end if;
  if v !~ '^[A-Z0-9]*$' then perform public._fail('EC_DATI', format('%s: solo lettere maiuscole e cifre, senza spazi', p_label)); end if;
  return v;
end $$;

-- Valori copiati da anagrafiche (azienda, fornitore): maiuscole, senza spazi, punti, trattini e barre, ignorando
-- quanto segue una parentesi; se il risultato non è valido il campo resta vuoto (si compila nel modulo).
create or replace function public._ddt_tax_id_norm(p text) returns text
language sql immutable set search_path = public as $$
  select case when v ~ '^[A-Z0-9]{1,20}$' then v else '' end
  from (select upper(regexp_replace(split_part(coalesce(p, ''), '(', 1), '[\s./-]', '', 'g')) as v) x
$$;

create or replace function public._ddt_date(p jsonb, p_field text, p_label text) returns date
language plpgsql set search_path = public as $$
begin
  if coalesce(p->>p_field, '') = '' then return null; end if;
  if (p->>p_field) !~ '^\d{4}-\d{2}-\d{2}$' then
    perform public._fail('EC_DATI', format('%s: data non valida', p_label));
  end if;
  return (p->>p_field)::date;
exception when datetime_field_overflow or invalid_datetime_format then
  perform public._fail('EC_DATI', format('%s: data non valida', p_label));
end $$;

create or replace function public._ddt_time(p jsonb, p_field text) returns time
language plpgsql set search_path = public as $$
begin
  if coalesce(p->>p_field, '') = '' then return null; end if;
  if (p->>p_field) !~ '^\d{2}:\d{2}(:\d{2})?$' then
    perform public._fail('EC_DATI', 'ora di inizio trasporto non valida');
  end if;
  return (p->>p_field)::time;
exception when datetime_field_overflow or invalid_datetime_format then
  perform public._fail('EC_DATI', 'ora di inizio trasporto non valida');
end $$;

-- Campi comuni del modulo (mittente, destinatario, trasporto, note): oggetto jsonb normalizzato.
create or replace function public._ddt_form_fields(p jsonb, p_org uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_site     uuid := public._as_uuid(p->>'site_id', 'Cantiere');
  v_packages integer;
  v_weight   numeric;
begin
  if v_site is not null and not exists (select 1 from public.sites where id = v_site and organization_id = p_org and deleted_at is null) then
    perform public._fail('EC_DATI', 'cantiere non valido: scegline uno dall''elenco');
  end if;
  if p->'packages' is not null and jsonb_typeof(p->'packages') <> 'null' then
    if jsonb_typeof(p->'packages') <> 'number' or (p->>'packages')::numeric <> round((p->>'packages')::numeric)
       or (p->>'packages')::numeric < 0 or (p->>'packages')::numeric > 99999 then
      perform public._fail('EC_DATI', 'numero totale colli: inserisci un numero intero');
    end if;
    v_packages := (p->>'packages')::integer;
  end if;
  if p->'weight_kg' is not null and jsonb_typeof(p->'weight_kg') <> 'null' then
    if jsonb_typeof(p->'weight_kg') <> 'number' or (p->>'weight_kg')::numeric < 0 or (p->>'weight_kg')::numeric > 999999999 then
      perform public._fail('EC_DATI', 'peso: inserisci un numero');
    end if;
    v_weight := round((p->>'weight_kg')::numeric, 3);
  end if;
  return jsonb_build_object(
    'sender_name', public._ddt_text(p, 'sender_name', 'Mittente: ragione sociale', 150),
    'sender_address', public._ddt_text(p, 'sender_address', 'Mittente: indirizzo', 250),
    'sender_vat', public._ddt_tax_id(p, 'sender_vat', 'Mittente: P.IVA / C.F.'),
    'sender_place', public._ddt_text(p, 'sender_place', 'Luogo di carico', 250),
    'recipient_name', public._ddt_text(p, 'recipient_name', 'Destinatario: ragione sociale', 150),
    'recipient_address', public._ddt_text(p, 'recipient_address', 'Destinatario: indirizzo', 250),
    'recipient_vat', public._ddt_tax_id(p, 'recipient_vat', 'Destinatario: P.IVA / C.F.'),
    'recipient_place', public._ddt_text(p, 'recipient_place', 'Luogo di destinazione', 250),
    'causale', public._ddt_text(p, 'causale', 'Causale del trasporto', 100),
    'transport_by', public._ddt_text(p, 'transport_by', 'Trasporto a cura di', 60),
    'carrier', public._ddt_text(p, 'carrier', 'Dati del vettore', 250),
    'goods_appearance', public._ddt_text(p, 'goods_appearance', 'Aspetto esteriore dei beni', 100),
    'packages', v_packages,
    'weight_kg', v_weight,
    'port', public._ddt_text(p, 'port', 'Porto', 60),
    'transport_start_date', public._ddt_date(p, 'transport_start_date', 'Data di inizio trasporto'),
    'transport_start_time', public._ddt_time(p, 'transport_start_time'),
    'notes', public._ddt_text(p, 'notes', 'Note', 1000),
    'site_id', v_site,
    'job_ref', public._ddt_text(p, 'job_ref', 'Rif. commessa', 150));
end $$;

-- Mittente e destinatario obbligatori all'emissione (ragione sociale e indirizzo).
create or replace function public._ddt_require_parties(f jsonb) returns void
language plpgsql set search_path = public as $$
begin
  if coalesce(f->>'sender_name', '') = '' or coalesce(f->>'sender_address', '') = '' then
    perform public._fail('EC_DATI', 'indica ragione sociale e indirizzo del mittente');
  end if;
  if coalesce(f->>'recipient_name', '') = '' or coalesce(f->>'recipient_address', '') = '' then
    perform public._fail('EC_DATI', 'indica ragione sociale e indirizzo del destinatario');
  end if;
end $$;

-- Allegato: solo un file già caricato in documents/{org}/ddt/{anno}/{uuid}.{pdf|jpg|jpeg|png|webp}.
create or replace function public._ddt_check_attachment(p_org uuid, p_path text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if p_path is null or p_path = '' then return null; end if;
  if p_path !~ ('^' || p_org::text || '/ddt/[0-9]{4}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|jpeg|png|webp)$') then
    perform public._fail('EC_DATI', 'allegato non valido: carica di nuovo il file');
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'documents' and o.name = p_path) then
    perform public._fail('EC_DATI', 'allegato non trovato: caricalo di nuovo');
  end if;
  return p_path;
end $$;

-- Ragione sociale e indirizzo dell'azienda (mittente proposto, destinatario dei DDT in entrata).
create or replace function public._ddt_company(p_org uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', coalesce(nullif(trim(o.legal_name), ''), o.name),
    'address', coalesce(nullif(trim(o.operating_address), ''), nullif(trim(o.legal_address), ''),
                        trim(both ' ,' from concat_ws(', ', nullif(trim(o.address), ''), nullif(trim(o.city), '')))),
    'vat', coalesce(nullif(public._ddt_tax_id_norm(o.vat_number), ''), public._ddt_tax_id_norm(o.fiscal_code)),
    'place', coalesce(nullif(trim(o.operating_address), ''), ''))
  from public.organizations o where o.id = p_org
$$;

-- Righe del DDT in entrata copiate dal ricevimento (codice, descrizione, unità dell'articolo in quel momento).
create or replace function public._ddt_copy_delivery_lines(p_org uuid, p_ddt uuid, p_delivery uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
begin
  insert into public.ddt_lines (organization_id, ddt_id, position, product_id, code, description, quantity, unit, delivery_item_id)
  select p_org, p_ddt, row_number() over (order by i.id), p.id, left(p.sku, 60), left(p.name, 300), dl.quantity, left(p.unit, 20), i.id
    from public.purchase_order_delivery_lines dl
    join public.purchase_order_items i on i.id = dl.item_id
    join public.products p on p.id = i.product_id
   where dl.delivery_id = p_delivery;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Crea il DDT in entrata di un ricevimento (chi chiama ha già controllato permessi e lock).
create or replace function public._ddt_create_incoming(p_org uuid, p_delivery uuid, p_number text, p_date date, p_attachment text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  d      public.purchase_order_deliveries;
  o      public.purchase_orders;
  s      public.suppliers;
  v_co   jsonb := public._ddt_company(p_org);
  v_norm text := public._ddt_supplier_number_norm(p_number);
  v_year integer;
  v_id   uuid;
  v_dup  public.ddt_documents;
begin
  if length(trim(coalesce(p_number, ''))) = 0 then perform public._fail('EC_DATI', 'indica il numero del DDT del fornitore'); end if;
  if length(trim(p_number)) > 40 then perform public._fail('EC_DATI', 'numero del DDT: al massimo 40 caratteri'); end if;
  if p_date is null then perform public._fail('EC_DATI', 'indica la data del DDT del fornitore'); end if;
  if p_date > (now() at time zone 'Europe/Rome')::date then
    perform public._fail('EC_DATI', 'la data del DDT del fornitore non può essere nel futuro');
  end if;
  if p_date < date '2000-01-01' then perform public._fail('EC_DATI', 'data del DDT del fornitore non valida'); end if;
  v_year := extract(year from p_date)::integer;

  select * into d from public.purchase_order_deliveries where id = p_delivery and organization_id = p_org;
  if not found then perform public._fail('EC_DATI', 'ricevimento non trovato'); end if;
  select * into o from public.purchase_orders where id = d.order_id;
  select * into s from public.suppliers where id = o.supplier_id;
  if exists (select 1 from public.ddt_documents where purchase_order_delivery_id = p_delivery and direction = 'entrata' and status <> 'annullato') then
    perform public._fail('EC_STATO', 'questo ricevimento ha già un DDT registrato');
  end if;
  select * into v_dup from public.ddt_documents
   where organization_id = p_org and direction = 'entrata' and status <> 'annullato'
     and supplier_id = s.id and supplier_number_norm = v_norm and year = v_year;
  if found then
    perform public._fail('EC_DATI', format('il DDT n. %s del %s di %s è già registrato', v_dup.supplier_number, to_char(v_dup.doc_date, 'DD/MM/YYYY'), s.name));
  end if;

  insert into public.ddt_documents (
    organization_id, direction, kind, status, series, year, number, supplier_number, supplier_number_norm, doc_date, causale,
    sender_name, sender_address, sender_vat, recipient_name, recipient_address, recipient_vat, recipient_place,
    supplier_id, purchase_order_id, purchase_order_delivery_id, warehouse_id, attachment_path,
    issued_at, issued_by, created_by)
  values (
    p_org, 'entrata', 'entrata', 'emesso', 'U', v_year, null, trim(p_number), v_norm, p_date, '',
    left(s.name, 150), left(trim(both ' ,' from concat_ws(', ', nullif(trim(s.address), ''), nullif(trim(s.city), ''))), 250), public._ddt_tax_id_norm(s.vat_number),
    left(v_co->>'name', 150), left(v_co->>'address', 250), v_co->>'vat', left(v_co->>'place', 250),
    s.id, o.id, d.id, d.warehouse_id, p_attachment,
    clock_timestamp(), public.auth_profile_id(), public.auth_profile_id())
  returning id into v_id;
  if public._ddt_copy_delivery_lines(p_org, v_id, d.id) = 0 then
    perform public._fail('EC_DATI', 'il ricevimento non ha righe');
  end if;
  return v_id;
end $$;

-- Risultato standard di una funzione DDT.
create or replace function public._ddt_result(p_id uuid, p_duplicate boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', d.id, 'number', d.number, 'year', d.year, 'doc_date', d.doc_date, 'status', d.status,
                            'operation_id', d.operation_id, 'delivery_id', d.purchase_order_delivery_id, 'duplicate', p_duplicate)
    from public.ddt_documents d where d.id = p_id
$$;

-- Chiave derivata (UUID) per le operazioni di magazzino generate da un DDT: deterministica, mai scelta dal client.
create or replace function public._ddt_derived_key(p_kind text, p_id uuid) returns text
language sql immutable set search_path = public as $$
  select md5(p_kind || ':' || p_id::text)::uuid::text
$$;

-- -----------------------------------------------------------------------------
-- 5. Dati dell'azienda (Impostazioni, solo titolare)
-- -----------------------------------------------------------------------------
-- p: legal_name, vat_number, fiscal_code, legal_address, operating_address, phone, email, logo_path (null = nessun logo), operation_key
create or replace function public.update_company_profile(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_logo text;
begin
  perform public._ddt_lock(v_org);
  perform public._ddt_require_admin();
  v_key := public._op_key('ddt', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  if public._anag_replay(v_org, v_key, 'company_profile', v_hash) is not null then
    return jsonb_build_object('id', v_org, 'duplicate', true);
  end if;
  if length(public._ddt_text(p, 'legal_name', 'Ragione sociale', 150)) = 0 then
    perform public._fail('EC_DATI', 'Ragione sociale: campo obbligatorio');
  end if;
  v_logo := nullif(trim(coalesce(p->>'logo_path', '')), '');
  if v_logo is not null then
    if v_logo !~ ('^' || v_org::text || '/azienda/logo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|jpeg|webp)$') then
      perform public._fail('EC_DATI', 'logo non valido: caricalo di nuovo');
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'documents' and o.name = v_logo) then
      perform public._fail('EC_DATI', 'logo non trovato: caricalo di nuovo');
    end if;
  end if;
  if public._ddt_text(p, 'email', 'E-mail', 120) <> '' and public._ddt_text(p, 'email', 'E-mail', 120) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    perform public._fail('EC_DATI', 'e-mail non valida');
  end if;
  update public.organizations set
    legal_name = public._ddt_text(p, 'legal_name', 'Ragione sociale', 150),
    vat_number = public._ddt_text(p, 'vat_number', 'P.IVA', 30),
    fiscal_code = upper(public._ddt_text(p, 'fiscal_code', 'Codice fiscale', 20)),
    legal_address = public._ddt_text(p, 'legal_address', 'Sede legale', 250),
    operating_address = public._ddt_text(p, 'operating_address', 'Sede operativa', 250),
    phone = public._ddt_text(p, 'phone', 'Telefono', 40),
    email = public._ddt_text(p, 'email', 'E-mail', 120),
    logo_path = v_logo
  where id = v_org;
  perform public._anag_record(v_org, v_key, 'company_profile', v_hash, v_org);
  perform public.write_audit(v_org, 'azienda.dati', 'organization', v_org, 'Dati dell''azienda aggiornati',
                             jsonb_build_object('logo', v_logo is not null));
  return jsonb_build_object('id', v_org, 'duplicate', false);
end $$;

-- -----------------------------------------------------------------------------
-- 6. DDT in entrata
-- -----------------------------------------------------------------------------
-- Ricevimento + DDT del fornitore in una transazione. Chiama la receive_purchase_order esistente (invariata),
-- poi ritrova il ricevimento in modo deterministico: chiave ESATTA del movimento della prima riga
-- («order:{ordine}:delivery:{chiave}:{riga}», la stessa che scrive receive_purchase_order) → riga del
-- ricevimento → ricevimento. Nessun «ultimo ricevimento dell'ordine», nessun LIKE.
-- p: order_id, warehouse_id, ddt_number, ddt_date (AAAA-MM-GG), attachment_path?, lines [{item_id, quantity}], note, operation_key
create or replace function public.receive_purchase_order_ddt(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org      uuid := public.auth_org_id();
  v_key      text;
  v_hash     text;
  v_id       uuid;
  v_order    uuid;
  v_wh       uuid;
  v_date     date;
  v_number   text;
  v_attach   text;
  v_first    uuid;
  v_mv_key   text;
  v_delivery uuid;
  v_n        integer;
  v_lines    integer;
  v_line     jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('mov:' || coalesce(public.auth_org_id()::text, '')));
  perform public._ddt_require_admin();
  v_key := public._op_key('ddt', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  v_id := public._anag_replay(v_org, v_key, 'ddt_receive', v_hash);
  if v_id is not null then return public._ddt_result(v_id, true); end if;

  v_order := public._as_uuid(p->>'order_id', 'Ordine');
  v_wh := public._as_uuid(p->>'warehouse_id', 'Magazzino');
  v_number := trim(coalesce(p->>'ddt_number', ''));
  v_date := public._ddt_date(p, 'ddt_date', 'Data del DDT del fornitore');
  if v_number = '' then perform public._fail('EC_DATI', 'indica il numero del DDT del fornitore'); end if;
  if v_date is null then perform public._fail('EC_DATI', 'indica la data del DDT del fornitore'); end if;
  v_attach := public._ddt_check_attachment(v_org, p->>'attachment_path');
  if p->'lines' is null or jsonb_typeof(p->'lines') <> 'array' then
    perform public._fail('EC_DATI', 'righe del ricevimento non valide');
  end if;
  -- Prima riga con quantità positiva (stesso filtro di receive_purchase_order).
  v_lines := 0;
  for v_line in select * from jsonb_array_elements(p->'lines') loop
    if nullif(v_line->>'quantity', '') is null or (v_line->>'quantity') ~ '^\s*0*(\.0*)?\s*$' then continue; end if;
    v_lines := v_lines + 1;
    if v_first is null then v_first := public._as_uuid(v_line->>'item_id', 'Riga dell''ordine'); end if;
  end loop;
  if v_first is null then perform public._fail('EC_DATI', 'indica almeno una quantità ricevuta'); end if;

  v_n := public.receive_purchase_order(v_order, v_wh, left(v_number, 100), p->'lines', coalesce(p->>'note', ''), p->>'operation_key');
  if v_n = 0 then
    -- Le righe con questa chiave esistono già ma non dal ricevimento con DDT: meglio fermarsi.
    perform public._fail('EC_CHIAVE', 'ricevimento già registrato senza DDT: registra il DDT dall''elenco «DDT non registrato»');
  end if;
  v_mv_key := format('order:%s:delivery:%s:%s', v_order, lower(p->>'operation_key'), v_first);
  select dl.delivery_id into v_delivery
    from public.stock_movements m
    join public.purchase_order_delivery_lines dl on dl.movement_id = m.id
   where m.organization_id = v_org and m.operation_key = v_mv_key;
  if v_delivery is null
     or (select count(*) from public.purchase_order_delivery_lines where delivery_id = v_delivery) <> v_lines then
    perform public._fail('EC_STATO', 'ricevimento non ritrovato in modo univoco: nulla è stato registrato');
  end if;

  v_id := public._ddt_create_incoming(v_org, v_delivery, v_number, v_date, v_attach);
  perform public._anag_record(v_org, v_key, 'ddt_receive', v_hash, v_id);
  perform public.write_audit(v_org, 'ddt.registrato', 'ddt', v_id,
    format('DDT del fornitore n. %s del %s registrato con il ricevimento', v_number, to_char(v_date, 'DD/MM/YYYY')),
    jsonb_build_object('delivery_id', v_delivery, 'allegato', v_attach is not null));
  return public._ddt_result(v_id, false);
end $$;

-- DDT del fornitore per un ricevimento già registrato senza DDT («DDT non registrato») o dopo un annullamento.
-- p: delivery_id, ddt_number, ddt_date, attachment_path?, operation_key
create or replace function public.register_incoming_ddt(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_id   uuid;
  v_del  uuid;
begin
  perform public._ddt_lock(v_org);
  perform public._ddt_require_admin();
  v_key := public._op_key('ddt', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  v_id := public._anag_replay(v_org, v_key, 'ddt_incoming', v_hash);
  if v_id is not null then return public._ddt_result(v_id, true); end if;
  v_del := public._as_uuid(p->>'delivery_id', 'Ricevimento');
  if v_del is null then perform public._fail('EC_DATI', 'indica il ricevimento'); end if;
  v_id := public._ddt_create_incoming(v_org, v_del, p->>'ddt_number', public._ddt_date(p, 'ddt_date', 'Data del DDT del fornitore'),
                                      public._ddt_check_attachment(v_org, p->>'attachment_path'));
  perform public._anag_record(v_org, v_key, 'ddt_incoming', v_hash, v_id);
  perform public.write_audit(v_org, 'ddt.registrato', 'ddt', v_id,
    format('DDT del fornitore n. %s registrato per un ricevimento esistente', trim(p->>'ddt_number')), jsonb_build_object('delivery_id', v_del));
  return public._ddt_result(v_id, false);
end $$;

-- Allegato del DDT del fornitore aggiunto dopo (una volta sola). p: id, attachment_path, operation_key
create or replace function public.set_ddt_attachment(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_id   uuid;
  v_path text;
  d      public.ddt_documents;
begin
  perform public._ddt_lock(v_org);
  perform public._ddt_require_admin();
  v_key := public._op_key('ddt', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  v_id := public._anag_replay(v_org, v_key, 'ddt_attachment', v_hash);
  if v_id is not null then return public._ddt_result(v_id, true); end if;
  v_id := public._as_uuid(p->>'id', 'DDT');
  select * into d from public.ddt_documents where id = v_id and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'DDT non trovato'); end if;
  if d.direction <> 'entrata' or d.status <> 'emesso' then
    perform public._fail('EC_STATO', 'l''allegato si aggiunge solo al DDT del fornitore registrato');
  end if;
  if d.attachment_path is not null then perform public._fail('EC_STATO', 'il DDT ha già un allegato'); end if;
  v_path := public._ddt_check_attachment(v_org, p->>'attachment_path');
  if v_path is null then perform public._fail('EC_DATI', 'scegli il file da allegare'); end if;
  update public.ddt_documents set attachment_path = v_path, updated_at = now() where id = v_id;
  perform public._anag_record(v_org, v_key, 'ddt_attachment', v_hash, v_id);
  perform public.write_audit(v_org, 'ddt.allegato', 'ddt', v_id, format('Allegato aggiunto al DDT del fornitore n. %s', d.supplier_number));
  return public._ddt_result(v_id, false);
end $$;

-- -----------------------------------------------------------------------------
-- 7. DDT in uscita generico (bozza → emissione). Non modifica il magazzino.
-- -----------------------------------------------------------------------------
-- p: id (UUID nuovo o di una bozza esistente), operation_key, campi del modulo, lines [{product_id?, code, description, quantity, unit}]
create or replace function public.save_ddt_draft(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org   uuid := public.auth_org_id();
  v_key   text;
  v_hash  text;
  v_id    uuid;
  v_f     jsonb;
  v_lines jsonb := '[]'::jsonb;
  v_line  jsonb;
  v_pid   uuid;
  v_i     integer := 0;
  d       public.ddt_documents;
begin
  perform public._ddt_lock(v_org);
  perform public._ddt_require_admin();
  v_key := public._op_key('ddt', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  v_id := public._anag_replay(v_org, v_key, 'ddt_draft', v_hash);
  if v_id is not null then return public._ddt_result(v_id, true); end if;

  v_id := public._as_uuid(p->>'id', 'DDT');
  if v_id is null then perform public._fail('EC_DATI', 'identificativo del DDT mancante'); end if;
  v_f := public._ddt_form_fields(p, v_org);
  if p->'lines' is null or jsonb_typeof(p->'lines') <> 'array' then perform public._fail('EC_DATI', 'righe non valide'); end if;
  if jsonb_array_length(p->'lines') > 200 then perform public._fail('EC_DATI', 'al massimo 200 righe per DDT'); end if;
  for v_line in select * from jsonb_array_elements(p->'lines') loop
    v_i := v_i + 1;
    v_pid := public._as_uuid(v_line->>'product_id', 'Articolo');
    if v_pid is not null and not exists (select 1 from public.products where id = v_pid and organization_id = v_org) then
      perform public._fail('EC_DATI', format('riga %s: articolo non trovato', v_i));
    end if;
    if length(trim(coalesce(v_line->>'description', ''))) = 0 then
      perform public._fail('EC_DATI', format('riga %s: scrivi la descrizione dei beni', v_i));
    end if;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'product_id', v_pid,
      'code', public._ddt_text(v_line, 'code', format('Riga %s: codice', v_i), 60),
      'description', public._ddt_text(v_line, 'description', format('Riga %s: descrizione', v_i), 300),
      'quantity', public._as_qty(v_line->>'quantity'),
      'unit', public._ddt_text(v_line, 'unit', format('Riga %s: unità di misura', v_i), 20)));
  end loop;

  select * into d from public.ddt_documents where id = v_id for update;
  if found then
    if d.organization_id <> v_org then perform public._fail('EC_DATI', 'DDT non trovato'); end if;
    if d.status <> 'bozza' or d.kind <> 'generico' then
      perform public._fail('EC_STATO', 'il DDT è già emesso o annullato: non si modifica');
    end if;
    update public.ddt_documents set
      sender_name = v_f->>'sender_name', sender_address = v_f->>'sender_address', sender_vat = v_f->>'sender_vat', sender_place = v_f->>'sender_place',
      recipient_name = v_f->>'recipient_name', recipient_address = v_f->>'recipient_address', recipient_vat = v_f->>'recipient_vat',
      recipient_place = v_f->>'recipient_place', causale = v_f->>'causale', transport_by = v_f->>'transport_by', carrier = v_f->>'carrier',
      goods_appearance = v_f->>'goods_appearance', packages = (v_f->>'packages')::integer, weight_kg = (v_f->>'weight_kg')::numeric,
      port = v_f->>'port', transport_start_date = (v_f->>'transport_start_date')::date, transport_start_time = (v_f->>'transport_start_time')::time,
      notes = v_f->>'notes', site_id = (v_f->>'site_id')::uuid, job_ref = v_f->>'job_ref', draft_lines = v_lines, updated_at = now()
    where id = v_id;
  else
    insert into public.ddt_documents (
      id, organization_id, direction, kind, status, series,
      sender_name, sender_address, sender_vat, sender_place, recipient_name, recipient_address, recipient_vat, recipient_place,
      causale, transport_by, carrier, goods_appearance, packages, weight_kg, port, transport_start_date, transport_start_time,
      notes, site_id, job_ref, draft_lines, created_by)
    values (
      v_id, v_org, 'uscita', 'generico', 'bozza', 'U',
      v_f->>'sender_name', v_f->>'sender_address', v_f->>'sender_vat', v_f->>'sender_place',
      v_f->>'recipient_name', v_f->>'recipient_address', v_f->>'recipient_vat', v_f->>'recipient_place',
      v_f->>'causale', v_f->>'transport_by', v_f->>'carrier', v_f->>'goods_appearance', (v_f->>'packages')::integer,
      (v_f->>'weight_kg')::numeric, v_f->>'port', (v_f->>'transport_start_date')::date, (v_f->>'transport_start_time')::time,
      v_f->>'notes', (v_f->>'site_id')::uuid, v_f->>'job_ref', v_lines, public.auth_profile_id());
  end if;
  perform public._anag_record(v_org, v_key, 'ddt_draft', v_hash, v_id);
  perform public.write_audit(v_org, 'ddt.bozza', 'ddt', v_id, 'Bozza di DDT salvata', jsonb_build_object('righe', jsonb_array_length(v_lines)));
  return public._ddt_result(v_id, false);
end $$;

-- Emissione di una bozza generica: numero, data, testi definitivi. Il DDT generico NON modifica il magazzino:
-- serve la conferma esplicita (confirm_no_stock = true), registrata nell'audit.
-- p: id, operation_key, confirm_no_stock
create or replace function public.issue_ddt(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_id   uuid;
  v_at   timestamptz;
  v_num  record;
  v_n    integer;
  d      public.ddt_documents;
begin
  perform public._ddt_lock(v_org);
  perform public._ddt_require_admin();
  v_key := public._op_key('ddt', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  v_id := public._anag_replay(v_org, v_key, 'ddt_issue', v_hash);
  if v_id is not null then return public._ddt_result(v_id, true); end if;

  v_id := public._as_uuid(p->>'id', 'DDT');
  select * into d from public.ddt_documents where id = v_id and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'DDT non trovato'); end if;
  if d.status <> 'bozza' then perform public._fail('EC_STATO', 'il DDT è già emesso o annullato'); end if;
  if d.kind <> 'generico' then perform public._fail('EC_STATO', 'questo DDT si emette dal suo percorso (reso al fornitore)'); end if;
  if jsonb_typeof(p->'confirm_no_stock') is distinct from 'boolean' or not (p->>'confirm_no_stock')::boolean then
    perform public._fail('EC_DATI', 'conferma che questo DDT non modifica il magazzino');
  end if;
  perform public._ddt_require_parties(to_jsonb(d));
  if length(trim(d.causale)) = 0 then perform public._fail('EC_DATI', 'indica la causale del trasporto'); end if;
  if jsonb_array_length(d.draft_lines) = 0 then perform public._fail('EC_DATI', 'aggiungi almeno una riga'); end if;

  -- Ora presa DOPO il lock: numeri e date crescono insieme.
  v_at := clock_timestamp();
  select * into v_num from public._ddt_next_number(v_org, d.series, v_at);
  update public.ddt_documents set
    status = 'emesso', year = v_num.year, number = v_num.number, doc_date = (v_at at time zone 'Europe/Rome')::date,
    issued_at = v_at, issued_by = public.auth_profile_id(), draft_lines = '[]'::jsonb, updated_at = now()
  where id = v_id;
  insert into public.ddt_lines (organization_id, ddt_id, position, product_id, code, description, quantity, unit)
  select v_org, v_id, x.ord::integer, nullif(x.l->>'product_id', '')::uuid, x.l->>'code', x.l->>'description',
         (x.l->>'quantity')::numeric, x.l->>'unit'
    from jsonb_array_elements(d.draft_lines) with ordinality as x(l, ord);
  get diagnostics v_n = row_count;
  perform public._anag_record(v_org, v_key, 'ddt_issue', v_hash, v_id);
  perform public.write_audit(v_org, 'ddt.emesso', 'ddt', v_id,
    format('DDT %s del %s emesso (non modifica il magazzino)', v_num.number, to_char((v_at at time zone 'Europe/Rome')::date, 'DD/MM/YYYY')),
    jsonb_build_object('serie', d.series, 'anno', v_num.year, 'numero', v_num.number, 'righe', v_n, 'magazzino', 'invariato', 'conferma', true));
  return public._ddt_result(v_id, false);
end $$;

-- -----------------------------------------------------------------------------
-- 8. Reso al fornitore: scarico + DDT in uscita numerato, tutto o niente
-- -----------------------------------------------------------------------------
-- p: operation_key, original_ddt_id, lines [{original_line_id, quantity}], return_reason, return_reason_text,
--    campi del modulo (mittente, destinatario, trasporto, note, rif. commessa). La causale è «Reso a fornitore».
-- Ordine dei lock: «mov:» come prima istruzione, poi «ddt:».
create or replace function public.return_to_supplier(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org      uuid := public.auth_org_id();
  v_key      text;
  v_hash     text;
  v_id       uuid;
  v_f        jsonb;
  v_reason   text;
  v_rtext    text;
  v_line     jsonb;
  v_lid      uuid;
  v_qty      numeric;
  v_returned numeric;
  v_ids      uuid[] := '{}';
  v_qtys     numeric[] := '{}';
  v_at       timestamptz;
  v_num      record;
  v_op       jsonb;
  v_ref      text;
  v_label    text;
  o          public.ddt_documents;
  ol         public.ddt_lines;
  i          integer;
begin
  perform pg_advisory_xact_lock(hashtext('mov:' || coalesce(public.auth_org_id()::text, '')));
  perform public._ddt_lock(v_org);
  perform public._ddt_require_admin();
  v_key := public._op_key('ddt', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  v_id := public._anag_replay(v_org, v_key, 'ddt_return', v_hash);
  if v_id is not null then return public._ddt_result(v_id, true); end if;

  select * into o from public.ddt_documents
   where id = public._as_uuid(p->>'original_ddt_id', 'DDT di arrivo') and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'DDT di arrivo non trovato'); end if;
  if o.direction <> 'entrata' or o.status <> 'emesso' then
    perform public._fail('EC_STATO', 'il reso parte da un DDT del fornitore registrato e non annullato');
  end if;
  if o.warehouse_id is null or o.supplier_id is null then
    perform public._fail('EC_STATO', 'DDT di arrivo senza magazzino o fornitore');
  end if;

  v_reason := p->>'return_reason';
  if v_reason is null or v_reason not in ('difettoso', 'non_conforme', 'eccedenza', 'altro') then
    perform public._fail('EC_DATI', 'indica il motivo del reso (difettoso, non conforme, eccedenza, altro)');
  end if;
  v_rtext := public._ddt_text(p, 'return_reason_text', 'Motivo del reso', 300);
  if v_reason = 'altro' and length(v_rtext) < 3 then perform public._fail('EC_DATI', 'motivo «altro»: descrivi il motivo del reso'); end if;
  v_f := public._ddt_form_fields(p || jsonb_build_object('causale', 'Reso a fornitore'), v_org);
  perform public._ddt_require_parties(v_f);

  if p->'lines' is null or jsonb_typeof(p->'lines') <> 'array' then perform public._fail('EC_DATI', 'righe del reso non valide'); end if;
  for v_line in select * from jsonb_array_elements(p->'lines') loop
    if nullif(v_line->>'quantity', '') is null or (v_line->>'quantity') ~ '^\s*0*(\.0*)?\s*$' then continue; end if;
    v_lid := public._as_uuid(v_line->>'original_line_id', 'Riga del DDT di arrivo');
    if v_lid = any(v_ids) then perform public._fail('EC_DATI', 'una riga compare due volte'); end if;
    v_qty := public._as_qty(v_line->>'quantity');
    select * into ol from public.ddt_lines where id = v_lid and ddt_id = o.id;
    if not found then perform public._fail('EC_DATI', 'riga non appartenente al DDT di arrivo'); end if;
    if ol.product_id is null then perform public._fail('EC_DATI', format('%s: riga senza articolo, non restituibile', ol.description)); end if;
    select coalesce(sum(l.quantity), 0) into v_returned
      from public.ddt_lines l join public.ddt_documents r on r.id = l.ddt_id
     where l.original_line_id = ol.id and r.kind = 'reso_fornitore' and r.status = 'emesso';
    if v_returned + v_qty > ol.quantity then
      perform public._fail('EC_DATI', format('%s: puoi restituire al massimo %s %s (ricevuto %s, già reso %s)',
        ol.description, public._ddt_qty_text(ol.quantity - v_returned), ol.unit,
        public._ddt_qty_text(ol.quantity), public._ddt_qty_text(v_returned)));
    end if;
    v_ids := v_ids || ol.id;
    v_qtys := v_qtys || v_qty;
  end loop;
  if cardinality(v_ids) = 0 then perform public._fail('EC_DATI', 'indica almeno una quantità da restituire'); end if;

  v_id := gen_random_uuid();
  v_at := clock_timestamp();
  select * into v_num from public._ddt_next_number(v_org, 'U', v_at);
  v_ref := format('DDT %s/%s', v_num.number, v_num.year);
  v_label := case v_reason when 'difettoso' then 'difettoso' when 'non_conforme' then 'non conforme'
                           when 'eccedenza' then 'eccedenza' else v_rtext end;

  -- Scarico con la funzione di magazzino esistente (stesse regole, giacenza mai negativa, _post_movement).
  v_op := public.register_stock_operation(jsonb_build_object(
    'kind', 'reso_fornitore',
    'operation_key', public._ddt_derived_key('ddt-reso', v_id),
    'from_warehouse_id', o.warehouse_id,
    'supplier_id', o.supplier_id,
    'reason', left(format('Reso a fornitore (%s) – %s', v_label, v_ref), 500),
    'document_ref', v_ref,
    'lines', (select jsonb_agg(jsonb_build_object('product_id', x.pid, 'quantity', x.q) order by x.pid)
                from (select l.product_id as pid, sum(u.q) as q
                        from unnest(v_ids, v_qtys) as u(lid, q) join public.ddt_lines l on l.id = u.lid
                       group by l.product_id) x)));

  insert into public.ddt_documents (
    id, organization_id, direction, kind, status, series, year, number, doc_date, causale, return_reason, return_reason_text,
    sender_name, sender_address, sender_vat, sender_place, recipient_name, recipient_address, recipient_vat, recipient_place,
    transport_by, carrier, goods_appearance, packages, weight_kg, port, transport_start_date, transport_start_time,
    notes, site_id, job_ref, supplier_id, original_ddt_id, purchase_order_id, purchase_order_delivery_id, warehouse_id, operation_id,
    issued_at, issued_by, created_by)
  values (
    v_id, v_org, 'uscita', 'reso_fornitore', 'emesso', 'U', v_num.year, v_num.number, (v_at at time zone 'Europe/Rome')::date,
    'Reso a fornitore', v_reason, v_rtext,
    v_f->>'sender_name', v_f->>'sender_address', v_f->>'sender_vat', v_f->>'sender_place',
    v_f->>'recipient_name', v_f->>'recipient_address', v_f->>'recipient_vat', v_f->>'recipient_place',
    v_f->>'transport_by', v_f->>'carrier', v_f->>'goods_appearance', (v_f->>'packages')::integer, (v_f->>'weight_kg')::numeric,
    v_f->>'port', (v_f->>'transport_start_date')::date, (v_f->>'transport_start_time')::time,
    v_f->>'notes', (v_f->>'site_id')::uuid, v_f->>'job_ref', o.supplier_id, o.id, o.purchase_order_id, o.purchase_order_delivery_id,
    o.warehouse_id, (v_op->>'id')::uuid, v_at, public.auth_profile_id(), public.auth_profile_id());
  for i in 1 .. cardinality(v_ids) loop
    insert into public.ddt_lines (organization_id, ddt_id, position, product_id, code, description, quantity, unit, original_line_id, delivery_item_id)
    select v_org, v_id, i, l.product_id, l.code, l.description, v_qtys[i], l.unit, l.id, l.delivery_item_id
      from public.ddt_lines l where l.id = v_ids[i];
  end loop;
  insert into public.ddt_credit_notes (organization_id, ddt_id, status, updated_by) values (v_org, v_id, 'attesa', public.auth_profile_id());

  perform public._anag_record(v_org, v_key, 'ddt_return', v_hash, v_id);
  perform public.write_audit(v_org, 'ddt.reso', 'ddt', v_id,
    format('Reso a fornitore: DDT %s del %s, riferito al DDT n. %s del %s', v_num.number,
           to_char((v_at at time zone 'Europe/Rome')::date, 'DD/MM/YYYY'), o.supplier_number, to_char(o.doc_date, 'DD/MM/YYYY')),
    jsonb_build_object('operazione', v_op->>'number', 'righe', cardinality(v_ids), 'motivo', v_reason));
  return public._ddt_result(v_id, false);
end $$;

-- -----------------------------------------------------------------------------
-- 9. Annullamento (mai cancellazione)
-- -----------------------------------------------------------------------------
-- Bozza: annullata senza numero. Generico emesso: annullato, il numero resta. DDT in entrata: annullato
-- (il carico resta registrato; si può registrare di nuovo il DDT corretto) solo se non ha resi attivi.
-- Reso emesso = «merce non partita»: rettifica in aumento nello stesso magazzino (movimento compensativo
-- registrato), nota di credito «non dovuta». Con nota di credito già ricevuta l'annullamento si rifiuta.
-- p: id, reason, operation_key
create or replace function public.cancel_ddt(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org    uuid := public.auth_org_id();
  v_key    text;
  v_hash   text;
  v_id     uuid;
  v_reason text;
  v_op     jsonb;
  v_ref    text;
  d        public.ddt_documents;
  cn       public.ddt_credit_notes;
begin
  perform pg_advisory_xact_lock(hashtext('mov:' || coalesce(public.auth_org_id()::text, '')));
  perform public._ddt_lock(v_org);
  perform public._ddt_require_admin();
  v_key := public._op_key('ddt', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  v_id := public._anag_replay(v_org, v_key, 'ddt_cancel', v_hash);
  if v_id is not null then return public._ddt_result(v_id, true); end if;

  v_id := public._as_uuid(p->>'id', 'DDT');
  v_reason := public._ddt_text(p, 'reason', 'Motivo dell''annullamento', 500);
  if length(v_reason) < 3 then perform public._fail('EC_DATI', 'scrivi il motivo dell''annullamento'); end if;
  select * into d from public.ddt_documents where id = v_id and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'DDT non trovato'); end if;
  if d.status = 'annullato' then perform public._fail('EC_STATO', 'il DDT è già annullato'); end if;
  v_ref := case when d.direction = 'uscita' and d.number is not null then format('DDT %s/%s', d.number, d.year)
                else format('DDT n. %s del fornitore', d.supplier_number) end;

  if d.direction = 'entrata' and exists (select 1 from public.ddt_documents r
                                          where r.original_ddt_id = d.id and r.kind = 'reso_fornitore' and r.status = 'emesso') then
    perform public._fail('EC_STATO', 'questo DDT ha resi al fornitore emessi: annulla prima i resi');
  end if;

  if d.kind = 'reso_fornitore' and d.status = 'emesso' then
    select * into cn from public.ddt_credit_notes where ddt_id = d.id for update;
    if found and cn.status = 'ricevuta' then
      perform public._fail('EC_STATO', 'nota di credito già ricevuta: la merce è partita, il reso non si annulla');
    end if;
    -- Movimento compensativo: la merce non è partita, torna disponibile nello stesso magazzino.
    v_op := public.register_stock_operation(jsonb_build_object(
      'kind', 'rettifica', 'adjustment', 'aumento',
      'operation_key', public._ddt_derived_key('ddt-annullo', d.id),
      'from_warehouse_id', d.warehouse_id,
      'reason', left(format('Annullamento %s (reso non partito): %s', v_ref, v_reason), 500),
      'document_ref', v_ref,
      'lines', (select jsonb_agg(jsonb_build_object('product_id', x.pid, 'quantity', x.q) order by x.pid)
                  from (select product_id as pid, sum(quantity) as q from public.ddt_lines where ddt_id = d.id group by product_id) x)));
    if cn.id is not null and cn.status = 'attesa' then
      update public.ddt_credit_notes set status = 'non_dovuta',
        note = left(trim(both ' ' from note || ' Reso annullato: ' || v_reason), 500), updated_by = public.auth_profile_id(), updated_at = now()
      where id = cn.id;
    end if;
  end if;

  update public.ddt_documents set status = 'annullato', cancel_reason = v_reason, cancel_operation_id = (v_op->>'id')::uuid,
    cancelled_at = now(), cancelled_by = public.auth_profile_id(), updated_at = now()
  where id = d.id;
  perform public._anag_record(v_org, v_key, 'ddt_cancel', v_hash, d.id);
  perform public.write_audit(v_org, 'ddt.annullato', 'ddt', d.id,
    format('%s annullato: %s', case when d.status = 'bozza' then 'Bozza di DDT' else v_ref end, v_reason),
    jsonb_build_object('movimento_compensativo', v_op->>'number'));
  return public._ddt_result(d.id, false);
end $$;

-- -----------------------------------------------------------------------------
-- 10. Nota di credito del reso
-- -----------------------------------------------------------------------------
-- p: ddt_id, status ('ricevuta' | 'non_dovuta'), number, date, amount, note, operation_key
create or replace function public.set_ddt_credit_note(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org    uuid := public.auth_org_id();
  v_key    text;
  v_hash   text;
  v_id     uuid;
  v_status text;
  v_amount numeric;
  cn       public.ddt_credit_notes;
begin
  perform public._ddt_lock(v_org);
  perform public._ddt_require_admin();
  v_key := public._op_key('ddt', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  v_id := public._anag_replay(v_org, v_key, 'ddt_credit', v_hash);
  if v_id is not null then return public._ddt_result(v_id, true); end if;
  v_id := public._as_uuid(p->>'ddt_id', 'DDT');
  select * into cn from public.ddt_credit_notes where ddt_id = v_id and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'nota di credito non trovata'); end if;
  if cn.status <> 'attesa' then perform public._fail('EC_STATO', 'nota di credito già chiusa'); end if;
  v_status := p->>'status';
  if v_status is null or v_status not in ('ricevuta', 'non_dovuta') then
    perform public._fail('EC_DATI', 'stato della nota di credito non valido');
  end if;
  if p->'amount' is not null and jsonb_typeof(p->'amount') <> 'null' then
    if jsonb_typeof(p->'amount') <> 'number' or (p->>'amount')::numeric < 0 then perform public._fail('EC_DATI', 'importo non valido'); end if;
    v_amount := round((p->>'amount')::numeric, 2);
  end if;
  if v_status = 'ricevuta' and (public._ddt_text(p, 'number', 'Numero della nota di credito', 40) = ''
                                or public._ddt_date(p, 'date', 'Data della nota di credito') is null) then
    perform public._fail('EC_DATI', 'nota di credito ricevuta: indica numero e data');
  end if;
  update public.ddt_credit_notes set status = v_status,
    number = public._ddt_text(p, 'number', 'Numero della nota di credito', 40),
    date = public._ddt_date(p, 'date', 'Data della nota di credito'),
    amount = v_amount, note = public._ddt_text(p, 'note', 'Nota', 500),
    updated_by = public.auth_profile_id(), updated_at = now()
  where id = cn.id;
  perform public._anag_record(v_org, v_key, 'ddt_credit', v_hash, v_id);
  perform public.write_audit(v_org, 'ddt.nota_credito', 'ddt', v_id, format('Nota di credito: %s', replace(v_status, '_', ' ')));
  return public._ddt_result(v_id, false);
end $$;

-- -----------------------------------------------------------------------------
-- 11. Suggerimenti (sola lettura, solo titolare, solo la propria organizzazione)
-- -----------------------------------------------------------------------------
-- Valori già usati nei DDT emessi o registrati, dal più recente, senza doppioni (ragione sociale + indirizzo
-- confrontati senza maiuscole e con gli spazi ridotti), al massimo 10. Mittente: prima l'azienda.
create or replace function public.ddt_party_suggestions(p_role text, p_query text default '')
returns table (name text, address text, vat text, place text, source text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_org uuid := public.auth_org_id();
  v_q   text := public._ddt_norm(left(coalesce(p_query, ''), 100));
  v_co  jsonb;
begin
  perform public._ddt_require_admin();
  if p_role is null or p_role not in ('mittente', 'destinatario') then
    perform public._fail('EC_DATI', 'tipo di suggerimento non valido');
  end if;
  v_co := public._ddt_company(v_org);
  return query
  with company as (
    select v_co->>'name' as n, v_co->>'address' as a, v_co->>'vat' as v, v_co->>'place' as pl, 'azienda'::text as src,
           0 as grp, null::timestamptz as at
     where p_role = 'mittente' and length(trim(coalesce(v_co->>'name', ''))) > 0
  ),
  used as (
    select case when p_role = 'mittente' then d.sender_name else d.recipient_name end as n,
           case when p_role = 'mittente' then d.sender_address else d.recipient_address end as a,
           case when p_role = 'mittente' then d.sender_vat else d.recipient_vat end as v,
           case when p_role = 'mittente' then d.sender_place else d.recipient_place end as pl,
           d.issued_at as at
      from public.ddt_documents d
     where d.organization_id = v_org and d.issued_at is not null
     order by d.issued_at desc
     limit 500
  ),
  dedup as (
    select distinct on (public._ddt_norm(u.n), public._ddt_norm(u.a)) u.n, u.a, u.v, u.pl, 'ddt'::text as src, 1 as grp, u.at
      from used u
     where length(trim(u.n)) > 0
     order by public._ddt_norm(u.n), public._ddt_norm(u.a), u.at desc
  ),
  merged as (
    select * from company
    union all
    select x.* from dedup x
     where not exists (select 1 from company c where public._ddt_norm(c.n) = public._ddt_norm(x.n) and public._ddt_norm(c.a) = public._ddt_norm(x.a))
  )
  select m.n, m.a, m.v, m.pl, m.src
    from merged m
   where v_q = '' or position(v_q in public._ddt_norm(m.n)) > 0 or position(v_q in public._ddt_norm(m.a)) > 0
   order by m.grp, m.at desc nulls last
   limit 10;
end $$;

-- Valori liberi già usati per porto, trasporto a cura di, aspetto dei beni, vettore e causale, con proposte di base.
create or replace function public.ddt_field_suggestions(p_field text, p_query text default '')
returns table (value text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_q    text := public._ddt_norm(left(coalesce(p_query, ''), 100));
  v_base text[];
begin
  perform public._ddt_require_admin();
  if p_field is null or p_field not in ('port', 'transport_by', 'goods_appearance', 'carrier', 'causale') then
    perform public._fail('EC_DATI', 'campo non valido');
  end if;
  v_base := case p_field
    when 'port' then array['Franco', 'Assegnato']
    when 'transport_by' then array['Mittente', 'Destinatario', 'Vettore']
    when 'goods_appearance' then array['Pallet', 'Scatole', 'Sfuso', 'Fasci', 'Sacchi']
    when 'causale' then array['Reso a fornitore', 'Conto lavorazione', 'Conto visione', 'Trasferimento a cantiere', 'Vendita']
    else array[]::text[] end;
  return query
  with used as (
    select case p_field when 'port' then d.port when 'transport_by' then d.transport_by when 'goods_appearance' then d.goods_appearance
                        when 'carrier' then d.carrier else d.causale end as v, d.issued_at as at
      from public.ddt_documents d
     where d.organization_id = v_org and d.issued_at is not null and d.direction = 'uscita'
     order by d.issued_at desc limit 500
  ),
  dedup as (
    select distinct on (public._ddt_norm(u.v)) u.v, u.at, 0 as grp, 0::bigint as ord from used u where length(trim(u.v)) > 0
     order by public._ddt_norm(u.v), u.at desc
  ),
  base as (
    select b.v, null::timestamptz as at, 1 as grp, b.o as ord from unnest(v_base) with ordinality as b(v, o)
     where not exists (select 1 from dedup x where public._ddt_norm(x.v) = public._ddt_norm(b.v))
  ),
  merged as (select * from dedup union all select * from base)
  select m.v from merged m
   where v_q = '' or position(v_q in public._ddt_norm(m.v)) > 0
   order by m.grp, m.at desc nulls last, m.ord
   limit 10;
end $$;

-- -----------------------------------------------------------------------------
-- 12. Storage: allegati e logo in uso non si cancellano
-- -----------------------------------------------------------------------------
-- Stessa funzione della 0006 con tre casi in più. storage_path_allowed (0002) non cambia: «ddt» e «azienda»
-- non sono id di cantiere, quindi quei percorsi sono già solo del titolare della propria organizzazione.
create or replace function public.storage_object_linked(p_bucket text, p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select (p_bucket = 'documents' and exists (select 1 from public.documents d where d.storage_path = p_name))
      or (p_bucket = 'site-photos' and exists (select 1 from public.photos p where p.storage_path = p_name))
      or (p_bucket = 'documents' and exists (select 1 from public.ddt_documents d where d.attachment_path = p_name))
      or (p_bucket = 'documents' and exists (select 1 from public.ddt_credit_notes c where c.attachment_path = p_name))
      or (p_bucket = 'documents' and exists (select 1 from public.organizations o where o.logo_path = p_name))
$$;

-- -----------------------------------------------------------------------------
-- 13. Privilegi
-- -----------------------------------------------------------------------------
revoke all on function public.guard_company_profile(), public.guard_ddt_document(), public.guard_ddt_insert_only(),
  public.guard_ddt_credit_note(), public._ddt_lock(uuid), public._ddt_require_admin(), public._ddt_norm(text),
  public._ddt_supplier_number_norm(text), public._ddt_qty_text(numeric), public._ddt_next_number(uuid, text, timestamptz), public._ddt_text(jsonb, text, text, integer), public._ddt_tax_id(jsonb, text, text), public._ddt_tax_id_norm(text),
  public._ddt_date(jsonb, text, text), public._ddt_time(jsonb, text), public._ddt_form_fields(jsonb, uuid),
  public._ddt_require_parties(jsonb), public._ddt_check_attachment(uuid, text), public._ddt_company(uuid),
  public._ddt_copy_delivery_lines(uuid, uuid, uuid), public._ddt_create_incoming(uuid, uuid, text, date, text),
  public._ddt_result(uuid, boolean), public._ddt_derived_key(text, uuid)
  from public, anon, authenticated;
revoke all on function public.update_company_profile(jsonb), public.receive_purchase_order_ddt(jsonb), public.register_incoming_ddt(jsonb),
  public.set_ddt_attachment(jsonb), public.save_ddt_draft(jsonb), public.issue_ddt(jsonb), public.return_to_supplier(jsonb),
  public.cancel_ddt(jsonb), public.set_ddt_credit_note(jsonb), public.ddt_party_suggestions(text, text),
  public.ddt_field_suggestions(text, text) from public, anon;
grant execute on function public.update_company_profile(jsonb), public.receive_purchase_order_ddt(jsonb), public.register_incoming_ddt(jsonb),
  public.set_ddt_attachment(jsonb), public.save_ddt_draft(jsonb), public.issue_ddt(jsonb), public.return_to_supplier(jsonb),
  public.cancel_ddt(jsonb), public.set_ddt_credit_note(jsonb), public.ddt_party_suggestions(text, text),
  public.ddt_field_suggestions(text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 14. Controllo finale del catalogo
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['ddt_series', 'ddt_documents', 'ddt_lines', 'ddt_credit_notes'] loop
    if exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and cmd <> 'SELECT') then
      raise exception '0025: %: policy di scrittura non attese', t;
    end if;
    if has_table_privilege('authenticated', 'public.' || t, 'INSERT') or has_table_privilege('authenticated', 'public.' || t, 'UPDATE')
       or has_table_privilege('authenticated', 'public.' || t, 'DELETE') or has_table_privilege('anon', 'public.' || t, 'SELECT') then
      raise exception '0025: %: privilegi non attesi', t;
    end if;
  end loop;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
               and p.proname in ('update_company_profile', 'receive_purchase_order_ddt', 'register_incoming_ddt', 'set_ddt_attachment',
                                 'save_ddt_draft', 'issue_ddt', 'return_to_supplier', 'cancel_ddt', 'set_ddt_credit_note',
                                 'ddt_party_suggestions', 'ddt_field_suggestions', '_ddt_next_number', '_ddt_create_incoming')
               and (not p.prosecdef or p.proconfig is null
                    or not exists (select 1 from unnest(p.proconfig) c where c like 'search\_path=public%'))) then
    raise exception '0025: funzioni DDT senza SECURITY DEFINER o senza search_path fisso';
  end if;
  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosecdef
               and proname in ('guard_company_profile', 'guard_ddt_document', 'guard_ddt_insert_only', 'guard_ddt_credit_note')) then
    raise exception '0025: le guardie devono essere SECURITY INVOKER';
  end if;
  if has_function_privilege('anon', 'public.return_to_supplier(jsonb)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._ddt_next_number(uuid, text, timestamptz)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._ddt_create_incoming(uuid, uuid, text, date, text)', 'EXECUTE') then
    raise exception '0025: privilegi di esecuzione non attesi';
  end if;
end $$;
