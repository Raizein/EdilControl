-- =============================================================================
-- EDILCONTROL — Magazzini temporanei: conta di fine giornata, furgoni, responsabile
-- -----------------------------------------------------------------------------
-- Solo aggiunte e ricreazioni (nessun dato esistente modificato):
--   * stock_counts: registro append-only delle conte di fine giornata;
--   * stock_operations.count_id e adjustment_reason (ammanco, rotto, smarrito,
--     eccedenza) per le rettifiche nate da una conta;
--   * register_stock_count: titolare o RESPONSABILE del magazzino temporaneo;
--     una rettifica per motivo, tramite _post_movement (mai inserimenti diretti);
--   * nuovo furgone: targa e mezzo obbligatori (solo all'inserimento);
--   * set_warehouse_responsible: stessa logica, sommario dell'audit con i nomi.
-- Stesse regole del TypeScript: src/features/inventory/temporary.ts.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Conte di fine giornata (registro immutabile)
-- -----------------------------------------------------------------------------
create table public.stock_counts (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations(id) on delete cascade,
  number             text not null,
  warehouse_id       uuid not null,
  -- Responsabile del magazzino al momento della conta.
  employee_id        uuid,
  user_id            uuid,
  count_key          text not null,
  -- [{ product_id, expected, counted, reason }] ordinate per articolo.
  lines              jsonb not null,
  occurred_at        timestamptz not null default now(),
  client_recorded_at timestamptz,
  created_at         timestamptz not null default now(),
  constraint stock_counts_org_id_key unique (organization_id, id),
  constraint stock_counts_number_key unique (organization_id, number),
  constraint stock_counts_key_key unique (organization_id, count_key),
  constraint stock_counts_lines_check check (jsonb_typeof(lines) = 'array'),
  constraint stock_counts_warehouse_id_same_org
    foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id),
  constraint stock_counts_employee_id_same_org
    foreign key (organization_id, employee_id) references public.employees (organization_id, id),
  constraint stock_counts_user_id_same_org
    foreign key (organization_id, user_id) references public.profiles (organization_id, id)
);
create index stock_counts_warehouse_idx on public.stock_counts (warehouse_id, occurred_at desc);

-- Come stock_movements e stock_operations: UPDATE, DELETE e TRUNCATE sempre rifiutati.
create trigger stock_counts_00_immutable before update or delete on public.stock_counts
  for each row execute function public.guard_ledger_immutable();
create trigger stock_counts_00_no_truncate before truncate on public.stock_counts
  for each statement execute function public.guard_ledger_immutable();

alter table public.stock_counts enable row level security;
create policy stock_counts_select on public.stock_counts for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_warehouse(warehouse_id));
revoke all on public.stock_counts from public, anon, authenticated;
grant select (id, organization_id, number, warehouse_id, employee_id, user_id, count_key, lines,
              occurred_at, client_recorded_at, created_at) on public.stock_counts to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Rettifiche da conta: collegamento e motivo strutturato
-- -----------------------------------------------------------------------------
alter table public.stock_operations
  add column count_id          uuid,
  add column adjustment_reason text;
alter table public.stock_operations
  add constraint stock_operations_adjustment_reason_check
    check (adjustment_reason is null
           or (kind = 'rettifica' and adjustment_reason in ('ammanco', 'rotto', 'smarrito', 'eccedenza'))),
  add constraint stock_operations_count_id_same_org
    foreign key (organization_id, count_id) references public.stock_counts (organization_id, id);
create index stock_operations_count_idx on public.stock_operations (count_id) where count_id is not null;
-- stock_operations ha il grant di lettura sull'intera tabella (0005): le nuove colonne sono già leggibili.

-- -----------------------------------------------------------------------------
-- 3. Nuovo furgone: targa e mezzo (categoria veicoli) obbligatori
-- -----------------------------------------------------------------------------
-- Solo all'inserimento: i furgoni già esistenti senza targa restano modificabili e chiudibili.
create or replace function public.guard_new_van() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'furgone' and (new.plate is null or new.equipment_id is null) then
    raise exception using errcode = 'P0001',
      message = 'EC_DATI: furgone: indica la targa e il mezzo (categoria Veicoli) a cui è collegato';
  end if;
  return new;
