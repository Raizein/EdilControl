-- =============================================================================
-- EDILCONTROL — 0026: DDT dalle operazioni di magazzino
-- =============================================================================
-- Dalle operazioni di magazzino già registrate (o insieme a una nuova) si genera il DDT con i dati presenti:
-- righe dell'operazione, causale per tipo, mittente/destinatario da azienda, fornitore, cantiere e magazzino.
--
--   1. ddt_documents: nuovo tipo «operazione» (DDT in uscita da operazione); DDT in entrata del cliente
--      (carico cliente) senza fornitore ma collegato all'operazione; un solo DDT attivo per operazione
--      (indice unico su operation_id, annullati esclusi: vale anche per i resi della 0025).
--   2. ddt_operation_links: collegamento DDT↔operazioni (oggi uno a uno, pronto per il raggruppamento).
--   3. Funzioni (solo titolare, SECURITY DEFINER, idempotenza con registry_operations come la 0025):
--      ddt_operation_defaults, save_operation_ddt, issue_operation_ddt, register_operation_client_ddt,
--      register_stock_operation_with_ddt (operazione + DDT nella stessa transazione), ddt_site_products.
--
-- Il DDT generato da un'operazione NON muove il magazzino: nessuna di queste funzioni chiama _post_movement
-- o register_stock_operation su un'operazione esistente. Solo register_stock_operation_with_ddt registra una
-- NUOVA operazione con la funzione invariata, e il DDT nella stessa transazione.
--
-- Non modifica _post_movement, i lock, register_stock_operation né le funzioni della 0025: issue_ddt e
-- save_ddt_draft restano solo per i DDT generici (rifiutano già gli altri tipi); cancel_ddt annulla anche i DDT
-- da operazione senza movimenti (il ramo compensativo è solo del reso) e un trigger disattiva il collegamento.
-- Ordine dei lock: «mov:» come prima istruzione dove si registra un'operazione, poi «ddt:».
-- Rollback: docs/rollback/0026_ddt_operazioni.sql (si rifiuta se esistono DDT da operazione).

-- -----------------------------------------------------------------------------
-- 1. ddt_documents: tipi e vincoli
-- -----------------------------------------------------------------------------
alter table public.ddt_documents drop constraint ddt_documents_kind_check;
alter table public.ddt_documents add constraint ddt_documents_kind_check
  check (kind in ('entrata', 'reso_fornitore', 'generico', 'operazione'));
-- DDT in entrata: del fornitore (ricevimento) oppure del cliente (carico cliente, collegato all'operazione).
alter table public.ddt_documents drop constraint ddt_documents_in_number;
alter table public.ddt_documents add constraint ddt_documents_in_number check (direction <> 'entrata'
  or (length(trim(supplier_number)) > 0 and doc_date is not null and year is not null
      and (supplier_id is not null or operation_id is not null)));
alter table public.ddt_documents add constraint ddt_documents_operation_kind
  check (kind <> 'operazione' or (operation_id is not null and direction = 'uscita'));
-- Un solo DDT attivo (bozza o emesso) per operazione: vale per tutti i tipi, resi della 0025 compresi.
create unique index ddt_documents_operation_key on public.ddt_documents (operation_id)
  where operation_id is not null and status <> 'annullato';
-- Numero del cliente: unico per (cliente, numero, anno) tra i DDT del cliente validi.
create unique index ddt_documents_client_number_key
  on public.ddt_documents (organization_id, public._ddt_norm(sender_name), supplier_number_norm, year)
  where direction = 'entrata' and supplier_id is null and status <> 'annullato';

-- -----------------------------------------------------------------------------
-- 2. Collegamento DDT ↔ operazioni
-- -----------------------------------------------------------------------------
create table public.ddt_operation_links (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  ddt_id          uuid not null,
  operation_id    uuid not null,
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  primary key (ddt_id, operation_id),
  constraint ddt_operation_links_ddt_same_org foreign key (organization_id, ddt_id) references public.ddt_documents (organization_id, id),
  constraint ddt_operation_links_op_same_org foreign key (organization_id, operation_id) references public.stock_operations (organization_id, id)
);
-- Un'operazione ha al massimo un DDT attivo; per ora un DDT ha una sola operazione (togliere questo indice
-- per raggruppare più operazioni in un DDT).
create unique index ddt_operation_links_active_key on public.ddt_operation_links (operation_id) where active;
create unique index ddt_operation_links_one_op_key on public.ddt_operation_links (ddt_id);

create or replace function public.guard_ddt_operation_link() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if coalesce(current_setting('edilcontrol.allow_org_delete', true), '') = 'on'
       and not exists (select 1 from public.organizations o where o.id = old.organization_id) then
      return old;
    end if;
    raise exception using errcode = 'P0001', message = 'EC_STATO: il collegamento DDT-operazione non si cancella';
  end if;
  if not public.is_privileged_context() then
    raise exception using errcode = 'P0001', message = 'EC_PERMESSO: il collegamento DDT-operazione si scrive solo con le funzioni DDT';
  end if;
  if tg_op = 'UPDATE' then
    if (new.organization_id, new.ddt_id, new.operation_id, new.created_at) is distinct from (old.organization_id, old.ddt_id, old.operation_id, old.created_at)
       or not (old.active and not new.active) then
      raise exception using errcode = 'P0001', message = 'EC_STATO: il collegamento si disattiva solo con l''annullamento del DDT';
    end if;
  end if;
  return new;
