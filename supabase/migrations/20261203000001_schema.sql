-- =============================================================================
-- EDILCONTROL — Schema dati (PostgreSQL / Supabase)
-- -----------------------------------------------------------------------------
-- Ogni tabella operativa contiene `organization_id`: l'isolamento tra imprese è
-- garantito dalle policy RLS definite in 20261203000002_security.sql.
-- La giacenza di magazzino NON è memorizzata: si calcola dai movimenti
-- (vista `stock_levels`) e le scritture passano da funzioni RPC transazionali
-- (20261203000003_functions.sql).
-- Convenzioni: quantità numeric(14,3), importi numeric(14,2), date "giorno" date,
-- istanti timestamptz. I valori ammessi sono vincolati con CHECK (più semplici da
-- far evolvere rispetto ai tipi ENUM).
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- Organizzazioni e profili
-- -----------------------------------------------------------------------------

create table public.organizations (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (length(trim(name)) > 0),
  vat_number    text not null default '',
  address       text not null default '',
  city          text not null default '',
  phone         text not null default '',
  email         text not null default '',
  created_at    timestamptz not null default now()
);

create table public.employees (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  first_name      text not null,
  last_name       text not null,
  job_title       text not null default '',
  phone           text not null default '',
  email           text not null default '',
  site_id         uuid, -- FK aggiunta dopo la creazione di `sites`
  status          text not null default 'attivo' check (status in ('attivo','ferie','malattia','non_attivo')),
  hire_date       date,
  skills          text[] not null default '{}',
  -- Costo orario aziendale indicativo: usato solo per stime di manodopera.
  hourly_cost     numeric(10,2) not null default 0 check (hourly_cost >= 0),
  notes           text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- Profilo applicativo. `user_id` collega l'account Supabase Auth: i profili
-- dimostrativi del seed non hanno account (user_id null) e non possono accedere.
create table public.profiles (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid unique references auth.users(id) on delete set null,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  full_name       text not null,
  email           text not null default '',
  role            text not null check (role in ('admin','capocantiere','operaio')),
  employee_id     uuid references public.employees(id) on delete set null,
  title           text not null default '',
  active          boolean not null default true,
  created_at      timestamptz not null default now()
);
create index profiles_org_idx on public.profiles(organization_id);

-- -----------------------------------------------------------------------------
-- Cantieri
-- -----------------------------------------------------------------------------

create table public.sites (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations(id) on delete cascade,
  code              text not null check (code ~ '^[A-Z0-9-]+$'),
  name              text not null,
  client            text not null,
  address           text not null,
  city              text not null,
  description       text not null default '',
  start_date        date not null,
  expected_end_date date not null,
  budget            numeric(14,2) not null default 0 check (budget >= 0),
  contract_value    numeric(14,2) check (contract_value is null or contract_value >= 0),
  foreman_id        uuid references public.employees(id) on delete set null,
  status            text not null default 'pianificazione'
                    check (status in ('pianificazione','attivo','sospeso','in_ritardo','completato','archiviato')),
  progress          smallint not null default 0 check (progress between 0 and 100),
  notes             text not null default '',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  unique (organization_id, code),
  check (expected_end_date >= start_date)
);
create index sites_org_status_idx on public.sites(organization_id, status) where deleted_at is null;
create index sites_foreman_idx on public.sites(foreman_id);

alter table public.employees
  add constraint employees_site_fk foreign key (site_id) references public.sites(id) on delete set null;
create index employees_org_idx on public.employees(organization_id);
create index employees_site_idx on public.employees(site_id);

-- Storico assegnazioni personale ↔ cantiere (una sola assegnazione aperta per persona)
create table public.site_assignments (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  employee_id     uuid not null references public.employees(id) on delete cascade,
  site_id         uuid references public.sites(id) on delete set null,
  start_date      date not null,
  end_date        date,
  note            text not null default '',
  created_by      uuid references public.profiles(id) on delete set null,
  check (end_date is null or end_date >= start_date)
);
create unique index site_assignments_open_uq on public.site_assignments(employee_id) where end_date is null;
create index site_assignments_site_idx on public.site_assignments(site_id);

create table public.site_issues (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  site_id         uuid not null references public.sites(id) on delete cascade,
  title           text not null,
  description     text not null default '',
  severity        text not null check (severity in ('bassa','media','alta')),
  status          text not null default 'aperta' check (status in ('aperta','risolta')),
  reported_by     uuid references public.profiles(id) on delete set null,
  report_id       uuid, -- FK aggiunta dopo `daily_reports`
  created_at      timestamptz not null default now(),
  resolved_at     timestamptz,
  resolved_by     uuid references public.profiles(id) on delete set null,
  resolution_note text not null default ''
);
create index site_issues_site_idx on public.site_issues(site_id, status);

-- -----------------------------------------------------------------------------
-- Attività
-- -----------------------------------------------------------------------------

create table public.activities (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  site_id         uuid not null references public.sites(id) on delete cascade,
  title           text not null,
  category        text not null,
  description     text not null default '',
  assignee_id     uuid references public.employees(id) on delete set null,
  start_date      date not null,
  due_date        date not null,
  status          text not null default 'da_iniziare' check (status in ('da_iniziare','in_corso','bloccata','completata')),
  priority        text not null default 'media' check (priority in ('bassa','media','alta','urgente')),
  progress        smallint not null default 0 check (progress between 0 and 100),
  planned_hours   numeric(8,1) not null default 0 check (planned_hours >= 0),
  actual_hours    numeric(8,1) not null default 0 check (actual_hours >= 0),
  notes           text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (due_date >= start_date)
);
create index activities_site_idx on public.activities(site_id, status);
create index activities_assignee_idx on public.activities(assignee_id);

-- -----------------------------------------------------------------------------
-- Magazzino
-- -----------------------------------------------------------------------------

create table public.warehouses (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name            text not null,
  code            text not null,
  address         text not null default '',
  is_main         boolean not null default false,
  unique (organization_id, code)
);

create table public.suppliers (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name            text not null,
  contact_name    text not null default '',
  phone           text not null default '',
  email           text not null default '',
  address         text not null default '',
  city            text not null default '',
  vat_number      text not null default '',
  categories      text[] not null default '{}',
  notes           text not null default '',
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index suppliers_org_idx on public.suppliers(organization_id);

create table public.products (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  sku             text not null check (sku ~ '^[A-Z0-9-]+$'),
  name            text not null,
  category        text not null check (category in ('cementi_leganti','laterizi','materiali_edili','ferramenta','impiantistica','elettrico','idraulica','pitture','attrezzature','dpi','varie')),
  description     text not null default '',
  unit            text not null check (unit in ('pz','sacchi','kg','t','l','m','m2','m3','conf')),
  min_stock       numeric(14,3) not null default 0 check (min_stock >= 0),
  unit_cost       numeric(14,2) not null default 0 check (unit_cost >= 0),
  supplier_id     uuid references public.suppliers(id) on delete set null,
  location        text not null default '',
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, sku)
);

-- Movimenti: unica fonte della giacenza. Mai aggiornati o cancellati: le
-- correzioni si fanno con un movimento di segno opposto (rettifica / reso).
create table public.stock_movements (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations(id) on delete cascade,
  product_id         uuid not null references public.products(id) on delete restrict,
  quantity           numeric(14,3) not null check (quantity > 0),
  type               text not null check (type in ('carico_iniziale','acquisto','scarico_cantiere','reso_cantiere','trasferimento','rettifica','reso_fornitore')),
  occurred_at        timestamptz not null default now(),
  user_id            uuid references public.profiles(id) on delete set null,
  from_warehouse_id  uuid references public.warehouses(id) on delete restrict,
  to_warehouse_id    uuid references public.warehouses(id) on delete restrict,
  site_id            uuid references public.sites(id) on delete restrict,
  supplier_id        uuid references public.suppliers(id) on delete set null,
  reason             text not null default '',
  document_ref       text not null default '',
  unit_cost          numeric(14,2) not null default 0 check (unit_cost >= 0),
  source_type        text not null check (source_type in ('seed','manuale','rapportino','consumo','richiesta','ordine')),
  source_id          uuid,
  -- Chiave di idempotenza: la stessa operazione non può essere registrata due volte.
  operation_key      text not null,
  created_at         timestamptz not null default now(),
  unique (organization_id, operation_key),
  check (from_warehouse_id is not null or to_warehouse_id is not null),
  check (from_warehouse_id is distinct from to_warehouse_id),
  check (type not in ('scarico_cantiere','reso_cantiere') or site_id is not null),
  check (type <> 'rettifica' or length(trim(reason)) > 0)
);
create index stock_movements_product_idx on public.stock_movements(product_id);
create index stock_movements_site_idx on public.stock_movements(site_id) where site_id is not null;
create index stock_movements_org_date_idx on public.stock_movements(organization_id, occurred_at desc);
create index stock_movements_source_idx on public.stock_movements(source_type, source_id);

-- -----------------------------------------------------------------------------
-- Rapportini giornalieri
-- -----------------------------------------------------------------------------

create table public.daily_reports (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references public.organizations(id) on delete cascade,
  number                text not null,
  site_id               uuid not null references public.sites(id) on delete restrict,
  date                  date not null,
  author_id             uuid references public.profiles(id) on delete set null,
  weather               text not null check (weather in ('sereno','nuvoloso','pioggia','neve','vento','nebbia')),
  temperature           numeric(4,1),
  problems              text not null default '',
  delays                text not null default '',
  notes                 text not null default '',
  status                text not null default 'bozza' check (status in ('bozza','inviato','da_revisionare','approvato','respinto')),
  rejection_reason      text not null default '',
  submitted_at          timestamptz,
  reviewed_at           timestamptz,
  reviewed_by           uuid references public.profiles(id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (organization_id, number)
);
create index daily_reports_site_date_idx on public.daily_reports(site_id, date desc);
create index daily_reports_status_idx on public.daily_reports(organization_id, status);

-- Infortuni / incidenti: tabella separata per poterla proteggere a livello di riga
-- (visibile solo al titolare e all'autore del rapportino).
create table public.daily_report_incidents (
  report_id       uuid primary key references public.daily_reports(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  occurred        boolean not null default false,
  description     text not null default ''
);

alter table public.site_issues
  add constraint site_issues_report_fk foreign key (report_id) references public.daily_reports(id) on delete set null;

create table public.daily_report_workers (
  report_id       uuid not null references public.daily_reports(id) on delete cascade,
  employee_id     uuid not null references public.employees(id) on delete restrict,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  hours           numeric(4,1) not null check (hours > 0 and hours <= 16),
  primary key (report_id, employee_id)
);

create table public.daily_report_works (
  id              uuid primary key default gen_random_uuid(),
  report_id       uuid not null references public.daily_reports(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  position        smallint not null default 0,
  description     text not null default '',
  activity_id     uuid references public.activities(id) on delete set null,
  quantity        numeric(14,3) check (quantity is null or quantity >= 0),
  unit            text not null default ''
);
create index daily_report_works_report_idx on public.daily_report_works(report_id);

create table public.daily_report_materials (
  id              uuid primary key default gen_random_uuid(),
  report_id       uuid not null references public.daily_reports(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  product_id      uuid not null references public.products(id) on delete restrict,
  quantity        numeric(14,3) not null check (quantity > 0),
  -- 'magazzino' genera uno scarico all'invio; 'cantiere' è solo informativo
  source          text not null check (source in ('magazzino','cantiere')),
  warehouse_id    uuid references public.warehouses(id) on delete restrict,
  movement_id     uuid unique references public.stock_movements(id) on delete restrict,
  check (source = 'magazzino' or (warehouse_id is null and movement_id is null))
);
create index daily_report_materials_report_idx on public.daily_report_materials(report_id);

-- Metadati delle foto (il file è in Supabase Storage, bucket privato `site-photos`)
create table public.photos (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  site_id         uuid not null references public.sites(id) on delete cascade,
  report_id       uuid references public.daily_reports(id) on delete cascade,
  issue_id        uuid references public.site_issues(id) on delete cascade,
  caption         text not null default '',
  file_name       text not null,
  storage_path    text not null default '', -- {organization_id}/{site_id}/{id}.jpg
  size_bytes      integer not null default 0 check (size_bytes >= 0),
  width           integer,
  height          integer,
  uploaded_by     uuid references public.profiles(id) on delete set null,
  taken_at        timestamptz not null default now(),
  created_at      timestamptz not null default now()
);
create index photos_site_idx on public.photos(site_id);
create index photos_report_idx on public.photos(report_id);

-- -----------------------------------------------------------------------------
-- Richieste materiali
-- -----------------------------------------------------------------------------

create table public.material_requests (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations(id) on delete cascade,
  number            text not null,
  site_id           uuid not null references public.sites(id) on delete restrict,
  requester_id      uuid references public.profiles(id) on delete set null,
  request_date      date not null default current_date,
  needed_by         date not null,
  priority          text not null default 'media' check (priority in ('bassa','media','alta','urgente')),
  status            text not null default 'in_attesa'
                    check (status in ('in_attesa','approvata','rifiutata','in_ordine','parzialmente_consegnata','consegnata','annullata')),
  notes             text not null default '',
  rejection_reason  text not null default '',
  purchase_order_id uuid, -- FK aggiunta dopo `purchase_orders`
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (organization_id, number)
);
create index material_requests_site_idx on public.material_requests(site_id, status);

create table public.material_request_items (
  id                  uuid primary key default gen_random_uuid(),
  request_id          uuid not null references public.material_requests(id) on delete cascade,
  organization_id     uuid not null references public.organizations(id) on delete cascade,
  product_id          uuid not null references public.products(id) on delete restrict,
  quantity_requested  numeric(14,3) not null check (quantity_requested > 0),
  quantity_approved   numeric(14,3) check (quantity_approved is null or quantity_approved >= 0),
  quantity_delivered  numeric(14,3) not null default 0 check (quantity_delivered >= 0),
  note                text not null default '',
  check (quantity_approved is null or quantity_delivered <= quantity_approved)
);
create index material_request_items_request_idx on public.material_request_items(request_id);

create table public.material_request_deliveries (
  id              uuid primary key default gen_random_uuid(),
  request_id      uuid not null references public.material_requests(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  delivered_at    timestamptz not null default now(),
  warehouse_id    uuid not null references public.warehouses(id) on delete restrict,
  user_id         uuid references public.profiles(id) on delete set null,
  note            text not null default ''
);

create table public.material_request_delivery_lines (
  delivery_id     uuid not null references public.material_request_deliveries(id) on delete cascade,
  item_id         uuid not null references public.material_request_items(id) on delete restrict,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  quantity        numeric(14,3) not null check (quantity > 0),
  movement_id     uuid not null unique references public.stock_movements(id) on delete restrict,
  primary key (delivery_id, item_id)
);

-- -----------------------------------------------------------------------------
-- Ordini di acquisto
-- -----------------------------------------------------------------------------

create table public.purchase_orders (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  number          text not null,
  supplier_id     uuid not null references public.suppliers(id) on delete restrict,
  site_id         uuid references public.sites(id) on delete set null,
  request_id      uuid references public.material_requests(id) on delete set null,
  order_date      date not null default current_date,
  expected_date   date not null,
  status          text not null default 'bozza'
                  check (status in ('bozza','inviato','confermato','parzialmente_consegnato','consegnato','annullato')),
  notes           text not null default '',
  created_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, number)
);
create index purchase_orders_supplier_idx on public.purchase_orders(supplier_id, status);

alter table public.material_requests
  add constraint material_requests_order_fk foreign key (purchase_order_id) references public.purchase_orders(id) on delete set null;

create table public.purchase_order_items (
  id                uuid primary key default gen_random_uuid(),
  order_id          uuid not null references public.purchase_orders(id) on delete cascade,
  organization_id   uuid not null references public.organizations(id) on delete cascade,
  product_id        uuid not null references public.products(id) on delete restrict,
  quantity          numeric(14,3) not null check (quantity > 0),
  unit_price        numeric(14,2) not null check (unit_price >= 0),
  quantity_received numeric(14,3) not null default 0 check (quantity_received >= 0),
  check (quantity_received <= quantity)
);
create index purchase_order_items_order_idx on public.purchase_order_items(order_id);

create table public.purchase_order_deliveries (
  id              uuid primary key default gen_random_uuid(),
  order_id        uuid not null references public.purchase_orders(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  delivered_at    timestamptz not null default now(),
  ddt_number      text not null default '',
  warehouse_id    uuid not null references public.warehouses(id) on delete restrict,
  user_id         uuid references public.profiles(id) on delete set null,
  note            text not null default ''
);

create table public.purchase_order_delivery_lines (
  delivery_id     uuid not null references public.purchase_order_deliveries(id) on delete cascade,
  item_id         uuid not null references public.purchase_order_items(id) on delete restrict,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  quantity        numeric(14,3) not null check (quantity > 0),
  movement_id     uuid not null unique references public.stock_movements(id) on delete restrict,
  primary key (delivery_id, item_id)
);

-- Cronologia eventi di richieste e ordini
create table public.procurement_events (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  request_id      uuid references public.material_requests(id) on delete cascade,
  order_id        uuid references public.purchase_orders(id) on delete cascade,
  at              timestamptz not null default now(),
  user_id         uuid references public.profiles(id) on delete set null,
  label           text not null,
  check ((request_id is null) <> (order_id is null))
);
create index procurement_events_request_idx on public.procurement_events(request_id);
create index procurement_events_order_idx on public.procurement_events(order_id);

-- -----------------------------------------------------------------------------
-- Mezzi e attrezzature
-- -----------------------------------------------------------------------------

create table public.equipment (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  code             text not null,
  name             text not null,
  category         text not null check (category in ('mezzi_movimento_terra','veicoli','sollevamento','opere_provvisionali','macchinari','utensili')),
  status           text not null default 'disponibile' check (status in ('disponibile','in_uso','manutenzione','fuori_servizio')),
  site_id          uuid references public.sites(id) on delete set null,
  responsible_id   uuid references public.employees(id) on delete set null,
  purchase_date    date,
  next_maintenance date,
  daily_cost       numeric(10,2) not null default 0 check (daily_cost >= 0),
  notes            text not null default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, code)
);

create table public.equipment_assignments (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  equipment_id    uuid not null references public.equipment(id) on delete cascade,
  site_id         uuid references public.sites(id) on delete set null,
  responsible_id  uuid references public.employees(id) on delete set null,
  start_date      date not null,
  end_date        date,
  note            text not null default '',
  created_by      uuid references public.profiles(id) on delete set null
);
create unique index equipment_assignments_open_uq on public.equipment_assignments(equipment_id) where end_date is null;

-- -----------------------------------------------------------------------------
-- Documenti (file nel bucket privato `documents`)
-- -----------------------------------------------------------------------------

create table public.documents (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name            text not null,
  category        text not null check (category in ('contratti','preventivi','ordini','ddt','rapportini','fotografie','tecnici','sicurezza','altro')),
  site_id         uuid references public.sites(id) on delete set null,
  date            date not null,
  author_id       uuid references public.profiles(id) on delete set null,
  status          text not null default 'valido' check (status in ('bozza','valido','archiviato')),
  expiry_date     date,
  file_name       text not null,
  mime_type       text not null default 'application/octet-stream',
  size_bytes      bigint not null default 0 check (size_bytes >= 0 and size_bytes <= 10485760),
  storage_path    text not null default '', -- {organization_id}/{site_id|generale}/{id}-{file_name}
  notes           text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz
);
create index documents_site_idx on public.documents(site_id) where deleted_at is null;
create index documents_expiry_idx on public.documents(organization_id, expiry_date) where deleted_at is null and expiry_date is not null;

-- -----------------------------------------------------------------------------
-- Costi
-- -----------------------------------------------------------------------------

create table public.expenses (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  site_id         uuid not null references public.sites(id) on delete restrict,
  category        text not null check (category in ('fornitori','mezzi','altri')),
  -- 'registrato': costo con documento; 'stimato': stima interna non documentata
  nature          text not null check (nature in ('registrato','stimato')),
  description     text not null,
  amount          numeric(14,2) not null check (amount > 0),
  date            date not null,
  supplier_id     uuid references public.suppliers(id) on delete set null,
  document_ref    text not null default '',
  created_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index expenses_site_idx on public.expenses(site_id, date desc);

-- -----------------------------------------------------------------------------
-- Notifiche, audit e numerazione
-- -----------------------------------------------------------------------------

create table public.notifications (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  type            text not null check (type in ('nuovo_rapportino','rapportino_esito','richiesta_materiali','richiesta_approvata','richiesta_rifiutata','scorta_bassa','attivita_ritardo','consegna_prevista','documento_scadenza','segnalazione')),
  title           text not null,
  message         text not null default '',
  href            text not null default '',
  audience        text[] not null check (audience <@ array['admin','capocantiere','operaio']::text[]),
  site_id         uuid references public.sites(id) on delete cascade,
  dedupe_key      text,
  created_at      timestamptz not null default now(),
  unique (organization_id, dedupe_key)
);
create index notifications_org_date_idx on public.notifications(organization_id, created_at desc);

create table public.notification_reads (
  notification_id uuid not null references public.notifications(id) on delete cascade,
  profile_id      uuid not null references public.profiles(id) on delete cascade,
  read_at         timestamptz not null default now(),
  primary key (notification_id, profile_id)
);

-- Registro delle operazioni rilevanti: solo inserimento (nessuna policy di update/delete).
create table public.audit_logs (
  id              bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  at              timestamptz not null default now(),
  profile_id      uuid references public.profiles(id) on delete set null,
  action          text not null,
  entity_type     text not null,
  entity_id       uuid,
  summary         text not null default '',
  details         jsonb
);
create index audit_logs_org_date_idx on public.audit_logs(organization_id, at desc);
create index audit_logs_entity_idx on public.audit_logs(entity_type, entity_id);

-- Contatori per numerazioni progressive annuali (RAP-2026-001, RIC-..., ORD-...)
create table public.document_counters (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  key             text not null,
  year            integer not null,
  value           integer not null default 0,
  primary key (organization_id, key, year)
);
