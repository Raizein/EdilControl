-- =============================================================================
-- 0029 · API ERP: disponibilità per operatore, scarico da furgone/squadra, origine ERP
-- =============================================================================
-- 1. Difetto: il rifiuto «il materiale di  si usa solo nel suo cantiere» usciva senza nome.
--    _api_consume (0027) leggeva il magazzino di cantiere con
--      select * into wt from warehouses where id = _site_warehouse(...)
--    Se il magazzino non esisteva, _site_warehouse lo creava DENTRO quella query, ma la
--    SELECT esterna usa uno snapshot che non vede la riga nuova: wt restava tutto NULL,
--    _consume_allowed(NULL) = false e format('%s', NULL) = ''. Capitava soprattutto con
--    warehouse = «centrale» (materiale nel principale, magazzino di cantiere mai aperto).
--    Ora il server non crea più magazzini: legge solo quelli che esistono.
-- 2. GET /disponibilita: materiali con giacenza > 0 che l'operatore può usare nel cantiere,
--    con la stessa regola dei rapportini dell'operaio (_consume_allowed, ruolo «operaio»):
--      * furgone/squadra di cui l'operatore è responsabile;
--      * magazzino del cantiere, se l'operatore è assegnato al cantiere o ne è capocantiere.
-- 3. POST /scarichi: warehouse ∈ {commessa, furgone, auto} (default auto). «centrale» non è
--    più accettato (la regola esistente lo consente solo al titolare); il replay di un evento
--    «centrale» già registrato restituisce il risultato salvato senza ricalcolare nulla.
--    Rifiuto per giacenza: articolo, richiesti e dove si trova per quell'operatore.
-- 4. Origine sul registro: stock_operations.origin ('app'|'erp') e stock_operations.erp
--    (chiave, event_id, operatore, commessa, data dichiarata e di ricezione; nessun IP).
--    stock_operations è già immutabile (0006): le nuove colonne lo sono di conseguenza.
-- Lock «mov:<org>» prima di ogni insert (guardia 0028), _post_movement invariato.
-- Rollback: docs/rollback/0029_api_erp_disponibilita.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Schema
-- -----------------------------------------------------------------------------
alter table public.api_scarichi drop constraint api_scarichi_warehouse_check;
alter table public.api_scarichi add constraint api_scarichi_warehouse_check
  check (warehouse in ('centrale', 'commessa', 'furgone', 'auto'));
alter table public.api_scarichi add column warehouse_id uuid references public.warehouses(id) on delete restrict;

alter table public.stock_operations add column origin text not null default 'app';
alter table public.stock_operations add constraint stock_operations_origin_check check (origin in ('app', 'erp'));
alter table public.stock_operations add column erp jsonb;
alter table public.stock_operations add constraint stock_operations_erp_check
  check ((origin = 'erp') = (erp is not null) and (erp is null or jsonb_typeof(erp) = 'object'));
-- stock_operations ha il grant di lettura sull'intera tabella (0005): le nuove colonne sono leggibili
-- con la stessa policy (can_see_movement).

-- -----------------------------------------------------------------------------
-- 2. Fonti dell'operatore (regola dei rapportini, ruolo operaio)
-- -----------------------------------------------------------------------------
create or replace function public._api_operator_sources(p_org uuid, p_site uuid, p_emp uuid, p_product uuid default null)
returns table (warehouse_id uuid, warehouse_name text, warehouse_kind text, plate text, product_id uuid, available numeric)
language sql stable security definer set search_path = public as $$
  with allowed as (
    select w.id, w.name, w.kind, w.plate
      from public.warehouses w
     where w.organization_id = p_org and w.active and w.kind in ('furgone', 'squadra', 'cantiere')
       and public._consume_allowed(p_org, p_site, w.id, 'consumo', null, 'operaio', p_emp)
  ), stock as (
    select x.wh, x.pid, sum(x.q) as q from (
      select m.to_warehouse_id as wh, m.product_id as pid, m.quantity as q
        from public.stock_movements m join allowed a on a.id = m.to_warehouse_id
       where m.organization_id = p_org and (p_product is null or m.product_id = p_product)
      union all
      select m.from_warehouse_id, m.product_id, -m.quantity
        from public.stock_movements m join allowed a on a.id = m.from_warehouse_id
       where m.organization_id = p_org and (p_product is null or m.product_id = p_product)
    ) x group by x.wh, x.pid
  )
  select a.id, a.name, a.kind, a.plate, s.pid, s.q::numeric
    from allowed a join stock s on s.wh = a.id
   where s.q > 0