end $$;

create trigger ddt_operation_links_00_guard before insert or update or delete on public.ddt_operation_links
  for each row execute function public.guard_ddt_operation_link();
create trigger ddt_operation_links_00_guard_truncate before truncate on public.ddt_operation_links
  for each statement execute function public.guard_ledger_immutable();

-- Ogni DDT con un'operazione (da operazione, carico cliente, reso della 0025) ha il suo collegamento.
create or replace function public.ddt_link_operation() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.operation_id is not null then
    insert into public.ddt_operation_links (organization_id, ddt_id, operation_id, active)
    values (new.organization_id, new.id, new.operation_id, new.status <> 'annullato');
  end if;
  return new;
end $$;

create trigger ddt_documents_10_link after insert on public.ddt_documents
  for each row execute function public.ddt_link_operation();

-- Annullamento del DDT (cancel_ddt della 0025, invariata): il collegamento si disattiva e l'operazione può
-- avere un nuovo DDT. Gira dentro la funzione SECURITY DEFINER che annulla, quindi in contesto privilegiato.
create or replace function public.ddt_unlink_cancelled() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'annullato' and old.status <> 'annullato' then
    update public.ddt_operation_links set active = false where ddt_id = new.id and active;
  end if;
  return new;
end $$;

create trigger ddt_documents_10_unlink after update of status on public.ddt_documents
  for each row execute function public.ddt_unlink_cancelled();

alter table public.ddt_operation_links enable row level security;
revoke all on public.ddt_operation_links from public, anon, authenticated;
grant select on public.ddt_operation_links to authenticated;
create policy ddt_operation_links_admin_select on public.ddt_operation_links for select to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'));

-- I resi già registrati (0025) hanno la loro operazione: collegamento creato anche per loro.
insert into public.ddt_operation_links (organization_id, ddt_id, operation_id, active, created_at)
select d.organization_id, d.id, d.operation_id, d.status <> 'annullato', d.created_at
  from public.ddt_documents d where d.operation_id is not null;

-- -----------------------------------------------------------------------------
-- 3. Funzioni di appoggio (non eseguibili dal client)
-- -----------------------------------------------------------------------------
-- Indirizzo del cantiere («via, città»).
create or replace function public._ddt_site_address(s public.sites) returns text
language sql immutable set search_path = public as $$
  select left(trim(both ' ,' from concat_ws(', ', nullif(trim(s.address), ''), nullif(trim(s.city), ''))), 250)
$$;

-- Testo del rif. commessa accanto al cantiere (site_id, che in stampa dà codice e nome): il committente.
create or replace function public._ddt_site_job_ref(s public.sites) returns text
language sql immutable set search_path = public as $$
  select case when s.id is null or length(trim(coalesce(s.client, ''))) = 0 then '' else left('Committente: ' || trim(s.client), 150) end
$$;

-- Rettifica in diminuzione registrata col motivo rapido «Reso al cliente» (provvisorio, finché manca il tipo dedicato).
create or replace function public._ddt_is_client_return(o public.stock_operations) returns boolean
language sql immutable set search_path = public as $$
  select o.kind = 'rettifica' and o.from_warehouse_id is not null and o.to_warehouse_id is null
     and o.reason ilike 'Reso al cliente%'
$$;

