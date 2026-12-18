-- =============================================================================
-- 0030 · Membri di furgoni e squadre
-- =============================================================================
-- Oggi da un furgone o da una squadra scarica solo il responsabile. Con questa migrazione
-- un furgone o una squadra ha anche un elenco di MEMBRI: le persone che ci lavorano.
--   1. warehouse_members: chi fa parte di un furgone o di una squadra (non del magazzino
--      di cantiere, che segue il cantiere, né dei magazzini fissi).
--      Si scrive SOLO con add_warehouse_member / remove_warehouse_member: il titolare su
--      tutti, il capocantiere solo su furgoni e squadre dei suoi cantieri (site_id). Ogni
--      modifica va nel registro (audit). Il responsabile non è un membro:
--      è già autorizzato da sé.
--   2. _consume_allowed: un furgone o una squadra è ammesso se il responsabile OPPURE un
--      membro è tra le persone autorizzate del contesto (rapportino, consumo, lavoro).
--      Per l'operaio l'insieme è sé stesso: scarica dal furgone di cui è membro.
--   3. can_access_warehouse: capocantiere e operaio vedono i furgoni e le squadre di cui
--      sono membri. Il capocantiere NON vede più il magazzino principale (resta il deposito).
--   4. report_material_sources: nuova colonna is_member (vero se il magazzino è ammesso
--      perché chi chiama ne è membro e non responsabile). Cambia il tipo restituito:
--      la funzione si ricrea con gli stessi privilegi.
--      Il reso da cantiere verso un magazzino fisso resta possibile (register_stock_movement,
--      come già register_stock_operation): il capocantiere non vede il principale ma ci rende.
--   5. _api_consume (0029): solo il messaggio di rifiuto cita anche furgoni e squadre di cui
--      l'operatore fa parte. _api_operator_sources non cambia: usa già _consume_allowed.
-- Rollback: docs/rollback/0030_membri_furgoni_squadre.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tabella dei membri
-- -----------------------------------------------------------------------------
create table public.warehouse_members (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  warehouse_id    uuid not null,
  employee_id     uuid not null,
  added_at        timestamptz not null default now(),
  added_by        uuid references public.profiles(id) on delete set null,
  constraint warehouse_members_org_id_key unique (organization_id, id),
  constraint warehouse_members_one unique (warehouse_id, employee_id),
  constraint warehouse_members_warehouse_id_same_org
    foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id),
  constraint warehouse_members_employee_id_same_org
    foreign key (organization_id, employee_id) references public.employees (organization_id, id)
);
create index warehouse_members_employee_idx on public.warehouse_members (employee_id);

alter table public.warehouse_members enable row level security;
revoke all on public.warehouse_members from public, anon, authenticated;
grant select on public.warehouse_members to authenticated;

create trigger warehouse_members_audit after insert or update or delete on public.warehouse_members
  for each row execute function public.audit_row();

-- Vero se il dipendente è membro del magazzino.
create or replace function public._is_warehouse_member(p_warehouse uuid, p_employee uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_employee is not null and exists (
    select 1 from public.warehouse_members m where m.warehouse_id = p_warehouse and m.employee_id = p_employee)
$$;

-- -----------------------------------------------------------------------------
-- 2. Visibilità dei magazzini
-- -----------------------------------------------------------------------------
-- Titolare: tutti. Capocantiere: depositi (mai il principale), più i temporanei dei suoi
-- cantieri, di cui è responsabile o membro. Operaio: i temporanei del suo cantiere, di cui
-- è responsabile o membro. Stessa regola di canUseTemporaryWarehouse (TS).
create or replace function public.can_access_warehouse(p_warehouse uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.warehouses w
    join public.profiles p on p.user_id = auth.uid() and p.active
    where w.id = p_warehouse
      and w.organization_id = p.organization_id
      and (
        p.role = 'admin'
        or (p.role = 'capocantiere' and w.kind = 'deposito')
        or (p.role in ('capocantiere', 'operaio') and w.kind not in ('principale', 'deposito')
            and ((p.employee_id is not null and w.responsible_employee_id = p.employee_id)
                 or public._is_warehouse_member(w.id, p.employee_id)
                 or (w.site_id is not null and public.can_access_site(w.site_id))))
      )
  )
$$;

create policy warehouse_members_select on public.warehouse_members for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_warehouse(warehouse_id));