$$;

-- Etichetta leggibile di un magazzino per i messaggi («Furgone FUR-01 (XX000EC)»).
create or replace function public._api_wh_label(p_name text, p_plate text) returns text
language sql immutable set search_path = public as $$
  select p_name || case when coalesce(p_plate, '') <> '' and position(p_plate in p_name) = 0 then ' (' || p_plate || ')' else '' end
$$;

-- -----------------------------------------------------------------------------
-- 3. GET /disponibilita
-- -----------------------------------------------------------------------------
create or replace function public.api_v1_disponibilita(p_key text, p_site_code text, p_operator_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a         jsonb := public._api_auth(p_key, 'read', 'GET /disponibilita');
  v_org     uuid;
  v_kid     uuid;
  v_site_cd text := upper(trim(coalesce(p_site_code, '')));
  v_op_cd   text := upper(trim(coalesce(p_operator_code, '')));
  s         public.sites;
  e         public.employees;
  v_rows    jsonb;
begin
  if not (a->>'ok')::boolean then return a->'response'; end if;
  v_org := (a->>'org')::uuid;
  v_kid := (a->>'key_id')::uuid;
  if v_site_cd !~ '^[A-Z0-9._-]{1,30}$' or v_op_cd !~ '^[A-Z0-9._-]{1,30}$' then
    perform public._api_log(v_org, v_kid, 'GET /disponibilita', 422, 'dati_non_validi', null);
    return public._api_response(422, 'dati_non_validi', 'site_code e operator_code: 1-30 caratteri tra lettere, cifre, punto, trattino e trattino basso');
  end if;
  select * into s from public.sites where organization_id = v_org and erp_code = v_site_cd and deleted_at is null;
  if not found then
    perform public._api_log(v_org, v_kid, 'GET /disponibilita', 404, 'non_trovato', null);
    return public._api_response(404, 'non_trovato', 'nessun cantiere con questo site_code');
  end if;
  select * into e from public.employees where organization_id = v_org and erp_code = v_op_cd;
  if not found then
    perform public._api_log(v_org, v_kid, 'GET /disponibilita', 404, 'non_trovato', null);
    return public._api_response(404, 'non_trovato', 'nessuna persona con questo operator_code');
  end if;
  if e.status = 'non_attivo' then
    perform public._api_log(v_org, v_kid, 'GET /disponibilita', 422, 'stato_non_valido', null);
    return public._api_response(422, 'stato_non_valido', 'la persona indicata non è attiva');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'product_id', pr.id, 'sku', pr.sku, 'name', pr.name, 'unit', pr.unit, 'quantity', o.available,
           'source', jsonb_build_object('warehouse_id', o.warehouse_id, 'warehouse_name', o.warehouse_name,
                                        'kind', o.warehouse_kind, 'plate', nullif(o.plate, '')))
           order by pr.name, pr.id, (o.warehouse_kind = 'cantiere'), o.warehouse_name), '[]'::jsonb)
    into v_rows
    from public._api_operator_sources(v_org, s.id, e.id) o
    join public.products pr on pr.id = o.product_id and pr.organization_id = v_org;
  perform public._api_log(v_org, v_kid, 'GET /disponibilita', 200, null, null);
  return jsonb_build_object('status', 200, 'body', jsonb_build_object(
    'site_code', v_site_cd, 'operator_code', v_op_cd, 'as_of', now(), 'data', v_rows));