-- Proposte per il DDT di un'operazione: se genera un DDT, verso, causale, parti, luogo, rif. commessa, righe
-- (codice, descrizione, unità, quantità massima per articolo) e se l'operazione è di un giorno precedente.
create or replace function public._ddt_op_info(p_org uuid, p_op uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  o       public.stock_operations;
  wf      public.warehouses;
  wt      public.warehouses;
  s       public.sites;
  sup     public.suppliers;
  v_co    jsonb := public._ddt_company(p_org);
  v_comp  jsonb;
  v_site  jsonb;
  v_dir   text := 'uscita';
  v_caus  text := '';
  v_snd   jsonb;
  v_rcp   jsonb;
  v_carr  text := '';
  v_why   text;
  v_lines jsonb;
  v_today date := (now() at time zone 'Europe/Rome')::date;
  v_day   date;
begin
  select * into o from public.stock_operations where id = p_op and organization_id = p_org;
  if not found then perform public._fail('EC_DATI', 'operazione non trovata'); end if;
  select * into wf from public.warehouses where id = o.from_warehouse_id;
  select * into wt from public.warehouses where id = o.to_warehouse_id;
  select * into s from public.sites where id = coalesce(o.site_id, wt.site_id, wf.site_id);
  select * into sup from public.suppliers where id = o.supplier_id;
  v_comp := jsonb_build_object('name', v_co->>'name', 'address', v_co->>'address', 'vat', v_co->>'vat', 'place', coalesce(v_co->>'place', ''));
  v_site := v_comp || jsonb_build_object('place', coalesce(public._ddt_site_address(s), ''));
  v_snd := v_comp;
  v_rcp := v_comp || jsonb_build_object('place', '');
  v_day := (o.occurred_at at time zone 'Europe/Rome')::date;

  if o.kind = 'reso_fornitore' then
    v_caus := 'Reso a fornitore';
    v_rcp := jsonb_build_object('name', coalesce(sup.name, ''),
      'address', left(trim(both ' ,' from concat_ws(', ', nullif(trim(sup.address), ''), nullif(trim(sup.city), ''))), 250),
      'vat', public._ddt_tax_id_norm(sup.vat_number), 'place', '');
  elsif o.kind = 'affidamento' and wt.kind = 'cantiere' then
    v_caus := 'Consegna a cantiere/commessa';
    v_rcp := v_site;
  elsif o.kind = 'affidamento' then
    v_caus := 'Trasferimento a furgone/squadra';
    v_carr := left(concat_ws(' – ', wt.name, case when wt.plate is not null then 'targa ' || wt.plate end), 250);
  elsif o.kind = 'trasferimento' then
    v_caus := 'Trasferimento tra magazzini';
    v_rcp := v_comp || jsonb_build_object('place', left(coalesce(nullif(trim(wt.address), ''), ''), 250));
    v_snd := v_comp || jsonb_build_object('place', left(coalesce(nullif(trim(wf.address), ''), v_comp->>'place'), 250));
  elsif o.kind in ('rientro', 'reso_cantiere') then
    v_caus := case when o.kind = 'rientro' and wf.kind <> 'cantiere' then 'Rientro in magazzino' else 'Rientro da cantiere' end;
    v_snd := case when s.id is not null then v_site else v_comp || jsonb_build_object('place', '') end;
    v_rcp := v_comp || jsonb_build_object('place', left(coalesce(nullif(trim(wt.address), ''), v_comp->>'place'), 250));
  elsif o.kind = 'consumo' then
    if wf.kind in ('furgone', 'squadra') then
      v_caus := 'Consegna a cantiere/commessa';
      v_rcp := v_site;
      v_carr := left(concat_ws(' – ', wf.name, case when wf.plate is not null then 'targa ' || wf.plate end), 250);
    else
      v_why := 'consumo dal magazzino di cantiere: la merce è già in cantiere, non viaggia';
    end if;
  elsif o.kind = 'carico' then
    if o.document_ref = 'Inventario iniziale' then
      v_why := 'l''inventario iniziale non ha DDT';
    else
      v_dir := 'entrata';
      v_snd := jsonb_build_object('name', '', 'address', '', 'vat', '', 'place', '');
      v_rcp := v_comp;
    end if;
  elsif o.kind = 'rettifica' then
    if public._ddt_is_client_return(o) then
      v_caus := 'Reso al cliente';
      v_rcp := jsonb_build_object('name', '', 'address', '', 'vat', '', 'place', '');
    else
      v_why := 'una rettifica genera il DDT solo con il motivo «Reso al cliente»';
    end if;
  elsif o.kind = 'acquisto' then
    v_why := 'l''acquisto ha il DDT del fornitore, che si registra dal ricevimento dell''ordine';
  else
    v_why := 'questa operazione non genera un DDT';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('product_id', x.pid, 'code', left(p.sku, 60), 'description', left(p.name, 300),
                                               'unit', left(p.unit, 20), 'quantity', x.q) order by p.name, x.pid), '[]'::jsonb)
    into v_lines
    from (select m.product_id as pid, sum(m.quantity) as q from public.stock_movements m
           where m.operation_id = o.id and m.organization_id = p_org group by m.product_id) x
    join public.products p on p.id = x.pid;

  return jsonb_build_object(
    'operation_id', o.id, 'number', o.number, 'kind', o.kind, 'eligible', v_why is null, 'reason', coalesce(v_why, ''),
    'direction', v_dir, 'causale', v_caus, 'sender', v_snd, 'recipient', v_rcp, 'carrier', v_carr,
    'transport_by', case when v_dir = 'uscita' and v_why is null then 'Mittente' else '' end,
    'site_id', s.id, 'job_ref', public._ddt_site_job_ref(s),
    'warehouse_id', coalesce(o.from_warehouse_id, o.to_warehouse_id), 'supplier_id', o.supplier_id,
    'operation_date', v_day, 'late', v_day < v_today, 'lines', v_lines,
    'active_ddt_id', (select d.id from public.ddt_documents d where d.operation_id = o.id and d.status <> 'annullato'));
end $$;

