-- =============================================================================
-- 0027 — API per l'ERP (/api/v1): chiavi per sistema, letture e scarichi
-- =============================================================================
-- L'ERP legge articoli, magazzini, cantieri, giacenze e movimenti e invia gli
-- scarichi dei lavori. Le route Next.js usano solo la chiave pubblica (anon) e
-- chiamano le funzioni api_v1_* qui sotto: la chiave API viene verificata QUI,
-- nel database. Nessun service_role.
--
-- Principi:
-- * Chiave: «ec_<prefisso 8>_<segreto>». Il database riceve la chiave intera e
--   salva/confronta sha256(chiave). Nessuna funzione accetta un hash in ingresso:
--   l'hash salvato non è una credenziale utilizzabile.
-- * Chiamare api_v1_* direttamente da PostgREST equivale a chiamare la route:
--   stessa chiave, stesso limite, stesso registro. Per questo l'unico vero
--   interruttore delle scritture è il flag per azienda api_settings.writes_enabled
--   (spento di default), non una variabile d'ambiente.
-- * Le funzioni api_v1_* non sollevano errori: restituiscono {status, body}
--   e scrivono il registro delle chiamate anche per i rifiuti. Lo scarico gira in
--   un blocco interno: se fallisce non resta nulla.
-- * Chiavi sconosciute/errate/revocate/scadute: nessuna riga per tentativo.
--   Un contatore globale per minuto (una riga al minuto) e al massimo
--   _api_unknown_log_cap() righe di registro al minuto.
-- * Idempotenza dello scarico: organizzazione + event_id (tabella api_scarichi,
--   unique), indipendente dalla chiave usata.
-- * Lo scarico prende il lock «mov:<org>» come prima istruzione e passa da
--   _post_movement (giacenza mai negativa, articolo attivo, cantiere non archiviato).
-- * Nessun prezzo, costo, fornitore, IBAN, budget o dato personale nelle risposte.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Codici ERP su personale e cantieri
-- -----------------------------------------------------------------------------
alter table public.employees add column erp_code text
  check (erp_code is null or erp_code ~ '^[A-Z0-9._-]{1,30}$');
alter table public.sites add column erp_code text
  check (erp_code is null or erp_code ~ '^[A-Z0-9._-]{1,30}$');
create unique index employees_org_erp_code_key on public.employees (organization_id, erp_code) where erp_code is not null;
create unique index sites_org_erp_code_key on public.sites (organization_id, erp_code) where erp_code is not null;

-- -----------------------------------------------------------------------------
-- 2. Tabelle
-- -----------------------------------------------------------------------------
create table public.api_settings (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  writes_enabled  boolean not null default false,
  updated_at      timestamptz not null default now(),
  updated_by      uuid references public.profiles(id) on delete set null
);

create table public.api_keys (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name            text not null check (length(name) between 1 and 80),
  prefix          text not null unique check (prefix ~ '^[a-z0-9]{8}$'),
  key_hash        bytea not null check (length(key_hash) = 32),
  scopes          text[] not null check (scopes <@ array['read', 'write'] and cardinality(scopes) between 1 and 2),
  expires_at      timestamptz,
  revoked_at      timestamptz,
  created_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  last_used_at    timestamptz
);
create index api_keys_org_idx on public.api_keys (organization_id);

-- Limite per chiave valida: una riga per chiave, ambito e minuto (righe limitate dal numero di chiavi).
create table public.api_rate_counters (
  key_id       uuid not null references public.api_keys(id) on delete cascade,
  bucket       text not null check (bucket in ('read', 'write')),
  window_start timestamptz not null,
  hits         integer not null default 0,
  primary key (key_id, bucket, window_start)
);

-- Tentativi con chiave non valida: UNA riga al minuto per tutto il sistema.
create table public.api_auth_failures (
  window_start timestamptz primary key,
  hits         integer not null default 0
);

-- Registro delle chiamate: nessun corpo, header, chiave o indirizzo IP.
create table public.api_call_log (
  id              bigint generated always as identity primary key,
  organization_id uuid references public.organizations(id) on delete cascade,
  key_id          uuid references public.api_keys(id) on delete set null,
  endpoint        text not null check (length(endpoint) <= 40),
  status          smallint not null,
  error_code      text check (error_code is null or length(error_code) <= 40),
  event_id        text check (event_id is null or length(event_id) <= 100),
  duration_ms     integer,
  created_at      timestamptz not null default now()
);
create index api_call_log_org_idx on public.api_call_log (organization_id, created_at desc);
create index api_call_log_created_idx on public.api_call_log (created_at);

