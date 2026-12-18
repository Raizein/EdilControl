-- =============================================================================
-- Rollback della 0029 (API ERP: disponibilità, scarico da furgone, origine ERP)
-- =============================================================================
-- Da eseguire a mano SOLO se serve tornare alla 0027/0028. Non è una migrazione.
-- Si rifiuta se esistono dati che solo la 0029 sa spiegare: scarichi ERP «furgone»/«auto»
-- o operazioni con origine ERP (il registro non si cancella mai).
-- Ripristina le definizioni della 0027 di _api_consume, _api_consume_result e api_v1_scarichi.
-- =============================================================================
begin;
do $$
begin
  if exists (select 1 from public.api_scarichi where warehouse in ('furgone', 'auto') or warehouse_id is not null)
     or exists (select 1 from public.stock_operations where origin <> 'app' or erp is not null) then
    raise exception 'rollback 0029 rifiutato: esistono scarichi o operazioni registrati con la 0029';
  end if;
end $$;

drop function if exists public.api_v1_disponibilita(text, text, text);
drop function if exists public._api_operator_sources(uuid, uuid, uuid, uuid);
drop function if exists public._api_wh_label(text, text);
drop function if exists public._api_fail_sources(text, jsonb);

alter table public.stock_operations drop constraint if exists stock_operations_erp_check;
alter table public.stock_operations drop constraint if exists stock_operations_origin_check;
alter table public.stock_operations drop column if exists erp;
alter table public.stock_operations drop column if exists origin;
alter table public.api_scarichi drop column if exists warehouse_id;
alter table public.api_scarichi drop constraint api_scarichi_warehouse_check;
alter table public.api_scarichi add constraint api_scarichi_warehouse_check check (warehouse in ('centrale', 'commessa'));

