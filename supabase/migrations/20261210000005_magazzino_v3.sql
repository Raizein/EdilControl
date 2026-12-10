-- =============================================================================
-- EDILCONTROL — Magazzino v3: tipi di magazzino, ubicazioni, operazioni
-- -----------------------------------------------------------------------------
-- Stesso modello del TypeScript del pacchetto 1 (src/types/domain.ts):
--   * warehouses.kind ∈ principale | deposito (permanenti) e furgone | squadra |
--     cantiere (temporanei), con responsabile, targa, cantiere e mezzo;
--   * warehouse_locations (due livelli) e product_locations (una ubicazione per
--     articolo e magazzino);
--   * stock_operations: testata di un'operazione con più righe (movimenti);
--   * stock_movements: operation_id, employee_id, client_recorded_at, seq e i
--     nuovi tipi affidamento / rientro, origine 'operazione'.
-- Le colonne di stock_movements sono aggiunte QUI, prima dei trigger di
-- immutabilità (20261210000006_integrita_registro.sql).
-- Convenzioni (vedi 20261203000004): RLS, unique (organization_id, id), FK
-- composite verso (organization_id, id), audit_row, grant espliciti.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Magazzini
-- -----------------------------------------------------------------------------

alter table public.warehouses
  add column kind                    text not null default 'deposito',
  add column active                  boolean not null default true,
  add column closed_at               timestamptz,
  add column created_at              timestamptz not null default now(),
  add column responsible_employee_id uuid,
  add column plate                   text,
  add column site_id                 uuid,
  add column equipment_id            uuid;

-- Dati esistenti: il magazzino principale resta tale, gli altri sono depositi.
update public.warehouses set kind = case when is_main then 'principale' else 'deposito' end;

alter table public.warehouses
  add constraint warehouses_kind_check
    check (kind in ('principale', 'deposito', 'furgone', 'squadra', 'cantiere')),
  add constraint warehouses_is_main_kind_check check (is_main = (kind = 'principale')),
  add constraint warehouses_closed_check check (active = (closed_at is null)),
  -- Un magazzino temporaneo aperto ha sempre un responsabile.
  add constraint warehouses_responsible_check
    check (kind in ('principale', 'deposito') or not active or responsible_employee_id is not null),
  -- Targa: solo furgoni, maiuscolo senza spazi (come plateSchema).
  add constraint warehouses_plate_check
    check (plate is null or (kind = 'furgone' and plate ~ '^[A-Z0-9]{5,10}$')),
  add constraint warehouses_site_check
    check ((kind not in ('principale', 'deposito') or site_id is null)
           and (kind <> 'cantiere' or site_id is not null)),
  add constraint warehouses_equipment_check check (equipment_id is null or kind = 'furgone'),
  add constraint warehouses_name_check check (length(trim(name)) between 1 and 80),
  add constraint warehouses_code_check check (code ~ '^[A-Za-z0-9-]{1,20}$');

alter table public.warehouses
  add constraint warehouses_responsible_employee_id_same_org
    foreign key (organization_id, responsible_employee_id) references public.employees (organization_id, id),
  add constraint warehouses_site_id_same_org
    foreign key (organization_id, site_id) references public.sites (organization_id, id),
  add constraint warehouses_equipment_id_same_org
    foreign key (organization_id, equipment_id) references public.equipment (organization_id, id);

-- Un solo principale aperto; un solo magazzino di cantiere aperto per cantiere;
-- un mezzo e una targa collegati a un solo magazzino aperto.
create unique index warehouses_one_main on public.warehouses (organization_id) where active and kind = 'principale';
create unique index warehouses_one_site on public.warehouses (organization_id, site_id) where active and kind = 'cantiere';
create unique index warehouses_one_equipment on public.warehouses (organization_id, equipment_id) where active and equipment_id is not null;
create unique index warehouses_one_plate on public.warehouses (organization_id, plate) where active and plate is not null;
create unique index warehouses_open_name on public.warehouses (organization_id, lower(trim(name))) where active;

-- Il mezzo collegato a un furgone deve essere un veicolo.
create or replace function public.guard_warehouse() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.equipment_id is not null
     and not exists (select 1 from public.equipment e where e.id = new.equipment_id and e.category = 'veicoli') then
    raise exception using errcode = 'P0001', message = 'EC_DATI: il mezzo collegato a un furgone deve essere un veicolo';
  end if;
  if tg_op = 'UPDATE' and not public.is_privileged_context()
     and (new.kind is distinct from old.kind or new.active is distinct from old.active
          or new.closed_at is distinct from old.closed_at or new.site_id is distinct from old.site_id
          or new.equipment_id is distinct from old.equipment_id
          or new.responsible_employee_id is distinct from old.responsible_employee_id
          or new.created_at is distinct from old.created_at) then
    raise exception using errcode = 'P0001', message = 'EC_PERMESSO: tipo, stato, responsabile e collegamenti del magazzino si cambiano solo con le funzioni dedicate';
  end if;
  return new;