-- Scarichi ricevuti dall'ERP: chiave di idempotenza = organizzazione + event_id.
create table public.api_scarichi (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  event_id        text not null check (event_id ~ '^[A-Za-z0-9._:-]{1,100}$'),
  product_id      uuid not null references public.products(id) on delete restrict,
  quantity        numeric(14,3) not null check (quantity > 0),
  site_code       text not null,
  operator_code   text not null,
  warehouse       text not null check (warehouse in ('centrale', 'commessa')),
  occurred_at     timestamptz not null,
  site_id         uuid not null references public.sites(id) on delete restrict,
  employee_id     uuid not null references public.employees(id) on delete restrict,
  affidamento_id  uuid references public.stock_operations(id) on delete restrict,
  consumo_id      uuid not null references public.stock_operations(id) on delete restrict,
  key_id          uuid references public.api_keys(id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (organization_id, event_id)
);
create trigger api_scarichi_00_immutable before update or delete on public.api_scarichi
  for each row execute function public.guard_ledger_immutable();
create trigger api_scarichi_00_immutable_truncate before truncate on public.api_scarichi
  for each statement execute function public.guard_ledger_immutable();

alter table public.api_settings enable row level security;
alter table public.api_keys enable row level security;
alter table public.api_rate_counters enable row level security;
alter table public.api_auth_failures enable row level security;
alter table public.api_call_log enable row level security;
alter table public.api_scarichi enable row level security;
-- Nessuna policy: si legge e si scrive solo con le funzioni qui sotto.
revoke all on public.api_settings, public.api_keys, public.api_rate_counters, public.api_auth_failures,
  public.api_call_log, public.api_scarichi from public, anon, authenticated;
revoke all on sequence public.api_call_log_id_seq from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Parametri (modificabili ridefinendo la funzione)
-- -----------------------------------------------------------------------------
create or replace function public._api_rate_limit(p_bucket text) returns integer
language sql immutable set search_path = public as $$
  select case p_bucket when 'write' then 30 else 120 end
$$;
-- Tentativi non validi al minuto (tutto il sistema) oltre i quali si risponde 429.
create or replace function public._api_unknown_limit() returns integer
language sql immutable set search_path = public as $$ select 600 $$;
-- Righe di registro al minuto per i tentativi non validi (le altre sono solo contate).
create or replace function public._api_unknown_log_cap() returns integer
language sql immutable set search_path = public as $$ select 5 $$;
create or replace function public._api_log_retention() returns interval
language sql immutable set search_path = public as $$ select interval '90 days' $$;

-- -----------------------------------------------------------------------------
-- 4. Autenticazione, limite, registro
-- -----------------------------------------------------------------------------
create or replace function public._api_key_hash(p_key text) returns bytea
language sql immutable set search_path = public as $$
  select sha256(convert_to(p_key, 'UTF8'))
$$;

create or replace function public._api_log(p_org uuid, p_key uuid, p_endpoint text, p_status integer, p_code text, p_event text)
returns void language sql security definer set search_path = public as $$
  insert into public.api_call_log (organization_id, key_id, endpoint, status, error_code, event_id, duration_ms)
  values (p_org, p_key, left(p_endpoint, 40), p_status, left(p_code, 40),
          case when p_event ~ '^[A-Za-z0-9._:-]{1,100}$' then p_event end,
          greatest(0, (extract(epoch from clock_timestamp() - now()) * 1000)::integer));
$$;

create or replace function public._api_response(p_status integer, p_code text, p_message text, p_extra jsonb default '{}'::jsonb)
returns jsonb language sql immutable set search_path = public as $$
  select jsonb_build_object('status', p_status,
                            'body', jsonb_build_object('error', jsonb_build_object('code', p_code, 'message', p_message) || p_extra))
$$;

-- Esito: {ok, status, org, key_id, response}. Mai un'eccezione.
create or replace function public._api_auth(p_key text, p_scope text, p_endpoint text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k        public.api_keys;
  v_prefix text;
  v_window timestamptz := date_trunc('minute', now());
  v_hits   integer;
begin
  if p_key is not null and p_key ~ '^ec_[a-z0-9]{8}_[A-Za-z0-9_-]{43}$' then
    v_prefix := substr(p_key, 4, 8);
    select * into k from public.api_keys where prefix = v_prefix;
  end if;
  if k.id is null or k.key_hash <> public._api_key_hash(p_key)
     or k.revoked_at is not null or (k.expires_at is not null and k.expires_at <= now()) then
    -- Nessuna riga per tentativo: un contatore per minuto e un registro a campione.
    insert into public.api_auth_failures as f (window_start, hits) values (v_window, 1)
      on conflict (window_start) do update set hits = f.hits + 1
      returning hits into v_hits;
    if v_hits = 1 then
      delete from public.api_auth_failures where window_start < v_window - interval '1 day';
      delete from public.api_call_log where created_at < now() - public._api_log_retention();
    end if;
    if v_hits > public._api_unknown_limit() then
      if v_hits <= public._api_unknown_limit() + public._api_unknown_log_cap() then
        perform public._api_log(null, null, p_endpoint, 429, 'troppi_tentativi', null);
      end if;
      return jsonb_build_object('ok', false, 'response',
        public._api_response(429, 'troppi_tentativi', 'troppi tentativi non validi: riprova tra un minuto', '{"retry_after": 60}'::jsonb));
    end if;
    if v_hits <= public._api_unknown_log_cap() then
      perform public._api_log(null, null, p_endpoint, 401, 'chiave_non_valida', null);
    end if;
    return jsonb_build_object('ok', false, 'response',
      public._api_response(401, 'chiave_non_valida', 'chiave API mancante, errata, revocata o scaduta'));
  end if;

  -- Chiave valida: limite per chiave e ambito.
  insert into public.api_rate_counters as c (key_id, bucket, window_start, hits)
  values (k.id, case when p_scope = 'write' then 'write' else 'read' end, v_window, 1)
  on conflict (key_id, bucket, window_start) do update set hits = c.hits + 1
  returning hits into v_hits;
  if v_hits = 1 then
    delete from public.api_rate_counters where key_id = k.id and window_start < v_window;
  end if;
  if v_hits > public._api_rate_limit(p_scope) then
    if v_hits = public._api_rate_limit(p_scope) + 1 then   -- una sola riga per minuto
      perform public._api_log(k.organization_id, k.id, p_endpoint, 429, 'limite_superato', null);
    end if;
    return jsonb_build_object('ok', false, 'response',
      public._api_response(429, 'limite_superato', format('limite di %s richieste al minuto superato', public._api_rate_limit(p_scope)),
                           '{"retry_after": 60}'::jsonb));
  end if;
  if k.last_used_at is null or k.last_used_at < now() - interval '1 minute' then
    update public.api_keys set last_used_at = now() where id = k.id;
  end if;
  if not (p_scope = any(k.scopes)) then
    perform public._api_log(k.organization_id, k.id, p_endpoint, 403, 'ambito_non_concesso', null);
    return jsonb_build_object('ok', false, 'response',
      public._api_response(403, 'ambito_non_concesso', format('la chiave non ha l''ambito «%s»', p_scope)));
  end if;
  return jsonb_build_object('ok', true, 'org', k.organization_id, 'key_id', k.id);
end $$;

create or replace function public._api_limit_arg(p_limit integer, p_max integer) returns integer
language sql immutable set search_path = public as $$
  select least(greatest(coalesce(p_limit, p_max), 1), p_max)
$$;

-- -----------------------------------------------------------------------------
-- 5. Letture
-- -----------------------------------------------------------------------------
-- Articoli: niente costi né fornitore. Paginazione per id.
create or replace function public.api_v1_articoli(p_key text, p_after uuid default null, p_limit integer default 200)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a     jsonb := public._api_auth(p_key, 'read', 'GET /articoli');
  v_org uuid;
  v_lim integer := public._api_limit_arg(p_limit, 500);
  v_rows jsonb;
begin
  if not (a->>'ok')::boolean then return a->'response'; end if;
  v_org := (a->>'org')::uuid;
  select coalesce(jsonb_agg(r order by r->>'id'), '[]'::jsonb) into v_rows from (
    select jsonb_build_object('id', p.id, 'sku', p.sku, 'name', p.name, 'unit', p.unit,
             'category', coalesce(c.name, p.category), 'subcategory', sc.name,
             'min_stock', p.min_stock, 'active', p.active, 'updated_at', p.updated_at) r
      from public.products p
      left join public.product_categories c on c.id = p.category_id
      left join public.product_categories sc on sc.id = p.subcategory_id
     where p.organization_id = v_org and (p_after is null or p.id > p_after)
     order by p.id limit v_lim) x;
  perform public._api_log(v_org, (a->>'key_id')::uuid, 'GET /articoli', 200, null, null);
  return jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_rows,
    'next_cursor', case when jsonb_array_length(v_rows) = v_lim then v_rows->(v_lim - 1)->>'id' end));
