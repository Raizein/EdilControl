-- =============================================================================
-- 0013 — Avviso «scorta bassa» calcolato sui soli magazzini fissi
-- =============================================================================
-- La scorta minima di un articolo si confronta con la giacenza nei magazzini
-- permanenti (principale e deposito): il materiale affidato a furgoni, squadre e
-- magazzini di cantiere non è più disponibile in magazzino.
--
-- Ricrea `_post_movement` (0006) IDENTICA, tranne la somma del punto 8.
-- Il registro dei movimenti, le verifiche e le chiavi non cambiano.
-- =============================================================================

create or replace function public._post_movement(p_org uuid, m jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_key       text    := m->>'operation_key';
  v_type      text    := m->>'type';
  v_qty       numeric;
  v_product   uuid;
  v_from      uuid    := public._as_uuid(m->>'from_warehouse_id', 'Magazzino di origine');
  v_to        uuid    := public._as_uuid(m->>'to_warehouse_id', 'Magazzino di destinazione');
  v_site      uuid    := public._as_uuid(m->>'site_id', 'Cantiere');
  v_supplier  uuid    := public._as_uuid(m->>'supplier_id', 'Fornitore');
  v_employee  uuid    := public._as_uuid(m->>'employee_id', 'Dipendente');
  v_operation uuid    := public._as_uuid(m->>'operation_id', 'Operazione');
  v_client_at timestamptz;
  v_existing  public.stock_movements;
  v_id        uuid;
  p           public.products;
  wf          public.warehouses;
  wt          public.warehouses;
  s           public.sites;
  v_available numeric;
  v_net       numeric;
  v_total     numeric;
  v_unit_cost numeric;
  v_perm      text[] := array['principale', 'deposito'];
begin
  if v_key is null or length(v_key) = 0 then
    perform public._fail('EC_CHIAVE', 'chiave operazione mancante');
  end if;
  v_product := public._as_uuid(m->>'product_id', 'Articolo');
  if v_product is null then
    perform public._fail('EC_DATI', 'indica l''articolo');
  end if;
  v_qty := public._as_qty(m->>'quantity');
  begin
    v_client_at := nullif(m->>'client_recorded_at', '')::timestamptz;
  exception when others then
    perform public._fail('EC_DATI', 'ora del dispositivo non valida');
  end;

  -- 1) Idempotenza: stessa chiave → stesso contenuto, altrimenti errore (nessun dirottamento).
  select * into v_existing from public.stock_movements where organization_id = p_org and operation_key = v_key;
  if found then
    if v_existing.product_id = v_product and v_existing.quantity = v_qty and v_existing.type = v_type
       and v_existing.from_warehouse_id is not distinct from v_from
       and v_existing.to_warehouse_id is not distinct from v_to then
      return v_existing.id;
    end if;
    perform public._fail('EC_CHIAVE', 'questa operazione risulta già registrata con dati diversi: nulla è stato modificato. Ricarica la pagina e controlla i movimenti');
  end if;

  -- 2) Regole strutturali per tipo (validateDraftStructure, TS)
  if v_type is null or v_type not in ('carico_iniziale','acquisto','scarico_cantiere','reso_cantiere','trasferimento',
                                      'rettifica','reso_fornitore','affidamento','rientro') then
    perform public._fail('EC_DATI', 'tipo di movimento non valido');
  end if;
  if v_type in ('carico_iniziale', 'acquisto', 'reso_cantiere') and (v_to is null or v_from is not null) then
    perform public._fail('EC_DATI', format('movimento %s: indica solo il magazzino di destinazione', v_type));
  elsif v_type in ('scarico_cantiere', 'reso_fornitore') and (v_from is null or v_to is not null) then
    perform public._fail('EC_DATI', format('movimento %s: indica solo il magazzino di origine', v_type));
  elsif v_type in ('trasferimento', 'affidamento', 'rientro') and (v_from is null or v_to is null or v_from = v_to) then
    perform public._fail('EC_DATI', format('movimento %s: indica due magazzini diversi', v_type));
  elsif v_type = 'rettifica' and ((v_from is null) = (v_to is null)) then
    perform public._fail('EC_DATI', 'rettifica: indica un solo magazzino');
  end if;
  if v_type = 'rettifica' and length(trim(coalesce(m->>'reason', ''))) = 0 then
    perform public._fail('EC_DATI', 'rettifica: scrivi la causale');
  end if;

  -- 3) Articolo bloccato: serializza i movimenti sullo stesso articolo
  select * into p from public.products where id = v_product and organization_id = p_org for update;
  if not found then
    perform public._fail('EC_DATI', 'articolo non trovato');
  end if;
  if not p.active then
    perform public._fail('EC_STATO', format('l''articolo %s non è attivo', p.name));
  end if;
  if p.unit in ('pz', 'sacchi', 'conf') and v_qty <> trunc(v_qty) then
    perform public._fail('EC_DATI', format('per l''unità "%s" la quantità deve essere intera', p.unit));
  end if;

  -- 4) Magazzini: esistenti, aperti, del tipo ammesso
  if v_from is not null then
    select * into wf from public.warehouses where id = v_from and organization_id = p_org;
    if not found then perform public._fail('EC_DATI', 'magazzino di origine non valido'); end if;
    if not wf.active then perform public._fail('EC_STATO', format('%s è chiuso: scegli un altro magazzino', wf.name)); end if;
  end if;
  if v_to is not null then
    select * into wt from public.warehouses where id = v_to and organization_id = p_org;
    if not found then perform public._fail('EC_DATI', 'magazzino di destinazione non valido'); end if;
    if not wt.active then perform public._fail('EC_STATO', format('%s è chiuso: scegli un altro magazzino', wt.name)); end if;
  end if;
  if v_type in ('carico_iniziale', 'acquisto', 'reso_cantiere', 'trasferimento', 'rientro') and not (wt.kind = any(v_perm)) then
    perform public._fail('EC_DATI', format('movimento %s: la destinazione deve essere un magazzino fisso, non %s', v_type, wt.name));
  end if;
  if v_type in ('reso_fornitore', 'trasferimento', 'affidamento') and not (wf.kind = any(v_perm)) then
    perform public._fail('EC_DATI', format('movimento %s: l''origine deve essere un magazzino fisso, non %s', v_type, wf.name));
  end if;
  if v_type = 'affidamento' and wt.kind = any(v_perm) then
    perform public._fail('EC_DATI', format('affidamento: la destinazione deve essere un furgone, una squadra o un magazzino di cantiere, non %s', wt.name));
  end if;
  if v_type = 'rientro' and wf.kind = any(v_perm) then
    perform public._fail('EC_DATI', format('rientro: l''origine deve essere un furgone, una squadra o un magazzino di cantiere, non %s', wf.name));
  end if;

  -- 5) Cantiere
  if v_type in ('scarico_cantiere', 'reso_cantiere') and v_site is null then
    perform public._fail('EC_DATI', 'indica il cantiere');
  end if;
  if v_site is not null then
    select * into s from public.sites where id = v_site and organization_id = p_org;
    if not found or s.deleted_at is not null then
      perform public._fail('EC_DATI', 'cantiere non valido');
    end if;
    if v_type in ('scarico_cantiere', 'reso_cantiere') and s.status = 'archiviato' then
      perform public._fail('EC_STATO', 'il cantiere è archiviato: non puoi registrare movimenti di magazzino');
    end if;
  end if;
  if v_type = 'scarico_cantiere' and wf.kind = 'cantiere' and wf.site_id is distinct from v_site then
    perform public._fail('EC_DATI', format('il materiale di %s si usa solo nel suo cantiere', wf.name));
  end if;

  -- 6) Mai giacenza negativa; il reso da cantiere entro il netto consegnato
  if v_from is not null then
    v_available := public._stock_of(v_product, v_from);
    if v_available < v_qty then
      perform public._fail('EC_GIACENZA', format('giacenza insufficiente per "%s" in %s: disponibili %s, richiesti %s',
                                                p.name, wf.name, v_available, v_qty));
    end if;
  end if;
  if v_type = 'reso_cantiere' then
    v_net := public._site_net(p_org, v_site, v_product);
    if v_qty > v_net then
      if v_net > 0 then
        perform public._fail('EC_GIACENZA', format('reso da cantiere: al cantiere risultano consegnati al netto %s di %s; non puoi farne rientrare di più', v_net, p.name));
      end if;
      perform public._fail('EC_GIACENZA', format('reso da cantiere: a questo cantiere non risulta consegnato "%s"', p.name));
    end if;
  end if;

  -- 7) Costo: dall'ordine (ricevimento, passato dal chiamante interno) o dall'anagrafica.
  --    Autore e data li decide il server; il client può indicare solo client_recorded_at.
  v_unit_cost := coalesce(nullif(m->>'unit_cost', '')::numeric, p.unit_cost);

  begin
    insert into public.stock_movements (
      organization_id, product_id, quantity, type, occurred_at, user_id, from_warehouse_id, to_warehouse_id,
      site_id, supplier_id, reason, document_ref, unit_cost, source_type, source_id, operation_key,
      operation_id, employee_id, client_recorded_at
    ) values (
      p_org, v_product, v_qty, v_type, now(), public.auth_profile_id(), v_from, v_to, v_site, v_supplier,
      coalesce(m->>'reason', ''), coalesce(m->>'document_ref', ''), v_unit_cost,
      coalesce(m->>'source_type', 'manuale'), public._as_uuid(m->>'source_id', 'Origine'), v_key,
      v_operation, v_employee, v_client_at
    ) returning id into v_id;
  exception when unique_violation then
    -- Chiave inserita da una transazione concorrente: stesso contenuto = duplicato.
    select * into v_existing from public.stock_movements where organization_id = p_org and operation_key = v_key;
    if found and v_existing.product_id = v_product and v_existing.quantity = v_qty and v_existing.type = v_type
       and v_existing.from_warehouse_id is not distinct from v_from and v_existing.to_warehouse_id is not distinct from v_to then
      return v_existing.id;
    end if;
    perform public._fail('EC_CHIAVE', 'duplicato: questa operazione risulta già registrata con dati diversi');
  end;

  -- 8) Avviso di scorta bassa (una notifica al giorno per prodotto), sulla
  --    giacenza dei soli magazzini fissi (principale e deposito).
  select coalesce(sum(case when w.id = sm.to_warehouse_id then sm.quantity else 0 end), 0)
       - coalesce(sum(case when w.id = sm.from_warehouse_id then sm.quantity else 0 end), 0)
    into v_total
  from public.stock_movements sm
  join public.warehouses w
    on w.organization_id = sm.organization_id
   and w.id in (sm.to_warehouse_id, sm.from_warehouse_id)
   and w.kind in ('principale', 'deposito')
  where sm.organization_id = p_org and sm.product_id = v_product;
  if p.min_stock > 0 and v_total < p.min_stock then
    insert into public.notifications (organization_id, type, title, message, href, audience, dedupe_key)
    values (p_org, 'scorta_bassa', format('Scorta bassa: %s', p.name),
            format('Giacenza nei magazzini fissi %s, scorta minima %s', v_total, p.min_stock),
            format('/magazzino/%s', v_product), array['admin'],
            format('scorta_bassa:%s:%s', v_product, to_char(now(), 'YYYY-MM-DD')))
    on conflict (organization_id, dedupe_key) do nothing;
  end if;

  return v_id;
end $$;

-- Stessi privilegi di 0006: funzione interna, mai eseguibile dai client.
revoke all on function public._post_movement(uuid, jsonb) from public, anon, authenticated;