-- Righe di un DDT da operazione: solo articoli dell'operazione, una volta sola, quantità > 0 e non oltre
-- quella dell'operazione. Codice, descrizione e unità copiati dall'articolo. Restituisce le righe di bozza.
create or replace function public._ddt_op_lines(p_info jsonb, p_lines jsonb) returns jsonb
language plpgsql stable set search_path = public as $$
declare
  v_line jsonb;
  v_ref  jsonb;
  v_pid  uuid;
  v_qty  numeric;
  v_seen uuid[] := '{}';
  v_out  jsonb := '[]'::jsonb;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then perform public._fail('EC_DATI', 'righe non valide'); end if;
  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_pid := public._as_uuid(v_line->>'product_id', 'Articolo');
    if v_pid is null then perform public._fail('EC_DATI', 'indica l''articolo di ogni riga'); end if;
    if v_pid = any(v_seen) then perform public._fail('EC_DATI', 'un articolo compare due volte: unisci le righe in una sola'); end if;
    select l.value into v_ref from jsonb_array_elements(p_info->'lines') as l(value) where l.value->>'product_id' = v_pid::text;
    if v_ref is null then perform public._fail('EC_DATI', 'articolo non presente nell''operazione: il DDT riporta solo la merce dell''operazione'); end if;
    v_qty := public._as_qty(v_line->>'quantity');
    if v_qty > (v_ref->>'quantity')::numeric then
      perform public._fail('EC_DATI', format('%s: al massimo %s %s (quantità dell''operazione %s)', v_ref->>'description',
        public._ddt_qty_text((v_ref->>'quantity')::numeric), v_ref->>'unit', p_info->>'number'));
    end if;
    v_seen := v_seen || v_pid;
    v_out := v_out || jsonb_build_array(jsonb_build_object('product_id', v_pid, 'code', v_ref->>'code',
      'description', v_ref->>'description', 'quantity', v_qty, 'unit', v_ref->>'unit'));
  end loop;
  if jsonb_array_length(v_out) = 0 then perform public._fail('EC_DATI', 'aggiungi almeno una riga'); end if;
  return v_out;
end $$;

