-- =============================================================================
-- EDILCONTROL — Blindatura del registro di magazzino
-- -----------------------------------------------------------------------------
-- Regola assoluta: nessun movimento di magazzino può essere perso, modificato o
-- cancellato; i dati riservati non arrivano a chi non li deve vedere.
--
--  1. Codici d'errore stabili (EC_GIACENZA, EC_PERMESSO, EC_DATI, EC_CHIAVE, EC_STATO).
--  2. Registro immutabile: stock_movements, stock_operations, audit_logs.
--  3. FK del registro in NO ACTION; anagrafiche non cancellabili (si disattivano).
--  4. Rapportini: una bozza con movimenti collegati non si cancella.
--  5. Audit con {old, new} e audit degli inserimenti nel registro.
--  6. Visibilità di movimenti, operazioni e giacenze per magazzino e cantiere.
--  7. Costi riservati: unit_cost e hourly_cost solo tramite funzioni del titolare.
--  8. Numerazione senza troncamento, anno di Europe/Rome.
--  9. Storage: un file collegato a un documento non si cancella.
-- 10. Movimenti: lock per organizzazione, chiavi non dirottabili, dati decisi dal
--     server (costo, autore, data), stesse regole e permessi del TypeScript.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Errori con codice stabile
-- -----------------------------------------------------------------------------
-- Il messaggio inizia con il codice: il client lo riconosce senza interpretare il testo.
create or replace function public._fail(p_code text, p_message text) returns void
language plpgsql set search_path = public as $$
begin
  raise exception using errcode = 'P0001', message = p_code || ': ' || p_message;
end $$;

-- UUID dal JSON del client: formato verificato, altrimenti EC_DATI (mai un errore di cast generico).
create or replace function public._as_uuid(p_value text, p_what text) returns uuid
language plpgsql set search_path = public as $$
begin
  if p_value is null or p_value = '' then
    return null;
  end if;
  if p_value !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    perform public._fail('EC_DATI', format('%s non valido', p_what));
  end if;
  return p_value::uuid;
end $$;

-- Quantità dal JSON del client: numero positivo con al massimo 3 decimali (come la colonna).
create or replace function public._as_qty(p_value text) returns numeric
language plpgsql set search_path = public as $$
declare
  v numeric;
begin
  if p_value is null or p_value !~ '^\s*[0-9]+(\.[0-9]+)?\s*$' then
    perform public._fail('EC_DATI', 'la quantità deve essere un numero maggiore di zero');
  end if;
  v := p_value::numeric;
  if v <= 0 then
    perform public._fail('EC_DATI', 'la quantità deve essere un numero maggiore di zero');
  end if;
  if v <> round(v, 3) then
    perform public._fail('EC_DATI', 'la quantità ammette al massimo 3 decimali');
  end if;
  return v;
end $$;

-- Chiave di idempotenza: il client invia SOLO un UUID; il prefisso lo aggiunge il server.
-- Nessun carattere speciale (%, _, :) può entrare in una chiave scelta dal client.
create or replace function public._op_key(p_prefix text, p_raw text) returns text
language plpgsql set search_path = public as $$
begin
  if p_raw is null or p_raw !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    perform public._fail('EC_CHIAVE', 'chiave operazione non valida: atteso un UUID generato all''apertura del modulo');
  end if;
  return p_prefix || ':' || lower(p_raw);
end $$;

-- -----------------------------------------------------------------------------
-- 2. Registro immutabile
-- -----------------------------------------------------------------------------
-- UPDATE, DELETE e TRUNCATE falliscono SEMPRE, anche per service_role e SQL Editor.
-- Unica eccezione: la cancellazione a cascata di un'organizzazione già eliminata,
-- con il consenso esplicito `edilcontrol.allow_org_delete = 'on'` (vedi 0004).
-- Le correzioni si fanno con nuovi movimenti (storno, rettifica).
-- Limite: il proprietario del database può disattivare i trigger
-- (ALTER TABLE … DISABLE TRIGGER, session_replication_role): serve anche il
-- backup esterno del registro (docs/architettura.md §5).
create or replace function public.guard_ledger_immutable() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if coalesce(current_setting('edilcontrol.allow_org_delete', true), '') = 'on'
       and not exists (select 1 from public.organizations o where o.id = old.organization_id) then
      return old;
    end if;
  end if;
  raise exception using errcode = 'P0001',
    message = format('EC_STATO: %s è un registro immutabile: %s non consentito. Le correzioni si registrano con un nuovo movimento (storno o rettifica).',
                     tg_table_name, tg_op);
end $$;

do $$
declare
  t text;