-- Definizioni della 0027 (copiate senza modifiche).
create or replace function public._api_consume(p_org uuid, p_key_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_event    text;
  v_product  uuid;
  v_qty      numeric;
  v_site_cd  text;
  v_op_cd    text;
  v_wh_kind  text;
  v_at       timestamptz;
  x          public.api_scarichi;
  s          public.sites;
  e          public.employees;
  pr         public.products;
  wm         public.warehouses;
  wt         public.warehouses;
  v_avail    numeric;
  v_base     text;
  v_aff_id   uuid;
  v_con_id   uuid;
  v_aff_num  text;
  v_con_num  text;
  v_mv       uuid;
  v_reason   text;
-- Prima istruzione: chi muove giacenza prende il lock dell'azienda.
begin
  perform pg_advisory_xact_lock(hashtext('mov:' || p_org::text));

  if p is null or jsonb_typeof(p) <> 'object' then
    perform public._fail('EC_DATI', 'corpo della richiesta non valido');
  end if;
  v_event := p->>'event_id';
  if v_event is null or v_event !~ '^[A-Za-z0-9._:-]{1,100}$' then
    perform public._fail('EC_DATI', 'event_id: 1-100 caratteri tra lettere, cifre, punto, trattino, due punti e trattino basso');
  end if;
  if jsonb_typeof(p->'quantity') is distinct from 'number' then
    perform public._fail('EC_DATI', 'quantity: numero maggiore di zero');
  end if;
  v_qty := public._as_qty(p->>'quantity');
  v_product := public._as_uuid(p->>'product_id', 'product_id');
  if v_product is null then perform public._fail('EC_DATI', 'product_id mancante'); end if;
  v_site_cd := upper(trim(coalesce(p->>'site_code', '')));
  v_op_cd := upper(trim(coalesce(p->>'operator_code', '')));
  if v_site_cd !~ '^[A-Z0-9._-]{1,30}$' then perform public._fail('EC_DATI', 'site_code non valido'); end if;
  if v_op_cd !~ '^[A-Z0-9._-]{1,30}$' then perform public._fail('EC_DATI', 'operator_code non valido'); end if;
  v_wh_kind := p->>'warehouse';
  if v_wh_kind is null or v_wh_kind not in ('centrale', 'commessa') then
    perform public._fail('EC_DATI', 'warehouse: «centrale» o «commessa»');
  end if;
  begin
    v_at := (p->>'occurred_at')::timestamptz;
  exception when others then
    v_at := null;
  end;
  if v_at is null or (p->>'occurred_at') !~ '^\d{4}-\d{2}-\d{2}T' then
    perform public._fail('EC_DATI', 'occurred_at: data e ora ISO 8601 con fuso (es. 2026-12-16T10:30:00+01:00)');
  end if;
  if v_at > now() + interval '5 minutes' then
    perform public._fail('EC_DATI', 'occurred_at nel futuro');
  end if;

  -- Idempotenza: organizzazione + event_id. Stesso contenuto → stesso risultato.
  select * into x from public.api_scarichi where organization_id = p_org and event_id = v_event;
  if found then
    if x.product_id <> v_product or x.quantity <> v_qty or x.site_code <> v_site_cd or x.operator_code <> v_op_cd
       or x.warehouse <> v_wh_kind or x.occurred_at <> v_at then
      perform public._fail('EC_CHIAVE', 'event_id già usato con dati diversi: nulla è stato modificato');
    end if;
    return public._api_consume_result(x, true);
  end if;

  select * into pr from public.products where id = v_product and organization_id = p_org;
  if not found then perform public._fail('EC_NONTROVATO', 'articolo non trovato'); end if;
  select * into s from public.sites where organization_id = p_org and erp_code = v_site_cd and deleted_at is null;
  if not found then perform public._fail('EC_NONTROVATO', 'nessun cantiere con questo site_code'); end if;
  select * into e from public.employees where organization_id = p_org and erp_code = v_op_cd;
  if not found then perform public._fail('EC_NONTROVATO', 'nessuna persona con questo operator_code'); end if;
  if e.status = 'non_attivo' then perform public._fail('EC_STATO', 'la persona indicata non è attiva'); end if;
  if s.status = 'archiviato' then
    perform public._fail('EC_STATO', 'il cantiere è archiviato: non puoi registrare movimenti di magazzino');
  end if;

  -- Magazzino di cantiere (creato dal server se manca, come nel consumo dell'app).
  select * into wt from public.warehouses where id = public._site_warehouse(p_org, s.id);
  if not wt.active then perform public._fail('EC_STATO', format('%s è chiuso', wt.name)); end if;
  if not public._consume_allowed(p_org, s.id, wt.id, 'consumo', null, 'admin', null) then
    perform public._fail('EC_DATI', format('il materiale di %s si usa solo nel suo cantiere', wt.name));
  end if;
  perform public._lock_products(p_org, array[v_product]);

  if v_wh_kind = 'centrale' then
    select * into wm from public.warehouses where organization_id = p_org and kind = 'principale' and active;
    if not found then perform public._fail('EC_STATO', 'nessun magazzino principale attivo'); end if;
    if wt.responsible_employee_id is null then
      perform public._fail('EC_DATI', format('%s non ha un responsabile', wt.name));
    end if;
    v_avail := public._stock_of(v_product, wm.id);
    if v_avail < v_qty then
      perform public._api_fail_stock(format('giacenza insufficiente per «%s» in %s', pr.name, wm.name), v_avail);
    end if;
  else
    v_avail := public._stock_of(v_product, wt.id);
    if v_avail < v_qty then
      perform public._api_fail_stock(format('giacenza insufficiente per «%s» in %s', pr.name, wt.name), v_avail);
    end if;
  end if;

  v_base := 'erp:' || v_event;
  v_reason := left('Scarico da ERP ' || v_event, 500);
  if v_wh_kind = 'centrale' then
    v_aff_num := public.next_document_number(p_org, 'operazioni', 'MOV');
    insert into public.stock_operations (organization_id, number, kind, from_warehouse_id, to_warehouse_id, site_id, supplier_id,
                                         employee_id, plate_snapshot, note, reason, document_ref, user_id, operation_key,
                                         occurred_at, client_recorded_at)
    values (p_org, v_aff_num, 'affidamento', wm.id, wt.id, wt.site_id, null, wt.responsible_employee_id, null, 'da ERP', v_reason,
            v_event, null, v_base || ':aff', now(), v_at)
    returning id into v_aff_id;
    perform public._post_movement(p_org, jsonb_build_object(
      'product_id', v_product, 'quantity', v_qty, 'type', 'affidamento',
      'from_warehouse_id', wm.id, 'to_warehouse_id', wt.id, 'site_id', wt.site_id,
      'employee_id', wt.responsible_employee_id, 'operation_id', v_aff_id,
      'reason', v_reason, 'document_ref', v_aff_num, 'source_type', 'operazione', 'source_id', v_aff_id,
      'operation_key', v_base || ':aff:line:1', 'client_recorded_at', v_at));
  end if;

  v_con_num := public.next_document_number(p_org, 'operazioni', 'MOV');
  insert into public.stock_operations (organization_id, number, kind, from_warehouse_id, to_warehouse_id, site_id, supplier_id,
                                       employee_id, plate_snapshot, note, reason, document_ref, user_id, operation_key,
                                       occurred_at, client_recorded_at)
  values (p_org, v_con_num, 'consumo', wt.id, null, s.id, null, e.id, null, 'da ERP', v_reason,
          v_event, null, v_base || ':con', now(), v_at)
  returning id into v_con_id;
  v_mv := public._post_movement(p_org, jsonb_build_object(
    'product_id', v_product, 'quantity', v_qty, 'type', 'scarico_cantiere',
    'from_warehouse_id', wt.id, 'site_id', s.id, 'employee_id', e.id, 'operation_id', v_con_id,
    'reason', v_reason, 'document_ref', v_con_num, 'source_type', 'operazione', 'source_id', v_con_id,
    'operation_key', v_base || ':con:line:1', 'client_recorded_at', v_at));

  insert into public.api_scarichi (organization_id, event_id, product_id, quantity, site_code, operator_code, warehouse,
                                   occurred_at, site_id, employee_id, affidamento_id, consumo_id, key_id)
  values (p_org, v_event, v_product, v_qty, v_site_cd, v_op_cd, v_wh_kind, v_at, s.id, e.id, v_aff_id, v_con_id, p_key_id)
  returning * into x;
  perform public.write_audit(p_org, 'api.scarico', 'stock_operation', v_con_id,
    format('Scarico da ERP %s: %s %s di «%s» su %s', v_con_num, v_qty, pr.unit, pr.name, s.name),
    jsonb_build_object('event_id', v_event, 'warehouse', v_wh_kind, 'affidamento', v_aff_id, 'key_id', p_key_id));
  return public._api_consume_result(x, false);
end $$;

create or replace function public._api_consume_result(x public.api_scarichi, p_duplicate boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('event_id', x.event_id, 'duplicate', p_duplicate,
    'operation_id', x.consumo_id, 'number', (select number from public.stock_operations where id = x.consumo_id),
    'affidamento_id', x.affidamento_id,
    'movements', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'seq', m.seq, 'type', m.type, 'quantity', m.quantity,
                                     'from_warehouse_id', m.from_warehouse_id, 'to_warehouse_id', m.to_warehouse_id) order by m.seq)
                             from public.stock_movements m
                            where m.organization_id = x.organization_id and m.operation_id in (x.consumo_id, x.affidamento_id)), '[]'::jsonb))