end $$;
create trigger warehouses_00_guard before insert or update on public.warehouses
  for each row execute function public.guard_warehouse();

-- -----------------------------------------------------------------------------
-- 2. Ubicazioni
-- -----------------------------------------------------------------------------

create table public.warehouse_locations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  warehouse_id    uuid not null,
  parent_id       uuid,
  name            text not null check (length(trim(name)) between 1 and 40),
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  constraint warehouse_locations_org_id_key unique (organization_id, id),
  constraint warehouse_locations_wh_id_key unique (organization_id, warehouse_id, id),
  constraint warehouse_locations_not_self check (parent_id is distinct from id),
  constraint warehouse_locations_warehouse_id_same_org
    foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id),
  -- Il padre sta nello stesso magazzino (FK sulla terna organizzazione, magazzino, id).
  constraint warehouse_locations_parent_same_warehouse
    foreign key (organization_id, warehouse_id, parent_id)
    references public.warehouse_locations (organization_id, warehouse_id, id)
);
-- Nome unico tra le ubicazioni con lo stesso padre (maiuscole e minuscole indifferenti).
create unique index warehouse_locations_sibling_name on public.warehouse_locations
  (organization_id, warehouse_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(trim(name)));

-- Al massimo due livelli: il padre non ha a sua volta un padre.
create or replace function public.guard_warehouse_location() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.parent_id is not null
     and exists (select 1 from public.warehouse_locations p where p.id = new.parent_id and p.parent_id is not null) then
    raise exception using errcode = 'P0001', message = 'EC_DATI: al massimo due livelli di ubicazione';
  end if;
  if new.parent_id is not null and tg_op = 'UPDATE'
     and exists (select 1 from public.warehouse_locations c where c.parent_id = new.id) then
    raise exception using errcode = 'P0001', message = 'EC_DATI: al massimo due livelli di ubicazione';
  end if;
  return new;
end $$;
create trigger warehouse_locations_00_guard before insert or update on public.warehouse_locations
  for each row execute function public.guard_warehouse_location();

create table public.product_locations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  product_id      uuid not null,
  warehouse_id    uuid not null,
  location_id     uuid not null,
  updated_at      timestamptz not null default now(),
  constraint product_locations_org_id_key unique (organization_id, id),
  constraint product_locations_one unique (organization_id, product_id, warehouse_id),
  constraint product_locations_product_id_same_org
    foreign key (organization_id, product_id) references public.products (organization_id, id),
  -- L'ubicazione appartiene al magazzino indicato.
  constraint product_locations_location_same_warehouse
    foreign key (organization_id, warehouse_id, location_id)
    references public.warehouse_locations (organization_id, warehouse_id, id)
);

-- -----------------------------------------------------------------------------
-- 3. Operazioni di magazzino (testata) e nuove colonne dei movimenti
-- -----------------------------------------------------------------------------

alter table public.document_counters alter column value type bigint;

create table public.stock_operations (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations(id) on delete cascade,
  number             text not null,
  kind               text not null check (kind in ('carico','acquisto','trasferimento','affidamento','rientro',
                                                   'consumo','rettifica','reso_fornitore','reso_cantiere')),
  from_warehouse_id  uuid,
  to_warehouse_id    uuid,
  site_id            uuid,
  supplier_id        uuid,
  employee_id        uuid,
  plate_snapshot     text,
  note               text not null default '',
  reason             text not null default '',
  document_ref       text not null default '',
  user_id            uuid,
  operation_key      text not null,
  occurred_at        timestamptz not null default now(),
  -- Ora indicata dal dispositivo: solo informativa, non entra in alcun calcolo.
  client_recorded_at timestamptz,
  created_at         timestamptz not null default now(),
  constraint stock_operations_org_id_key unique (organization_id, id),
  constraint stock_operations_number_key unique (organization_id, number),
  constraint stock_operations_key_key unique (organization_id, operation_key),
  check (from_warehouse_id is not null or to_warehouse_id is not null),
  check (from_warehouse_id is distinct from to_warehouse_id),
  check (kind <> 'rettifica' or length(trim(reason)) >= 3),
  constraint stock_operations_from_warehouse_id_same_org
    foreign key (organization_id, from_warehouse_id) references public.warehouses (organization_id, id),
  constraint stock_operations_to_warehouse_id_same_org
    foreign key (organization_id, to_warehouse_id) references public.warehouses (organization_id, id),
  constraint stock_operations_site_id_same_org
    foreign key (organization_id, site_id) references public.sites (organization_id, id),
  constraint stock_operations_supplier_id_same_org
    foreign key (organization_id, supplier_id) references public.suppliers (organization_id, id),
  constraint stock_operations_employee_id_same_org
    foreign key (organization_id, employee_id) references public.employees (organization_id, id),
  constraint stock_operations_user_id_same_org
    foreign key (organization_id, user_id) references public.profiles (organization_id, id)
);