end $$;

-- -----------------------------------------------------------------------------
-- 4. Scarico dall'ERP
-- -----------------------------------------------------------------------------
-- Giacenza insufficiente con l'elenco delle fonti (nel detail, come JSON).
create or replace function public._api_fail_sources(p_message text, p_detail jsonb) returns void
language plpgsql set search_path = public as $$
begin
  raise exception using errcode = 'P0001', message = 'EC_GIACENZA: ' || p_message, detail = p_detail::text;
end $$;

-- p: { event_id, product_id, quantity, site_code, operator_code, warehouse?: commessa|furgone|auto, occurred_at }
--   commessa: magazzino del cantiere (l'operatore deve esservi assegnato o esserne capocantiere);
--   furgone : furgone o squadra di cui l'operatore è responsabile;
--   auto    : prima furgone/squadra, poi cantiere; a parità la giacenza maggiore. Un solo magazzino.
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
  src        record;
  v_all      jsonb;
  v_text     text;
  v_max      numeric;
  v_con_id   uuid;
  v_con_num  text;
  v_reason   text;
  v_key_name text;
  v_erp      jsonb;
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
  v_wh_kind := coalesce(p->>'warehouse', 'auto');
  if v_wh_kind not in ('centrale', 'commessa', 'furgone', 'auto') then
    perform public._fail('EC_DATI', 'warehouse: «commessa», «furgone» o «auto»');
  end if;
  begin
    v_at := (p->>'occurred_at')::timestamptz;
  exception when others then
    v_at := null;
  end;
  if v_at is null or (p->>'occurred_at') !~ '^\d{4}-\d{2}-\d{2}T' then
    perform public._fail('EC_DATI', 'occurred_at: data e ora ISO 8601 con fuso (es. 2026-12-16T10:30:00+01:00)');
  end if;

  -- Idempotenza: organizzazione + event_id. Stesso contenuto → stesso risultato salvato, senza
  -- ricalcolare la fonte (vale anche per gli eventi «centrale» registrati prima della 0029).
  select * into x from public.api_scarichi where organization_id = p_org and event_id = v_event;
  if found then
    if x.product_id <> v_product or x.quantity <> v_qty or x.site_code <> v_site_cd or x.operator_code <> v_op_cd
       or x.warehouse <> v_wh_kind or x.occurred_at <> v_at then
      perform public._fail('EC_CHIAVE', 'event_id già usato con dati diversi: nulla è stato modificato');
    end if;
    return public._api_consume_result(x, true);
  end if;

  if v_wh_kind = 'centrale' then
    perform public._fail('EC_DATI', 'warehouse «centrale» non è più accettato: dal magazzino principale non si scarica. Usa «commessa», «furgone» o «auto» (vedi GET /disponibilita)');
  end if;
  if v_at > now() + interval '5 minutes' then
    perform public._fail('EC_DATI', 'occurred_at nel futuro');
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
  if not pr.active then
    perform public._fail('EC_STATO', format('l''articolo «%s» è disattivato', pr.name));
  end if;

  perform public._lock_products(p_org, array[v_product]);

  -- Tutte le fonti dell'operatore per l'articolo (per il messaggio), poi la scelta.
  select coalesce(jsonb_agg(jsonb_build_object('warehouse_id', o.warehouse_id, 'warehouse_name', o.warehouse_name,
                    'kind', o.warehouse_kind, 'plate', nullif(o.plate, ''), 'available', o.available)
                    order by (o.warehouse_kind = 'cantiere'), o.available desc, o.warehouse_name), '[]'::jsonb),
         string_agg(format('%s (%s)', public._api_wh_label(o.warehouse_name, o.plate), trim_scale(o.available)), ', '
                    order by (o.warehouse_kind = 'cantiere'), o.available desc, o.warehouse_name),
         coalesce(max(o.available) filter (where v_wh_kind = 'auto'
                                              or (v_wh_kind = 'commessa' and o.warehouse_kind = 'cantiere')
                                              or (v_wh_kind = 'furgone' and o.warehouse_kind in ('furgone', 'squadra'))), 0)
    into v_all, v_text, v_max
    from public._api_operator_sources(p_org, s.id, e.id, v_product) o;

  select o.* into src
    from public._api_operator_sources(p_org, s.id, e.id, v_product) o
   where o.available >= v_qty
     and (v_wh_kind = 'auto'
          or (v_wh_kind = 'commessa' and o.warehouse_kind = 'cantiere')
          or (v_wh_kind = 'furgone' and o.warehouse_kind in ('furgone', 'squadra')))
   order by (o.warehouse_kind = 'cantiere'), o.available desc, o.warehouse_name
   limit 1;
  if not found then
    perform public._api_fail_sources(
      case when v_text is null then
        format('«%s» (%s) non è affidato a %s %s %s né disponibile nel magazzino del cantiere %s: richiesti %s %s. Affida il materiale dal magazzino (furgone o cantiere) e riprova con lo stesso event_id',
               pr.name, pr.sku, v_op_cd, e.first_name, e.last_name, s.name, trim_scale(v_qty), pr.unit)
      else
        format('«%s» (%s) per il cantiere %s: richiesti %s %s%s; disponibili per %s %s %s in: %s',
               pr.name, pr.sku, s.name, trim_scale(v_qty), pr.unit,
               case v_wh_kind when 'commessa' then ' dal magazzino del cantiere' when 'furgone' then ' da furgone o squadra' else '' end,
               v_op_cd, e.first_name, e.last_name, v_text)
      end,
      jsonb_build_object('available', v_max, 'product_id', pr.id, 'sku', pr.sku, 'sources', v_all));
  end if;

  select name into v_key_name from public.api_keys where id = p_key_id;
  v_erp := jsonb_build_object('source', 'erp', 'key_id', p_key_id, 'key_name', v_key_name, 'event_id', v_event,
    'operator_code', v_op_cd, 'operator_name', trim(e.first_name || ' ' || e.last_name), 'site_code', v_site_cd,
    'occurred_at', v_at, 'received_at', now());
  v_reason := left('Scarico da ERP ' || v_event, 500);
  v_con_num := public.next_document_number(p_org, 'operazioni', 'MOV');
  insert into public.stock_operations (organization_id, number, kind, from_warehouse_id, to_warehouse_id, site_id, supplier_id,
                                       employee_id, plate_snapshot, note, reason, document_ref, user_id, operation_key,
                                       occurred_at, client_recorded_at, origin, erp)
  values (p_org, v_con_num, 'consumo', src.warehouse_id, null, s.id, null, e.id, nullif(src.plate, ''), 'da ERP', v_reason,
          v_event, null, 'erp:' || v_event || ':con', now(), v_at, 'erp', v_erp)
  returning id into v_con_id;
  perform public._post_movement(p_org, jsonb_build_object(
    'product_id', v_product, 'quantity', v_qty, 'type', 'scarico_cantiere',
    'from_warehouse_id', src.warehouse_id, 'site_id', s.id, 'employee_id', e.id, 'operation_id', v_con_id,
    'reason', v_reason, 'document_ref', v_con_num, 'source_type', 'operazione', 'source_id', v_con_id,
    'operation_key', 'erp:' || v_event || ':con:line:1', 'client_recorded_at', v_at));

  insert into public.api_scarichi (organization_id, event_id, product_id, quantity, site_code, operator_code, warehouse,
                                   occurred_at, site_id, employee_id, affidamento_id, consumo_id, key_id, warehouse_id)
  values (p_org, v_event, v_product, v_qty, v_site_cd, v_op_cd, v_wh_kind, v_at, s.id, e.id, null, v_con_id, p_key_id, src.warehouse_id)
  returning * into x;
  perform public.write_audit(p_org, 'api.scarico', 'stock_operation', v_con_id,
    format('Scarico da ERP %s: %s %s di «%s» da %s su %s', v_con_num, trim_scale(v_qty), pr.unit, pr.name, src.warehouse_name, s.name),
    jsonb_build_object('event_id', v_event, 'warehouse', v_wh_kind, 'warehouse_id', src.warehouse_id, 'key_id', p_key_id));
  return public._api_consume_result(x, false);
end $$;

-- Risultato salvato (anche per il replay). L'origine viene dall'operazione; per gli eventi
-- registrati prima della 0029 (senza origine sull'operazione) dai dati di api_scarichi.
create or replace function public._api_consume_result(x public.api_scarichi, p_duplicate boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('event_id', x.event_id, 'duplicate', p_duplicate,
    'operation_id', x.consumo_id, 'number', (select number from public.stock_operations where id = x.consumo_id),
    'affidamento_id', x.affidamento_id, 'warehouse', x.warehouse,
    'warehouse_id', coalesce(x.warehouse_id, (select from_warehouse_id from public.stock_operations where id = x.consumo_id)),
    'origin', coalesce((select o.erp - 'key_id' from public.stock_operations o where o.id = x.consumo_id and o.erp is not null),
                       jsonb_build_object('source', 'erp', 'key_name', (select k.name from public.api_keys k where k.id = x.key_id),
                         'event_id', x.event_id, 'operator_code', x.operator_code,
                         'operator_name', (select trim(e.first_name || ' ' || e.last_name) from public.employees e where e.id = x.employee_id),
                         'site_code', x.site_code, 'occurred_at', x.occurred_at, 'received_at', x.created_at)),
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
  v_extra  jsonb := '{}'::jsonb;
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
    if v_ec = 'EC_GIACENZA' then
      if v_detail ~ '^-?[0-9]+(\.[0-9]+)?$' then
        v_extra := jsonb_build_object('available', v_detail::numeric);
      elsif left(coalesce(v_detail, ''), 1) = '{' then
        begin
          v_extra := v_detail::jsonb;
        exception when others then
          v_extra := '{}'::jsonb;
        end;
      end if;
    end if;
    perform public._api_log(v_org, v_kid, 'POST /scarichi', v_status, v_code, v_event);
    return public._api_response(v_status, v_code, v_msg, v_extra);
  end;
  perform public._api_log(v_org, v_kid, 'POST /scarichi', v_status, null, v_event);
  return jsonb_build_object('status', v_status, 'body', v_res);
end $$;

-- -----------------------------------------------------------------------------
-- 5. Permessi
-- -----------------------------------------------------------------------------
revoke all on function public._api_operator_sources(uuid, uuid, uuid, uuid), public._api_wh_label(text, text),
  public._api_fail_sources(text, jsonb), public._api_consume(uuid, uuid, jsonb),
  public._api_consume_result(public.api_scarichi, boolean)
  from public, anon, authenticated;
revoke all on function public.api_v1_disponibilita(text, text, text), public.api_v1_scarichi(text, jsonb) from public, authenticated;
grant execute on function public.api_v1_disponibilita(text, text, text), public.api_v1_scarichi(text, jsonb) to anon;

do $$
begin
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
               and p.proname in ('_api_operator_sources', '_api_wh_label', '_api_fail_sources', '_api_consume', '_api_consume_result')
               and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))) then
    raise exception '0029: funzioni interne eseguibili da anon o authenticated';
  end if;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'api\_v1\_%'
               and (not p.prosecdef or has_function_privilege('authenticated', p.oid, 'execute')
                    or not has_function_privilege('anon', p.oid, 'execute')
                    or not exists (select 1 from unnest(p.proconfig) c where c like 'search\_path=public%'))) then
    raise exception '0029: api_v1_* senza SECURITY DEFINER, senza search_path fisso o con privilegi errati';
  end if;
end $$;
