-- =============================================================================
-- EDILCONTROL — Funzioni transazionali (RPC), numerazioni, giacenze, audit
-- -----------------------------------------------------------------------------
-- Tutte le operazioni che toccano il magazzino passano da `_post_movement`, che:
--   1) è idempotente sulla `operation_key` (un doppio invio non duplica nulla);
--   2) blocca la riga del prodotto (FOR UPDATE) per serializzare movimenti
--      concorrenti sullo stesso articolo;
--   3) rifiuta qualsiasi scarico che renderebbe negativa la giacenza.
-- Ogni RPC pubblica verifica organizzazione, ruolo e accesso al cantiere lato
-- server: il ruolo salvato nel browser non è mai considerato attendibile.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- updated_at automatico
-- -----------------------------------------------------------------------------

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['employees','sites','activities','suppliers','products','daily_reports',
                           'material_requests','purchase_orders','equipment','documents'] loop
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.touch_updated_at()', t, t);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- Audit log
-- -----------------------------------------------------------------------------

create or replace function public.write_audit(p_org uuid, p_action text, p_entity text, p_entity_id uuid, p_summary text, p_details jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_logs (organization_id, profile_id, action, entity_type, entity_id, summary, details)
  values (p_org, public.auth_profile_id(), p_action, p_entity, p_entity_id, p_summary, p_details)
$$;

-- Trigger generico per le tabelle anagrafiche e documentali.
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb;
begin
  -- Durante il caricamento del seed l'audit automatico è disattivato
  if current_setting('edilcontrol.seeding', true) = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then v_row := to_jsonb(old); else v_row := to_jsonb(new); end if;
  insert into public.audit_logs (organization_id, profile_id, action, entity_type, entity_id, summary)
  values ((v_row->>'organization_id')::uuid, public.auth_profile_id(), lower(tg_op), tg_table_name,
          nullif(v_row->>'id', '')::uuid, format('%s %s', lower(tg_op), tg_table_name));
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['profiles','employees','sites','site_issues','products','suppliers','equipment',
                           'documents','expenses','material_requests','purchase_orders'] loop
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit_row()', t, t);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- Numerazione progressiva annuale (RAP-2026-001, RIC-2026-001, ORD-2026-001)
-- -----------------------------------------------------------------------------

create or replace function public.next_document_number(p_org uuid, p_key text, p_prefix text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_year integer := extract(year from now())::integer;
  v_value integer;
begin
  insert into public.document_counters (organization_id, key, year, value)
  values (p_org, p_key, v_year, 1)
  on conflict (organization_id, key, year) do update set value = public.document_counters.value + 1
  returning value into v_value;
  return format('%s-%s-%s', p_prefix, v_year, lpad(v_value::text, 3, '0'));
end $$;

create or replace function public.assign_document_number() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.number is null or new.number = '' then
    new.number := public.next_document_number(new.organization_id, tg_argv[0], tg_argv[1]);
  end if;
  return new;
end $$;

create trigger daily_reports_number before insert on public.daily_reports
  for each row execute function public.assign_document_number('rap', 'RAP');
create trigger material_requests_number before insert on public.material_requests
  for each row execute function public.assign_document_number('req', 'RIC');
create trigger purchase_orders_number before insert on public.purchase_orders
  for each row execute function public.assign_document_number('ord', 'ORD');

-- -----------------------------------------------------------------------------
-- Giacenze (derivate dai movimenti)
-- -----------------------------------------------------------------------------

create or replace function public.stock_levels()
returns table (product_id uuid, warehouse_id uuid, quantity numeric)
language sql stable security definer set search_path = public as $$
  select x.product_id, x.warehouse_id, sum(x.q)::numeric
  from (
    select m.product_id, m.to_warehouse_id as warehouse_id, m.quantity as q
    from public.stock_movements m
    where m.organization_id = public.auth_org_id() and m.to_warehouse_id is not null
    union all
    select m.product_id, m.from_warehouse_id, -m.quantity
    from public.stock_movements m
    where m.organization_id = public.auth_org_id() and m.from_warehouse_id is not null
  ) x
  group by x.product_id, x.warehouse_id
$$;

create or replace function public._stock_of(p_product uuid, p_warehouse uuid)
returns numeric language sql stable set search_path = public as $$
  select coalesce(sum(case when m.to_warehouse_id = p_warehouse then m.quantity else 0 end), 0)
       - coalesce(sum(case when m.from_warehouse_id = p_warehouse then m.quantity else 0 end), 0)
  from public.stock_movements m
  where m.product_id = p_product
    and (m.to_warehouse_id = p_warehouse or m.from_warehouse_id = p_warehouse)
$$;

-- Inserimento di UN movimento con tutte le verifiche. Uso interno (non esposta).
create or replace function public._post_movement(p_org uuid, m jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_key       text    := m->>'operation_key';
  v_type      text    := m->>'type';
  v_qty       numeric := (m->>'quantity')::numeric;
  v_product   uuid    := (m->>'product_id')::uuid;
  v_from      uuid    := nullif(m->>'from_warehouse_id', '')::uuid;
  v_to        uuid    := nullif(m->>'to_warehouse_id', '')::uuid;
  v_site      uuid    := nullif(m->>'site_id', '')::uuid;
  v_supplier  uuid    := nullif(m->>'supplier_id', '')::uuid;
  v_existing  uuid;
  v_id        uuid;
  v_unit      text;
  v_unit_cost numeric;
  v_min       numeric;
  v_name      text;
  v_available numeric;
  v_total     numeric;
begin
  if v_key is null or length(v_key) = 0 then
    raise exception 'Chiave operazione mancante';
  end if;

  -- 1) Idempotenza
  select id into v_existing from public.stock_movements where organization_id = p_org and operation_key = v_key;
  if v_existing is not null then
    return v_existing;
  end if;

  if v_qty is null or v_qty <= 0 then
    raise exception 'La quantità deve essere maggiore di zero';
  end if;

  -- 2) Regole strutturali per tipo di movimento
  if v_type in ('carico_iniziale', 'acquisto', 'reso_cantiere') and (v_to is null or v_from is not null) then
    raise exception 'Movimento %: indicare solo il magazzino di destinazione', v_type;
  elsif v_type in ('scarico_cantiere', 'reso_fornitore') and (v_from is null or v_to is not null) then
    raise exception 'Movimento %: indicare solo il magazzino di prelievo', v_type;
  elsif v_type = 'trasferimento' and (v_from is null or v_to is null or v_from = v_to) then
    raise exception 'Trasferimento: indicare due magazzini diversi';
  elsif v_type = 'rettifica' and ((v_from is null) = (v_to is null)) then
    raise exception 'Rettifica: indicare un solo magazzino';
  end if;
  if v_type in ('scarico_cantiere', 'reso_cantiere') and v_site is null then
    raise exception 'Indicare il cantiere';
  end if;
  if v_type = 'rettifica' and length(trim(coalesce(m->>'reason', ''))) = 0 then
    raise exception 'La rettifica richiede una motivazione';
  end if;

  -- 3) Blocco del prodotto: serializza i movimenti concorrenti sullo stesso articolo
  select unit, unit_cost, min_stock, name into v_unit, v_unit_cost, v_min, v_name
  from public.products where id = v_product and organization_id = p_org
  for update;
  if not found then
    raise exception 'Prodotto non trovato';
  end if;
  if v_unit in ('pz', 'sacchi', 'conf') and v_qty <> trunc(v_qty) then
    raise exception 'Per l''unità "%" la quantità deve essere intera', v_unit;
  end if;
  if v_from is not null and not exists (select 1 from public.warehouses where id = v_from and organization_id = p_org) then
    raise exception 'Magazzino di prelievo non valido';
  end if;
  if v_to is not null and not exists (select 1 from public.warehouses where id = v_to and organization_id = p_org) then
    raise exception 'Magazzino di destinazione non valido';
  end if;
  if v_site is not null and not exists (select 1 from public.sites where id = v_site and organization_id = p_org) then
    raise exception 'Cantiere non valido';
  end if;

  -- 4) Mai giacenza negativa
  if v_from is not null then
    v_available := public._stock_of(v_product, v_from);
    if v_available < v_qty then
      raise exception 'Giacenza insufficiente per "%": disponibili %, richiesti %', v_name, v_available, v_qty;
    end if;
  end if;

  insert into public.stock_movements (
    organization_id, product_id, quantity, type, occurred_at, user_id, from_warehouse_id, to_warehouse_id,
    site_id, supplier_id, reason, document_ref, unit_cost, source_type, source_id, operation_key
  ) values (
    p_org, v_product, v_qty, v_type, coalesce((m->>'occurred_at')::timestamptz, now()),
    coalesce(nullif(m->>'user_id', '')::uuid, public.auth_profile_id()), v_from, v_to, v_site, v_supplier,
    coalesce(m->>'reason', ''), coalesce(m->>'document_ref', ''),
    coalesce((m->>'unit_cost')::numeric, v_unit_cost), coalesce(m->>'source_type', 'manuale'),
    nullif(m->>'source_id', '')::uuid, v_key
  ) returning id into v_id;

  -- 5) Avviso di scorta bassa (una notifica al giorno per prodotto)
  select coalesce(sum(case when to_warehouse_id is not null then quantity else 0 end), 0)
       - coalesce(sum(case when from_warehouse_id is not null then quantity else 0 end), 0)
    into v_total
  from public.stock_movements where product_id = v_product;
  if v_min > 0 and v_total < v_min then
    insert into public.notifications (organization_id, type, title, message, href, audience, dedupe_key)
    values (p_org, 'scorta_bassa', format('Scorta bassa: %s', v_name),
            format('Giacenza totale %s, scorta minima %s', v_total, v_min),
            format('/magazzino/%s', v_product), array['admin'],
            format('scorta_bassa:%s:%s', v_product, to_char(now(), 'YYYY-MM-DD')))
    on conflict (organization_id, dedupe_key) do nothing;
  end if;

  return v_id;