end $$;

-- Magazzini: niente responsabile, targa o indirizzo.
create or replace function public.api_v1_magazzini(p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a     jsonb := public._api_auth(p_key, 'read', 'GET /magazzini');
  v_org uuid;
  v_rows jsonb;
begin
  if not (a->>'ok')::boolean then return a->'response'; end if;
  v_org := (a->>'org')::uuid;
  select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'code', w.code, 'name', w.name, 'kind', w.kind,
           'is_main', w.is_main, 'active', w.active, 'site_id', w.site_id, 'site_code', s.erp_code) order by w.code), '[]'::jsonb)
    into v_rows
    from public.warehouses w left join public.sites s on s.id = w.site_id
   where w.organization_id = v_org;
  perform public._api_log(v_org, (a->>'key_id')::uuid, 'GET /magazzini', 200, null, null);
  return jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_rows));
end $$;

-- Cantieri: niente committente, indirizzo, budget o valore del contratto.
create or replace function public.api_v1_cantieri(p_key text, p_after uuid default null, p_limit integer default 200)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a     jsonb := public._api_auth(p_key, 'read', 'GET /cantieri');
  v_org uuid;
  v_lim integer := public._api_limit_arg(p_limit, 500);
  v_rows jsonb;
begin
  if not (a->>'ok')::boolean then return a->'response'; end if;
  v_org := (a->>'org')::uuid;
  select coalesce(jsonb_agg(r order by r->>'id'), '[]'::jsonb) into v_rows from (
    select jsonb_build_object('id', s.id, 'code', s.code, 'erp_code', s.erp_code, 'name', s.name, 'status', s.status,
             'start_date', s.start_date, 'expected_end_date', s.expected_end_date, 'updated_at', s.updated_at) r
      from public.sites s
     where s.organization_id = v_org and s.deleted_at is null and (p_after is null or s.id > p_after)
     order by s.id limit v_lim) x;
  perform public._api_log(v_org, (a->>'key_id')::uuid, 'GET /cantieri', 200, null, null);
  return jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_rows,
    'next_cursor', case when jsonb_array_length(v_rows) = v_lim then v_rows->(v_lim - 1)->>'id' end));
end $$;

-- Giacenze per articolo e magazzino. Filtro esatto: p_after_seq (righe toccate da movimenti
-- con seq > cursore); filtro approssimato: p_updated_since (data di registrazione).
-- Restituisce sempre cursor_seq = ultimo seq letto, da usare alla chiamata successiva.
create or replace function public.api_v1_giacenze(p_key text, p_updated_since timestamptz default null, p_after_seq bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a     jsonb := public._api_auth(p_key, 'read', 'GET /giacenze');
  v_org uuid;
  v_rows jsonb;
  v_max  bigint;
begin
  if not (a->>'ok')::boolean then return a->'response'; end if;
  v_org := (a->>'org')::uuid;
  select coalesce(max(seq), 0) into v_max from public.stock_movements where organization_id = v_org;
  with touched as (
    select distinct m.product_id, w.wh
      from public.stock_movements m
      cross join lateral (values (m.from_warehouse_id), (m.to_warehouse_id)) w(wh)
     where m.organization_id = v_org and w.wh is not null and m.seq <= v_max
       and (p_updated_since is null or m.created_at >= p_updated_since)
       and (p_after_seq is null or m.seq > p_after_seq)
  ), levels as (
    select t.product_id, t.wh,
           coalesce(sum(case when m.to_warehouse_id = t.wh then m.quantity else -m.quantity end), 0) as qty,
           max(m.created_at) as last_movement_at
      from touched t
      join public.stock_movements m
        on m.organization_id = v_org and m.product_id = t.product_id and m.seq <= v_max
       and (m.to_warehouse_id = t.wh or m.from_warehouse_id = t.wh)
     group by t.product_id, t.wh
  )
  select coalesce(jsonb_agg(jsonb_build_object('product_id', l.product_id, 'warehouse_id', l.wh, 'quantity', l.qty,
           'last_movement_at', l.last_movement_at) order by l.product_id, l.wh), '[]'::jsonb)
    into v_rows from levels l;
  perform public._api_log(v_org, (a->>'key_id')::uuid, 'GET /giacenze', 200, null, null);
  return jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_rows, 'cursor_seq', v_max, 'as_of', now()));
