-- =============================================================================
-- Rollback della 0032 (API ERP: commesse in bozza da ERP)
-- =============================================================================
-- Da eseguire a mano SOLO se serve tornare alla 0031. Non è una migrazione.
-- Si rifiuta se esistono commesse create dall'ERP (api_commesse o sites.erp) o chiavi con
-- l'ambito «commesse:write» (andrebbero revocate e ricreate a mano: nulla si cancella da qui).
-- Ripristina le definizioni della 0027 di _api_auth e create_api_key.
-- =============================================================================
begin;
do $$
begin
  if exists (select 1 from public.api_commesse) or exists (select 1 from public.sites where erp is not null)
     or exists (select 1 from public.api_keys where 'commesse:write' = any(scopes)) then
    raise exception 'rollback 0032 rifiutato: esistono commesse create dall''ERP o chiavi con l''ambito commesse:write';
  end if;
end $$;

drop function if exists public.api_v1_commesse(text, jsonb);
drop function if exists public._api_create_site(uuid, uuid, jsonb);
drop function if exists public._api_text(jsonb, text, integer, boolean);
drop table if exists public.api_commesse;
drop trigger if exists sites_01_erp_origin on public.sites;
drop function if exists public.guard_site_erp_origin();
alter table public.sites drop column if exists erp;
alter table public.api_keys drop constraint api_keys_scopes_check;
alter table public.api_keys add constraint api_keys_scopes_check
  check (scopes <@ array['read', 'write'] and cardinality(scopes) between 1 and 2);

-- Definizioni della 0027 (copiate senza modifiche).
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

revoke all on function public._api_auth(text, text, text) from public, anon, authenticated;
revoke all on function public.create_api_key(jsonb) from public, anon;
grant execute on function public.create_api_key(jsonb) to authenticated;
commit;