end $$;

-- -----------------------------------------------------------------------------
-- RPC: movimento manuale / consumo
-- -----------------------------------------------------------------------------

create or replace function public.register_stock_movement(p_movement jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_role text := public.auth_role();
  v_type text := p_movement->>'type';
  v_site uuid := nullif(p_movement->>'site_id', '')::uuid;
  v_id   uuid;
  v_m    jsonb;
begin
  if v_org is null then
    raise exception 'Utente non autenticato o profilo non attivo';
  end if;
  if v_role = 'admin' then
    v_m := p_movement || jsonb_build_object('source_type', 'manuale');
  elsif v_role in ('capocantiere', 'operaio') then
    -- Sul campo: solo scarichi verso un cantiere accessibile (e resi per il capocantiere)
    if not (v_type = 'scarico_cantiere' or (v_role = 'capocantiere' and v_type = 'reso_cantiere'))
       or v_site is null or not public.can_access_site(v_site) then
      raise exception 'Operazione di magazzino non consentita per il tuo ruolo';
    end if;
    v_m := p_movement || jsonb_build_object('source_type', 'consumo');
  else
    raise exception 'Operazione non consentita';
  end if;

  v_m := v_m || jsonb_build_object('user_id', public.auth_profile_id())
             - 'occurred_at' - 'source_id';
  v_id := public._post_movement(v_org, v_m);
  perform public.write_audit(v_org, 'magazzino.movimento', 'stock_movement', v_id,
                             format('Movimento %s di %s', v_type, p_movement->>'quantity'), p_movement);
  return v_id;
end $$;

-- -----------------------------------------------------------------------------
-- RPC: invio rapportino (scarichi di magazzino + cambio stato, atomico)
-- -----------------------------------------------------------------------------

create or replace function public.submit_daily_report(p_report uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  r         public.daily_reports;
  line      public.daily_report_materials;
  v_key     text;
  v_mv      uuid;
  v_created integer := 0;
  v_existed boolean;
  v_site    text;
begin
  select * into r from public.daily_reports where id = p_report for update;
  if not found or r.organization_id is distinct from public.auth_org_id() then
    raise exception 'Rapportino non trovato';
  end if;
  if r.author_id is distinct from public.auth_profile_id() and not public.has_role('admin') then
    raise exception 'Solo l''autore può inviare il rapportino';
  end if;
  if r.status not in ('bozza', 'respinto') then
    raise exception 'Il rapportino è già stato inviato';
  end if;
  if not public.can_access_site(r.site_id) then
    raise exception 'Cantiere non accessibile';
  end if;
  if not exists (select 1 from public.daily_report_workers where report_id = r.id) then
    raise exception 'Indica almeno una persona presente';
  end if;
  if not exists (select 1 from public.daily_report_works where report_id = r.id and length(trim(description)) > 0) then
    raise exception 'Descrivi almeno una lavorazione svolta';
  end if;

  for line in
    select * from public.daily_report_materials
    where report_id = r.id and source = 'magazzino' and movement_id is null
    order by id
  loop
    if line.warehouse_id is null then
      raise exception 'Indica il magazzino di prelievo per ogni materiale';
    end if;
    v_key := format('report:%s:line:%s', r.id, line.id);
    v_existed := exists (select 1 from public.stock_movements where organization_id = r.organization_id and operation_key = v_key);
    v_mv := public._post_movement(r.organization_id, jsonb_build_object(
      'product_id', line.product_id, 'quantity', line.quantity, 'type', 'scarico_cantiere',
      'from_warehouse_id', line.warehouse_id, 'site_id', r.site_id,
      'reason', format('Materiali da rapportino %s', r.number), 'document_ref', r.number,
      'source_type', 'rapportino', 'source_id', r.id, 'operation_key', v_key));
    update public.daily_report_materials set movement_id = v_mv where id = line.id;
    if not v_existed then v_created := v_created + 1; end if;
  end loop;

  update public.daily_reports
     set status = 'inviato', rejection_reason = '', submitted_at = now()
   where id = r.id;

  select name into v_site from public.sites where id = r.site_id;
  insert into public.notifications (organization_id, type, title, message, href, audience, site_id)
  values (r.organization_id, 'nuovo_rapportino', format('Nuovo rapportino %s', r.number),
          format('%s · %s scarichi di magazzino', v_site, v_created), format('/rapportini/%s', r.id),
          array['admin'], r.site_id);
  perform public.write_audit(r.organization_id, 'rapportino.inviato', 'daily_report', r.id,
                             format('Inviato il rapportino %s (%s scarichi)', r.number, v_created));
  return v_created;
end $$;

-- RPC: revisione del titolare ('revisione' | 'approva' | 'respingi')
create or replace function public.review_daily_report(p_report uuid, p_decision text, p_reason text default '')
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.daily_reports;
begin
  if not public.has_role('admin') then
    raise exception 'Solo il titolare può revisionare i rapportini';
  end if;
  select * into r from public.daily_reports where id = p_report and organization_id = public.auth_org_id() for update;
  if not found then
    raise exception 'Rapportino non trovato';
  end if;
  if r.status not in ('inviato', 'da_revisionare') then
    raise exception 'Il rapportino non è in attesa di revisione';
  end if;

  if p_decision = 'revisione' then
    if r.status <> 'inviato' then raise exception 'Già in revisione'; end if;
    update public.daily_reports set status = 'da_revisionare' where id = r.id;
  elsif p_decision = 'approva' then
    update public.daily_reports set status = 'approvato', reviewed_at = now(), reviewed_by = public.auth_profile_id() where id = r.id;
    insert into public.notifications (organization_id, type, title, message, href, audience, site_id)
    values (r.organization_id, 'rapportino_esito', format('Rapportino %s approvato', r.number), '', format('/rapportini/%s', r.id), array['capocantiere'], r.site_id);
  elsif p_decision = 'respingi' then
    if length(trim(coalesce(p_reason, ''))) < 5 then
      raise exception 'Indica una motivazione (almeno 5 caratteri)';
    end if;
    update public.daily_reports
       set status = 'respinto', rejection_reason = trim(p_reason), reviewed_at = now(), reviewed_by = public.auth_profile_id()
     where id = r.id;
    insert into public.notifications (organization_id, type, title, message, href, audience, site_id)
    values (r.organization_id, 'rapportino_esito', format('Rapportino %s respinto', r.number), trim(p_reason), format('/rapportini/%s', r.id), array['capocantiere'], r.site_id);
  else
    raise exception 'Decisione non valida';
  end if;
  perform public.write_audit(r.organization_id, 'rapportino.' || p_decision, 'daily_report', r.id, format('Rapportino %s: %s', r.number, p_decision));
end $$;

-- -----------------------------------------------------------------------------
-- RPC: stato cantiere (capocantiere sui propri cantieri) e avanzamento attività
-- -----------------------------------------------------------------------------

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

create or replace function public.update_activity_progress(p_activity uuid, p_status text, p_progress integer, p_add_hours numeric default 0)
returns void language plpgsql security definer set search_path = public as $$
declare
  a public.activities;
  v_status text := p_status;
  v_progress integer := p_progress;
begin
  select * into a from public.activities where id = p_activity and organization_id = public.auth_org_id() for update;
  if not found or not public.can_access_site(a.site_id) then
    raise exception 'Attività non accessibile';
  end if;
  if public.has_role('operaio') and a.assignee_id is distinct from public.auth_employee_id() then
    raise exception 'Puoi aggiornare solo le attività assegnate a te';
  end if;
  if p_progress < 0 or p_progress > 100 or coalesce(p_add_hours, 0) < 0 or coalesce(p_add_hours, 0) > 24 then
    raise exception 'Valori non validi';
  end if;
  if v_status = 'completata' then v_progress := 100; end if;
  if v_progress = 100 and v_status <> 'bloccata' then v_status := 'completata'; end if;
  update public.activities
     set status = v_status, progress = v_progress, actual_hours = actual_hours + coalesce(p_add_hours, 0)
   where id = a.id;
  perform public.write_audit(a.organization_id, 'attivita.avanzamento', 'activity', a.id, format('%s: %s, %s%%', a.title, v_status, v_progress));
end $$;

-- -----------------------------------------------------------------------------
-- RPC: consegna di una richiesta materiali (anche parziale)
-- L'APPROVAZIONE non genera movimenti: lo scarico avviene solo qui.
-- -----------------------------------------------------------------------------

create or replace function public.deliver_material_request(
  p_request uuid, p_warehouse uuid, p_lines jsonb, p_note text, p_operation_key text
) returns integer language plpgsql security definer set search_path = public as $$
declare
  r           public.material_requests;
  it          public.material_request_items;
  v_line      jsonb;
  v_qty       numeric;
  v_delivery  uuid;
  v_mv        uuid;
  v_count     integer := 0;
  v_open      integer;
begin
  if not public.has_role('admin') then
    raise exception 'Solo il titolare (o il magazzino) può registrare le consegne';
  end if;
  if coalesce(p_operation_key, '') = '' then
    raise exception 'Chiave operazione mancante';
  end if;
  select * into r from public.material_requests where id = p_request and organization_id = public.auth_org_id() for update;
  if not found then
    raise exception 'Richiesta non trovata';
  end if;
  -- Idempotenza a livello di consegna
  if exists (select 1 from public.stock_movements
             where organization_id = r.organization_id
               and operation_key like format('request:%s:delivery:%s:%%', r.id, p_operation_key)) then
    return 0;
  end if;
  if r.status not in ('approvata', 'in_ordine', 'parzialmente_consegnata') then
    raise exception 'La richiesta deve essere approvata prima della consegna';
  end if;

  insert into public.material_request_deliveries (request_id, organization_id, warehouse_id, user_id, note)
  values (r.id, r.organization_id, p_warehouse, public.auth_profile_id(), coalesce(p_note, ''))
  returning id into v_delivery;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_qty := (v_line->>'quantity')::numeric;
    continue when v_qty is null or v_qty = 0;
    select * into it from public.material_request_items
     where id = (v_line->>'item_id')::uuid and request_id = r.id for update;
    if not found then
      raise exception 'Riga della richiesta non valida';
    end if;
    if v_qty < 0 or it.quantity_delivered + v_qty > coalesce(it.quantity_approved, it.quantity_requested) then
      raise exception 'Quantità consegnata superiore a quella approvata';
    end if;
    v_mv := public._post_movement(r.organization_id, jsonb_build_object(
      'product_id', it.product_id, 'quantity', v_qty, 'type', 'scarico_cantiere',
      'from_warehouse_id', p_warehouse, 'site_id', r.site_id,
      'reason', format('Consegna richiesta %s', r.number), 'document_ref', r.number,
      'source_type', 'richiesta', 'source_id', r.id,
      'operation_key', format('request:%s:delivery:%s:%s', r.id, p_operation_key, it.id)));
    insert into public.material_request_delivery_lines (delivery_id, item_id, organization_id, quantity, movement_id)
    values (v_delivery, it.id, r.organization_id, v_qty, v_mv);
    update public.material_request_items set quantity_delivered = quantity_delivered + v_qty where id = it.id;
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    raise exception 'Indica almeno una quantità da consegnare';
  end if;

  select count(*) into v_open from public.material_request_items
   where request_id = r.id and quantity_delivered < coalesce(quantity_approved, quantity_requested);
  update public.material_requests
     set status = case when v_open = 0 then 'consegnata' else 'parzialmente_consegnata' end
   where id = r.id;
  insert into public.procurement_events (organization_id, request_id, user_id, label)
  values (r.organization_id, r.id, public.auth_profile_id(), format('Consegna registrata (%s righe)', v_count));
  perform public.write_audit(r.organization_id, 'richiesta.consegna', 'material_request', r.id, format('Consegna richiesta %s', r.number));
  return v_count;
end $$;

-- -----------------------------------------------------------------------------
-- RPC: ricevimento merce da ordine fornitore (carico in magazzino)
-- Nessun invio reale dell'ordine al fornitore è previsto dalla piattaforma.
-- -----------------------------------------------------------------------------

create or replace function public.receive_purchase_order(
  p_order uuid, p_warehouse uuid, p_ddt text, p_lines jsonb, p_note text, p_operation_key text
) returns integer language plpgsql security definer set search_path = public as $$
declare
  o          public.purchase_orders;
  it         public.purchase_order_items;
  v_line     jsonb;
  v_qty      numeric;
  v_delivery uuid;
  v_mv       uuid;
  v_count    integer := 0;
  v_open     integer;
begin
  if not public.has_role('admin') then
    raise exception 'Solo il titolare può registrare il ricevimento merce';
  end if;
  if coalesce(p_operation_key, '') = '' then
    raise exception 'Chiave operazione mancante';
  end if;
  select * into o from public.purchase_orders where id = p_order and organization_id = public.auth_org_id() for update;
  if not found then
    raise exception 'Ordine non trovato';
  end if;
  if exists (select 1 from public.stock_movements
             where organization_id = o.organization_id
               and operation_key like format('order:%s:delivery:%s:%%', o.id, p_operation_key)) then
    return 0;
  end if;
  if o.status not in ('inviato', 'confermato', 'parzialmente_consegnato') then
    raise exception 'L''ordine non è in attesa di consegna';
  end if;

  insert into public.purchase_order_deliveries (order_id, organization_id, ddt_number, warehouse_id, user_id, note)
  values (o.id, o.organization_id, coalesce(p_ddt, ''), p_warehouse, public.auth_profile_id(), coalesce(p_note, ''))
  returning id into v_delivery;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_qty := (v_line->>'quantity')::numeric;
    continue when v_qty is null or v_qty = 0;
    select * into it from public.purchase_order_items
     where id = (v_line->>'item_id')::uuid and order_id = o.id for update;
    if not found then
      raise exception 'Riga dell''ordine non valida';
    end if;
    if v_qty < 0 or it.quantity_received + v_qty > it.quantity then
      raise exception 'Quantità ricevuta superiore a quella ordinata';
    end if;
    v_mv := public._post_movement(o.organization_id, jsonb_build_object(
      'product_id', it.product_id, 'quantity', v_qty, 'type', 'acquisto',
      'to_warehouse_id', p_warehouse, 'supplier_id', o.supplier_id, 'unit_cost', it.unit_price,
      'reason', format('Ricevimento ordine %s', o.number), 'document_ref', coalesce(nullif(p_ddt, ''), o.number),
      'source_type', 'ordine', 'source_id', o.id,
      'operation_key', format('order:%s:delivery:%s:%s', o.id, p_operation_key, it.id)));
    insert into public.purchase_order_delivery_lines (delivery_id, item_id, organization_id, quantity, movement_id)
    values (v_delivery, it.id, o.organization_id, v_qty, v_mv);
    update public.purchase_order_items set quantity_received = quantity_received + v_qty where id = it.id;
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    raise exception 'Indica almeno una quantità ricevuta';
  end if;

  select count(*) into v_open from public.purchase_order_items where order_id = o.id and quantity_received < quantity;
  update public.purchase_orders
     set status = case when v_open = 0 then 'consegnato' else 'parzialmente_consegnato' end
   where id = o.id;
  insert into public.procurement_events (organization_id, order_id, user_id, label)
  values (o.organization_id, o.id, public.auth_profile_id(), format('Merce ricevuta, DDT %s', coalesce(nullif(p_ddt, ''), '—')));
  perform public.write_audit(o.organization_id, 'ordine.ricevimento', 'purchase_order', o.id, format('Ricevimento ordine %s', o.number));
  return v_count;
end $$;

-- -----------------------------------------------------------------------------
-- Permessi di esecuzione
-- -----------------------------------------------------------------------------

revoke all on function
  public.write_audit(uuid, text, text, uuid, text, jsonb),
  public.next_document_number(uuid, text, text),
  public._stock_of(uuid, uuid),
  public._post_movement(uuid, jsonb)
from public, anon, authenticated;

revoke all on function
  public.stock_levels(),
  public.register_stock_movement(jsonb),
  public.submit_daily_report(uuid),
  public.review_daily_report(uuid, text, text),
  public.update_site_status(uuid, text, integer),
  public.update_activity_progress(uuid, text, integer, numeric),
  public.deliver_material_request(uuid, uuid, jsonb, text, text),
  public.receive_purchase_order(uuid, uuid, text, jsonb, text, text)
from public, anon;

grant execute on function
  public.stock_levels(),
  public.register_stock_movement(jsonb),
  public.submit_daily_report(uuid),
  public.review_daily_report(uuid, text, text),
  public.update_site_status(uuid, text, integer),
  public.update_activity_progress(uuid, text, integer, numeric),
  public.deliver_material_request(uuid, uuid, jsonb, text, text),
  public.receive_purchase_order(uuid, uuid, text, jsonb, text, text)
to authenticated;
