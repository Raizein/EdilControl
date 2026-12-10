-- =============================================================================
-- 0015 — Inventario iniziale da file (solo titolare)
-- =============================================================================
-- import_initial_inventory(p_payload jsonb) scrive in UNA transazione:
--   * gli articoli mancanti (per codice: quelli esistenti non si modificano),
--     con categorie, sottocategorie e ubicazioni mancanti;
--   * una sola operazione «carico» con nota «Inventario iniziale» e una riga per
--     articolo con quantità, tramite _post_movement (stesse verifiche del registro).
--
-- Un inventario iniziale per magazzino: la chiave dell'operazione è
-- 'import:inventario:{warehouseId}' (unica per organizzazione). Il server
-- rifiuta (EC_STATO) se il magazzino ha già movimenti per gli articoli
-- importati; le correzioni successive si fanno con le rettifiche.
-- Stessa chiave e stesso contenuto = risposta persa: restituisce duplicate=true.
--
-- p_payload:
--   { warehouse_id, operation_key,
--     articles: [{ sku, name, unit, min_stock, unit_cost, supplier_id,
--                  category, subcategory, location, sublocation }],
--     lines:    [{ sku, quantity }] }
-- Nessuna modifica al registro né a dati esistenti.
-- =============================================================================

create or replace function public._ensure_location(p_org uuid, p_warehouse uuid, p_parent uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_name text := trim(coalesce(p_name, ''));
  v_id   uuid;
begin
  if length(v_name) = 0 or length(v_name) > 40 then
    perform public._fail('EC_DATI', format('ubicazione «%s»: da 1 a 40 caratteri', v_name));
  end if;
  select id into v_id from public.warehouse_locations
  where organization_id = p_org and warehouse_id = p_warehouse
    and coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid)
        = coalesce(p_parent, '00000000-0000-0000-0000-000000000000'::uuid)
    and lower(trim(name)) = lower(v_name);
  if found then return v_id; end if;
  insert into public.warehouse_locations (organization_id, warehouse_id, parent_id, name)
  values (p_org, p_warehouse, p_parent, v_name) returning id into v_id;
  return v_id;
end $$;