-- Bozza di un DDT in uscita da operazione (nuova o esistente). Chi chiama tiene «ddt:» e ha controllato il ruolo.
create or replace function public._ddt_op_draft(p_org uuid, p_id uuid, p_op uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_info  jsonb := public._ddt_op_info(p_org, p_op);
  v_f     jsonb;
  v_lines jsonb;
  d       public.ddt_documents;
begin
  if not (v_info->>'eligible')::boolean then perform public._fail('EC_STATO', format('%s: %s', v_info->>'number', v_info->>'reason')); end if;
  if v_info->>'direction' = 'entrata' then
    perform public._fail('EC_STATO', 'per il carico cliente si registra il DDT del cliente (numero, data, allegato)');
  end if;
  if p_id is null then perform public._fail('EC_DATI', 'identificativo del DDT mancante'); end if;
  v_f := public._ddt_form_fields(p, p_org);
  v_lines := public._ddt_op_lines(v_info, coalesce(p->'lines', v_info->'lines'));
  if exists (select 1 from public.ddt_documents x where x.operation_id = p_op and x.status <> 'annullato' and x.id <> p_id) then
    perform public._fail('EC_STATO', format('l''operazione %s ha già un DDT: aprilo dal registro o annullalo prima di generarne un altro', v_info->>'number'));
  end if;

  select * into d from public.ddt_documents where id = p_id for update;
  if found then
    if d.organization_id <> p_org then perform public._fail('EC_DATI', 'DDT non trovato'); end if;
    if d.status <> 'bozza' or d.kind <> 'operazione' or d.operation_id is distinct from p_op then
      perform public._fail('EC_STATO', 'il DDT è già emesso o annullato, o è di un''altra operazione: non si modifica');
    end if;
    update public.ddt_documents set
      sender_name = v_f->>'sender_name', sender_address = v_f->>'sender_address', sender_vat = v_f->>'sender_vat', sender_place = v_f->>'sender_place',
      recipient_name = v_f->>'recipient_name', recipient_address = v_f->>'recipient_address', recipient_vat = v_f->>'recipient_vat',
      recipient_place = v_f->>'recipient_place', causale = v_f->>'causale', transport_by = v_f->>'transport_by', carrier = v_f->>'carrier',
      goods_appearance = v_f->>'goods_appearance', packages = (v_f->>'packages')::integer, weight_kg = (v_f->>'weight_kg')::numeric,
      port = v_f->>'port', transport_start_date = (v_f->>'transport_start_date')::date, transport_start_time = (v_f->>'transport_start_time')::time,
      notes = v_f->>'notes', site_id = (v_f->>'site_id')::uuid, job_ref = v_f->>'job_ref', draft_lines = v_lines, updated_at = now()
    where id = p_id;
  else
    insert into public.ddt_documents (
      id, organization_id, direction, kind, status, series,
      sender_name, sender_address, sender_vat, sender_place, recipient_name, recipient_address, recipient_vat, recipient_place,
      causale, transport_by, carrier, goods_appearance, packages, weight_kg, port, transport_start_date, transport_start_time,
      notes, site_id, job_ref, supplier_id, warehouse_id, operation_id, draft_lines, created_by)
    values (
      p_id, p_org, 'uscita', 'operazione', 'bozza', 'U',
      v_f->>'sender_name', v_f->>'sender_address', v_f->>'sender_vat', v_f->>'sender_place',
      v_f->>'recipient_name', v_f->>'recipient_address', v_f->>'recipient_vat', v_f->>'recipient_place',
      v_f->>'causale', v_f->>'transport_by', v_f->>'carrier', v_f->>'goods_appearance', (v_f->>'packages')::integer,
      (v_f->>'weight_kg')::numeric, v_f->>'port', (v_f->>'transport_start_date')::date, (v_f->>'transport_start_time')::time,
      v_f->>'notes', (v_f->>'site_id')::uuid, v_f->>'job_ref', (v_info->>'supplier_id')::uuid, (v_info->>'warehouse_id')::uuid, p_op,
      v_lines, public.auth_profile_id());
  end if;
  return p_id;
end $$;

-- Emissione di un DDT da operazione: numero, data, righe definitive. Nessun movimento (la merce è già stata
-- registrata dall'operazione). Operazione di un giorno precedente: serve p_confirm_late (registrato nell'audit).
create or replace function public._ddt_op_issue(p_org uuid, p_id uuid, p_confirm_late boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  d      public.ddt_documents;
  v_info jsonb;
  v_at   timestamptz;
  v_num  record;
  v_n    integer;
  v_late boolean;
begin
  select * into d from public.ddt_documents where id = p_id and organization_id = p_org for update;
  if not found then perform public._fail('EC_DATI', 'DDT non trovato'); end if;
  if d.status <> 'bozza' then perform public._fail('EC_STATO', 'il DDT è già emesso o annullato'); end if;
  if d.kind <> 'operazione' then perform public._fail('EC_STATO', 'questo DDT non è di un''operazione di magazzino'); end if;
  v_info := public._ddt_op_info(p_org, d.operation_id);
  perform public._ddt_require_parties(to_jsonb(d));
  if length(trim(d.causale)) = 0 then perform public._fail('EC_DATI', 'indica la causale del trasporto'); end if;
  -- Ricontrollo delle righe contro l'operazione (le bozze non hanno vincoli in tabella).
  perform public._ddt_op_lines(v_info, d.draft_lines);
  v_late := (v_info->>'late')::boolean;
  if v_late and not coalesce(p_confirm_late, false) then
    perform public._fail('EC_DATI', 'il DDT deve accompagnare la merce: generarlo dopo la partenza può non essere regolare. Conferma per procedere');
  end if;

  v_at := clock_timestamp();
  select * into v_num from public._ddt_next_number(p_org, d.series, v_at);
  update public.ddt_documents set
    status = 'emesso', year = v_num.year, number = v_num.number, doc_date = (v_at at time zone 'Europe/Rome')::date,
    issued_at = v_at, issued_by = public.auth_profile_id(), draft_lines = '[]'::jsonb, updated_at = now()
  where id = p_id;
  insert into public.ddt_lines (organization_id, ddt_id, position, product_id, code, description, quantity, unit)
  select p_org, p_id, x.ord::integer, (x.l->>'product_id')::uuid, x.l->>'code', x.l->>'description', (x.l->>'quantity')::numeric, x.l->>'unit'
    from jsonb_array_elements(d.draft_lines) with ordinality as x(l, ord);
  get diagnostics v_n = row_count;
  perform public.write_audit(p_org, 'ddt.emesso', 'ddt', p_id,
    format('DDT %s del %s emesso dall''operazione %s (il magazzino era già aggiornato)', v_num.number,
           to_char((v_at at time zone 'Europe/Rome')::date, 'DD/MM/YYYY'), v_info->>'number'),
    jsonb_build_object('serie', d.series, 'anno', v_num.year, 'numero', v_num.number, 'righe', v_n, 'magazzino', 'già aggiornato',
                       'operazione', v_info->>'number', 'data_operazione', v_info->>'operation_date',
                       'dopo_la_partenza', v_late, 'conferma_dopo_la_partenza', v_late and coalesce(p_confirm_late, false)));
  return jsonb_build_object('late', v_late);
end $$;

-- DDT del cliente per un carico cliente: numero e data del cliente, allegato facoltativo, mittente = cliente.
-- p: ddt_number, ddt_date, attachment_path, sender_name, sender_address, sender_vat, sender_place, site_id, job_ref, notes
create or replace function public._ddt_op_client(p_org uuid, p_op uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_info   jsonb := public._ddt_op_info(p_org, p_op);
  v_co     jsonb := public._ddt_company(p_org);
  v_number text := trim(coalesce(p->>'ddt_number', ''));
  v_norm   text := public._ddt_supplier_number_norm(p->>'ddt_number');
  v_date   date := public._ddt_date(p, 'ddt_date', 'Data del DDT del cliente');
  v_f      jsonb := public._ddt_form_fields(p, p_org);
  v_att    text := public._ddt_check_attachment(p_org, p->>'attachment_path');
  v_year   integer;
  v_id     uuid := gen_random_uuid();
  v_dup    public.ddt_documents;
begin
  if not (v_info->>'eligible')::boolean then perform public._fail('EC_STATO', format('%s: %s', v_info->>'number', v_info->>'reason')); end if;
  if v_info->>'direction' <> 'entrata' then perform public._fail('EC_STATO', 'il DDT del cliente si registra solo per il carico cliente'); end if;
  if length(v_number) = 0 then perform public._fail('EC_DATI', 'indica il numero del DDT del cliente'); end if;
  if length(v_number) > 40 then perform public._fail('EC_DATI', 'numero del DDT: al massimo 40 caratteri'); end if;
  if v_date is null then perform public._fail('EC_DATI', 'indica la data del DDT del cliente'); end if;
  if v_date > (now() at time zone 'Europe/Rome')::date then perform public._fail('EC_DATI', 'la data del DDT del cliente non può essere nel futuro'); end if;
  if v_date < date '2000-01-01' then perform public._fail('EC_DATI', 'data del DDT del cliente non valida'); end if;
  if length(v_f->>'sender_name') = 0 then perform public._fail('EC_DATI', 'indica il cliente (mittente del DDT)'); end if;
  if v_info->>'active_ddt_id' is not null then
    perform public._fail('EC_STATO', format('l''operazione %s ha già un DDT registrato', v_info->>'number'));
  end if;
  v_year := extract(year from v_date)::integer;
  select * into v_dup from public.ddt_documents
   where organization_id = p_org and direction = 'entrata' and supplier_id is null and status <> 'annullato'
     and public._ddt_norm(sender_name) = public._ddt_norm(v_f->>'sender_name') and supplier_number_norm = v_norm and year = v_year;
  if found then
    perform public._fail('EC_DATI', format('il DDT n. %s del %s di %s è già registrato', v_dup.supplier_number, to_char(v_dup.doc_date, 'DD/MM/YYYY'), v_dup.sender_name));
  end if;

  insert into public.ddt_documents (
    id, organization_id, direction, kind, status, series, year, number, supplier_number, supplier_number_norm, doc_date, causale,
    sender_name, sender_address, sender_vat, sender_place, recipient_name, recipient_address, recipient_vat, recipient_place,
    notes, site_id, job_ref, warehouse_id, operation_id, attachment_path, issued_at, issued_by, created_by)
  values (
    v_id, p_org, 'entrata', 'entrata', 'emesso', 'U', v_year, null, v_number, v_norm, v_date, '',
    v_f->>'sender_name', v_f->>'sender_address', v_f->>'sender_vat', v_f->>'sender_place',
    left(v_co->>'name', 150), left(v_co->>'address', 250), v_co->>'vat', left(coalesce(v_co->>'place', ''), 250),
    v_f->>'notes', (v_f->>'site_id')::uuid, v_f->>'job_ref', (v_info->>'warehouse_id')::uuid, p_op, v_att,
    clock_timestamp(), public.auth_profile_id(), public.auth_profile_id());
  insert into public.ddt_lines (organization_id, ddt_id, position, product_id, code, description, quantity, unit)
  select p_org, v_id, x.ord::integer, (x.l->>'product_id')::uuid, x.l->>'code', x.l->>'description', (x.l->>'quantity')::numeric, x.l->>'unit'
    from jsonb_array_elements(v_info->'lines') with ordinality as x(l, ord);
  perform public.write_audit(p_org, 'ddt.registrato', 'ddt', v_id,
    format('DDT del cliente n. %s del %s registrato per il carico %s', v_number, to_char(v_date, 'DD/MM/YYYY'), v_info->>'number'),
    jsonb_build_object('operazione', v_info->>'number', 'cliente', v_f->>'sender_name'));
  return v_id;
end $$;

-- -----------------------------------------------------------------------------
-- 4. Funzioni per l'app (solo titolare)
-- -----------------------------------------------------------------------------
-- Proposte per il DDT di un'operazione (stesse regole dell'app). Lettura.
create or replace function public.ddt_operation_defaults(p_operation uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._ddt_require_admin();
  return public._ddt_op_info(public.auth_org_id(), p_operation);
end $$;

-- Bozza (nuova o esistente) del DDT di un'operazione già registrata. Se l'operazione ha già un DDT attivo
-- diverso da questo: EC_STATO (mai un secondo DDT).
-- p: id, operation_id, operation_key, campi del modulo, lines [{product_id, quantity}] (assenti = tutte le righe)
create or replace function public.save_operation_ddt(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_id   uuid;
begin
  perform public._ddt_lock(v_org);
  perform public._ddt_require_admin();
  v_key := public._op_key('ddt', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  v_id := public._anag_replay(v_org, v_key, 'ddt_op_draft', v_hash);
  if v_id is not null then return public._ddt_result(v_id, true); end if;
  v_id := public._ddt_op_draft(v_org, public._as_uuid(p->>'id', 'DDT'), public._as_uuid(p->>'operation_id', 'Operazione'), p);
  perform public._anag_record(v_org, v_key, 'ddt_op_draft', v_hash, v_id);
  perform public.write_audit(v_org, 'ddt.bozza', 'ddt', v_id, 'Bozza di DDT da operazione di magazzino salvata',
    jsonb_build_object('operation_id', p->>'operation_id'));
  return public._ddt_result(v_id, false);
end $$;

-- Emissione del DDT di un'operazione. p: id, confirm_late (operazione di un giorno precedente), operation_key
create or replace function public.issue_operation_ddt(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_id   uuid;
begin
  perform public._ddt_lock(v_org);
  perform public._ddt_require_admin();
  v_key := public._op_key('ddt', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  v_id := public._anag_replay(v_org, v_key, 'ddt_op_issue', v_hash);
  if v_id is not null then return public._ddt_result(v_id, true); end if;
  if p->'confirm_late' is not null and jsonb_typeof(p->'confirm_late') not in ('boolean', 'null') then
    perform public._fail('EC_DATI', 'conferma non valida');
  end if;
  v_id := public._as_uuid(p->>'id', 'DDT');
  perform public._ddt_op_issue(v_org, v_id, coalesce((p->>'confirm_late')::boolean, false));
  perform public._anag_record(v_org, v_key, 'ddt_op_issue', v_hash, v_id);
  return public._ddt_result(v_id, false);
end $$;

-- DDT del cliente per un carico cliente già registrato. p: operation_id, operation_key, campi di _ddt_op_client
create or replace function public.register_operation_client_ddt(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_id   uuid;
begin
  perform public._ddt_lock(v_org);
  perform public._ddt_require_admin();
  v_key := public._op_key('ddt', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  v_id := public._anag_replay(v_org, v_key, 'ddt_op_client', v_hash);
  if v_id is not null then return public._ddt_result(v_id, true); end if;
  v_id := public._ddt_op_client(v_org, public._as_uuid(p->>'operation_id', 'Operazione'), p);
  perform public._anag_record(v_org, v_key, 'ddt_op_client', v_hash, v_id);
  return public._ddt_result(v_id, false);
end $$;

-- Nuova operazione di magazzino + DDT, tutto o niente (reso a fornitore, carico cliente con il suo DDT, ecc.).
-- p: operation (payload di register_stock_operation, con la sua operation_key), ddt (campi del modulo, lines;
--    per il carico cliente ddt_number, ddt_date, attachment_path), issue (emette subito), operation_key.
-- Ordine dei lock: «mov:» come prima istruzione, poi «ddt:».
create or replace function public.register_stock_operation_with_ddt(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_id   uuid;
  v_op   jsonb;
  v_opid uuid;
  v_kind text;
  v_res  jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('mov:' || coalesce(public.auth_org_id()::text, '')));
  perform public._ddt_lock(v_org);
  perform public._ddt_require_admin();
  v_key := public._op_key('ddt', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  v_id := public._anag_replay(v_org, v_key, 'ddt_op_register', v_hash);
  if v_id is not null then return public._ddt_result(v_id, true); end if;
  if p->'operation' is null or jsonb_typeof(p->'operation') <> 'object' or p->'ddt' is null or jsonb_typeof(p->'ddt') <> 'object' then
    perform public._fail('EC_DATI', 'operazione o DDT non validi');
  end if;
  if p->'issue' is not null and jsonb_typeof(p->'issue') not in ('boolean', 'null') then perform public._fail('EC_DATI', 'scelta di emissione non valida'); end if;

  -- Operazione con la funzione di magazzino invariata (stesse regole, giacenza mai negativa, _post_movement).
  v_op := public.register_stock_operation(p->'operation');
  v_opid := (v_op->>'id')::uuid;
  select kind into v_kind from public.stock_operations where id = v_opid;
  if v_kind = 'carico' then
    v_id := public._ddt_op_client(v_org, v_opid, p->'ddt');
  else
    v_id := public._ddt_op_draft(v_org, gen_random_uuid(), v_opid, p->'ddt');
    if coalesce((p->>'issue')::boolean, false) then
      v_res := public._ddt_op_issue(v_org, v_id, false);
    end if;
  end if;
  perform public._anag_record(v_org, v_key, 'ddt_op_register', v_hash, v_id);
  perform public.write_audit(v_org, 'ddt.operazione', 'ddt', v_id,
    format('Operazione %s registrata con il DDT', v_op->>'number'),
    jsonb_build_object('operazione', v_op->>'number', 'emesso', coalesce((p->>'issue')::boolean, false) or v_kind = 'carico'));
  return public._ddt_result(v_id, false) || jsonb_build_object('operation_number', v_op->>'number', 'movements', v_op->'movements');
end $$;

-- Articoli della commessa: richiesti (richieste approvate o consegnate) e consegnati (affidamenti al magazzino
-- del cantiere, consumi da furgone o squadra). Proposte per il DDT generico con cantiere: l'utente sceglie righe
-- e quantità. Solo titolare, solo la propria organizzazione.
create or replace function public.ddt_site_products(p_site uuid, p_query text default '')
returns table (product_id uuid, code text, description text, unit text, requested numeric, delivered numeric)
language plpgsql stable security definer set search_path = public as $$
declare
  v_org uuid := public.auth_org_id();
  v_q   text := public._ddt_norm(left(coalesce(p_query, ''), 100));
begin
  perform public._ddt_require_admin();
  if p_site is null or not exists (select 1 from public.sites where id = p_site and organization_id = v_org) then
    perform public._fail('EC_DATI', 'cantiere non valido: scegline uno dall''elenco');
  end if;
  return query
  with req as (
    select i.product_id as pid, sum(coalesce(i.quantity_approved, i.quantity_requested)) as q
      from public.material_request_items i join public.material_requests r on r.id = i.request_id
     where r.organization_id = v_org and r.site_id = p_site
       and r.status in ('approvata', 'in_ordine', 'parzialmente_consegnata', 'consegnata')
     group by i.product_id
  ),
  site_wh as (select w.id from public.warehouses w where w.organization_id = v_org and w.site_id = p_site),
  del as (
    select m.product_id as pid, sum(m.quantity) as q
      from public.stock_movements m
     where m.organization_id = v_org
       and (m.to_warehouse_id in (select id from site_wh)
            or (m.type = 'scarico_cantiere' and m.site_id = p_site and m.from_warehouse_id not in (select id from site_wh)))
     group by m.product_id
  )
  select p.id, left(p.sku, 60), left(p.name, 300), left(p.unit, 20), coalesce(req.q, 0), coalesce(del.q, 0)
    from public.products p
    left join req on req.pid = p.id
    left join del on del.pid = p.id
   where p.organization_id = v_org and (req.pid is not null or del.pid is not null)
     and (v_q = '' or position(v_q in public._ddt_norm(p.name)) > 0 or position(v_q in public._ddt_norm(p.sku)) > 0)
   order by p.name
   limit 50;
end $$;

-- -----------------------------------------------------------------------------
-- 5. Privilegi
-- -----------------------------------------------------------------------------
revoke all on function public.guard_ddt_operation_link(), public.ddt_link_operation(), public.ddt_unlink_cancelled(), public._ddt_site_address(public.sites),
  public._ddt_site_job_ref(public.sites), public._ddt_is_client_return(public.stock_operations), public._ddt_op_info(uuid, uuid),
  public._ddt_op_lines(jsonb, jsonb), public._ddt_op_draft(uuid, uuid, uuid, jsonb), public._ddt_op_issue(uuid, uuid, boolean),
  public._ddt_op_client(uuid, uuid, jsonb)
  from public, anon, authenticated;
revoke all on function public.ddt_operation_defaults(uuid), public.save_operation_ddt(jsonb), public.issue_operation_ddt(jsonb),
  public.register_operation_client_ddt(jsonb), public.register_stock_operation_with_ddt(jsonb), public.ddt_site_products(uuid, text)
  from public, anon;
grant execute on function public.ddt_operation_defaults(uuid), public.save_operation_ddt(jsonb), public.issue_operation_ddt(jsonb),
  public.register_operation_client_ddt(jsonb), public.register_stock_operation_with_ddt(jsonb), public.ddt_site_products(uuid, text)
  to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Controllo finale del catalogo
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ddt_operation_links' and cmd <> 'SELECT') then
    raise exception '0026: ddt_operation_links: policy di scrittura non attese';
  end if;
  if has_table_privilege('authenticated', 'public.ddt_operation_links', 'INSERT') or has_table_privilege('authenticated', 'public.ddt_operation_links', 'UPDATE')
     or has_table_privilege('authenticated', 'public.ddt_operation_links', 'DELETE') or has_table_privilege('anon', 'public.ddt_operation_links', 'SELECT') then
    raise exception '0026: ddt_operation_links: privilegi non attesi';
  end if;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
               and p.proname in ('ddt_operation_defaults', 'save_operation_ddt', 'issue_operation_ddt', 'register_operation_client_ddt',
                                 'register_stock_operation_with_ddt', 'ddt_site_products', '_ddt_op_info', '_ddt_op_draft', '_ddt_op_issue', '_ddt_op_client')
               and (not p.prosecdef or p.proconfig is null
                    or not exists (select 1 from unnest(p.proconfig) c where c like 'search\_path=public%'))) then
    raise exception '0026: funzioni senza SECURITY DEFINER o senza search_path fisso';
  end if;
  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosecdef
               and proname in ('guard_ddt_operation_link', 'ddt_link_operation', 'ddt_unlink_cancelled')) then
    raise exception '0026: le guardie devono essere SECURITY INVOKER';
  end if;
  if has_function_privilege('anon', 'public.register_stock_operation_with_ddt(jsonb)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._ddt_op_issue(uuid, uuid, boolean)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._ddt_op_draft(uuid, uuid, uuid, jsonb)', 'EXECUTE') then
    raise exception '0026: privilegi di esecuzione non attesi';
  end if;
end $$;