-- -----------------------------------------------------------------------------
-- 3. Gestione dei membri (titolare; capocantiere sui furgoni e squadre dei suoi cantieri)
-- -----------------------------------------------------------------------------
-- Restituiscono { duplicate }: aggiungere chi è già membro o togliere chi non lo è non
-- cambia nulla e non è un errore (un reinvio dell'app resta innocuo).
-- Chi gestisce i membri: il titolare su tutti; il capocantiere solo su furgoni e squadre
-- che stanno su un suo cantiere (site_id, stessa regola di can_access_site usata da
-- can_access_warehouse). Mai il principale, i depositi o i magazzini di altri cantieri.
create or replace function public._can_manage_members(w public.warehouses) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if public.has_role('admin') then return; end if;
  if public.has_role('capocantiere') and w.kind in ('furgone', 'squadra')
     and w.site_id is not null and public.can_access_site(w.site_id) then
    return;
  end if;
  perform public._fail('EC_PERMESSO', format('non puoi gestire i membri di %s: solo furgoni e squadre dei tuoi cantieri', w.name));
end $$;

create or replace function public.add_warehouse_member(p_warehouse uuid, p_employee uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.auth_org_id();
  w     public.warehouses;
  e     public.employees;
begin
  if v_org is null or not public.has_role('admin', 'capocantiere') then
    perform public._fail('EC_PERMESSO', 'solo il titolare e il capocantiere gestiscono i membri di furgoni e squadre');
  end if;
  select * into w from public.warehouses where id = p_warehouse and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'magazzino non trovato'); end if;
  perform public._can_manage_members(w);
  if w.kind not in ('furgone', 'squadra') then
    perform public._fail('EC_DATI', format('%s non è un furgone né una squadra: i membri si indicano solo lì', w.name));
  end if;
  if not w.active then perform public._fail('EC_STATO', format('%s è chiuso: non puoi modificarlo', w.name)); end if;
  select * into e from public.employees where id = p_employee and organization_id = v_org;
  if not found then perform public._fail('EC_DATI', 'persona non trovata: scegli dall''elenco'); end if;
  if e.status = 'non_attivo' then
    perform public._fail('EC_STATO', format('%s %s non è attivo: non può far parte di %s', e.first_name, e.last_name, w.name));
  end if;
  if w.responsible_employee_id = e.id then
    perform public._fail('EC_DATI', format('%s %s è già il responsabile di %s', e.first_name, e.last_name, w.name));
  end if;
  if public._is_warehouse_member(w.id, e.id) then
    return jsonb_build_object('duplicate', true);
  end if;
  insert into public.warehouse_members (organization_id, warehouse_id, employee_id, added_by)
  values (v_org, w.id, e.id, public.auth_profile_id());
  perform public.write_audit(v_org, 'magazzino.membro_aggiunto', 'warehouse', w.id,
                             format('%s %s aggiunto a %s', e.first_name, e.last_name, w.name),
                             jsonb_build_object('employee_id', e.id));
  return jsonb_build_object('duplicate', false);
end $$;

create or replace function public.remove_warehouse_member(p_warehouse uuid, p_employee uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.auth_org_id();
  w     public.warehouses;
  v_name text;
begin
  if v_org is null or not public.has_role('admin', 'capocantiere') then
    perform public._fail('EC_PERMESSO', 'solo il titolare e il capocantiere gestiscono i membri di furgoni e squadre');
  end if;
  select * into w from public.warehouses where id = p_warehouse and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'magazzino non trovato'); end if;
  perform public._can_manage_members(w);
  delete from public.warehouse_members where warehouse_id = w.id and employee_id = p_employee;
  if not found then return jsonb_build_object('duplicate', true); end if;
  select e.first_name || ' ' || e.last_name into v_name from public.employees e where e.id = p_employee and e.organization_id = v_org;
  perform public.write_audit(v_org, 'magazzino.membro_rimosso', 'warehouse', w.id,
                             format('%s tolto da %s', coalesce(v_name, 'persona'), w.name),
                             jsonb_build_object('employee_id', p_employee));
  return jsonb_build_object('duplicate', false);
end $$;

-- -----------------------------------------------------------------------------
-- 4. Da quali magazzini si consuma
-- -----------------------------------------------------------------------------
-- Come la 0017; furgoni e squadre: ammessi se il responsabile OPPURE un membro è tra le
-- persone autorizzate del contesto.
create or replace function public._consume_allowed(
  p_org uuid, p_site uuid, p_wh uuid, p_context text, p_report uuid, p_role text, p_caller_emp uuid
) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when not w.active or w.kind not in ('furgone', 'squadra', 'cantiere') then false
      when p_role is null or p_role not in ('admin', 'capocantiere', 'operaio') then false
      when w.kind = 'cantiere' then
        w.site_id = p_site
        and (p_role = 'admin'
             or exists (select 1 from public.employees e
                         where e.organization_id = p_org and e.id = p_caller_emp
                           and (e.site_id = p_site
                                or exists (select 1 from public.sites s where s.id = p_site and s.foreman_id = e.id))))
      when p_role = 'admin' then true
      else exists (
        select 1 from public._authorized_people(p_org, p_site, p_context, p_report, p_role, p_caller_emp) ap(id)
         where ap.id = w.responsible_employee_id
            or exists (select 1 from public.warehouse_members m where m.warehouse_id = w.id and m.employee_id = ap.id))
    end
    from public.warehouses w
   where w.id = p_wh and w.organization_id = p_org), false)
