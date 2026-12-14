-- =============================================================================
-- Rollback della 0023 (ubicazioni a più livelli, eliminazione, spostamento)
-- =============================================================================
-- Da eseguire a mano SOLO se serve tornare alla 0022. Non è una migrazione.
-- * Se esistono ubicazioni oltre il secondo livello il rollback si RIFIUTA (nessuna modifica): la 0022 non sa
--   rappresentarle. Prima riportale entro due livelli con «Sposta sotto…» o eliminale dall'app, poi riprova.
--   Elenco: select public._location_path(id) from warehouse_locations where public._location_depth(id) > 2;
-- * Le ubicazioni eliminate con la 0023 non si recuperano: l'audit (ubicazione.eliminata) conserva percorsi e articoli.
-- * Il registro location_requests (idempotenza) viene eliminato.
-- =============================================================================
begin;

do $$
declare n integer;
begin
  select count(*) into n from public.warehouse_locations l
   where public._location_depth(l.id) > 2;
  if n > 0 then
    raise exception 'Rollback 0023 rifiutato: % ubicazioni oltre il secondo livello. Riportale entro due livelli o eliminale, poi riprova.', n;
  end if;
end $$;

drop trigger if exists warehouse_locations_00_guard_tree on public.warehouse_locations;
create trigger warehouse_locations_00_guard before insert or update on public.warehouse_locations
  for each row execute function public.guard_warehouse_location();

drop function if exists public.import_initial_inventory_v2(jsonb);
drop function if exists public.move_location(jsonb);
drop function if exists public.delete_location(jsonb);
drop function if exists public.location_delete_preview(uuid);
drop function if exists public._location_product_stock(uuid, uuid);
drop function if exists public._location_replay(uuid, text, text, text);
drop table if exists public.location_requests;

-- create_location com'era nella 0007
create or replace function public.create_location(p_warehouse uuid, p_parent uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_name text := trim(coalesce(p_name, ''));
  w      public.warehouses;
  par    public.warehouse_locations;
  v_id   uuid;
begin
  perform public._require_admin();
  select * into w from public.warehouses where id = p_warehouse and organization_id = v_org;
  if not found then perform public._fail('EC_DATI', 'magazzino non trovato'); end if;
  if not w.active then perform public._fail('EC_STATO', format('%s è chiuso: non puoi modificarlo', w.name)); end if;
  if length(v_name) = 0 or length(v_name) > 40 then perform public._fail('EC_DATI', 'nome: da 1 a 40 caratteri'); end if;
  if p_parent is not null then
    select * into par from public.warehouse_locations where id = p_parent and organization_id = v_org;
    if not found then perform public._fail('EC_DATI', 'ubicazione superiore non trovata'); end if;
    if par.warehouse_id <> w.id then perform public._fail('EC_DATI', 'l''ubicazione superiore appartiene a un altro magazzino'); end if;
    if par.parent_id is not null then perform public._fail('EC_DATI', 'puoi creare al massimo due livelli di ubicazione (es. «Scaffale A» › «A1»)'); end if;
    if not par.active then perform public._fail('EC_STATO', format('l''ubicazione «%s» non è attiva', par.name)); end if;
  end if;
  begin
    insert into public.warehouse_locations (organization_id, warehouse_id, parent_id, name)
    values (v_org, w.id, p_parent, v_name) returning id into v_id;
  exception when unique_violation then
    perform public._fail('EC_DATI', format('esiste già l''ubicazione «%s» allo stesso livello', v_name));
  end;
  return v_id;
end $$;

-- set_location_active com'era nella 0019
create or replace function public.set_location_active(p_location uuid, p_active boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_org      uuid := public.auth_org_id();
  l          public.warehouse_locations;
  par        public.warehouse_locations;
  w          public.warehouses;
  v_children text[];
begin
  perform public._require_admin();
  if p_active is null then perform public._fail('EC_DATI', 'indica se attivare o disattivare'); end if;
  select * into l from public.warehouse_locations where id = p_location and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'ubicazione non trovata'); end if;
  select * into w from public.warehouses where id = l.warehouse_id and organization_id = v_org;
  if not w.active then perform public._fail('EC_STATO', format('%s è chiuso: non puoi modificarlo', w.name)); end if;
  if l.active = p_active then return false; end if;
  if p_active then
    if l.parent_id is not null then
      select * into par from public.warehouse_locations where id = l.parent_id;
      if not par.active then
        perform public._fail('EC_STATO', format('l''ubicazione superiore «%s» è disattivata: riattivala prima', par.name));
      end if;
    end if;
    update public.warehouse_locations set active = true where id = l.id;
    perform public.write_audit(v_org, 'ubicazione.riattivata', 'warehouse_location', l.id,
      format('Riattivata l''ubicazione «%s» in %s', l.name, w.name));
    return true;
  end if;
  -- Disattivazione: le sotto-ubicazioni attive si disattivano con la principale; l'elenco va nell'audit.
  select coalesce(array_agg(c.name order by c.name), '{}') into v_children
    from public.warehouse_locations c where c.parent_id = l.id and c.organization_id = v_org and c.active;
  update public.warehouse_locations set active = false
   where organization_id = v_org and (id = l.id or (parent_id = l.id and active));
  perform public.write_audit(v_org, 'ubicazione.disattivata', 'warehouse_location', l.id,
    format('Disattivata l''ubicazione «%s» in %s%s', l.name, w.name,
           case when cardinality(v_children) > 0 then format(' (e %s sotto-ubicazioni)', cardinality(v_children)) else '' end),
    jsonb_build_object('children', to_jsonb(v_children)));
  return true;
end $$;

drop function if exists public.guard_warehouse_location_tree();
drop function if exists public._location_path(uuid);
drop function if exists public._location_branch(uuid);
drop function if exists public._location_depth(uuid);
alter table public.warehouse_locations drop column if exists deactivated_with;

revoke all on function public.create_location(uuid, uuid, text), public.set_location_active(uuid, boolean) from public, anon;
grant execute on function public.create_location(uuid, uuid, text), public.set_location_active(uuid, boolean) to authenticated;

commit;