end $$;

-- Movimenti dopo un cursore (seq). Ordine = ordine di commit nell'azienda: ogni scrittura
-- prende il lock «mov:<org>» prima di assegnare il seq (guardia della 0028).
create or replace function public.api_v1_movimenti(p_key text, p_after bigint default 0, p_limit integer default 200)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a     jsonb := public._api_auth(p_key, 'read', 'GET /movimenti');
  v_org uuid;
  v_lim integer := public._api_limit_arg(p_limit, 500);
  v_rows jsonb;
begin
  if not (a->>'ok')::boolean then return a->'response'; end if;
  v_org := (a->>'org')::uuid;
  select coalesce(jsonb_agg(r order by (r->>'seq')::bigint), '[]'::jsonb) into v_rows from (
    select jsonb_build_object('id', m.id, 'seq', m.seq, 'type', m.type, 'product_id', m.product_id, 'quantity', m.quantity,
             'from_warehouse_id', m.from_warehouse_id, 'to_warehouse_id', m.to_warehouse_id,
             'site_id', m.site_id, 'site_code', s.erp_code, 'operator_code', e.erp_code,
             'operation_id', m.operation_id, 'occurred_at', m.occurred_at, 'client_recorded_at', m.client_recorded_at,
             'event_id', x.event_id) r
      from public.stock_movements m
      left join public.sites s on s.id = m.site_id
      left join public.employees e on e.id = m.employee_id
      left join public.api_scarichi x on x.organization_id = v_org and m.operation_id in (x.consumo_id, x.affidamento_id)
     where m.organization_id = v_org and m.seq > coalesce(p_after, 0)
     order by m.seq limit v_lim) q;
  perform public._api_log(v_org, (a->>'key_id')::uuid, 'GET /movimenti', 200, null, null);
  return jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_rows,
    'next_cursor', coalesce((v_rows->-1->>'seq')::bigint, coalesce(p_after, 0)), 'has_more', jsonb_array_length(v_rows) = v_lim));
end $$;

-- -----------------------------------------------------------------------------
-- 6. Scarico dall'ERP
-- -----------------------------------------------------------------------------
-- Errore con quantità disponibile (per il 422 di giacenza insufficiente).
create or replace function public._api_fail_stock(p_message text, p_available numeric) returns void
language plpgsql set search_path = public as $$
begin
  raise exception using errcode = 'P0001', message = 'EC_GIACENZA: ' || p_message, detail = p_available::text;
end $$;