$$;

-- -----------------------------------------------------------------------------
-- 5. report_material_sources con is_member
-- -----------------------------------------------------------------------------
drop function public.report_material_sources(uuid, uuid);
create function public.report_material_sources(p_site uuid, p_report uuid default null)
returns table (warehouse_id uuid, warehouse_name text, warehouse_kind text, plate text,
               responsible_employee_id uuid, responsible_name text, product_id uuid, available numeric,
               is_member boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  v_org    uuid := public.auth_org_id();
  v_role   text := public.auth_role();
  v_my_emp uuid := public.auth_employee_id();
  v_ctx    text := case when p_report is null then 'consumo' else 'rapportino' end;
begin
  if v_org is null or v_role is null then
    perform public._fail('EC_PERMESSO', 'utente non autenticato o profilo non attivo');
  end if;
  if p_site is null or not exists (select 1 from public.sites s where s.id = p_site and s.organization_id = v_org and s.deleted_at is null)
     or not public.can_access_site(p_site) then
    perform public._fail('EC_PERMESSO', 'cantiere non accessibile');
  end if;
  if p_report is not null then
    if not exists (select 1 from public.daily_reports r where r.id = p_report and r.organization_id = v_org and r.site_id = p_site)
       or not (public.can_edit_report(p_report) or v_role = 'admin') then
      perform public._fail('EC_PERMESSO', 'rapportino non accessibile');
    end if;
  end if;
  return query
    with allowed as (
      select w.id, w.name, w.kind, w.plate, w.responsible_employee_id
        from public.warehouses w
       where w.organization_id = v_org and w.active and w.kind in ('furgone', 'squadra', 'cantiere')
         and public._consume_allowed(v_org, p_site, w.id, v_ctx, p_report, v_role, v_my_emp)
    ),
    stock as (
      select x.wh, x.pid, sum(x.q) as q from (
        select m.to_warehouse_id as wh, m.product_id as pid, m.quantity as q
          from public.stock_movements m join allowed a on a.id = m.to_warehouse_id
         where m.organization_id = v_org
        union all
        select m.from_warehouse_id, m.product_id, -m.quantity
          from public.stock_movements m join allowed a on a.id = m.from_warehouse_id
         where m.organization_id = v_org
      ) x group by x.wh, x.pid
    )
    , dir as (
      select d.employee_id, min(d.display_name) as display_name
        from public.people_directory() d where d.employee_id is not null group by d.employee_id
    )
    select a.id, a.name, a.kind, a.plate, a.responsible_employee_id, dir.display_name,
           s.pid, s.q::numeric,
           (a.kind in ('furgone', 'squadra') and a.responsible_employee_id is distinct from v_my_emp
            and public._is_warehouse_member(a.id, v_my_emp))
      from allowed a join stock s on s.wh = a.id
      left join dir on dir.employee_id = a.responsible_employee_id
     where s.q > 0
     order by a.name, s.pid;
end $$;

-- -----------------------------------------------------------------------------
-- 6. API ERP: messaggio di rifiuto (resto identico alla 0029)
-- -----------------------------------------------------------------------------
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
        format('«%s» (%s) non è affidato a %s %s %s, né a un furgone o una squadra di cui fa parte, né disponibile nel magazzino del cantiere %s: richiesti %s %s. Affida il materiale dal magazzino (furgone o cantiere) e riprova con lo stesso event_id',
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

-- -----------------------------------------------------------------------------
-- 6b. register_stock_movement: il reso da cantiere entra in un magazzino fisso anche
--     se il capocantiere non lo vede (come register_stock_operation). Resto identico alla 0017.
-- -----------------------------------------------------------------------------
create or replace function public.register_stock_movement(p_movement jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_org      uuid := public.auth_org_id();
  v_role     text := public.auth_role();
  v_my_emp   uuid := public.auth_employee_id();
  v_type     text;
  v_mode     text;
  v_site     uuid;
  v_from     uuid;
  v_to       uuid;
  v_key      text;
  v_product  uuid;
  v_supplier uuid;
  v_req_emp  uuid;
  v_employee uuid;
  v_reason   text;
  v_docref   text;
  v_existing public.stock_movements;
  v_id       uuid;
  wf         public.warehouses;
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
  v_supplier := public._as_uuid(p_movement->>'supplier_id', 'Fornitore');
  v_req_emp := public._as_uuid(p_movement->>'employee_id', 'Persona');
  v_reason := left(coalesce(p_movement->>'reason', ''), 500);
  v_docref := left(coalesce(p_movement->>'document_ref', ''), 100);
  v_key := public._op_key(case when v_mode = 'consumo' then 'consumo' else 'manual' end, p_movement->>'operation_key');

  if v_role <> 'admin' then
    if v_site is null or not public.can_access_site(v_site) then
      perform public._fail('EC_PERMESSO', 'cantiere non accessibile');
    end if;
    -- Il magazzino di origine di uno scarico lo decide _consume_allowed (più sotto).
    if (v_from is not null and v_type <> 'scarico_cantiere' and not public.can_access_warehouse(v_from))
       or (v_to is not null and not public.can_access_warehouse(v_to)
           and not (v_type = 'reso_cantiere'
                    and exists (select 1 from public.warehouses wd where wd.id = v_to and wd.organization_id = v_org
                                  and wd.kind in ('principale', 'deposito')))) then
      perform public._fail('EC_PERMESSO', 'magazzino non accessibile');
    end if;
    if v_supplier is not null then
      perform public._fail('EC_PERMESSO', 'il fornitore si indica solo dal titolare');
    end if;
  end if;
  -- Idempotenza su tutto il contenuto (prodotto, quantità, tipo e magazzini li confronta
  -- _post_movement), dopo i controlli di accesso e prima delle regole nuove: un reinvio
  -- di un movimento già registrato (anche prima della 0017) resta un duplicato.
  -- Chi ha usato: i movimenti precedenti alla 0017 non lo registravano (null).
  select * into v_existing from public.stock_movements where organization_id = v_org and operation_key = v_key;
  if found then
    if v_existing.site_id is distinct from v_site or v_existing.supplier_id is distinct from v_supplier
       or v_existing.reason <> v_reason or v_existing.document_ref <> v_docref
       or (v_existing.employee_id is null and v_req_emp is not null)
       or (v_existing.employee_id is not null
           and v_existing.employee_id is distinct from case when v_type = 'scarico_cantiere' then coalesce(v_req_emp, v_my_emp) else v_req_emp end) then
      perform public._fail('EC_CHIAVE', 'questa operazione risulta già registrata con dati diversi: nulla è stato modificato. Ricarica la pagina e controlla i movimenti');
    end if;
    return public._post_movement(v_org, jsonb_build_object(
      'product_id', v_product, 'quantity', p_movement->>'quantity', 'type', v_type,
      'from_warehouse_id', v_from, 'to_warehouse_id', v_to, 'operation_key', v_key));
  end if;

  if v_type = 'rettifica' and length(trim(v_reason)) < 3 then
    perform public._fail('EC_DATI', 'rettifica: scrivi la causale (almeno 3 caratteri)');
  end if;
  if v_type = 'reso_fornitore' and v_supplier is null then
    perform public._fail('EC_DATI', 'reso a fornitore: indica il fornitore');
  end if;
  if v_type not in ('acquisto', 'reso_fornitore') and v_supplier is not null then
    perform public._fail('EC_DATI', 'il fornitore si indica solo per acquisti e resi a fornitore');
  end if;

  -- 0017: lo scarico verso il cantiere parte solo da un magazzino temporaneo ammesso.
  if v_type = 'scarico_cantiere' then
    select * into wf from public.warehouses where id = v_from and organization_id = v_org;
    if not found then
      perform public._fail('EC_DATI', 'magazzino di origine non valido');
    end if;
    if wf.kind in ('principale', 'deposito') then
      perform public._fail('EC_DATI', format('lo scarico verso un cantiere si fa solo da un furgone, una squadra o il magazzino del cantiere, non da %s: prima affida il materiale', wf.name));
    end if;
    if v_site is null then
      perform public._fail('EC_DATI', 'indica il cantiere');
    end if;
    if not public._consume_allowed(v_org, v_site, wf.id, 'consumo', null, v_role, v_my_emp) then
      perform public._fail('EC_PERMESSO', format('non puoi consumare da %s per questo cantiere', wf.name));
    end if;
    v_employee := public._material_user(v_org, v_role, v_my_emp, v_req_emp);
  elsif v_req_emp is not null then
    perform public._fail('EC_DATI', 'chi ha usato il materiale si indica solo per i consumi');
  end if;

  perform public._lock_products(v_org, array[v_product]);
  v_id := public._post_movement(v_org, jsonb_build_object(
    'product_id', v_product, 'quantity', p_movement->>'quantity', 'type', v_type,
    'from_warehouse_id', v_from, 'to_warehouse_id', v_to, 'site_id', v_site,
    'supplier_id', v_supplier, 'employee_id', v_employee,
    'reason', v_reason, 'document_ref', v_docref,
    'source_type', case when v_mode = 'consumo' then 'consumo' else 'manuale' end,
    'operation_key', v_key,
    'client_recorded_at', p_movement->>'client_recorded_at'));
  perform public.write_audit(v_org, case when v_mode = 'consumo' then 'magazzino.consumo' else 'magazzino.movimento' end,
                             'stock_movement', v_id, format('Movimento %s di %s', v_type, p_movement->>'quantity'),
                             p_movement - 'unit_cost' - 'user_id' - 'occurred_at');
  return v_id;
end $$;


-- -----------------------------------------------------------------------------
-- 7. Privilegi e controlli
-- -----------------------------------------------------------------------------
revoke all on function public._is_warehouse_member(uuid, uuid) from public, anon, authenticated;
revoke all on function public._can_manage_members(public.warehouses) from public, anon, authenticated;
revoke all on function public._consume_allowed(uuid, uuid, uuid, text, uuid, text, uuid) from public, anon, authenticated;
revoke all on function public._api_consume(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.add_warehouse_member(uuid, uuid), public.remove_warehouse_member(uuid, uuid),
  public.report_material_sources(uuid, uuid), public.can_access_warehouse(uuid) from public, anon;
grant execute on function public.add_warehouse_member(uuid, uuid), public.remove_warehouse_member(uuid, uuid),
  public.report_material_sources(uuid, uuid), public.can_access_warehouse(uuid) to authenticated;

do $$
begin
  if has_table_privilege('authenticated', 'public.warehouse_members', 'insert')
     or has_table_privilege('authenticated', 'public.warehouse_members', 'update')
     or has_table_privilege('authenticated', 'public.warehouse_members', 'delete')
     or has_table_privilege('anon', 'public.warehouse_members', 'select') then
    raise exception '0030: warehouse_members scrivibile direttamente o leggibile da anon';
  end if;
  if (select count(*) from pg_policy where polrelid = 'public.warehouse_members'::regclass) <> 1 then
    raise exception '0030: policy di warehouse_members diverse da quella attesa';
  end if;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
               and p.proname in ('_is_warehouse_member', '_can_manage_members', '_consume_allowed', '_api_consume')
               and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))) then
    raise exception '0030: funzioni interne eseguibili da anon o authenticated';
  end if;
end $$;
