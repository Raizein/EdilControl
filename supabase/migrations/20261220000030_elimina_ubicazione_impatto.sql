-- =============================================================================
-- EDILCONTROL – 0030: eliminazione ubicazione con verifica dell'impatto aggiornato
-- =============================================================================
-- * delete_location: il client indica `expected_sublocations` e `expected_articles` (quelli mostrati nella finestra
--   di conferma, obbligatori). Sotto il lock dell'organizzazione il server ricalcola ramo e articoli collegati
--   (uno per articolo): se sono cambiati risponde EC_STATO e non modifica nulla.
-- * Tutto il resto come in 0023: solo titolare, destinazione valida (stesso magazzino, attiva, fuori dal ramo),
--   spostamento articoli ed eliminazione del ramo in un'unica transazione, giacenze e movimenti intatti,
--   audit, idempotenza sulla chiave. Il ramo `articles = 'unlink'` resta (in standby: non è più nel modale).
-- * Stessa firma e stessi privilegi della 0023 (create or replace).
-- =============================================================================

create or replace function public.delete_location(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org     uuid := public.auth_org_id();
  v_key     text := p->>'operation_key';
  v_hash    text;
  v_replay  jsonb;
  v_id      uuid;
  v_target  uuid;
  v_action  text := nullif(trim(coalesce(p->>'articles', '')), '');
  v_confirm boolean := coalesce((p->>'confirm_branch')::boolean, false);
  l         public.warehouse_locations;
  t         public.warehouse_locations;
  w         public.warehouses;
  v_branch  uuid[];
  v_paths   jsonb;
  v_arts    jsonb;
  v_n_arts  integer;
  v_exp_subs integer;
  v_exp_arts integer;
  v_list    text;
  v_path    text;
  v_result  jsonb;
begin
  perform public._require_admin();
  if p is null or jsonb_typeof(p) <> 'object' then perform public._fail('EC_DATI', 'dati non validi'); end if;
  v_id := public._as_uuid(p->>'location_id', 'Ubicazione');
  v_target := public._as_uuid(p->>'target_location_id', 'Ubicazione di destinazione');
  v_hash := md5((p - 'operation_key')::text);
  perform pg_advisory_xact_lock(hashtext('ubicazioni:' || v_org::text));
  v_replay := public._location_replay(v_org, v_key, 'elimina', v_hash);
  if v_replay is not null then return v_replay; end if;
  -- Impatto che l'utente ha visto: obbligatorio, lo si ricontrolla sotto il lock.
  if coalesce(p->>'expected_sublocations', '') !~ '^[0-9]{1,9}$' or coalesce(p->>'expected_articles', '') !~ '^[0-9]{1,9}$' then
    perform public._fail('EC_DATI', 'indica quante sotto-ubicazioni e quanti articoli hai visto nella finestra di conferma');
  end if;
  v_exp_subs := (p->>'expected_sublocations')::integer;
  v_exp_arts := (p->>'expected_articles')::integer;

  select * into l from public.warehouse_locations where id = v_id and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'ubicazione non trovata'); end if;
  select * into w from public.warehouses where id = l.warehouse_id and organization_id = v_org;
  if not w.active then perform public._fail('EC_STATO', format('%s è chiuso: non puoi modificarlo', w.name)); end if;
  v_path := public._location_path(l.id);

  select array_agg(b.id order by b.rel desc) into v_branch from public._location_branch(l.id) b;
  select coalesce(jsonb_agg(public._location_path(x) order by public._location_path(x)), '[]'::jsonb) into v_paths from unnest(v_branch) x;
  -- Articoli collegati a lei e alle discendenti (uno per articolo): elenco per l'audit.
  select count(distinct pr.id), coalesce(jsonb_agg(jsonb_build_object('product_id', pr.id, 'sku', pr.sku, 'name', pr.name,
           'path', public._location_path(pl.location_id), 'stock', public._location_product_stock(pr.id, l.warehouse_id)) order by pr.sku), '[]'::jsonb)
    into v_n_arts, v_arts
    from public.product_locations pl join public.products pr on pr.id = pl.product_id
   where pl.organization_id = v_org and pl.location_id = any(v_branch);
  -- Impatto aggiornato: se dopo l'apertura della finestra sono cambiate sotto-ubicazioni o articoli, non si cancella nulla.
  if cardinality(v_branch) - 1 <> v_exp_subs or v_n_arts <> v_exp_arts then
    perform public._fail('EC_STATO', format('«%s» è cambiata da quando hai aperto la finestra (ora %s sotto-ubicazioni e %s articoli collegati): riaprila per rivedere l''impatto',
                                           v_path, cardinality(v_branch) - 1, v_n_arts));
  end if;
  if cardinality(v_branch) > 1 and not v_confirm then
    perform public._fail('EC_DATI', format('«%s» ha %s sotto-ubicazioni: conferma l''eliminazione dell''intero ramo',
                                          v_path, cardinality(v_branch) - 1));
  end if;

  if v_n_arts > 0 then
    if v_action is null then
      select string_agg(format('%s %s', x->>'sku', x->>'name'), ', ') into v_list
        from (select x from jsonb_array_elements(v_arts) x limit 10) s;
      perform public._fail('EC_DATI', format('ci sono %s articoli collegati: %s%s. Scegli «Sposta questi articoli in…» o «Scollega gli articoli»',
        v_n_arts, v_list, case when v_n_arts > 10 then format(' e altri %s', v_n_arts - 10) else '' end));
    elsif v_action = 'move' then
      if v_target is null then perform public._fail('EC_DATI', 'indica l''ubicazione in cui spostare gli articoli'); end if;
      select * into t from public.warehouse_locations where id = v_target and organization_id = v_org;
      if not found then perform public._fail('EC_DATI', 'ubicazione di destinazione non trovata'); end if;
      if t.warehouse_id <> l.warehouse_id then perform public._fail('EC_DATI', 'l''ubicazione di destinazione è in un altro magazzino'); end if;
      if t.id = any(v_branch) then perform public._fail('EC_DATI', 'l''ubicazione di destinazione fa parte del ramo da eliminare'); end if;
      if not t.active then perform public._fail('EC_STATO', format('l''ubicazione «%s» non è attiva', t.name)); end if;
      update public.product_locations set location_id = t.id, updated_at = now()
       where organization_id = v_org and location_id = any(v_branch);
    elsif v_action = 'unlink' then
      delete from public.product_locations where organization_id = v_org and location_id = any(v_branch);
    else
      perform public._fail('EC_DATI', 'scelta sugli articoli non valida: move o unlink');
    end if;
  end if;

  -- Dalle foglie verso l'alto (il vincolo sul padre non ammette figli orfani).
  for i in 1 .. cardinality(v_branch) loop
    delete from public.warehouse_locations where id = v_branch[i];
  end loop;

  v_result := jsonb_build_object('deleted', cardinality(v_branch), 'path', v_path, 'articles', v_n_arts,
                                 'articles_action', v_action, 'duplicate', false);
  perform public.write_audit(v_org, 'ubicazione.eliminata', 'warehouse_location', l.id,
    format('Eliminata l''ubicazione «%s» in %s%s%s', v_path, w.name,
           case when cardinality(v_branch) > 1 then format(' con %s sotto-ubicazioni', cardinality(v_branch) - 1) else '' end,
           case when v_n_arts = 0 then ''
                when v_action = 'move' then format('; %s articoli spostati in «%s»', v_n_arts, public._location_path(v_target))
                else format('; %s articoli scollegati', v_n_arts) end),
    jsonb_build_object('warehouse_id', w.id, 'path', v_path, 'branch', v_paths, 'articles', v_arts,
                       'articles_action', v_action,
                       'target_path', case when v_action = 'move' then public._location_path(v_target) end));
  insert into public.location_requests (organization_id, operation_key, kind, content_hash, profile_id, result)
  values (v_org, v_key, 'elimina', v_hash, public.auth_profile_id(), v_result);
  return v_result;
end $$;