-- p: { event_id, product_id, quantity, site_code, operator_code, warehouse: centrale|commessa, occurred_at }
-- commessa: consumo dal magazzino di cantiere (creato dal server se manca).
-- centrale: affidamento dal magazzino principale al magazzino di cantiere + consumo da lì
--           (come «affida e consuma»: dal magazzino fisso non si consuma direttamente).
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
  wm         public.warehouses;
  wt         public.warehouses;
  v_avail    numeric;
  v_base     text;
  v_aff_id   uuid;
  v_con_id   uuid;
  v_aff_num  text;
  v_con_num  text;
  v_mv       uuid;
  v_reason   text;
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
  v_wh_kind := p->>'warehouse';
  if v_wh_kind is null or v_wh_kind not in ('centrale', 'commessa') then
    perform public._fail('EC_DATI', 'warehouse: «centrale» o «commessa»');
  end if;
  begin
    v_at := (p->>'occurred_at')::timestamptz;
  exception when others then
    v_at := null;
  end;
  if v_at is null or (p->>'occurred_at') !~ '^\d{4}-\d{2}-\d{2}T' then
    perform public._fail('EC_DATI', 'occurred_at: data e ora ISO 8601 con fuso (es. 2026-12-16T10:30:00+01:00)');
  end if;
  if v_at > now() + interval '5 minutes' then
    perform public._fail('EC_DATI', 'occurred_at nel futuro');
  end if;

  -- Idempotenza: organizzazione + event_id. Stesso contenuto → stesso risultato.
  select * into x from public.api_scarichi where organization_id = p_org and event_id = v_event;
  if found then
    if x.product_id <> v_product or x.quantity <> v_qty or x.site_code <> v_site_cd or x.operator_code <> v_op_cd
       or x.warehouse <> v_wh_kind or x.occurred_at <> v_at then
      perform public._fail('EC_CHIAVE', 'event_id già usato con dati diversi: nulla è stato modificato');
    end if;
    return public._api_consume_result(x, true);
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

  -- Magazzino di cantiere (creato dal server se manca, come nel consumo dell'app).
  select * into wt from public.warehouses where id = public._site_warehouse(p_org, s.id);
  if not wt.active then perform public._fail('EC_STATO', format('%s è chiuso', wt.name)); end if;
  if not public._consume_allowed(p_org, s.id, wt.id, 'consumo', null, 'admin', null) then
    perform public._fail('EC_DATI', format('il materiale di %s si usa solo nel suo cantiere', wt.name));
  end if;
  perform public._lock_products(p_org, array[v_product]);

  if v_wh_kind = 'centrale' then
    select * into wm from public.warehouses where organization_id = p_org and kind = 'principale' and active;
    if not found then perform public._fail('EC_STATO', 'nessun magazzino principale attivo'); end if;
    if wt.responsible_employee_id is null then
      perform public._fail('EC_DATI', format('%s non ha un responsabile', wt.name));
    end if;
    v_avail := public._stock_of(v_product, wm.id);
    if v_avail < v_qty then
      perform public._api_fail_stock(format('giacenza insufficiente per «%s» in %s', pr.name, wm.name), v_avail);
    end if;
  else
    v_avail := public._stock_of(v_product, wt.id);
    if v_avail < v_qty then
      perform public._api_fail_stock(format('giacenza insufficiente per «%s» in %s', pr.name, wt.name), v_avail);
    end if;
  end if;

  v_base := 'erp:' || v_event;
  v_reason := left('Scarico da ERP ' || v_event, 500);
  if v_wh_kind = 'centrale' then
    v_aff_num := public.next_document_number(p_org, 'operazioni', 'MOV');
    insert into public.stock_operations (organization_id, number, kind, from_warehouse_id, to_warehouse_id, site_id, supplier_id,
                                         employee_id, plate_snapshot, note, reason, document_ref, user_id, operation_key,
                                         occurred_at, client_recorded_at)
    values (p_org, v_aff_num, 'affidamento', wm.id, wt.id, wt.site_id, null, wt.responsible_employee_id, null, 'da ERP', v_reason,
            v_event, null, v_base || ':aff', now(), v_at)
    returning id into v_aff_id;
    perform public._post_movement(p_org, jsonb_build_object(
      'product_id', v_product, 'quantity', v_qty, 'type', 'affidamento',
      'from_warehouse_id', wm.id, 'to_warehouse_id', wt.id, 'site_id', wt.site_id,
      'employee_id', wt.responsible_employee_id, 'operation_id', v_aff_id,
      'reason', v_reason, 'document_ref', v_aff_num, 'source_type', 'operazione', 'source_id', v_aff_id,
      'operation_key', v_base || ':aff:line:1', 'client_recorded_at', v_at));
  end if;

  v_con_num := public.next_document_number(p_org, 'operazioni', 'MOV');
  insert into public.stock_operations (organization_id, number, kind, from_warehouse_id, to_warehouse_id, site_id, supplier_id,
                                       employee_id, plate_snapshot, note, reason, document_ref, user_id, operation_key,
                                       occurred_at, client_recorded_at)
  values (p_org, v_con_num, 'consumo', wt.id, null, s.id, null, e.id, null, 'da ERP', v_reason,
          v_event, null, v_base || ':con', now(), v_at)
  returning id into v_con_id;
  v_mv := public._post_movement(p_org, jsonb_build_object(
    'product_id', v_product, 'quantity', v_qty, 'type', 'scarico_cantiere',
    'from_warehouse_id', wt.id, 'site_id', s.id, 'employee_id', e.id, 'operation_id', v_con_id,
    'reason', v_reason, 'document_ref', v_con_num, 'source_type', 'operazione', 'source_id', v_con_id,
    'operation_key', v_base || ':con:line:1', 'client_recorded_at', v_at));

  insert into public.api_scarichi (organization_id, event_id, product_id, quantity, site_code, operator_code, warehouse,
                                   occurred_at, site_id, employee_id, affidamento_id, consumo_id, key_id)
  values (p_org, v_event, v_product, v_qty, v_site_cd, v_op_cd, v_wh_kind, v_at, s.id, e.id, v_aff_id, v_con_id, p_key_id)
  returning * into x;
  perform public.write_audit(p_org, 'api.scarico', 'stock_operation', v_con_id,
    format('Scarico da ERP %s: %s %s di «%s» su %s', v_con_num, v_qty, pr.unit, pr.name, s.name),
    jsonb_build_object('event_id', v_event, 'warehouse', v_wh_kind, 'affidamento', v_aff_id, 'key_id', p_key_id));
  return public._api_consume_result(x, false);
end $$;

create or replace function public._api_consume_result(x public.api_scarichi, p_duplicate boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('event_id', x.event_id, 'duplicate', p_duplicate,
    'operation_id', x.consumo_id, 'number', (select number from public.stock_operations where id = x.consumo_id),
    'affidamento_id', x.affidamento_id,
    'movements', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'seq', m.seq, 'type', m.type, 'quantity', m.quantity,
                                     'from_warehouse_id', m.from_warehouse_id, 'to_warehouse_id', m.to_warehouse_id) order by m.seq)
                             from public.stock_movements m
                            where m.organization_id = x.organization_id and m.operation_id in (x.consumo_id, x.affidamento_id)), '[]'::jsonb))
$$;