alter table public.stock_movements
  add column operation_id       uuid,
  add column employee_id        uuid,
  add column client_recorded_at timestamptz,
  -- Ordine di registrazione: assegnato all'inserimento, dentro il lock dei movimenti dell'organizzazione
  -- (20261210000006), quindi crescente nell'ordine di commit. L'API legge "dopo l'ultimo seq".
  add column seq                bigint generated always as identity;

alter table public.stock_movements
  add constraint stock_movements_seq_key unique (seq),
  add constraint stock_movements_operation_id_same_org
    foreign key (organization_id, operation_id) references public.stock_operations (organization_id, id),
  add constraint stock_movements_employee_id_same_org
    foreign key (organization_id, employee_id) references public.employees (organization_id, id);

alter table public.stock_movements drop constraint stock_movements_type_check;
alter table public.stock_movements add constraint stock_movements_type_check
  check (type in ('carico_iniziale','acquisto','scarico_cantiere','reso_cantiere','trasferimento',
                  'rettifica','reso_fornitore','affidamento','rientro'));
alter table public.stock_movements drop constraint stock_movements_source_type_check;
alter table public.stock_movements add constraint stock_movements_source_type_check
  check (source_type in ('seed','manuale','rapportino','consumo','richiesta','ordine','operazione'));
alter table public.stock_movements add constraint stock_movements_two_warehouses_check
  check (type not in ('affidamento','rientro','trasferimento') or (from_warehouse_id is not null and to_warehouse_id is not null));
alter table public.stock_movements add constraint stock_movements_operation_source_check
  check ((operation_id is null) = (source_type <> 'operazione'));

create index stock_movements_operation_idx on public.stock_movements (operation_id) where operation_id is not null;
create index stock_movements_site_product_idx on public.stock_movements (site_id, product_id) where site_id is not null;

-- -----------------------------------------------------------------------------
-- 4. Visibilità dei magazzini
-- -----------------------------------------------------------------------------
-- Titolare: tutti. Capocantiere: permanenti, più i temporanei dei suoi cantieri o
-- di cui è responsabile. Operaio: solo i temporanei di cui è responsabile o del
-- suo cantiere. Stessa regola di canUseTemporaryWarehouse (TS).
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
        or (p.role = 'capocantiere' and w.kind in ('principale', 'deposito'))
        or (p.role in ('capocantiere', 'operaio') and w.kind not in ('principale', 'deposito')
            and ((p.employee_id is not null and w.responsible_employee_id = p.employee_id)
                 or (w.site_id is not null and public.can_access_site(w.site_id))))
      )
  )
$$;

-- -----------------------------------------------------------------------------
-- 5. RLS, policy e privilegi delle nuove tabelle
-- -----------------------------------------------------------------------------

alter table public.warehouse_locations enable row level security;
alter table public.product_locations enable row level security;
alter table public.stock_operations enable row level security;

drop policy if exists warehouses_select on public.warehouses;
create policy warehouses_select on public.warehouses for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_warehouse(id));

create policy warehouse_locations_select on public.warehouse_locations for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_warehouse(warehouse_id));
create policy product_locations_select on public.product_locations for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_warehouse(warehouse_id));
-- stock_operations: policy di lettura in 20261210000006 (stessa regola dei movimenti).

-- Scritture solo dalle funzioni SECURITY DEFINER (create_location, set_product_location,
-- register_stock_operation): nessun privilegio di scrittura diretta.
revoke all on public.warehouse_locations, public.product_locations, public.stock_operations from anon, authenticated;
grant select on public.warehouse_locations, public.product_locations, public.stock_operations to authenticated;

-- Audit delle nuove anagrafiche (inserimenti, modifiche, cancellazioni).
create trigger warehouses_audit after insert or update or delete on public.warehouses
  for each row execute function public.audit_row();
create trigger warehouse_locations_audit after insert or update or delete on public.warehouse_locations
  for each row execute function public.audit_row();
create trigger product_locations_audit after insert or update or delete on public.product_locations
  for each row execute function public.audit_row();

revoke all on function public.guard_warehouse(), public.guard_warehouse_location() from public, anon, authenticated;
revoke all on function public.can_access_warehouse(uuid) from public, anon;
grant execute on function public.can_access_warehouse(uuid) to authenticated;