begin
  foreach t in array array['stock_movements', 'stock_operations', 'audit_logs'] loop
    execute format('create trigger %I before update or delete on public.%I for each row execute function public.guard_ledger_immutable()',
                   t || '_00_immutable', t);
    execute format('create trigger %I before truncate on public.%I for each statement execute function public.guard_ledger_immutable()',
                   t || '_00_no_truncate', t);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 3. FK del registro in NO ACTION; anagrafiche non cancellabili
-- -----------------------------------------------------------------------------
-- user_id, supplier_id (stock_movements) e profile_id (audit_logs) erano ON DELETE
-- SET NULL: cancellare un profilo o un fornitore avrebbe RISCRITTO il registro.
-- Ora una riga collegata impedisce la cancellazione. Resta la cascata dalla sola
-- organizzazione (cancellazione con consenso esplicito, vedi sopra).
do $$
declare
  c record;
begin
  for c in
    select con.conname, rel.relname, pg_get_constraintdef(con.oid) as def
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    where rel.relnamespace = 'public'::regnamespace
      and rel.relname in ('stock_movements', 'stock_operations', 'audit_logs')
      and con.contype = 'f'
      and con.confdeltype <> 'a'
      and con.confrelid <> 'public.organizations'::regclass
  loop
    execute format('alter table public.%I drop constraint %I', c.relname, c.conname);
    execute format('alter table public.%I add constraint %I %s', c.relname, c.conname,
                   regexp_replace(c.def, ' ON DELETE (SET NULL|SET DEFAULT|CASCADE|RESTRICT)', ''));
  end loop;
end $$;

-- Profili, dipendenti, fornitori, magazzini e articoli si DISATTIVANO (active = false,
-- status 'non_attivo', close_warehouse), non si cancellano: nessun privilegio né policy di DELETE.
revoke delete on public.profiles, public.employees, public.suppliers, public.warehouses, public.products from authenticated;

drop policy if exists profiles_admin_write on public.profiles;
drop policy if exists employees_admin_write on public.employees;
drop policy if exists suppliers_admin_write on public.suppliers;
drop policy if exists products_admin_write on public.products;
drop policy if exists warehouses_admin_write on public.warehouses;

create policy profiles_admin_insert on public.profiles for insert to authenticated
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy profiles_admin_update on public.profiles for update to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy employees_admin_insert on public.employees for insert to authenticated
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy employees_admin_update on public.employees for update to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy suppliers_admin_insert on public.suppliers for insert to authenticated
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy suppliers_admin_update on public.suppliers for update to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy products_admin_insert on public.products for insert to authenticated
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy products_admin_update on public.products for update to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));

-- Magazzini: si creano, chiudono e assegnano solo con le funzioni dedicate
-- (create_warehouse, close_warehouse, set_warehouse_responsible). Via API il
-- titolare modifica solo nome, codice, indirizzo e targa.
revoke insert, update on public.warehouses from authenticated;
grant update (name, code, address, plate) on public.warehouses to authenticated;
create policy warehouses_admin_update on public.warehouses for update to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));

-- -----------------------------------------------------------------------------
-- 4. Rapportini: una bozza con movimenti collegati non si cancella
-- -----------------------------------------------------------------------------
create or replace function public.report_has_movements(p_report uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.stock_movements m where m.source_type = 'rapportino' and m.source_id = p_report)
      or exists (select 1 from public.daily_report_materials d where d.report_id = p_report and d.movement_id is not null)
$$;

drop policy if exists daily_reports_delete_draft on public.daily_reports;
create policy daily_reports_delete_draft on public.daily_reports for delete to authenticated
  using (organization_id = public.auth_org_id() and author_id = public.auth_profile_id()
         and status = 'bozza' and not public.report_has_movements(id));

-- -----------------------------------------------------------------------------
-- 5. Audit: dettaglio {old, new} e inserimenti nel registro
-- -----------------------------------------------------------------------------
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_row     jsonb;
  v_org     uuid;
  v_details jsonb;