create or replace function public.api_v1_scarichi(p_key text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a        jsonb := public._api_auth(p_key, 'write', 'POST /scarichi');
  v_org    uuid;
  v_kid    uuid;
  v_event  text := case when jsonb_typeof(p) = 'object' then p->>'event_id' end;
  v_res    jsonb;
  v_status integer;
  v_code   text;
  v_msg    text;
  v_detail text;
  v_ec     text;
begin
  if not (a->>'ok')::boolean then return a->'response'; end if;
  v_org := (a->>'org')::uuid;
  v_kid := (a->>'key_id')::uuid;
  if not coalesce((select writes_enabled from public.api_settings where organization_id = v_org), false) then
    perform public._api_log(v_org, v_kid, 'POST /scarichi', 403, 'scritture_disabilitate', v_event);
    return public._api_response(403, 'scritture_disabilitate', 'gli scarichi dall''ERP non sono attivi per questa azienda');
  end if;
  begin
    v_res := public._api_consume(v_org, v_kid, p);
    v_status := case when (v_res->>'duplicate')::boolean then 200 else 201 end;
  exception when others then
    get stacked diagnostics v_msg = message_text, v_detail = pg_exception_detail;
    v_ec := substring(v_msg from '^(EC_[A-Z]+): ');
    v_msg := coalesce(substring(v_msg from '^EC_[A-Z]+: (.*)$'), 'errore interno');
    v_status := case v_ec when 'EC_NONTROVATO' then 404 when 'EC_CHIAVE' then 409 when 'EC_PERMESSO' then 403
                          when 'EC_DATI' then 422 when 'EC_STATO' then 422 when 'EC_GIACENZA' then 422 else 500 end;
    v_code := case v_ec when 'EC_NONTROVATO' then 'non_trovato' when 'EC_CHIAVE' then 'event_id_in_conflitto'
                        when 'EC_PERMESSO' then 'non_consentito' when 'EC_DATI' then 'dati_non_validi'
                        when 'EC_STATO' then 'stato_non_valido' when 'EC_GIACENZA' then 'giacenza_insufficiente' else 'errore_interno' end;
    if v_status = 500 then v_msg := 'errore interno: riprova più tardi con lo stesso event_id'; end if;
    perform public._api_log(v_org, v_kid, 'POST /scarichi', v_status, v_code, v_event);
    return public._api_response(v_status, v_code, v_msg,
      case when v_ec = 'EC_GIACENZA' and v_detail ~ '^-?[0-9]+(\.[0-9]+)?$'
           then jsonb_build_object('available', v_detail::numeric) else '{}'::jsonb end);
  end;
  perform public._api_log(v_org, v_kid, 'POST /scarichi', v_status, null, v_event);
  return jsonb_build_object('status', v_status, 'body', v_res);
end $$;

-- -----------------------------------------------------------------------------
-- 7. Gestione (titolare, dall'app)
-- -----------------------------------------------------------------------------
-- p: { operation_key, name, scopes: ['read'|'write'], expires_at?, key } — la chiave è generata
-- dal server dell'app e passa qui una sola volta: si salva solo sha256(chiave).
create or replace function public.create_api_key(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org    uuid := public.auth_org_id();
  v_key    text;
  v_hash   text;
  v_raw    text := p->>'key';
  v_name   text := trim(coalesce(p->>'name', ''));
  v_scopes text[];
  v_exp    timestamptz;
  v_id     uuid;
  v_prev   uuid;
begin
  perform public._anag_require_admin();
  perform public._anag_lock(v_org);
  v_key := public._op_key('apikey', p->>'operation_key');
  v_hash := md5((p - 'operation_key' - 'key')::text || encode(public._api_key_hash(coalesce(v_raw, '')), 'hex'));
  v_prev := public._anag_replay(v_org, v_key, 'create_api_key', v_hash);
  if v_prev is not null then
    return jsonb_build_object('id', v_prev, 'duplicate', true);
  end if;
  if v_raw is null or v_raw !~ '^ec_[a-z0-9]{8}_[A-Za-z0-9_-]{43}$' then
    perform public._fail('EC_DATI', 'chiave non valida');
  end if;
  if length(v_name) not between 1 and 80 then perform public._fail('EC_DATI', 'nome: da 1 a 80 caratteri'); end if;
  if jsonb_typeof(p->'scopes') is distinct from 'array' then perform public._fail('EC_DATI', 'indica gli ambiti'); end if;
  select array_agg(distinct x order by x) into v_scopes from jsonb_array_elements_text(p->'scopes') x;
  if v_scopes is null or not (v_scopes <@ array['read', 'write']) then
    perform public._fail('EC_DATI', 'ambiti ammessi: lettura e scrittura');
  end if;
  if nullif(p->>'expires_at', '') is not null then
    begin v_exp := (p->>'expires_at')::timestamptz; exception when others then perform public._fail('EC_DATI', 'scadenza non valida'); end;
    if v_exp <= now() then perform public._fail('EC_DATI', 'la scadenza deve essere futura'); end if;
  end if;
  begin
    insert into public.api_keys (organization_id, name, prefix, key_hash, scopes, expires_at, created_by)
    values (v_org, v_name, substr(v_raw, 4, 8), public._api_key_hash(v_raw), v_scopes, v_exp, public.auth_profile_id())
    returning id into v_id;
  exception when unique_violation then
    perform public._fail('EC_CHIAVE', 'prefisso già usato: genera una nuova chiave');
  end;
  perform public._anag_record(v_org, v_key, 'create_api_key', v_hash, v_id);
  perform public.write_audit(v_org, 'api.chiave_creata', 'api_key', v_id,
    format('Creata la chiave API «%s» (%s)', v_name, array_to_string(v_scopes, ', ')));
  return jsonb_build_object('id', v_id, 'prefix', substr(v_raw, 4, 8), 'duplicate', false);
end $$;

-- p: { operation_key, id }
create or replace function public.revoke_api_key(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_id   uuid;
  k      public.api_keys;
begin
  perform public._anag_require_admin();
  perform public._anag_lock(v_org);
  v_key := public._op_key('apikey', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  if public._anag_replay(v_org, v_key, 'revoke_api_key', v_hash) is not null then
    return jsonb_build_object('id', p->>'id', 'duplicate', true);
  end if;
  v_id := public._as_uuid(p->>'id', 'Chiave');
  select * into k from public.api_keys where id = v_id and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'chiave non trovata'); end if;
  if k.revoked_at is null then
    update public.api_keys set revoked_at = now() where id = k.id;
    perform public.write_audit(v_org, 'api.chiave_revocata', 'api_key', k.id, format('Revocata la chiave API «%s»', k.name));
  end if;
  perform public._anag_record(v_org, v_key, 'revoke_api_key', v_hash, k.id);
  return jsonb_build_object('id', k.id, 'duplicate', false);
end $$;

-- p: { operation_key, enabled }
create or replace function public.set_api_writes(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_on   boolean;
begin
  perform public._anag_require_admin();
  perform public._anag_lock(v_org);
  v_key := public._op_key('apiset', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  if public._anag_replay(v_org, v_key, 'set_api_writes', v_hash) is not null then
    return jsonb_build_object('writes_enabled', (p->>'enabled')::boolean, 'duplicate', true);
  end if;
  if jsonb_typeof(p->'enabled') is distinct from 'boolean' then perform public._fail('EC_DATI', 'indica sì o no'); end if;
  v_on := (p->>'enabled')::boolean;
  insert into public.api_settings as s (organization_id, writes_enabled, updated_at, updated_by)
  values (v_org, v_on, now(), public.auth_profile_id())
  on conflict (organization_id) do update set writes_enabled = excluded.writes_enabled, updated_at = now(), updated_by = excluded.updated_by;
  perform public._anag_record(v_org, v_key, 'set_api_writes', v_hash, null);
  perform public.write_audit(v_org, 'api.scritture', 'organization', v_org,
    case when v_on then 'Scarichi dall''ERP attivati' else 'Scarichi dall''ERP disattivati' end);
  return jsonb_build_object('writes_enabled', v_on, 'duplicate', false);
end $$;

-- Panoramica per Impostazioni: chiavi (mai l'hash), interruttore, ultime chiamate.
create or replace function public.api_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_org uuid := public.auth_org_id();
begin
  perform public._anag_require_admin();
  return jsonb_build_object(
    'writes_enabled', coalesce((select writes_enabled from public.api_settings where organization_id = v_org), false),
    'keys', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'prefix', k.prefix, 'scopes', k.scopes,
                         'expires_at', k.expires_at, 'revoked_at', k.revoked_at, 'created_at', k.created_at, 'last_used_at', k.last_used_at)
                       order by k.created_at desc) from public.api_keys k where k.organization_id = v_org), '[]'::jsonb),
    'recent_calls', coalesce((select jsonb_agg(c order by (c->>'created_at') desc) from (
        select jsonb_build_object('created_at', l.created_at, 'endpoint', l.endpoint, 'status', l.status,
                                  'error_code', l.error_code, 'event_id', l.event_id, 'key_prefix', k.prefix) c
          from public.api_call_log l left join public.api_keys k on k.id = l.key_id
         where l.organization_id = v_org order by l.created_at desc limit 50) z), '[]'::jsonb));
end $$;

-- Codici ERP di persone e cantieri (solo titolare): le colonne nuove non sono tra quelle leggibili per colonna.
create or replace function public.erp_codes() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_org uuid := public.auth_org_id();
begin
  perform public._anag_require_admin();
  return jsonb_build_object(
    'employees', coalesce((select jsonb_object_agg(e.id, e.erp_code) from public.employees e where e.organization_id = v_org and e.erp_code is not null), '{}'::jsonb),
    'sites', coalesce((select jsonb_object_agg(s.id, s.erp_code) from public.sites s where s.organization_id = v_org and s.erp_code is not null and s.deleted_at is null), '{}'::jsonb));
end $$;

create or replace function public._erp_code_arg(p jsonb) returns text
language plpgsql set search_path = public as $$
declare
  v text := nullif(upper(trim(coalesce(p->>'erp_code', ''))), '');
begin
  if v is not null and v !~ '^[A-Z0-9._-]{1,30}$' then
    perform public._fail('EC_DATI', 'codice ERP: fino a 30 caratteri tra lettere, cifre, punto, trattino e trattino basso');
  end if;
  return v;
end $$;

-- p: { operation_key, id, erp_code (vuoto = toglie) }
create or replace function public.set_employee_erp_code(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_id   uuid;
  v_code text;
begin
  perform public._anag_require_admin();
  perform public._anag_lock(v_org);
  v_key := public._op_key('emp', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  if public._anag_replay(v_org, v_key, 'set_employee_erp_code', v_hash) is not null then
    return jsonb_build_object('id', p->>'id', 'duplicate', true);
  end if;
  v_id := public._as_uuid(p->>'id', 'Persona');
  v_code := public._erp_code_arg(p);
  if not exists (select 1 from public.employees where id = v_id and organization_id = v_org) then
    perform public._fail('EC_DATI', 'persona non trovata');
  end if;
  if v_code is not null and exists (select 1 from public.employees where organization_id = v_org and erp_code = v_code and id <> v_id) then
    perform public._fail('EC_DATI', 'codice ERP già usato da un''altra persona');
  end if;
  update public.employees set erp_code = v_code, updated_at = now() where id = v_id;
  perform public._anag_record(v_org, v_key, 'set_employee_erp_code', v_hash, v_id);
  perform public.write_audit(v_org, 'personale.codice_erp', 'employee', v_id, format('Codice ERP: %s', coalesce(v_code, 'tolto')));
  return jsonb_build_object('id', v_id, 'erp_code', v_code, 'duplicate', false);
end $$;

create or replace function public.set_site_erp_code(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_id   uuid;
  v_code text;
begin
  perform public._anag_require_admin();
  perform public._anag_lock(v_org);
  v_key := public._op_key('site', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  if public._anag_replay(v_org, v_key, 'set_site_erp_code', v_hash) is not null then
    return jsonb_build_object('id', p->>'id', 'duplicate', true);
  end if;
  v_id := public._as_uuid(p->>'id', 'Cantiere');
  v_code := public._erp_code_arg(p);
  if not exists (select 1 from public.sites where id = v_id and organization_id = v_org and deleted_at is null) then
    perform public._fail('EC_DATI', 'cantiere non trovato');
  end if;
  if v_code is not null and exists (select 1 from public.sites where organization_id = v_org and erp_code = v_code and id <> v_id) then
    perform public._fail('EC_DATI', 'codice commessa ERP già usato da un altro cantiere');
  end if;
  update public.sites set erp_code = v_code, updated_at = now() where id = v_id;
  perform public._anag_record(v_org, v_key, 'set_site_erp_code', v_hash, v_id);
  perform public.write_audit(v_org, 'cantiere.codice_erp', 'site', v_id, format('Codice commessa ERP: %s', coalesce(v_code, 'tolto')));
  return jsonb_build_object('id', v_id, 'erp_code', v_code, 'duplicate', false);
end $$;

-- -----------------------------------------------------------------------------
-- 8. Permessi
-- -----------------------------------------------------------------------------
revoke all on function public._api_rate_limit(text), public._api_unknown_limit(), public._api_unknown_log_cap(),
  public._api_log_retention(), public._api_key_hash(text), public._api_log(uuid, uuid, text, integer, text, text),
  public._api_response(integer, text, text, jsonb), public._api_auth(text, text, text), public._api_limit_arg(integer, integer),
  public._api_fail_stock(text, numeric), public._api_consume(uuid, uuid, jsonb), public._api_consume_result(public.api_scarichi, boolean),
  public._erp_code_arg(jsonb)
  from public, anon, authenticated;
revoke all on function public.api_v1_articoli(text, uuid, integer), public.api_v1_magazzini(text),
  public.api_v1_cantieri(text, uuid, integer), public.api_v1_giacenze(text, timestamptz, bigint),
  public.api_v1_movimenti(text, bigint, integer), public.api_v1_scarichi(text, jsonb)
  from public, authenticated;
grant execute on function public.api_v1_articoli(text, uuid, integer), public.api_v1_magazzini(text),
  public.api_v1_cantieri(text, uuid, integer), public.api_v1_giacenze(text, timestamptz, bigint),
  public.api_v1_movimenti(text, bigint, integer), public.api_v1_scarichi(text, jsonb)
  to anon;
revoke all on function public.create_api_key(jsonb), public.revoke_api_key(jsonb), public.set_api_writes(jsonb),
  public.api_overview(), public.erp_codes(), public.set_employee_erp_code(jsonb), public.set_site_erp_code(jsonb)
  from public, anon;
grant execute on function public.create_api_key(jsonb), public.revoke_api_key(jsonb), public.set_api_writes(jsonb),
  public.api_overview(), public.erp_codes(), public.set_employee_erp_code(jsonb), public.set_site_erp_code(jsonb)
  to authenticated;

-- -----------------------------------------------------------------------------
-- 9. Controllo finale del catalogo
-- -----------------------------------------------------------------------------
do $$
begin
  -- anon esegue SOLO le api_v1_* tra le funzioni di questa migrazione (e nessun'altra funzione definer nuova).
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
               and (p.proname like '\_api\_%' or p.proname in ('create_api_key', 'revoke_api_key', 'set_api_writes', 'api_overview', 'erp_codes',
                                                                'set_employee_erp_code', 'set_site_erp_code', '_erp_code_arg'))
               and has_function_privilege('anon', p.oid, 'execute')) then
    raise exception '0027: funzioni interne o di gestione eseguibili da anon';
  end if;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'api\_v1\_%'
               and (not p.prosecdef or has_function_privilege('authenticated', p.oid, 'execute')
                    or not exists (select 1 from unnest(p.proconfig) c where c like 'search\_path=public%'))) then
    raise exception '0027: api_v1_* senza SECURITY DEFINER, senza search_path fisso o eseguibili da authenticated';
  end if;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
               and p.proname in ('create_api_key', 'revoke_api_key', 'set_api_writes', 'api_overview', 'erp_codes', 'set_employee_erp_code',
                                 'set_site_erp_code', '_api_auth', '_api_consume', '_api_log')
               and (not p.prosecdef or not exists (select 1 from unnest(p.proconfig) c where c like 'search\_path=public%'))) then
    raise exception '0027: funzioni senza SECURITY DEFINER o senza search_path fisso';
  end if;
  if exists (select 1 from unnest(array['api_settings', 'api_keys', 'api_rate_counters', 'api_auth_failures', 'api_call_log', 'api_scarichi']) t
              where has_table_privilege('anon', 'public.' || t, 'SELECT') or has_table_privilege('authenticated', 'public.' || t, 'SELECT')
                 or has_table_privilege('authenticated', 'public.' || t, 'INSERT') or has_table_privilege('anon', 'public.' || t, 'INSERT')) then
    raise exception '0027: tabelle API accessibili direttamente';
  end if;
end $$;