end $$;
create trigger warehouses_01_new_van before insert on public.warehouses
  for each row execute function public.guard_new_van();

-- -----------------------------------------------------------------------------
-- 4. Cambio responsabile: stessa logica di 0007, sommario dell'audit con i nomi
-- -----------------------------------------------------------------------------
create or replace function public.set_warehouse_responsible(p_warehouse uuid, p_employee uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.auth_org_id();
  w     public.warehouses;
begin
  perform public._require_admin();
  select * into w from public.warehouses where id = p_warehouse and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'magazzino non trovato'); end if;
  if not w.active then perform public._fail('EC_STATO', format('%s è chiuso: non puoi modificarlo', w.name)); end if;
  if p_employee is null and w.kind not in ('principale', 'deposito') then
    perform public._fail('EC_DATI', format('%s è un magazzino temporaneo: il responsabile è obbligatorio', w.name));
  end if;
  if p_employee is not null then perform public._active_employee(v_org, p_employee); end if;
  if w.responsible_employee_id is not distinct from p_employee then return; end if;
  update public.warehouses set responsible_employee_id = p_employee where id = w.id;
  perform public.write_audit(v_org, 'magazzino.responsabile', 'warehouse', w.id,
                             format('Responsabile di %s: %s → %s', w.name,
                                    coalesce((select e.first_name || ' ' || e.last_name from public.employees e
                                               where e.id = w.responsible_employee_id and e.organization_id = v_org), 'nessuno'),
                                    coalesce((select e.first_name || ' ' || e.last_name from public.employees e
                                               where e.id = p_employee and e.organization_id = v_org), 'nessuno')),
                             jsonb_build_object('old', w.responsible_employee_id, 'new', p_employee));
end $$;

-- -----------------------------------------------------------------------------
-- 5. register_stock_count
-- -----------------------------------------------------------------------------
-- p_count: { count_key (UUID), warehouse_id, client_recorded_at,
--            lines: [{ product_id, expected, counted, reason }] (1–200) }.
-- expected = giacenza vista dal dispositivo all'inizio della conta: se il server ne
-- ha una diversa la conta è rifiutata (EC_STATO) e nulla viene scritto.
-- Differenza = contati − giacenza: in calo motivo ammanco | rotto | smarrito,
-- in aumento eccedenza. Una rettifica per motivo, chiave conta:{uuid}:{motivo}.
-- Restituisce { id, number, duplicate, differences, operations: [{ id, number, reason }] }.
create or replace function public._count_qty(p_value text, p_label text) returns numeric
language plpgsql immutable set search_path = public as $$
declare
  v numeric;
begin
  if p_value is null or p_value !~ '^\s*[0-9]+(\.[0-9]+)?\s*$' then
    perform public._fail('EC_DATI', format('%s: indica un numero maggiore o uguale a zero', p_label));
  end if;
  v := p_value::numeric;
  if v <> round(v, 3) then
    perform public._fail('EC_DATI', format('%s: al massimo tre decimali', p_label));
  end if;
  return v;
end $$;

create or replace function public._count_result(p_count public.stock_counts, p_duplicate boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p_count.id, 'number', p_count.number, 'duplicate', p_duplicate,
    'differences', (select count(*) from jsonb_array_elements(p_count.lines) l
                    where (l->>'counted')::numeric <> (l->>'expected')::numeric),
    'operations', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'number', o.number, 'reason', o.adjustment_reason)
                                             order by o.number)
                            from public.stock_operations o where o.count_id = p_count.id), '[]'::jsonb))
$$;

