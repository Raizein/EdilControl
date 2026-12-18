-- =============================================================================
-- 0032 · API ERP: commesse in bozza create dall'ERP (POST /api/v1/commesse)
-- =============================================================================
-- Nuovo ambito chiave «commesse:write»: crea SOLO commesse in bozza; non legge (serve «read»)
-- e non scarica (serve «write»). «write» non comprende «commesse:write» e viceversa.
-- api_v1_commesse:
--   * corpo: event_id, site_code, name, client, address, city (+ occurred_at facoltativo, solo
--     come dato dell'origine). Qualunque altro campo → 422 (budget, valore, capocantiere,
--     squadra, stato, date, avanzamento…);
--   * stato forzato «pianificazione», avanzamento 0, budget 0, nessun valore contratto,
--     capocantiere o personale; date di inizio e fine = giorno di ricezione (le imposta il
--     titolare quando rende attiva la commessa dall'app);
--   * codice interno generato dal server (ERP-<anno>-<n>), erp_code = site_code;
--   * idempotenza su organizzazione + event_id (tabella api_commesse, immutabile): stesso
--     contenuto → risposta salvata con duplicate:true; contenuto diverso → 409;
--   * erp_code già presente nell'azienda → 409; nessuna commessa esistente viene toccata;
--   * origine ERP salvata sulla commessa (sites.erp, immutabile) e audit «api.commessa_bozza».
-- Interruttore: api_settings.writes_enabled (lo stesso degli scarichi, spento di default).
-- _api_auth ridefinita solo per contare commesse:write tra le scritture nel limite al minuto.
-- Nessun movimento di magazzino: niente lock «mov:», si usa il lock delle anagrafiche.
-- Rollback: docs/rollback/0032_api_erp_commesse.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Schema
-- -----------------------------------------------------------------------------
alter table public.api_keys drop constraint api_keys_scopes_check;
alter table public.api_keys add constraint api_keys_scopes_check
  check (scopes <@ array['read', 'write', 'commesse:write'] and cardinality(scopes) between 1 and 3);

-- Origine ERP sulla commessa: scritta solo alla creazione dall'API, poi immutabile.
-- Non è nei grant di colonna dell'app (sites ha grant di lettura per colonna): resta nel database e nell'audit.
alter table public.sites add column erp jsonb check (erp is null or jsonb_typeof(erp) = 'object');

create or replace function public.guard_site_erp_origin() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.erp is distinct from old.erp then
    raise exception using errcode = 'P0001', message = 'EC_PERMESSO: l''origine ERP della commessa non si modifica';
  end if;
  if tg_op = 'DELETE' and old.erp is not null then
    raise exception using errcode = 'P0001', message = 'EC_PERMESSO: una commessa creata dall''ERP non si cancella (si archivia)';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger sites_01_erp_origin before update or delete on public.sites
  for each row execute function public.guard_site_erp_origin();

-- Commesse ricevute dall'ERP: idempotenza su organizzazione + event_id, risposta salvata.
create table public.api_commesse (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  event_id        text not null check (event_id ~ '^[A-Za-z0-9._:-]{1,100}$'),
  site_code       text not null,
  name            text not null,
  client          text not null,
  address         text not null,
  city            text not null,
  occurred_at     timestamptz,
  site_id         uuid not null references public.sites(id) on delete restrict,
  key_id          uuid references public.api_keys(id) on delete set null,
  response        jsonb not null,
  created_at      timestamptz not null default now(),
  unique (organization_id, event_id)
);
create trigger api_commesse_00_immutable before update or delete on public.api_commesse
  for each row execute function public.guard_ledger_immutable();
create trigger api_commesse_00_immutable_truncate before truncate on public.api_commesse
  for each statement execute function public.guard_ledger_immutable();
alter table public.api_commesse enable row level security;
revoke all on public.api_commesse from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Autenticazione: commesse:write conta tra le scritture
-- -----------------------------------------------------------------------------
-- Esito: {ok, status, org, key_id, response}. Mai un'eccezione.
create or replace function public._api_auth(p_key text, p_scope text, p_endpoint text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k        public.api_keys;
  v_prefix text;
  v_window timestamptz := date_trunc('minute', now());
  v_hits   integer;
  -- 0032: gli ambiti di scrittura (write, commesse:write) contano nel limite delle scritture.
  v_bucket text := case when p_scope in ('write', 'commesse:write') then 'write' else 'read' end;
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
  values (k.id, v_bucket, v_window, 1)
  on conflict (key_id, bucket, window_start) do update set hits = c.hits + 1
  returning hits into v_hits;
  if v_hits = 1 then
    delete from public.api_rate_counters where key_id = k.id and window_start < v_window;
  end if;
  if v_hits > public._api_rate_limit(v_bucket) then
    if v_hits = public._api_rate_limit(v_bucket) + 1 then   -- una sola riga per minuto
      perform public._api_log(k.organization_id, k.id, p_endpoint, 429, 'limite_superato', null);
    end if;
    return jsonb_build_object('ok', false, 'response',
      public._api_response(429, 'limite_superato', format('limite di %s richieste al minuto superato', public._api_rate_limit(v_bucket)),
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

-- -----------------------------------------------------------------------------
-- 3. Creazione della commessa in bozza
-- -----------------------------------------------------------------------------
-- Testo facoltativo dal corpo: stringa (o assente/null → ''), al più p_max caratteri.
create or replace function public._api_text(p jsonb, p_field text, p_max integer, p_required boolean) returns text
language plpgsql immutable set search_path = public as $$
declare
  v text;
begin
  if p ? p_field and p->p_field <> 'null'::jsonb and jsonb_typeof(p->p_field) <> 'string' then
    perform public._fail('EC_DATI', format('%s: testo atteso', p_field));
  end if;
  v := trim(coalesce(p->>p_field, ''));
  if p_required and v = '' then perform public._fail('EC_DATI', format('%s: campo obbligatorio', p_field)); end if;
  if length(v) > p_max then perform public._fail('EC_DATI', format('%s: al più %s caratteri', p_field, p_max)); end if;
  return v;
end $$;

-- p: { event_id, site_code, name, client?, address?, city?, occurred_at? }
create or replace function public._api_create_site(p_org uuid, p_key_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_allowed  text[] := array['event_id', 'site_code', 'name', 'client', 'address', 'city', 'occurred_at'];
  v_extra    text[];
  v_event    text;
  v_code_erp text;
  v_name     text;
  v_client   text;
  v_address  text;
  v_city     text;
  v_at       timestamptz;
  v_today    date := (now() at time zone 'Europe/Rome')::date;
  x          public.api_commesse;
  v_clash    text;
  v_code     text;
  v_try      integer := 0;
  v_id       uuid;
  v_key_name text;
  v_erp      jsonb;
  v_resp     jsonb;
begin
  -- Stesso lock delle anagrafiche (create_site): serializza invii paralleli e codici.
  perform public._anag_lock(p_org);

  if p is null or jsonb_typeof(p) <> 'object' then
    perform public._fail('EC_DATI', 'corpo della richiesta non valido');
  end if;
  select array_agg(k order by k) into v_extra from jsonb_object_keys(p) k where k <> all (v_allowed);
  if v_extra is not null then
    perform public._fail('EC_DATI', format('campi non ammessi: %s. Si accettano solo event_id, site_code, name, client, address, city (e occurred_at). '
      || 'Budget, importi, capocantiere, squadra, stato e date li imposta il titolare dall''app', array_to_string(v_extra, ', ')));
  end if;
  v_event := p->>'event_id';
  if jsonb_typeof(p->'event_id') is distinct from 'string' or v_event !~ '^[A-Za-z0-9._:-]{1,100}$' then
    perform public._fail('EC_DATI', 'event_id: 1-100 caratteri tra lettere, cifre, punto, trattino, due punti e trattino basso');
  end if;
  if jsonb_typeof(p->'site_code') is distinct from 'string' then perform public._fail('EC_DATI', 'site_code: testo obbligatorio'); end if;
  v_code_erp := upper(trim(p->>'site_code'));
  if v_code_erp !~ '^[A-Z0-9._-]{1,30}$' then
    perform public._fail('EC_DATI', 'site_code: 1-30 caratteri tra lettere, cifre, punto, trattino e trattino basso');
  end if;
  v_name := public._api_text(p, 'name', 120, true);
  v_client := public._api_text(p, 'client', 200, false);
  v_address := public._api_text(p, 'address', 200, false);
  v_city := public._api_text(p, 'city', 100, false);
  if p ? 'occurred_at' and p->'occurred_at' <> 'null'::jsonb then
    begin
      v_at := (p->>'occurred_at')::timestamptz;
    exception when others then
      v_at := null;
    end;
    if v_at is null or (p->>'occurred_at') !~ '^\d{4}-\d{2}-\d{2}T' then
      perform public._fail('EC_DATI', 'occurred_at: data e ora ISO 8601 con fuso (es. 2026-12-16T10:30:00+01:00)');
    end if;
    if v_at > now() + interval '5 minutes' then perform public._fail('EC_DATI', 'occurred_at nel futuro'); end if;
  end if;

  -- Idempotenza: organizzazione + event_id.
  select * into x from public.api_commesse where organization_id = p_org and event_id = v_event;
  if found then
    if x.site_code <> v_code_erp or x.name <> v_name or x.client <> v_client or x.address <> v_address or x.city <> v_city
       or x.occurred_at is distinct from v_at then
      perform public._fail('EC_CHIAVE', 'event_id già usato con dati diversi: nulla è stato modificato');
    end if;
    return x.response || jsonb_build_object('duplicate', true);
  end if;

  -- Codice ERP già presente (anche su una commessa eliminata o archiviata): non si tocca nulla.
  select name into v_clash from public.sites where organization_id = p_org and erp_code = v_code_erp;
  if found then
    raise exception using errcode = 'P0001',
      message = format('EC_ESISTE: il codice commessa %s è già usato dal cantiere «%s»: nessuna modifica', v_code_erp, v_clash);
  end if;

  -- Codice interno generato dal server (ERP-<anno>-<n>), saltando eventuali codici già usati a mano.
  loop
    v_code := public.next_document_number(p_org, 'commesse_erp', 'ERP');
    exit when not exists (select 1 from public.sites where organization_id = p_org and upper(code) = v_code);
    v_try := v_try + 1;
    if v_try > 50 then perform public._fail('EC_STATO', 'impossibile generare un codice interno libero'); end if;
  end loop;

  select name into v_key_name from public.api_keys where id = p_key_id;
  v_erp := jsonb_build_object('source', 'erp', 'key_id', p_key_id, 'key_name', v_key_name, 'event_id', v_event,
    'site_code', v_code_erp, 'occurred_at', v_at, 'received_at', now());
  insert into public.sites (organization_id, code, name, client, address, city, description, start_date, expected_end_date,
                            budget, contract_value, foreman_id, status, progress, notes, erp_code, erp)
  values (p_org, v_code, v_name, v_client, v_address, v_city, '', v_today, v_today,
          0, null, null, 'pianificazione', 0, '', v_code_erp, v_erp)
  returning id into v_id;

  v_resp := jsonb_build_object('event_id', v_event, 'duplicate', false, 'site_id', v_id, 'code', v_code, 'site_code', v_code_erp,
    'name', v_name, 'status', 'pianificazione', 'progress', 0,
    'origin', v_erp - 'key_id');
  insert into public.api_commesse (organization_id, event_id, site_code, name, client, address, city, occurred_at, site_id, key_id, response)
  values (p_org, v_event, v_code_erp, v_name, v_client, v_address, v_city, v_at, v_id, p_key_id, v_resp);
  perform public.write_audit(p_org, 'api.commessa_bozza', 'site', v_id,
    format('Commessa in bozza da ERP %s – %s (codice ERP %s)', v_code, v_name, v_code_erp),
    jsonb_build_object('event_id', v_event, 'site_code', v_code_erp, 'key_id', p_key_id));
  return v_resp;
end $$;

create or replace function public.api_v1_commesse(p_key text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a        jsonb := public._api_auth(p_key, 'commesse:write', 'POST /commesse');
  v_org    uuid;
  v_kid    uuid;
  v_event  text := case when jsonb_typeof(p) = 'object' and jsonb_typeof(p->'event_id') = 'string' then p->>'event_id' end;
  v_res    jsonb;
  v_status integer;
  v_code   text;
  v_msg    text;
  v_ec     text;
begin
  if not (a->>'ok')::boolean then return a->'response'; end if;
  v_org := (a->>'org')::uuid;
  v_kid := (a->>'key_id')::uuid;
  if not coalesce((select writes_enabled from public.api_settings where organization_id = v_org), false) then
    perform public._api_log(v_org, v_kid, 'POST /commesse', 403, 'scritture_disabilitate', v_event);
    return public._api_response(403, 'scritture_disabilitate', 'le scritture dall''ERP non sono attive per questa azienda');
  end if;
  begin
    v_res := public._api_create_site(v_org, v_kid, p);
    v_status := case when (v_res->>'duplicate')::boolean then 200 else 201 end;
  exception when others then
    get stacked diagnostics v_msg = message_text;
    v_ec := substring(v_msg from '^(EC_[A-Z]+): ');
    v_msg := coalesce(substring(v_msg from '^EC_[A-Z]+: (.*)$'), 'errore interno');
    v_status := case v_ec when 'EC_CHIAVE' then 409 when 'EC_ESISTE' then 409 when 'EC_PERMESSO' then 403
                          when 'EC_DATI' then 422 when 'EC_STATO' then 422 else 500 end;
    v_code := case v_ec when 'EC_CHIAVE' then 'event_id_in_conflitto' when 'EC_ESISTE' then 'commessa_esistente'
                        when 'EC_PERMESSO' then 'non_consentito' when 'EC_DATI' then 'dati_non_validi'
                        when 'EC_STATO' then 'stato_non_valido' else 'errore_interno' end;
    if v_status = 500 then v_msg := 'errore interno: riprova più tardi con lo stesso event_id'; end if;
    perform public._api_log(v_org, v_kid, 'POST /commesse', v_status, v_code, v_event);
    return public._api_response(v_status, v_code, v_msg);
  end;
  perform public._api_log(v_org, v_kid, 'POST /commesse', v_status, null, v_event);
  return jsonb_build_object('status', v_status, 'body', v_res);
end $$;

-- -----------------------------------------------------------------------------
-- 4. Gestione: create_api_key accetta il nuovo ambito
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
  if v_scopes is null or not (v_scopes <@ array['read', 'write', 'commesse:write']) then
    perform public._fail('EC_DATI', 'ambiti ammessi: lettura, scrittura (scarichi), commesse in bozza');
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

-- -----------------------------------------------------------------------------
-- 5. Permessi
-- -----------------------------------------------------------------------------
revoke all on function public._api_text(jsonb, text, integer, boolean), public._api_create_site(uuid, uuid, jsonb),
  public.guard_site_erp_origin()
  from public, anon, authenticated;
revoke all on function public.api_v1_commesse(text, jsonb) from public, authenticated;
grant execute on function public.api_v1_commesse(text, jsonb) to anon;
revoke all on function public._api_auth(text, text, text) from public, anon, authenticated;
revoke all on function public.create_api_key(jsonb) from public, anon;
grant execute on function public.create_api_key(jsonb) to authenticated;

do $$
begin
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
               and p.proname in ('_api_text', '_api_create_site', '_api_auth')
               and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))) then
    raise exception '0032: funzioni interne eseguibili da anon o authenticated';
  end if;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'api\_v1\_%'
               and (not p.prosecdef or has_function_privilege('authenticated', p.oid, 'execute')
                    or not has_function_privilege('anon', p.oid, 'execute')
                    or not exists (select 1 from unnest(p.proconfig) c where c like 'search\_path=public%'))) then
    raise exception '0032: api_v1_* senza SECURITY DEFINER, senza search_path fisso o con privilegi errati';
  end if;
  if has_table_privilege('anon', 'public.api_commesse', 'SELECT') or has_table_privilege('authenticated', 'public.api_commesse', 'SELECT') then
    raise exception '0032: api_commesse leggibile direttamente';
  end if;
end $$;