$$;

create or replace function public.api_v1_scarichi(p_key text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a        jsonb := public._api_auth(p_key, 'write', 'POST /scarichi');
  v_org    uuid;
  v_kid    uuid;
  v_event  text := case when jsonb_typeof(p) = 'object' then p->>'event_id' end;
  v_res    jsonb;
  v_status integer;
  v_code   text;
  v_msg    text;
  v_detail text;
  v_ec     text;
begin
  if not (a->>'ok')::boolean then return a->'response'; end if;
  v_org := (a->>'org')::uuid;
  v_kid := (a->>'key_id')::uuid;
  if not coalesce((select writes_enabled from public.api_settings where organization_id = v_org), false) then
    perform public._api_log(v_org, v_kid, 'POST /scarichi', 403, 'scritture_disabilitate', v_event);
    return public._api_response(403, 'scritture_disabilitate', 'gli scarichi dall''ERP non sono attivi per questa azienda');
  end if;
  begin
    v_res := public._api_consume(v_org, v_kid, p);
    v_status := case when (v_res->>'duplicate')::boolean then 200 else 201 end;
  exception when others then
    get stacked diagnostics v_msg = message_text, v_detail = pg_exception_detail;
    v_ec := substring(v_msg from '^(EC_[A-Z]+): ');
    v_msg := coalesce(substring(v_msg from '^EC_[A-Z]+: (.*)$'), 'errore interno');
    v_status := case v_ec when 'EC_NONTROVATO' then 404 when 'EC_CHIAVE' then 409 when 'EC_PERMESSO' then 403
                          when 'EC_DATI' then 422 when 'EC_STATO' then 422 when 'EC_GIACENZA' then 422 else 500 end;
    v_code := case v_ec when 'EC_NONTROVATO' then 'non_trovato' when 'EC_CHIAVE' then 'event_id_in_conflitto'
                        when 'EC_PERMESSO' then 'non_consentito' when 'EC_DATI' then 'dati_non_validi'
                        when 'EC_STATO' then 'stato_non_valido' when 'EC_GIACENZA' then 'giacenza_insufficiente' else 'errore_interno' end;
    if v_status = 500 then v_msg := 'errore interno: riprova più tardi con lo stesso event_id'; end if;
    perform public._api_log(v_org, v_kid, 'POST /scarichi', v_status, v_code, v_event);
    return public._api_response(v_status, v_code, v_msg,
      case when v_ec = 'EC_GIACENZA' and v_detail ~ '^-?[0-9]+(\.[0-9]+)?$'
           then jsonb_build_object('available', v_detail::numeric) else '{}'::jsonb end);
  end;
  perform public._api_log(v_org, v_kid, 'POST /scarichi', v_status, null, v_event);
  return jsonb_build_object('status', v_status, 'body', v_res);
end $$;


revoke all on function public._api_consume(uuid, uuid, jsonb), public._api_consume_result(public.api_scarichi, boolean)
  from public, anon, authenticated;
revoke all on function public.api_v1_scarichi(text, jsonb) from public, authenticated;
grant execute on function public.api_v1_scarichi(text, jsonb) to anon;
commit;