create or replace function public.register_stock_count(p_count jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org       uuid := public.auth_org_id();
  v_role      text := public.auth_role();
  v_my_emp    uuid := public.auth_employee_id();
  v_raw_key   text;
  v_key       text;
  v_wh        uuid;
  w           public.warehouses;
  v_lines     jsonb;
  v_norm      jsonb;
  v_products  uuid[];
  v_n         integer;
  v_distinct  integer;
  v_existing  public.stock_counts;
  v_client_at timestamptz;
  v_count_id  uuid;
  v_number    text;
  v_op_id     uuid;
  v_op_number text;
  v_reason    text;
  v_label     text;
  v_i         integer;
  v_current   numeric;
  v_diff      numeric;
  l           jsonb;
  r           record;
  p           public.products;
  v_saved     public.stock_counts;
begin
  perform pg_advisory_xact_lock(hashtext('mov:' || coalesce(public.auth_org_id()::text, '')));
  if v_org is null then
    perform public._fail('EC_PERMESSO', 'utente non autenticato o profilo non attivo');
  end if;
  if p_count is null or jsonb_typeof(p_count) <> 'object' then
    perform public._fail('EC_DATI', 'conta non valida');
  end if;
  v_raw_key := p_count->>'count_key';
  v_key := public._op_key('conta', v_raw_key);

  -- Magazzino: temporaneo e aperto; conta solo il titolare o il responsabile.
  v_wh := public._as_uuid(p_count->>'warehouse_id', 'Magazzino');
  if v_wh is null then perform public._fail('EC_DATI', 'conta: indica il magazzino'); end if;
  select * into w from public.warehouses where id = v_wh and organization_id = v_org;
  if not found then perform public._fail('EC_DATI', 'magazzino non valido: scegline uno dall''elenco'); end if;
  if not (v_role = 'admin' or (v_my_emp is not null and w.responsible_employee_id = v_my_emp)) then
    perform public._fail('EC_PERMESSO', format('la conta di %s la registrano il titolare o il responsabile del magazzino', w.name));
  end if;

  -- Righe: 1–200, un articolo una sola volta, normalizzate e ordinate per articolo.
  v_lines := p_count->'lines';
  if v_lines is null or jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) = 0 then
    perform public._fail('EC_DATI', 'conta: indica almeno un articolo');
  end if;
  if jsonb_array_length(v_lines) > 200 then
    perform public._fail('EC_DATI', 'conta: al massimo 200 articoli');
  end if;
  select jsonb_agg(jsonb_build_object('product_id', x.pid, 'expected', x.exp, 'counted', x.cnt,
                                      'reason', case when x.cnt <> x.exp then x.reason end) order by x.pid),
         array_agg(x.pid order by x.pid), count(distinct x.pid), count(*)
    into v_norm, v_products, v_distinct, v_n
  from (select public._as_uuid(e->>'product_id', 'Articolo') as pid,
               public._count_qty(e->>'expected', 'Giacenza attesa') as exp,
               public._count_qty(e->>'counted', 'Quantità contata') as cnt,
               nullif(trim(coalesce(e->>'reason', '')), '') as reason
        from jsonb_array_elements(v_lines) e) x;
  if array_position(v_products, null) is not null then
    perform public._fail('EC_DATI', 'conta: indica l''articolo di ogni riga');
  end if;
  if v_distinct <> v_n then
    perform public._fail('EC_DATI', 'conta: un articolo compare due volte');
  end if;

  -- Idempotenza: stessa chiave e stesso contenuto → duplicato; contenuto diverso → errore.
  select * into v_existing from public.stock_counts where organization_id = v_org and count_key = v_key;
  if found then
    if v_existing.warehouse_id <> v_wh or v_existing.lines <> v_norm then
      perform public._fail('EC_CHIAVE', 'questa conta risulta già registrata con dati diversi: nulla è stato modificato. Ricarica la pagina e controlla lo storico');
    end if;
    return public._count_result(v_existing, true);
  end if;

  if w.kind in ('principale', 'deposito') then
    perform public._fail('EC_DATI', format('la conta di fine giornata si fa su furgoni, squadre e magazzini di cantiere, non su %s', w.name));
  end if;
  if not w.active then perform public._fail('EC_STATO', format('%s è chiuso', w.name)); end if;
  begin
    v_client_at := nullif(p_count->>'client_recorded_at', '')::timestamptz;
  exception when others then
    perform public._fail('EC_DATI', 'ora del dispositivo non valida');
  end;

  perform public._lock_products(v_org, v_products);

  -- Controllo di ogni riga sulla giacenza del server (dentro il lock dei movimenti).
  for l in select * from jsonb_array_elements(v_norm) loop
    select * into p from public.products where id = (l->>'product_id')::uuid and organization_id = v_org;
    if not found then perform public._fail('EC_DATI', 'articolo non trovato'); end if;
    v_current := public._stock_of(p.id, w.id);
    if v_current <> (l->>'expected')::numeric then
      perform public._fail('EC_STATO', format('la giacenza di %s in %s è cambiata da quando hai iniziato la conta (ora %s, prima %s): rifai la conta',
                                              p.name, w.name, v_current, l->>'expected'));
    end if;
    v_diff := (l->>'counted')::numeric - v_current;
    if v_diff < 0 and coalesce(l->>'reason', '') not in ('ammanco', 'rotto', 'smarrito') then
      perform public._fail('EC_DATI', format('%s: ne mancano %s, indica il motivo (ammanco, rotto o smarrito)', p.name, -v_diff));
    elsif v_diff > 0 and coalesce(l->>'reason', '') <> 'eccedenza' then
      perform public._fail('EC_DATI', format('%s: ce ne sono %s in più, il motivo è «eccedenza»', p.name, v_diff));
    end if;
  end loop;

  v_number := public.next_document_number(v_org, 'conte', 'CONTA');
  insert into public.stock_counts (organization_id, number, warehouse_id, employee_id, user_id, count_key, lines, client_recorded_at)
  values (v_org, v_number, w.id, w.responsible_employee_id, public.auth_profile_id(), v_key, v_norm, v_client_at)
  returning id into v_count_id;

  -- Una rettifica per motivo, righe ordinate per articolo.
  foreach v_reason in array array['ammanco', 'rotto', 'smarrito', 'eccedenza'] loop
    if not exists (select 1 from jsonb_array_elements(v_norm) e where e->>'reason' = v_reason) then
      continue;
    end if;
    v_label := format('Conta %s: %s', v_number, v_reason);
    v_op_number := public.next_document_number(v_org, 'operazioni', 'MOV');
    insert into public.stock_operations (
      organization_id, number, kind, from_warehouse_id, to_warehouse_id, site_id, employee_id, plate_snapshot,
      note, reason, document_ref, user_id, operation_key, occurred_at, client_recorded_at, count_id, adjustment_reason
    ) values (
      v_org, v_op_number, 'rettifica',
      case when v_reason = 'eccedenza' then null else w.id end,
      case when v_reason = 'eccedenza' then w.id else null end,
      null, w.responsible_employee_id, case when w.kind = 'furgone' then w.plate end,
      '', v_label, v_number, public.auth_profile_id(), v_key || ':' || v_reason, now(), v_client_at, v_count_id, v_reason
    ) returning id into v_op_id;

    v_i := 0;
    for r in select (e->>'product_id')::uuid as pid, abs((e->>'counted')::numeric - (e->>'expected')::numeric) as q
             from jsonb_array_elements(v_norm) e where e->>'reason' = v_reason order by e->>'product_id' loop
      v_i := v_i + 1;
      perform public._post_movement(v_org, jsonb_build_object(
        'product_id', r.pid, 'quantity', r.q, 'type', 'rettifica',
        'from_warehouse_id', case when v_reason = 'eccedenza' then null else w.id end,
        'to_warehouse_id', case when v_reason = 'eccedenza' then w.id else null end,
        'employee_id', w.responsible_employee_id, 'operation_id', v_op_id,
        'reason', v_label, 'document_ref', v_op_number,
        'source_type', 'operazione', 'source_id', v_op_id,
        'operation_key', v_key || ':' || v_reason || ':line:' || v_i,
        'client_recorded_at', v_client_at));
    end loop;
  end loop;

  select * into v_saved from public.stock_counts where id = v_count_id;
  perform public.write_audit(v_org, 'magazzino.conta', 'stock_count', v_count_id,
                             format('Conta %s di %s: %s articoli contati, %s differenze', v_number, w.name, v_n,
                                    (public._count_result(v_saved, false)->>'differences')));
  return public._count_result(v_saved, false);
end $$;

-- -----------------------------------------------------------------------------
-- Privilegi
-- -----------------------------------------------------------------------------
revoke all on function public.guard_new_van() from public, anon, authenticated;
revoke all on function public._count_qty(text, text) from public, anon, authenticated;
revoke all on function public._count_result(public.stock_counts, boolean) from public, anon, authenticated;
revoke all on function public.register_stock_count(jsonb) from public, anon;
revoke all on function public.set_warehouse_responsible(uuid, uuid) from public, anon;
grant execute on function public.register_stock_count(jsonb) to authenticated;
grant execute on function public.set_warehouse_responsible(uuid, uuid) to authenticated;