create or replace function public.import_initial_inventory(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org       uuid := public.auth_org_id();
  v_wh        uuid;
  v_key       text;
  w           public.warehouses;
  a           jsonb;
  l           jsonb;
  v_sku       text;
  v_pid       uuid;
  v_cat       uuid;
  v_sub       uuid;
  v_loc       uuid;
  v_created   integer := 0;
  v_existing  public.stock_operations;
  v_products  uuid[];
  v_qtys      numeric[];
  v_skus      text[];
  v_n         integer;
  v_distinct  integer;
  v_busy      text;
  v_op_id     uuid;
  v_number    text;
  i           integer;
begin
  perform pg_advisory_xact_lock(hashtext('mov:' || coalesce(v_org::text, '')));
  if v_org is null or not public.has_role('admin') then
    perform public._fail('EC_PERMESSO', 'solo il titolare importa l''inventario iniziale');
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    perform public._fail('EC_DATI', 'dati dell''import non validi');
  end if;
  v_wh := public._as_uuid(p_payload->>'warehouse_id', 'Magazzino');
  if v_wh is null then perform public._fail('EC_DATI', 'indica il magazzino'); end if;
  v_key := 'import:inventario:' || v_wh::text;
  if p_payload->>'operation_key' is distinct from v_key then
    perform public._fail('EC_CHIAVE', 'chiave dell''import non valida: atteso import:inventario:{magazzino}');
  end if;
  select * into w from public.warehouses where id = v_wh and organization_id = v_org;
  if not found then perform public._fail('EC_DATI', 'magazzino non trovato'); end if;
  if not w.active then perform public._fail('EC_STATO', format('%s è chiuso: scegli un altro magazzino', w.name)); end if;
  if w.kind not in ('principale', 'deposito') then
    perform public._fail('EC_DATI', format('l''inventario iniziale si carica solo in un magazzino fisso, non in %s', w.name));
  end if;
  if jsonb_typeof(coalesce(p_payload->'articles', '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_payload->'lines', '[]'::jsonb)) <> 'array' then
    perform public._fail('EC_DATI', 'articoli e righe devono essere elenchi');
  end if;
  if jsonb_array_length(coalesce(p_payload->'articles', '[]'::jsonb)) > 5000
     or jsonb_array_length(coalesce(p_payload->'lines', '[]'::jsonb)) > 5000 then
    perform public._fail('EC_DATI', 'al massimo 5000 righe per file');
  end if;

  -- Righe: codice → articolo, una sola volta per articolo.
  select array_agg(x.sku order by x.sku), array_agg(x.q order by x.sku), count(distinct upper(x.sku)), count(*)
    into v_skus, v_qtys, v_distinct, v_n
  from (select trim(coalesce(e->>'sku', '')) as sku, public._as_qty(e->>'quantity') as q
        from jsonb_array_elements(coalesce(p_payload->'lines', '[]'::jsonb)) e) x;
  v_n := coalesce(v_n, 0);
  if v_n > 0 and v_distinct <> v_n then
    perform public._fail('EC_DATI', 'un codice compare due volte nel file inventario: unisci le righe');
  end if;

  -- Stessa chiave: stesso contenuto = risposta persa (duplicato), altrimenti già registrato.
  select * into v_existing from public.stock_operations where organization_id = v_org and operation_key = v_key;
  if found then
    if v_n = (select count(*) from public.stock_movements m where m.operation_id = v_existing.id)
       and not exists (
         select 1 from unnest(v_skus, v_qtys) as t(sku, q)
         where not exists (select 1 from public.stock_movements m join public.products p on p.id = m.product_id
                           where m.operation_id = v_existing.id and p.sku = t.sku and m.quantity = t.q)) then
      return jsonb_build_object('id', v_existing.id, 'number', v_existing.number, 'duplicate', true, 'created_products', 0);
    end if;
    perform public._fail('EC_STATO', format('inventario iniziale di %s già registrato (%s): per correggere usa una rettifica', w.name, v_existing.number));
  end if;

  -- Articoli mancanti, con categorie e ubicazioni.
  for a in select * from jsonb_array_elements(coalesce(p_payload->'articles', '[]'::jsonb)) loop
    v_sku := trim(coalesce(a->>'sku', ''));
    if v_sku = '' then perform public._fail('EC_DATI', 'articolo senza codice'); end if;
    if exists (select 1 from public.products where organization_id = v_org and sku = v_sku) then
      continue; -- il codice è la chiave: un articolo esistente non si modifica
    end if;
    v_cat := null; v_sub := null;
    if nullif(trim(coalesce(a->>'category', '')), '') is not null then
      v_cat := public._ensure_product_category(v_org, null, a->>'category');
      if nullif(trim(coalesce(a->>'subcategory', '')), '') is not null then
        v_sub := public._ensure_product_category(v_org, v_cat, a->>'subcategory');
      end if;
    elsif nullif(trim(coalesce(a->>'subcategory', '')), '') is not null then
      perform public._fail('EC_DATI', format('articolo %s: sottocategoria senza categoria', v_sku));
    end if;
    begin
      insert into public.products (organization_id, sku, name, unit, min_stock, unit_cost, supplier_id, category_id, subcategory_id)
      values (v_org, v_sku, trim(coalesce(a->>'name', '')), a->>'unit',
              coalesce((a->>'min_stock')::numeric, 0), coalesce((a->>'unit_cost')::numeric, 0),
              public._as_uuid(a->>'supplier_id', 'Fornitore'), v_cat, v_sub)
      returning id into v_pid;
    exception
      when check_violation or not_null_violation or invalid_text_representation or foreign_key_violation then
        perform public._fail('EC_DATI', format('articolo %s: dati non validi (codice, unità, scorta, costo o fornitore)', v_sku));
    end;
    if length(trim(coalesce(a->>'name', ''))) = 0 then
      perform public._fail('EC_DATI', format('articolo %s: manca il nome', v_sku));
    end if;
    v_created := v_created + 1;
    if nullif(trim(coalesce(a->>'location', '')), '') is not null then
      v_loc := public._ensure_location(v_org, w.id, null, a->>'location');
      if nullif(trim(coalesce(a->>'sublocation', '')), '') is not null then
        v_loc := public._ensure_location(v_org, w.id, v_loc, a->>'sublocation');
      end if;
      insert into public.product_locations (organization_id, product_id, warehouse_id, location_id)
      values (v_org, v_pid, w.id, v_loc);
    elsif nullif(trim(coalesce(a->>'sublocation', '')), '') is not null then
      perform public._fail('EC_DATI', format('articolo %s: sotto-ubicazione senza ubicazione', v_sku));
    end if;
  end loop;

  if v_n = 0 then
    perform public.write_audit(v_org, 'magazzino.import', 'warehouse', w.id,
                               format('Import articoli in %s: %s nuovi', w.name, v_created));
    return jsonb_build_object('id', null, 'number', null, 'duplicate', false, 'created_products', v_created);
  end if;

  -- Righe → articoli (ordinati per id, come register_stock_operation).
  select array_agg(p.id order by p.id), array_agg(t.q order by p.id), count(p.id)
    into v_products, v_qtys, v_distinct
  from unnest(v_skus, v_qtys) as t(sku, q)
  left join public.products p on p.organization_id = v_org and p.sku = t.sku;
  if v_distinct <> v_n then
    select string_agg(t.sku, ', ') into v_busy from unnest(v_skus) as t(sku)
    where not exists (select 1 from public.products p where p.organization_id = v_org and p.sku = t.sku);
    perform public._fail('EC_DATI', format('codici non trovati in anagrafica: %s', v_busy));
  end if;

  -- Un solo inventario iniziale per magazzino: nessun movimento precedente per questi articoli.
  select string_agg(distinct p.sku, ', ') into v_busy
  from public.stock_movements m join public.products p on p.id = m.product_id
  where m.organization_id = v_org and m.product_id = any(v_products)
    and (m.to_warehouse_id = w.id or m.from_warehouse_id = w.id);
  if v_busy is not null then
    perform public._fail('EC_STATO', format('%s ha già movimenti per %s: l''inventario iniziale non si ripete, usa una rettifica', w.name, v_busy));
  end if;

  perform public._lock_products(v_org, v_products);
  v_number := public.next_document_number(v_org, 'operazioni', 'MOV');
  insert into public.stock_operations (
    organization_id, number, kind, from_warehouse_id, to_warehouse_id, note, reason, document_ref,
    user_id, operation_key, occurred_at
  ) values (
    v_org, v_number, 'carico', null, w.id, 'Inventario iniziale', '', 'Inventario iniziale',
    public.auth_profile_id(), v_key, now()
  ) returning id into v_op_id;

  for i in 1 .. v_n loop
    perform public._post_movement(v_org, jsonb_build_object(
      'product_id', v_products[i], 'quantity', v_qtys[i], 'type', 'carico_iniziale',
      'to_warehouse_id', w.id, 'operation_id', v_op_id,
      'reason', 'Inventario iniziale ' || v_number, 'document_ref', v_number,
      'source_type', 'operazione', 'source_id', v_op_id,
      'operation_key', v_key || ':line:' || i));
  end loop;

  perform public.write_audit(v_org, 'magazzino.import', 'stock_operation', v_op_id,
                             format('Inventario iniziale %s in %s: %s articoli, %s nuovi in anagrafica', v_number, w.name, v_n, v_created));
  return jsonb_build_object('id', v_op_id, 'number', v_number, 'duplicate', false, 'created_products', v_created);
end $$;

revoke all on function public._ensure_location(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.import_initial_inventory(jsonb) from public, anon;
grant execute on function public.import_initial_inventory(jsonb) to authenticated;