begin
  if current_setting('edilcontrol.seeding', true) = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    v_row := to_jsonb(old);
    v_details := jsonb_build_object('old', to_jsonb(old), 'new', null);
  elsif tg_op = 'UPDATE' then
    v_row := to_jsonb(new);
    v_details := jsonb_build_object('old', to_jsonb(old), 'new', to_jsonb(new));
  else
    v_row := to_jsonb(new);
    v_details := jsonb_build_object('old', null, 'new', to_jsonb(new));
  end if;
  v_org := (v_row->>'organization_id')::uuid;
  -- Cascata dalla cancellazione dell'organizzazione: nessuna riga di audit (vedi 0004).
  if not exists (select 1 from public.organizations where id = v_org) then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  insert into public.audit_logs (organization_id, profile_id, action, entity_type, entity_id, summary, details)
  values (v_org, public.audit_actor(v_org), lower(tg_op), tg_table_name,
          case when (v_row->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (v_row->>'id')::uuid end,
          format('%s %s', lower(tg_op), tg_table_name), v_details);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create trigger stock_movements_audit after insert on public.stock_movements
  for each row execute function public.audit_row();
create trigger stock_operations_audit after insert on public.stock_operations
  for each row execute function public.audit_row();

-- -----------------------------------------------------------------------------
-- 6. Visibilità di movimenti, operazioni e giacenze
-- -----------------------------------------------------------------------------
-- Un movimento è visibile se:
--   * il cantiere è nullo oppure accessibile (can_access_site), E
--   * ogni magazzino non nullo è permanente oppure un temporaneo accessibile
--     (can_access_warehouse), E
--   * se non riguarda un cantiere, l'utente consulta il magazzino (titolare,
--     capocantiere) oppure il movimento tocca un suo magazzino temporaneo
--     (l'operaio vede l'affidamento al proprio furgone, non i carichi interni).
-- Stessa regola di movementScope (src/lib/domain/inventory.ts).
create or replace function public._warehouse_visible(p_warehouse uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_warehouse is null
      or exists (select 1 from public.warehouses w where w.id = p_warehouse and w.kind in ('principale', 'deposito'))
      or public.can_access_warehouse(p_warehouse)
$$;

create or replace function public.can_see_movement(p_site uuid, p_from uuid, p_to uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.auth_role() is null then false
    when public.auth_role() = 'admin' then true
    else (p_site is null or public.can_access_site(p_site))
         and public._warehouse_visible(p_from)
         and public._warehouse_visible(p_to)
         and (p_site is not null
              or public.auth_role() = 'capocantiere'
              or exists (select 1 from public.warehouses w
                         where w.id in (p_from, p_to) and w.kind not in ('principale', 'deposito')))
  end
$$;

drop policy if exists stock_movements_select on public.stock_movements;
create policy stock_movements_select on public.stock_movements for select to authenticated
  using (organization_id = public.auth_org_id()
         and public.can_see_movement(site_id, from_warehouse_id, to_warehouse_id));
create policy stock_operations_select on public.stock_operations for select to authenticated
  using (organization_id = public.auth_org_id()
         and public.can_see_movement(site_id, from_warehouse_id, to_warehouse_id));

-- Giacenze: totali completi, ma solo dei magazzini che l'utente vede (stessa regola
-- dei magazzini: per l'operaio solo i suoi temporanei).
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
  where public.can_access_warehouse(x.warehouse_id)
  group by x.product_id, x.warehouse_id
$$;

-- -----------------------------------------------------------------------------
-- 7. Costi riservati
-- -----------------------------------------------------------------------------
-- Nessun SELECT sull'intera tabella: authenticated legge le colonne una per una,
-- escluse quelle di costo. Il titolare legge i costi con product_costs(),
-- movement_costs(p_after_seq) ed employee_costs().
-- Conseguenza (pacchetto 3): le letture usano elenchi espliciti di colonne, mai
-- `select *`; le colonne aggiunte in futuro vanno concesse esplicitamente.
do $$
declare
  r    record;
  cols text;
begin
  for r in select * from (values ('products', 'unit_cost'), ('stock_movements', 'unit_cost'), ('employees', 'hourly_cost')) v(t, c) loop
    execute format('revoke select on public.%I from authenticated', r.t);
    select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns
    where table_schema = 'public' and table_name = r.t and column_name <> r.c;
    execute format('grant select (%s) on public.%I to authenticated', cols, r.t);
  end loop;
end $$;

create or replace function public.product_costs()
returns table (product_id uuid, unit_cost numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role('admin') then
    perform public._fail('EC_PERMESSO', 'i costi sono riservati al titolare');
  end if;
  return query select p.id, p.unit_cost::numeric from public.products p
               where p.organization_id = public.auth_org_id() order by p.id;
end $$;

create or replace function public.movement_costs(p_after_seq bigint default 0)
returns table (movement_id uuid, seq bigint, unit_cost numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role('admin') then
    perform public._fail('EC_PERMESSO', 'i costi sono riservati al titolare');
  end if;
  return query select m.id, m.seq, m.unit_cost::numeric from public.stock_movements m
               where m.organization_id = public.auth_org_id() and m.seq > coalesce(p_after_seq, 0)
               order by m.seq;
end $$;

create or replace function public.employee_costs()
returns table (employee_id uuid, hourly_cost numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role('admin') then
    perform public._fail('EC_PERMESSO', 'i costi sono riservati al titolare');
  end if;
  return query select e.id, e.hourly_cost::numeric from public.employees e
               where e.organization_id = public.auth_org_id() order by e.id;
end $$;

-- -----------------------------------------------------------------------------
-- 8. Numerazione: nessun troncamento, anno italiano
-- -----------------------------------------------------------------------------
-- lpad(…, 3) troncava: il 1000° numero diventava "100" e collideva con il 100°.
-- Ora: 001…999, poi il numero intero (1000, 1001, …). L'anno è quello di Roma:
-- a cavallo di Capodanno UTC e Italia differiscono di 1–2 ore.
create or replace function public.next_document_number(p_org uuid, p_key text, p_prefix text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_year  integer := extract(year from (now() at time zone 'Europe/Rome'))::integer;
  v_value bigint;
begin
  insert into public.document_counters (organization_id, key, year, value)
  values (p_org, p_key, v_year, 1)
  on conflict (organization_id, key, year) do update set value = public.document_counters.value + 1
  returning value into v_value;
  return format('%s-%s-%s', p_prefix, v_year,
                case when v_value < 1000 then lpad(v_value::text, 3, '0') else v_value::text end);
end $$;

-- -----------------------------------------------------------------------------
-- 9. Storage: file collegati a un documento (o a una foto) non cancellabili
-- -----------------------------------------------------------------------------
create or replace function public.storage_object_linked(p_bucket text, p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select (p_bucket = 'documents' and exists (select 1 from public.documents d where d.storage_path = p_name))
      or (p_bucket = 'site-photos' and exists (select 1 from public.photos p where p.storage_path = p_name))
$$;

drop policy if exists storage_delete on storage.objects;
create policy storage_delete on storage.objects for delete to authenticated
  using (bucket_id in ('site-photos', 'documents')
         and public.has_role('admin')
         and public.storage_path_allowed(name, bucket_id)
         and not public.storage_object_linked(bucket_id, name));

-- -----------------------------------------------------------------------------
-- 10. Movimenti
-- -----------------------------------------------------------------------------
-- Ordine: ogni RPC che scrive movimenti esegue come PRIMA istruzione
--   perform pg_advisory_xact_lock(hashtext('mov:' || org));
-- (rilasciato al commit), poi blocca gli articoli FOR UPDATE in ordine di id.
-- Così i movimenti di un'organizzazione si registrano uno alla volta e `seq`
-- cresce nell'ordine di commit: chi legge "dopo l'ultimo seq" non perde righe.

-- Blocca gli articoli in ordine di id (mai in ordine diverso tra due transazioni).
create or replace function public._lock_products(p_org uuid, p_products uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from public.products p
   where p.organization_id = p_org and p.id = any(p_products)
   order by p.id
   for update;
end $$;

-- Netto consegnato a un cantiere (scarichi − resi), come siteMaterialSummary (TS).
create or replace function public._site_net(p_org uuid, p_site uuid, p_product uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when m.type = 'scarico_cantiere' then m.quantity else -m.quantity end), 0)
  from public.stock_movements m
  where m.organization_id = p_org and m.site_id = p_site and m.product_id = p_product
    and m.type in ('scarico_cantiere', 'reso_cantiere')
$$;

-- Inserimento di UN movimento con tutte le verifiche. Uso interno (mai esposta).
-- Il chiamante ha già preso il lock dell'organizzazione e costruito `m` con i soli
-- campi ammessi: costo, autore e data li decide questa funzione.
-- Restituisce l'id del movimento; con una chiave già usata per lo STESSO
-- contenuto restituisce il movimento esistente (duplicato), con contenuto
-- diverso solleva EC_CHIAVE.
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

  -- 8) Avviso di scorta bassa (una notifica al giorno per prodotto)
  select coalesce(sum(case when to_warehouse_id is not null then quantity else 0 end), 0)
       - coalesce(sum(case when from_warehouse_id is not null then quantity else 0 end), 0)
    into v_total
  from public.stock_movements where product_id = v_product;
  if p.min_stock > 0 and v_total < p.min_stock then
    insert into public.notifications (organization_id, type, title, message, href, audience, dedupe_key)
    values (p_org, 'scorta_bassa', format('Scorta bassa: %s', p.name),
            format('Giacenza totale %s, scorta minima %s', v_total, p.min_stock),
            format('/magazzino/%s', v_product), array['admin'],
            format('scorta_bassa:%s:%s', v_product, to_char(now(), 'YYYY-MM-DD')))
    on conflict (organization_id, dedupe_key) do nothing;
  end if;

  return v_id;
end $$;

-- -----------------------------------------------------------------------------
-- RPC: movimento manuale (titolare) o consumo diretto (titolare, capocantiere)
-- -----------------------------------------------------------------------------
-- Campi ammessi dal client: product_id, quantity, type, from_warehouse_id,
-- to_warehouse_id, site_id, supplier_id, reason, document_ref, mode
-- ('manuale' | 'consumo'), operation_key (UUID), client_recorded_at.
-- Ignorati: unit_cost, user_id, occurred_at, source_*.
-- Matrice (come il TS): titolare tutti i tipi storici; capocantiere solo
-- consumo (scarico) e reso dai propri cantieri; operaio nessuno (dichiara i
-- materiali nel rapportino). Affidamento e rientro: register_stock_operation.
create or replace function public.register_stock_movement(p_movement jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_org     uuid := public.auth_org_id();
  v_role    text := public.auth_role();
  v_type    text;
  v_mode    text;
  v_site    uuid;
  v_from    uuid;
  v_to      uuid;
  v_key     text;
  v_product uuid;
  v_existed boolean;
  v_id      uuid;
begin
  perform pg_advisory_xact_lock(hashtext('mov:' || coalesce(public.auth_org_id()::text, '')));
  if v_org is null then
    perform public._fail('EC_PERMESSO', 'utente non autenticato o profilo non attivo');
  end if;
  if p_movement is null or jsonb_typeof(p_movement) <> 'object' then
    perform public._fail('EC_DATI', 'movimento non valido');
  end if;
  v_type := p_movement->>'type';
  if v_type is null or v_type not in ('carico_iniziale','acquisto','scarico_cantiere','reso_cantiere','trasferimento','rettifica','reso_fornitore') then
    perform public._fail('EC_DATI', 'tipo di movimento non valido (affidamento e rientro si registrano come operazione)');
  end if;
  if v_role = 'operaio' or v_role is null then
    perform public._fail('EC_PERMESSO', 'l''operaio non scarica dal magazzino: dichiara i materiali nel lavoro o nel rapportino');
  end if;
  v_mode := coalesce(nullif(p_movement->>'mode', ''),
                     case when v_type = 'scarico_cantiere' and v_role <> 'admin' then 'consumo' else 'manuale' end);
  if v_mode = 'consumo' then
    if v_type <> 'scarico_cantiere' then
      perform public._fail('EC_DATI', 'il consumo è uno scarico verso un cantiere');
    end if;
  elsif v_mode = 'manuale' then
    if v_role <> 'admin' and v_type <> 'reso_cantiere' then
      perform public._fail('EC_PERMESSO', 'operazione di magazzino non consentita per il tuo ruolo');
    end if;
  else
    perform public._fail('EC_DATI', 'modalità non valida');
  end if;

  v_product := public._as_uuid(p_movement->>'product_id', 'Articolo');
  v_site := public._as_uuid(p_movement->>'site_id', 'Cantiere');
  v_from := public._as_uuid(p_movement->>'from_warehouse_id', 'Magazzino di origine');
  v_to := public._as_uuid(p_movement->>'to_warehouse_id', 'Magazzino di destinazione');
  if v_role <> 'admin' then
    if v_site is null or not public.can_access_site(v_site) then
      perform public._fail('EC_PERMESSO', 'cantiere non accessibile');
    end if;
    if (v_from is not null and not public.can_access_warehouse(v_from))
       or (v_to is not null and not public.can_access_warehouse(v_to)) then
      perform public._fail('EC_PERMESSO', 'magazzino non accessibile');
    end if;
    if nullif(p_movement->>'supplier_id', '') is not null then
      perform public._fail('EC_PERMESSO', 'il fornitore si indica solo dal titolare');
    end if;
  end if;
  if v_type = 'rettifica' and length(trim(coalesce(p_movement->>'reason', ''))) < 3 then
    perform public._fail('EC_DATI', 'rettifica: scrivi la causale (almeno 3 caratteri)');
  end if;
  if v_type = 'reso_fornitore' and nullif(p_movement->>'supplier_id', '') is null then
    perform public._fail('EC_DATI', 'reso a fornitore: indica il fornitore');
  end if;
  if v_type not in ('acquisto', 'reso_fornitore') and nullif(p_movement->>'supplier_id', '') is not null then
    perform public._fail('EC_DATI', 'il fornitore si indica solo per acquisti e resi a fornitore');
  end if;

  v_key := public._op_key(case when v_mode = 'consumo' then 'consumo' else 'manual' end, p_movement->>'operation_key');
  perform public._lock_products(v_org, array[v_product]);
  v_existed := exists (select 1 from public.stock_movements where organization_id = v_org and operation_key = v_key);

  v_id := public._post_movement(v_org, jsonb_build_object(
    'product_id', v_product, 'quantity', p_movement->>'quantity', 'type', v_type,
    'from_warehouse_id', v_from, 'to_warehouse_id', v_to, 'site_id', v_site,
    'supplier_id', nullif(p_movement->>'supplier_id', ''),
    'reason', left(coalesce(p_movement->>'reason', ''), 500),
    'document_ref', left(coalesce(p_movement->>'document_ref', ''), 100),
    'source_type', case when v_mode = 'consumo' then 'consumo' else 'manuale' end,
    'operation_key', v_key,
    'client_recorded_at', p_movement->>'client_recorded_at'));
  if not v_existed then
    perform public.write_audit(v_org, case when v_mode = 'consumo' then 'magazzino.consumo' else 'magazzino.movimento' end,
                               'stock_movement', v_id, format('Movimento %s di %s', v_type, p_movement->>'quantity'),
                               p_movement - 'unit_cost' - 'user_id' - 'occurred_at');
  end if;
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
  perform pg_advisory_xact_lock(hashtext('mov:' || coalesce(public.auth_org_id()::text, '')));
  select * into r from public.daily_reports where id = p_report for update;
  if not found or r.organization_id is distinct from public.auth_org_id() then
    perform public._fail('EC_DATI', 'rapportino non trovato');
  end if;
  if r.author_id is distinct from public.auth_profile_id() and not public.has_role('admin') then
    perform public._fail('EC_PERMESSO', 'solo l''autore può inviare il rapportino');
  end if;
  if r.status not in ('bozza', 'respinto') then
    perform public._fail('EC_STATO', 'il rapportino è già stato inviato');
  end if;
  if not public.can_access_site(r.site_id) then
    perform public._fail('EC_PERMESSO', 'cantiere non accessibile');
  end if;
  if not exists (select 1 from public.daily_report_workers where report_id = r.id) then
    perform public._fail('EC_DATI', 'indica almeno una persona presente');
  end if;
  if not exists (select 1 from public.daily_report_works where report_id = r.id and length(trim(description)) > 0) then
    perform public._fail('EC_DATI', 'descrivi almeno una lavorazione svolta');
  end if;

  perform public._lock_products(r.organization_id, array(
    select product_id from public.daily_report_materials
    where report_id = r.id and source = 'magazzino' and movement_id is null));

  for line in
    select * from public.daily_report_materials
    where report_id = r.id and source = 'magazzino' and movement_id is null
    order by product_id, id
  loop
    if line.warehouse_id is null then
      perform public._fail('EC_DATI', 'indica il magazzino di prelievo per ogni materiale');
    end if;
    if not public.can_access_warehouse(line.warehouse_id) then
      perform public._fail('EC_PERMESSO', 'magazzino di prelievo non accessibile');
    end if;
    -- Chiave costruita dal server con id del server: nessun dato del client.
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

-- -----------------------------------------------------------------------------
-- RPC: consegna di una richiesta materiali (anche parziale)
-- -----------------------------------------------------------------------------
-- Chiavi riga: request:{richiesta}:delivery:{uuid}:{riga}. Idempotenza con
-- confronto ESATTO delle chiavi attese (mai LIKE): una seconda consegna con la
-- stessa chiave e lo stesso contenuto è un duplicato (0 righe), con contenuto
-- diverso è un errore.
create or replace function public.deliver_material_request(
  p_request uuid, p_warehouse uuid, p_lines jsonb, p_note text, p_operation_key text
) returns integer language plpgsql security definer set search_path = public as $$
declare
  r          public.material_requests;
  it         public.material_request_items;
  v_line     jsonb;
  v_qty      numeric;
  v_item     uuid;
  v_op       text;
  v_key      text;
  v_keys     text[] := '{}';
  v_found    integer;
  v_delivery uuid;
  v_mv       uuid;
  v_count    integer := 0;
  v_open     integer;
begin
  perform pg_advisory_xact_lock(hashtext('mov:' || coalesce(public.auth_org_id()::text, '')));
  if not public.has_role('admin') then
    perform public._fail('EC_PERMESSO', 'solo il titolare (o il magazzino) può registrare le consegne');
  end if;
  v_op := lower(substr(public._op_key('x', p_operation_key), 3));
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    perform public._fail('EC_DATI', 'righe della consegna non valide');
  end if;
  select * into r from public.material_requests where id = p_request and organization_id = public.auth_org_id() for update;
  if not found then
    perform public._fail('EC_DATI', 'richiesta non trovata');
  end if;

  -- Idempotenza a livello di consegna: chiavi attese, confronto esatto.
  for v_line in select * from jsonb_array_elements(p_lines) loop
    if nullif(v_line->>'quantity', '') is null or (v_line->>'quantity') ~ '^\s*0*(\.0*)?\s*$' then continue; end if;
    v_item := public._as_uuid(v_line->>'item_id', 'Riga della richiesta');
    v_keys := v_keys || format('request:%s:delivery:%s:%s', r.id, v_op, v_item);
  end loop;
  select count(*) into v_found from public.stock_movements
   where organization_id = r.organization_id and operation_key = any(v_keys);
  if v_found > 0 then
    if v_found <> cardinality(v_keys) then
      perform public._fail('EC_CHIAVE', 'questa consegna risulta già registrata con dati diversi');
    end if;
    for v_line in select * from jsonb_array_elements(p_lines) loop
      if nullif(v_line->>'quantity', '') is null or (v_line->>'quantity') ~ '^\s*0*(\.0*)?\s*$' then continue; end if;
      v_item := public._as_uuid(v_line->>'item_id', 'Riga della richiesta');
      if not exists (select 1 from public.stock_movements m join public.material_request_items i on i.id = v_item
                     where m.organization_id = r.organization_id
                       and m.operation_key = format('request:%s:delivery:%s:%s', r.id, v_op, v_item)
                       and m.product_id = i.product_id and m.quantity = public._as_qty(v_line->>'quantity')
                       and m.from_warehouse_id = p_warehouse and m.type = 'scarico_cantiere') then
        perform public._fail('EC_CHIAVE', 'questa consegna risulta già registrata con dati diversi');
      end if;
    end loop;
    return 0;
  end if;

  if r.status not in ('approvata', 'in_ordine', 'parzialmente_consegnata') then
    perform public._fail('EC_STATO', 'la richiesta deve essere approvata prima della consegna');
  end if;

  perform public._lock_products(r.organization_id, array(
    select i.product_id from public.material_request_items i
    where i.request_id = r.id and i.id in (select (e->>'item_id')::uuid from jsonb_array_elements(p_lines) e)));

  insert into public.material_request_deliveries (request_id, organization_id, warehouse_id, user_id, note)
  values (r.id, r.organization_id, p_warehouse, public.auth_profile_id(), left(coalesce(p_note, ''), 500))
  returning id into v_delivery;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    if nullif(v_line->>'quantity', '') is null or (v_line->>'quantity') ~ '^\s*0*(\.0*)?\s*$' then continue; end if;
    v_qty := public._as_qty(v_line->>'quantity');
    v_item := public._as_uuid(v_line->>'item_id', 'Riga della richiesta');
    select * into it from public.material_request_items where id = v_item and request_id = r.id for update;
    if not found then
      perform public._fail('EC_DATI', 'riga della richiesta non valida');
    end if;
    if it.quantity_delivered + v_qty > coalesce(it.quantity_approved, it.quantity_requested) then
      perform public._fail('EC_DATI', 'quantità consegnata superiore a quella approvata');
    end if;
    v_key := format('request:%s:delivery:%s:%s', r.id, v_op, it.id);
    v_mv := public._post_movement(r.organization_id, jsonb_build_object(
      'product_id', it.product_id, 'quantity', v_qty, 'type', 'scarico_cantiere',
      'from_warehouse_id', p_warehouse, 'site_id', r.site_id,
      'reason', format('Consegna richiesta %s', r.number), 'document_ref', r.number,
      'source_type', 'richiesta', 'source_id', r.id, 'operation_key', v_key));
    insert into public.material_request_delivery_lines (delivery_id, item_id, organization_id, quantity, movement_id)
    values (v_delivery, it.id, r.organization_id, v_qty, v_mv);
    update public.material_request_items set quantity_delivered = quantity_delivered + v_qty where id = it.id;
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    perform public._fail('EC_DATI', 'indica almeno una quantità da consegnare');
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
-- -----------------------------------------------------------------------------
-- Chiavi riga: order:{ordine}:delivery:{uuid}:{riga}; costo unitario dalla riga
-- d'ordine (deciso dal server).
create or replace function public.receive_purchase_order(
  p_order uuid, p_warehouse uuid, p_ddt text, p_lines jsonb, p_note text, p_operation_key text
) returns integer language plpgsql security definer set search_path = public as $$
declare
  o          public.purchase_orders;
  it         public.purchase_order_items;
  v_line     jsonb;
  v_qty      numeric;
  v_item     uuid;
  v_op       text;
  v_key      text;
  v_keys     text[] := '{}';
  v_found    integer;
  v_delivery uuid;
  v_mv       uuid;
  v_count    integer := 0;
  v_open     integer;
begin
  perform pg_advisory_xact_lock(hashtext('mov:' || coalesce(public.auth_org_id()::text, '')));
  if not public.has_role('admin') then
    perform public._fail('EC_PERMESSO', 'solo il titolare può registrare il ricevimento merce');
  end if;
  v_op := lower(substr(public._op_key('x', p_operation_key), 3));
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    perform public._fail('EC_DATI', 'righe del ricevimento non valide');
  end if;
  select * into o from public.purchase_orders where id = p_order and organization_id = public.auth_org_id() for update;
  if not found then
    perform public._fail('EC_DATI', 'ordine non trovato');
  end if;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    if nullif(v_line->>'quantity', '') is null or (v_line->>'quantity') ~ '^\s*0*(\.0*)?\s*$' then continue; end if;
    v_item := public._as_uuid(v_line->>'item_id', 'Riga dell''ordine');
    v_keys := v_keys || format('order:%s:delivery:%s:%s', o.id, v_op, v_item);
  end loop;
  select count(*) into v_found from public.stock_movements
   where organization_id = o.organization_id and operation_key = any(v_keys);
  if v_found > 0 then
    if v_found <> cardinality(v_keys) then
      perform public._fail('EC_CHIAVE', 'questo ricevimento risulta già registrato con dati diversi');
    end if;
    for v_line in select * from jsonb_array_elements(p_lines) loop
      if nullif(v_line->>'quantity', '') is null or (v_line->>'quantity') ~ '^\s*0*(\.0*)?\s*$' then continue; end if;
      v_item := public._as_uuid(v_line->>'item_id', 'Riga dell''ordine');
      if not exists (select 1 from public.stock_movements m join public.purchase_order_items i on i.id = v_item
                     where m.organization_id = o.organization_id
                       and m.operation_key = format('order:%s:delivery:%s:%s', o.id, v_op, v_item)
                       and m.product_id = i.product_id and m.quantity = public._as_qty(v_line->>'quantity')
                       and m.to_warehouse_id = p_warehouse and m.type = 'acquisto') then
        perform public._fail('EC_CHIAVE', 'questo ricevimento risulta già registrato con dati diversi');
      end if;
    end loop;
    return 0;
  end if;

  if o.status not in ('inviato', 'confermato', 'parzialmente_consegnato') then
    perform public._fail('EC_STATO', 'l''ordine non è in attesa di consegna');
  end if;

  perform public._lock_products(o.organization_id, array(
    select i.product_id from public.purchase_order_items i
    where i.order_id = o.id and i.id in (select (e->>'item_id')::uuid from jsonb_array_elements(p_lines) e)));

  insert into public.purchase_order_deliveries (order_id, organization_id, ddt_number, warehouse_id, user_id, note)
  values (o.id, o.organization_id, left(coalesce(p_ddt, ''), 100), p_warehouse, public.auth_profile_id(), left(coalesce(p_note, ''), 500))
  returning id into v_delivery;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    if nullif(v_line->>'quantity', '') is null or (v_line->>'quantity') ~ '^\s*0*(\.0*)?\s*$' then continue; end if;
    v_qty := public._as_qty(v_line->>'quantity');
    v_item := public._as_uuid(v_line->>'item_id', 'Riga dell''ordine');
    select * into it from public.purchase_order_items where id = v_item and order_id = o.id for update;
    if not found then
      perform public._fail('EC_DATI', 'riga dell''ordine non valida');
    end if;
    if it.quantity_received + v_qty > it.quantity then
      perform public._fail('EC_DATI', 'quantità ricevuta superiore a quella ordinata');
    end if;
    v_key := format('order:%s:delivery:%s:%s', o.id, v_op, it.id);
    v_mv := public._post_movement(o.organization_id, jsonb_build_object(
      'product_id', it.product_id, 'quantity', v_qty, 'type', 'acquisto',
      'to_warehouse_id', p_warehouse, 'supplier_id', o.supplier_id, 'unit_cost', it.unit_price,
      'reason', format('Ricevimento ordine %s', o.number), 'document_ref', coalesce(nullif(left(p_ddt, 100), ''), o.number),
      'source_type', 'ordine', 'source_id', o.id, 'operation_key', v_key));
    insert into public.purchase_order_delivery_lines (delivery_id, item_id, organization_id, quantity, movement_id)
    values (v_delivery, it.id, o.organization_id, v_qty, v_mv);
    update public.purchase_order_items set quantity_received = quantity_received + v_qty where id = it.id;
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    perform public._fail('EC_DATI', 'indica almeno una quantità ricevuta');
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
-- Privilegi delle funzioni
-- -----------------------------------------------------------------------------
-- Le funzioni nuove nascono eseguibili da PUBLIC (default di PostgreSQL): si
-- revoca tutto a PUBLIC e anon, poi si concede ad authenticated solo ciò che serve.
revoke all on all functions in schema public from public, anon;
revoke all on function
  public._fail(text, text), public._as_uuid(text, text), public._as_qty(text), public._op_key(text, text),
  public.guard_ledger_immutable(), public._warehouse_visible(uuid), public._lock_products(uuid, uuid[]),
  public._site_net(uuid, uuid, uuid), public._post_movement(uuid, jsonb), public.next_document_number(uuid, text, text)
from authenticated;
grant execute on function
  public.can_see_movement(uuid, uuid, uuid), public.report_has_movements(uuid),
  public.storage_object_linked(text, text),
  public.product_costs(), public.movement_costs(bigint), public.employee_costs()
to authenticated;
