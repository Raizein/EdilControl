-- =============================================================================
-- EDILCONTROL – 0023: ubicazioni a più livelli, eliminazione e spostamento
-- =============================================================================
-- * Profondità: fino a 6 livelli sotto il magazzino (prima 2). Il trigger nuovo controlla anche i cicli;
--   il vecchio trigger «al massimo due livelli» si toglie (la sua funzione resta, la usa il rollback).
-- * create_location: padre a qualsiasi livello fino al quinto.
-- * set_location_active: la disattivazione si propaga a tutto il ramo e annota in `deactivated_with` quale
--   ubicazione l'ha causata; riattivando quell'ubicazione si riattivano SOLO le sotto-ubicazioni spente con lei
--   (le altre, spente prima, restano spente: l'app chiede conferma per riattivarle una per una).
-- * location_delete_preview / delete_location: eliminazione del titolare. Giacenza e movimenti NON la bloccano
--   (non registrano l'ubicazione); gli articoli collegati vanno spostati in un'altra ubicazione o scollegati,
--   un ramo con sotto-ubicazioni richiede conferma esplicita. L'audit conserva percorsi e articoli.
-- * move_location: sposta un'ubicazione con tutto il ramo sotto un'altra (stesso magazzino, niente cicli).
-- * import_initial_inventory_v2: come import_initial_inventory, con `location_path` (fino a 6 livelli).
--   Involucro: chiama la funzione originale senza ubicazioni e poi assegna i percorsi nella stessa transazione,
--   così il codice che registra i movimenti non cambia.
-- * Idempotenza di eliminazione e spostamento: tabella immutabile location_requests (stessa chiave e stesso
--   contenuto = stesso risultato, contenuto diverso = EC_CHIAVE).
-- Non tocca movimenti, _post_movement, blocchi del registro, né le funzioni di 0021.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Colonna «disattivata insieme a» e trigger della gerarchia
-- -----------------------------------------------------------------------------
alter table public.warehouse_locations add column deactivated_with uuid;
comment on column public.warehouse_locations.deactivated_with is
  'Ubicazione la cui disattivazione ha spento anche questa (null: spenta da sola o prima della 0023).';

-- Profondità di un''ubicazione (1 = primo livello sotto il magazzino).
create or replace function public._location_depth(p_location uuid) returns integer
language sql stable security definer set search_path = public as $$
  with recursive up as (
    select id, parent_id, 1 as n from public.warehouse_locations where id = p_location
    union all
    select l.id, l.parent_id, up.n + 1 from public.warehouse_locations l join up on l.id = up.parent_id
    where up.n < 50
  )
  select coalesce(max(n), 0) from up;
$$;

-- Ramo di un''ubicazione (lei compresa, livello relativo 0) in ordine dall''alto.
create or replace function public._location_branch(p_location uuid)
returns table (id uuid, rel integer)
language sql stable security definer set search_path = public as $$
  with recursive down as (
    select l.id, 0 as rel from public.warehouse_locations l where l.id = p_location
    union all
    select c.id, down.rel + 1 from public.warehouse_locations c join down on c.parent_id = down.id
    where down.rel < 50
  )
  select down.id, down.rel from down;
$$;

-- Percorso «Scaffale 1 › Piano 2 › C» (senza il magazzino).
create or replace function public._location_path(p_location uuid) returns text
language sql stable security definer set search_path = public as $$
  with recursive up as (
    select id, parent_id, name, 1 as n from public.warehouse_locations where id = p_location
    union all
    select l.id, l.parent_id, l.name, up.n + 1 from public.warehouse_locations l join up on l.id = up.parent_id
    where up.n < 50
  )
  select string_agg(name, ' › ' order by n desc) from up;
$$;

create or replace function public.guard_warehouse_location_tree() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_parent_depth integer;
  v_height       integer := 0;
begin
  if new.parent_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.parent_id is not distinct from old.parent_id then return new; end if;
  -- Ciclo: il nuovo padre non può stare nel ramo dell'ubicazione stessa.
  if tg_op = 'UPDATE' and exists (select 1 from public._location_branch(new.id) b where b.id = new.parent_id) then
    raise exception using errcode = 'P0001',
      message = 'EC_DATI: non puoi spostare un''ubicazione dentro se stessa o in una sua sotto-ubicazione';
  end if;
  v_parent_depth := public._location_depth(new.parent_id);
  if tg_op = 'UPDATE' then
    select coalesce(max(rel), 0) into v_height from public._location_branch(new.id);
  end if;
  if v_parent_depth + 1 + v_height > 6 then
    raise exception using errcode = 'P0001', message = 'EC_DATI: al massimo 6 livelli di ubicazione sotto il magazzino';
  end if;
  return new;
end $$;

drop trigger warehouse_locations_00_guard on public.warehouse_locations;
create trigger warehouse_locations_00_guard_tree before insert or update on public.warehouse_locations
  for each row execute function public.guard_warehouse_location_tree();

-- -----------------------------------------------------------------------------
-- 2. Registro idempotente di eliminazioni e spostamenti
-- -----------------------------------------------------------------------------
create table public.location_requests (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  operation_key   text not null check (length(operation_key) between 8 and 200),
  kind            text not null check (kind in ('elimina', 'sposta')),
  content_hash    text not null,
  profile_id      uuid references public.profiles(id) on delete restrict,
  result          jsonb not null,
  created_at      timestamptz not null default now(),
  primary key (organization_id, operation_key)
);
create trigger location_requests_00_immutable before update or delete on public.location_requests
  for each row execute function public.guard_ledger_immutable();
create trigger location_requests_00_no_truncate before truncate on public.location_requests
  for each statement execute function public.guard_ledger_immutable();
alter table public.location_requests enable row level security;
revoke all on public.location_requests from public, anon, authenticated;
-- Nessuna policy: le righe non sono visibili alle API.

-- Chiave e risposta già data (null se la chiave è nuova). EC_CHIAVE se il contenuto è diverso.
create or replace function public._location_replay(p_org uuid, p_key text, p_kind text, p_hash text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r public.location_requests;
begin
  if p_key is null or length(p_key) < 8 or length(p_key) > 200 then
    perform public._fail('EC_CHIAVE', 'chiave dell''operazione mancante o non valida');
  end if;
  select * into r from public.location_requests where organization_id = p_org and operation_key = p_key;
  if not found then return null; end if;
  if r.kind <> p_kind or r.content_hash <> p_hash then
    perform public._fail('EC_CHIAVE', 'chiave già usata per un''altra operazione sulle ubicazioni');
  end if;
  return r.result || jsonb_build_object('duplicate', true);
end $$;

-- -----------------------------------------------------------------------------
-- 3. Creazione (fino a 6 livelli) e disattivazione/riattivazione del ramo
-- -----------------------------------------------------------------------------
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
    if public._location_depth(par.id) >= 6 then
      perform public._fail('EC_DATI', 'puoi creare al massimo 6 livelli di ubicazione (es. «Scaffale 1» › «Piano 2» › «Posizione C»)');
    end if;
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

create or replace function public.set_location_active(p_location uuid, p_active boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_org      uuid := public.auth_org_id();
  l          public.warehouse_locations;
  par        public.warehouse_locations;
  w          public.warehouses;
  v_children text[];
  v_others   integer;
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
    -- Solo le sotto-ubicazioni spente insieme a lei; le altre restano spente.
    select coalesce(array_agg(public._location_path(c.id) order by b.rel, c.name), '{}') into v_children
      from public._location_branch(l.id) b join public.warehouse_locations c on c.id = b.id
     where b.rel > 0 and c.deactivated_with = l.id;
    update public.warehouse_locations set active = true, deactivated_with = null
     where id = l.id or (deactivated_with = l.id and id in (select b.id from public._location_branch(l.id) b));
    select count(*) into v_others
      from public._location_branch(l.id) b join public.warehouse_locations c on c.id = b.id
     where b.rel > 0 and not c.active;
    perform public.write_audit(v_org, 'ubicazione.riattivata', 'warehouse_location', l.id,
      format('Riattivata l''ubicazione «%s» in %s%s', public._location_path(l.id), w.name,
             case when cardinality(v_children) > 0 then format(' (e %s sotto-ubicazioni spente con lei)', cardinality(v_children)) else '' end),
      jsonb_build_object('children', to_jsonb(v_children), 'still_inactive', v_others));
    return true;
  end if;
  -- Disattivazione: tutto il ramo attivo si spegne con lei, annotando chi l'ha spento.
  select coalesce(array_agg(public._location_path(c.id) order by b.rel, c.name), '{}') into v_children
    from public._location_branch(l.id) b join public.warehouse_locations c on c.id = b.id
   where b.rel > 0 and c.active;
  update public.warehouse_locations set active = false, deactivated_with = l.id
   where active and id in (select b.id from public._location_branch(l.id) b where b.rel > 0);
  update public.warehouse_locations set active = false, deactivated_with = null where id = l.id;
  perform public.write_audit(v_org, 'ubicazione.disattivata', 'warehouse_location', l.id,
    format('Disattivata l''ubicazione «%s» in %s%s', public._location_path(l.id), w.name,
           case when cardinality(v_children) > 0 then format(' (e %s sotto-ubicazioni)', cardinality(v_children)) else '' end),
    jsonb_build_object('children', to_jsonb(v_children)));
  return true;
end $$;

-- -----------------------------------------------------------------------------
-- 4. Anteprima dell'eliminazione ed eliminazione
-- -----------------------------------------------------------------------------
-- Giacenza di un articolo in un magazzino (dal registro, sola lettura).
create or replace function public._location_product_stock(p_product uuid, p_warehouse uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when m.to_warehouse_id = p_warehouse then m.quantity else 0 end), 0)
       - coalesce(sum(case when m.from_warehouse_id = p_warehouse then m.quantity else 0 end), 0)
    from public.stock_movements m
   where m.product_id = p_product and (m.to_warehouse_id = p_warehouse or m.from_warehouse_id = p_warehouse);
$$;

-- Riepilogo per la finestra di conferma: ramo, sotto-ubicazioni, articoli collegati (primi 10) e giacenza.
create or replace function public.location_delete_preview(p_location uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_org uuid := public.auth_org_id();
  l     public.warehouse_locations;
  w     public.warehouses;
  v_res jsonb;
begin
  perform public._require_admin();
  select * into l from public.warehouse_locations where id = p_location and organization_id = v_org;
  if not found then perform public._fail('EC_DATI', 'ubicazione non trovata'); end if;
  select * into w from public.warehouses where id = l.warehouse_id;
  with branch as (select b.id, b.rel from public._location_branch(l.id) b),
  linked as (
    select p.id, p.sku, p.name, pl.location_id, public._location_product_stock(p.id, l.warehouse_id) as stock
      from public.product_locations pl join public.products p on p.id = pl.product_id
     where pl.organization_id = v_org and pl.location_id in (select id from branch)
  )
  select jsonb_build_object(
    'location_id', l.id,
    'warehouse', w.name,
    'path', public._location_path(l.id),
    'locations', (select count(*) from branch),
    'sublocations', (select count(*) from branch where rel > 0),
    'sublocation_paths', coalesce((select jsonb_agg(x.p order by x.rel, x.p) from (
        select public._location_path(b.id) p, b.rel from branch b where b.rel > 0 order by b.rel limit 10) x), '[]'::jsonb),
    'articles', (select count(*) from linked),
    'articles_with_stock', (select count(*) from linked where stock <> 0),
    'article_list', coalesce((select jsonb_agg(jsonb_build_object('sku', x.sku, 'name', x.name, 'path', public._location_path(x.location_id), 'stock', x.stock) order by x.sku)
        from (select * from linked order by sku limit 10) x), '[]'::jsonb)
  ) into v_res;
  return v_res;
end $$;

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

  select * into l from public.warehouse_locations where id = v_id and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'ubicazione non trovata'); end if;
  select * into w from public.warehouses where id = l.warehouse_id and organization_id = v_org;
  if not w.active then perform public._fail('EC_STATO', format('%s è chiuso: non puoi modificarlo', w.name)); end if;
  v_path := public._location_path(l.id);

  select array_agg(b.id order by b.rel desc) into v_branch from public._location_branch(l.id) b;
  select coalesce(jsonb_agg(public._location_path(x) order by public._location_path(x)), '[]'::jsonb) into v_paths from unnest(v_branch) x;
  if cardinality(v_branch) > 1 and not v_confirm then
    perform public._fail('EC_DATI', format('«%s» ha %s sotto-ubicazioni: conferma l''eliminazione dell''intero ramo',
                                          v_path, cardinality(v_branch) - 1));
  end if;

  -- Articoli collegati: elenco (per l'audit) e scelta obbligatoria.
  select count(*), coalesce(jsonb_agg(jsonb_build_object('product_id', pr.id, 'sku', pr.sku, 'name', pr.name,
           'path', public._location_path(pl.location_id), 'stock', public._location_product_stock(pr.id, l.warehouse_id)) order by pr.sku), '[]'::jsonb)
    into v_n_arts, v_arts
    from public.product_locations pl join public.products pr on pr.id = pl.product_id
   where pl.organization_id = v_org and pl.location_id = any(v_branch);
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

-- -----------------------------------------------------------------------------
-- 5. Spostamento di un ramo
-- -----------------------------------------------------------------------------
create or replace function public.move_location(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org     uuid := public.auth_org_id();
  v_key     text := p->>'operation_key';
  v_hash    text;
  v_replay  jsonb;
  v_id      uuid;
  v_parent  uuid;
  l         public.warehouse_locations;
  par       public.warehouse_locations;
  w         public.warehouses;
  v_old     text;
  v_new     text;
  v_result  jsonb;
begin
  perform public._require_admin();
  if p is null or jsonb_typeof(p) <> 'object' then perform public._fail('EC_DATI', 'dati non validi'); end if;
  v_id := public._as_uuid(p->>'location_id', 'Ubicazione');
  v_parent := public._as_uuid(p->>'parent_id', 'Ubicazione superiore');
  v_hash := md5((p - 'operation_key')::text);
  perform pg_advisory_xact_lock(hashtext('ubicazioni:' || v_org::text));
  v_replay := public._location_replay(v_org, v_key, 'sposta', v_hash);
  if v_replay is not null then return v_replay; end if;

  select * into l from public.warehouse_locations where id = v_id and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'ubicazione non trovata'); end if;
  select * into w from public.warehouses where id = l.warehouse_id and organization_id = v_org;
  if not w.active then perform public._fail('EC_STATO', format('%s è chiuso: non puoi modificarlo', w.name)); end if;
  if not l.active then perform public._fail('EC_STATO', format('l''ubicazione «%s» è disattivata: riattivala prima di spostarla', l.name)); end if;
  v_old := public._location_path(l.id);
  if v_parent is not null then
    select * into par from public.warehouse_locations where id = v_parent and organization_id = v_org;
    if not found then perform public._fail('EC_DATI', 'ubicazione di destinazione non trovata'); end if;
    if par.warehouse_id <> l.warehouse_id then perform public._fail('EC_DATI', 'puoi spostare un''ubicazione solo dentro lo stesso magazzino'); end if;
    if exists (select 1 from public._location_branch(l.id) b where b.id = par.id) then
      perform public._fail('EC_DATI', 'non puoi spostare un''ubicazione dentro se stessa o in una sua sotto-ubicazione');
    end if;
    if not par.active then perform public._fail('EC_STATO', format('l''ubicazione «%s» non è attiva', par.name)); end if;
  end if;

  if l.parent_id is not distinct from v_parent then
    v_result := jsonb_build_object('changed', false, 'old_path', v_old, 'new_path', v_old, 'duplicate', false);
  else
    begin
      update public.warehouse_locations set parent_id = v_parent where id = l.id;
    exception when unique_violation then
      perform public._fail('EC_DATI', format('nella destinazione esiste già un''ubicazione «%s»', l.name));
    end;
    -- Le sotto-ubicazioni spente da un'ubicazione fuori dal ramo non dipendono più da lei.
    update public.warehouse_locations c set deactivated_with = null
     where c.id in (select b.id from public._location_branch(l.id) b)
       and c.deactivated_with is not null
       and c.deactivated_with not in (select b.id from public._location_branch(l.id) b);
    v_new := public._location_path(l.id);
    v_result := jsonb_build_object('changed', true, 'old_path', v_old, 'new_path', v_new, 'duplicate', false);
    perform public.write_audit(v_org, 'ubicazione.spostata', 'warehouse_location', l.id,
      format('Ubicazione in %s spostata: «%s» → «%s»', w.name, v_old, v_new),
      jsonb_build_object('old_parent', l.parent_id, 'new_parent', v_parent, 'old_path', v_old, 'new_path', v_new,
                         'sublocations', (select count(*) - 1 from public._location_branch(l.id))));
  end if;
  insert into public.location_requests (organization_id, operation_key, kind, content_hash, profile_id, result)
  values (v_org, v_key, 'sposta', v_hash, public.auth_profile_id(), v_result);
  return v_result;
end $$;

-- -----------------------------------------------------------------------------
-- 6. Import con percorso a più livelli
-- -----------------------------------------------------------------------------
create or replace function public.import_initial_inventory_v2(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org      uuid := public.auth_org_id();
  v_wh       uuid;
  a          jsonb;
  v_sku      text;
  v_path     text[];
  v_name     text;
  v_new      text[] := '{}';
  v_paths    jsonb := '{}'::jsonb;
  v_stripped jsonb;
  v_res      jsonb;
  v_loc      uuid;
  v_pid      uuid;
  k          text;
begin
  if v_org is null or not public.has_role('admin') then
    perform public._fail('EC_PERMESSO', 'solo il titolare importa l''inventario iniziale');
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    perform public._fail('EC_DATI', 'dati dell''import non validi');
  end if;
  if jsonb_typeof(coalesce(p_payload->'articles', '[]'::jsonb)) <> 'array' then
    perform public._fail('EC_DATI', 'articoli e righe devono essere elenchi');
  end if;
  v_wh := public._as_uuid(p_payload->>'warehouse_id', 'Magazzino');

  -- Percorsi: location_path (fino a 6 livelli) oppure location/sublocation (file a due colonne).
  for a in select * from jsonb_array_elements(coalesce(p_payload->'articles', '[]'::jsonb)) loop
    v_sku := trim(coalesce(a->>'sku', ''));
    if a ? 'location_path' and jsonb_typeof(a->'location_path') = 'array' then
      select coalesce(array_agg(trim(e) order by o), '{}') into v_path
        from jsonb_array_elements_text(a->'location_path') with ordinality as t(e, o);
    elsif a ? 'location_path' and jsonb_typeof(a->'location_path') <> 'null' then
      perform public._fail('EC_DATI', format('articolo %s: percorso dell''ubicazione non valido', v_sku));
    else
      if nullif(trim(coalesce(a->>'sublocation', '')), '') is not null and nullif(trim(coalesce(a->>'location', '')), '') is null then
        perform public._fail('EC_DATI', format('articolo %s: sotto-ubicazione senza ubicazione', v_sku));
      end if;
      v_path := array_remove(array[nullif(trim(coalesce(a->>'location', '')), ''), nullif(trim(coalesce(a->>'sublocation', '')), '')], null);
    end if;
    if cardinality(v_path) > 6 then
      perform public._fail('EC_DATI', format('articolo %s: al massimo 6 livelli di ubicazione', v_sku));
    end if;
    foreach v_name in array v_path loop
      if length(v_name) = 0 then perform public._fail('EC_DATI', format('articolo %s: un livello dell''ubicazione è vuoto', v_sku)); end if;
      if length(v_name) > 40 then perform public._fail('EC_DATI', format('ubicazione «%s»: da 1 a 40 caratteri', v_name)); end if;
    end loop;
    if v_sku <> '' and cardinality(v_path) > 0
       and not exists (select 1 from public.products where organization_id = v_org and sku = v_sku)
       and not (v_paths ? v_sku) then
      v_new := v_new || v_sku;
      v_paths := v_paths || jsonb_build_object(v_sku, to_jsonb(v_path));
    end if;
  end loop;

  -- La funzione originale crea articoli e movimenti senza ubicazioni.
  select jsonb_set(p_payload, '{articles}', coalesce((
    select jsonb_agg((e - 'location_path') || jsonb_build_object('location', '', 'sublocation', '') order by o)
      from jsonb_array_elements(coalesce(p_payload->'articles', '[]'::jsonb)) with ordinality as t(e, o)), '[]'::jsonb))
    into v_stripped;
  v_res := public.import_initial_inventory(v_stripped);
  if coalesce((v_res->>'duplicate')::boolean, false) then return v_res; end if;

  -- Ubicazioni degli articoli creati adesso, livello per livello.
  foreach k in array v_new loop
    select id into v_pid from public.products where organization_id = v_org and sku = k;
    if v_pid is null then continue; end if;
    v_loc := null;
    for v_name in select jsonb_array_elements_text(v_paths->k) loop
      v_loc := public._ensure_location(v_org, v_wh, v_loc, v_name);
    end loop;
    insert into public.product_locations (organization_id, product_id, warehouse_id, location_id)
    values (v_org, v_pid, v_wh, v_loc)
    on conflict (organization_id, product_id, warehouse_id) do nothing;
  end loop;
  return v_res;
end $$;

-- -----------------------------------------------------------------------------
-- 7. Privilegi: scritture solo dalle funzioni
-- -----------------------------------------------------------------------------
revoke all on function
  public._location_depth(uuid), public._location_branch(uuid), public._location_path(uuid),
  public._location_replay(uuid, text, text, text), public._location_product_stock(uuid, uuid),
  public.guard_warehouse_location_tree()
from public, anon, authenticated;
revoke all on function
  public.create_location(uuid, uuid, text), public.set_location_active(uuid, boolean),
  public.location_delete_preview(uuid), public.delete_location(jsonb), public.move_location(jsonb),
  public.import_initial_inventory_v2(jsonb)
from public, anon;
grant execute on function
  public.create_location(uuid, uuid, text), public.set_location_active(uuid, boolean),
  public.location_delete_preview(uuid), public.delete_location(jsonb), public.move_location(jsonb),
  public.import_initial_inventory_v2(jsonb)
to authenticated;

-- Verifica finale del catalogo.
do $$
begin
  if exists (select 1 from pg_trigger where tgrelid = 'public.warehouse_locations'::regclass and tgname = 'warehouse_locations_00_guard') then
    raise exception '0023: il vecchio trigger dei due livelli è ancora presente';
  end if;
  if has_table_privilege('authenticated', 'public.warehouse_locations', 'insert')
     or has_table_privilege('authenticated', 'public.warehouse_locations', 'update')
     or has_table_privilege('authenticated', 'public.warehouse_locations', 'delete')
     or has_table_privilege('authenticated', 'public.location_requests', 'select') then
    raise exception '0023: scritture dirette ancora consentite';
  end if;
  if has_function_privilege('anon', 'public.delete_location(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public._location_branch(uuid)', 'execute') then
    raise exception '0023: privilegi delle funzioni non corretti';
  end if;
end $$;
