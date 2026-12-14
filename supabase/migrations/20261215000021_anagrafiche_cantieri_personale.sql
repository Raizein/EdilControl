-- =============================================================================
-- 0021 · Anagrafiche su database (parte A): cantieri, personale, account
-- =============================================================================
-- Prima della 0021 cantieri, personale e profili si scrivevano solo con policy
-- dirette (titolare) che l'app non usava: in modalità Supabase le azioni
-- rispondevano «Disponibile a breve». Qui:
--   * funzioni SECURITY DEFINER con search_path fisso, controllo del ruolo,
--     chiave di idempotenza (tabella registry_operations), errori EC_* e audit;
--   * nessuna cancellazione: si archivia (cantiere) o si disattiva (persona, account);
--   * le policy di scrittura diretta su sites, employees, profiles e
--     site_assignments vengono tolte e i GRANT di scrittura revocati; un trigger
--     SECURITY INVOKER rifiuta comunque le scritture fuori da un contesto
--     privilegiato (difesa anche se in futuro tornasse un GRANT);
--   * update_site_status (0003) resta con la stessa firma ma usa le nuove regole.
-- Solo additiva rispetto ai dati: nessuna riga esistente viene modificata.
-- Magazzino del cantiere: nasce alla prima consegna in affidamento
-- (_site_warehouse, 0018) e richiede il capocantiere: create_site non lo crea.
-- Rollback: docs/rollback/0021_anagrafiche_cantieri_personale.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Registro delle operazioni (idempotenza)
-- -----------------------------------------------------------------------------
create table public.registry_operations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  operation_key   text not null,
  kind            text not null,
  content_hash    text not null,
  entity_id       uuid,
  created_by      uuid references public.profiles(id),
  created_at      timestamptz not null default now(),
  unique (organization_id, operation_key)
);
create trigger registry_operations_00_immutable before update or delete on public.registry_operations
  for each row execute function public.guard_ledger_immutable();
create trigger registry_operations_00_immutable_truncate before truncate on public.registry_operations
  for each statement execute function public.guard_ledger_immutable();
alter table public.registry_operations enable row level security;
revoke all on public.registry_operations from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Scrittura diretta: tolta
-- -----------------------------------------------------------------------------
drop policy if exists sites_admin_write on public.sites;
drop policy if exists site_assignments_admin_write on public.site_assignments;
drop policy if exists employees_admin_insert on public.employees;
drop policy if exists employees_admin_update on public.employees;
drop policy if exists profiles_admin_insert on public.profiles;
drop policy if exists profiles_admin_update on public.profiles;
revoke insert, update, delete, truncate on public.sites, public.site_assignments, public.employees, public.profiles
  from authenticated, anon;

-- SECURITY INVOKER: is_privileged_context() guarda current_user (in una definer sarebbe sempre il proprietario).
-- Le funzioni definer di questa migrazione e gli script di avvio (SQL Editor, utente postgres) passano.
create or replace function public.guard_registry_direct_write() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if not public.is_privileged_context() then
    raise exception using errcode = 'P0001',
      message = 'EC_PERMESSO: cantieri, personale e account si modificano solo dalle funzioni dell''app';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger sites_00_guard_direct before insert or update or delete on public.sites
  for each row execute function public.guard_registry_direct_write();
create trigger site_assignments_00_guard_direct before insert or update or delete on public.site_assignments
  for each row execute function public.guard_registry_direct_write();
create trigger employees_00_guard_direct before insert or update or delete on public.employees
  for each row execute function public.guard_registry_direct_write();
create trigger profiles_00_guard_direct before insert or update or delete on public.profiles
  for each row execute function public.guard_registry_direct_write();

-- -----------------------------------------------------------------------------
-- 3. Funzioni interne
-- -----------------------------------------------------------------------------
-- Solo titolare, con messaggio generico (_require_admin della 0007 parla di magazzini).
create or replace function public._anag_require_admin() returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.auth_org_id() is null or public.auth_profile_id() is null or not public.has_role('admin') then
    perform public._fail('EC_PERMESSO', 'solo il titolare gestisce cantieri, personale e account');
  end if;
end $$;

create or replace function public._anag_lock(p_org uuid) returns void
language sql set search_path = public as $$
  select pg_advisory_xact_lock(hashtext('anag:' || coalesce(p_org::text, '')));
$$;

-- Duplicato: stessa chiave, stesso contenuto e stesso autore → id già creato. Dati diversi → EC_CHIAVE.
create or replace function public._anag_replay(p_org uuid, p_key text, p_kind text, p_hash text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  r public.registry_operations;
begin
  select * into r from public.registry_operations where organization_id = p_org and operation_key = p_key;
  if not found then return null; end if;
  if r.kind <> p_kind or r.content_hash <> p_hash or r.created_by is distinct from public.auth_profile_id() then
    perform public._fail('EC_CHIAVE', 'questa operazione risulta già registrata con dati diversi: nulla è stato modificato');
  end if;
  return coalesce(r.entity_id, '00000000-0000-0000-0000-000000000000'::uuid);
end $$;

create or replace function public._anag_record(p_org uuid, p_key text, p_kind text, p_hash text, p_entity uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.registry_operations (organization_id, operation_key, kind, content_hash, entity_id, created_by)
  values (p_org, p_key, p_kind, p_hash, p_entity, public.auth_profile_id());
$$;

create or replace function public._anag_text(p jsonb, p_field text, p_label text, p_max integer, p_required boolean) returns text
language plpgsql set search_path = public as $$
declare
  v text := trim(coalesce(p->>p_field, ''));
begin
  if p_required and v = '' then perform public._fail('EC_DATI', format('%s: campo obbligatorio', p_label)); end if;
  if length(v) > p_max then perform public._fail('EC_DATI', format('%s: al massimo %s caratteri', p_label, p_max)); end if;
  return v;
end $$;

create or replace function public._anag_date(p jsonb, p_field text, p_label text) returns date
language plpgsql set search_path = public as $$
begin
  if coalesce(p->>p_field, '') = '' then return null; end if;
  if (p->>p_field) !~ '^\d{4}-\d{2}-\d{2}$' then
    perform public._fail('EC_DATI', format('%s: data non valida', p_label));
  end if;
  return (p->>p_field)::date;
exception when datetime_field_overflow or invalid_datetime_format then
  perform public._fail('EC_DATI', format('%s: data non valida', p_label));
end $$;

create or replace function public._anag_amount(p jsonb, p_field text, p_label text, p_nullable boolean) returns numeric
language plpgsql set search_path = public as $$
declare
  v numeric;
begin
  if p->p_field is null or jsonb_typeof(p->p_field) = 'null' then
    if p_nullable then return null; end if;
    return 0;
  end if;
  if jsonb_typeof(p->p_field) <> 'number' then perform public._fail('EC_DATI', format('%s: inserisci un numero', p_label)); end if;
  v := (p->>p_field)::numeric;
  if v < 0 or v > 999999999999 then perform public._fail('EC_DATI', format('%s: valore non valido', p_label)); end if;
  return round(v, 2);
end $$;

-- Assegna (o toglie) una persona a un cantiere: chiude l'assegnazione aperta e ne apre una nuova. Nessuna cancellazione.
create or replace function public._anag_assign(p_org uuid, p_employee uuid, p_site uuid, p_note text) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  e public.employees;
begin
  select * into e from public.employees where id = p_employee and organization_id = p_org for update;
  if not found then perform public._fail('EC_DATI', 'persona non trovata'); end if;
  if e.site_id is not distinct from p_site then return false; end if;
  if p_site is not null then
    if e.status = 'non_attivo' then
      perform public._fail('EC_STATO', format('%s %s non è attivo: riattivalo prima di assegnarlo', e.first_name, e.last_name));
    end if;
    if not exists (select 1 from public.sites s where s.id = p_site and s.organization_id = p_org
                    and s.deleted_at is null and s.status not in ('completato', 'archiviato')) then
      perform public._fail('EC_DATI', 'cantiere non valido: scegline uno aperto dall''elenco');
    end if;
  end if;
  update public.site_assignments set end_date = greatest(current_date, start_date)
   where employee_id = p_employee and end_date is null;
  if p_site is not null then
    insert into public.site_assignments (organization_id, employee_id, site_id, start_date, end_date, note, created_by)
    values (p_org, p_employee, p_site, current_date, null, coalesce(p_note, ''), public.auth_profile_id());
  end if;
  update public.employees set site_id = p_site, updated_at = now() where id = p_employee;
  return true;
end $$;

-- Giacenza positiva in un magazzino (stessa somma di close_warehouse, 0019).
create or replace function public._anag_warehouse_has_stock(p_warehouse uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from (
      select product_id, quantity as q from public.stock_movements where to_warehouse_id = p_warehouse
      union all
      select product_id, -quantity from public.stock_movements where from_warehouse_id = p_warehouse) x
    group by product_id having sum(q) > 0)
$$;

-- Stato del cantiere: regole comuni a set_site_status e update_site_status.
create or replace function public._anag_site_status(p_site uuid, p_status text, p_progress integer) returns public.sites
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_role text := public.auth_role();
  s      public.sites;
  w      public.warehouses;
begin
  if v_org is null or public.auth_profile_id() is null or v_role not in ('admin', 'capocantiere') then
    perform public._fail('EC_PERMESSO', 'lo stato del cantiere lo cambia il titolare o il capocantiere');
  end if;
  select * into s from public.sites where id = p_site and organization_id = v_org and deleted_at is null for update;
  if not found or not public.can_access_site(p_site) then
    perform public._fail('EC_PERMESSO', 'cantiere non accessibile');
  end if;
  if p_status is null or p_status not in ('pianificazione', 'attivo', 'sospeso', 'in_ritardo', 'completato', 'archiviato') then
    perform public._fail('EC_DATI', 'stato del cantiere non valido');
  end if;
  if p_progress is null or p_progress < 0 or p_progress > 100 then
    perform public._fail('EC_DATI', 'avanzamento: valore tra 0 e 100');
  end if;
  if v_role <> 'admin' and (p_status in ('completato', 'archiviato') or s.status in ('completato', 'archiviato')) then
    perform public._fail('EC_PERMESSO', 'solo il titolare completa, archivia o riapre un cantiere');
  end if;
  if p_status = 'archiviato' and s.status <> 'archiviato' then
    select * into w from public.warehouses
     where organization_id = v_org and site_id = p_site and (active or public._anag_warehouse_has_stock(id))
     order by active desc limit 1;
    if found then
      perform public._fail('EC_STATO', format('il cantiere %s ha ancora materiale in affidamento o in giacenza (%s): chiudi prima gli affidamenti', s.code, w.name));
    end if;
  end if;
  update public.sites
     set status = p_status, progress = case when p_status = 'completato' then 100 else p_progress end, updated_at = now()
   where id = p_site
  returning * into s;
  perform public.write_audit(v_org, 'cantiere.stato', 'site', s.id, format('%s: %s, %s%%', s.name, s.status, s.progress));
  return s;
end $$;

-- Persona responsabile di qualcosa: non si disattiva.
create or replace function public._anag_check_deactivation(p_org uuid, p_employee uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_label text;
begin
  select e.code into v_label from public.equipment e
   where e.organization_id = p_org and e.responsible_id = p_employee limit 1;
  if found then
    perform public._fail('EC_STATO', format('è responsabile del mezzo o attrezzatura %s: riassegnalo prima di disattivare la persona', v_label));
  end if;
  select w.name into v_label from public.warehouses w
   where w.organization_id = p_org and w.responsible_employee_id = p_employee and w.active limit 1;
  if found then
    perform public._fail('EC_STATO', format('è responsabile del magazzino %s: cambia responsabile o chiudilo prima di disattivare la persona', v_label));
  end if;
  if exists (select 1 from public.daily_reports d join public.profiles pr on pr.id = d.author_id
              where d.organization_id = p_org and pr.employee_id = p_employee and d.status = 'bozza') then
    perform public._fail('EC_STATO', 'ha rapportini in bozza: vanno inviati o scartati prima di disattivare la persona');
  end if;
end $$;

-- Ultimo titolare attivo: non si toglie (chiamata sotto _anag_lock, quindi senza corse).
create or replace function public._anag_keep_admin(p_org uuid, p_profile uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles where organization_id = p_org and role = 'admin' and active and id <> p_profile) then
    perform public._fail('EC_STATO', 'serve almeno un altro titolare attivo: l''organizzazione non può restare senza titolare');
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 4. Cantieri
-- -----------------------------------------------------------------------------
-- Campi comuni a create_site e update_site, validati.
create or replace function public._anag_site_fields(p jsonb, p_org uuid, p_except uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_code    text := upper(public._anag_text(p, 'code', 'Codice', 20, true));
  v_start   date := public._anag_date(p, 'start_date', 'Data inizio');
  v_end     date := public._anag_date(p, 'expected_end_date', 'Data fine prevista');
  v_foreman uuid := public._as_uuid(p->>'foreman_id', 'Capocantiere');
  v_clash   text;
begin
  if v_code !~ '^[A-Z0-9-]+$' then perform public._fail('EC_DATI', 'codice: usa solo lettere, numeri e trattini'); end if;
  if v_start is null then perform public._fail('EC_DATI', 'Data inizio: campo obbligatorio'); end if;
  if v_end is null then perform public._fail('EC_DATI', 'Data fine prevista: campo obbligatorio'); end if;
  if v_end < v_start then perform public._fail('EC_DATI', 'la data di fine prevista non può essere precedente alla data di inizio'); end if;
  select name into v_clash from public.sites
   where organization_id = p_org and upper(code) = v_code and id is distinct from p_except;
  if found then perform public._fail('EC_DATI', format('il codice %s è già usato dal cantiere «%s»', v_code, v_clash)); end if;
  if v_foreman is not null then perform public._active_employee(p_org, v_foreman); end if;
  if p ? 'worker_ids' and jsonb_typeof(p->'worker_ids') <> 'array' then
    perform public._fail('EC_DATI', 'personale del cantiere non valido');
  end if;
  return jsonb_build_object(
    'code', v_code,
    'name', public._anag_text(p, 'name', 'Nome', 120, true),
    'client', public._anag_text(p, 'client', 'Cliente', 200, true),
    'address', public._anag_text(p, 'address', 'Indirizzo', 200, true),
    'city', public._anag_text(p, 'city', 'Città', 100, true),
    'description', public._anag_text(p, 'description', 'Descrizione', 2000, false),
    'notes', public._anag_text(p, 'notes', 'Note', 2000, false),
    'start_date', v_start, 'expected_end_date', v_end,
    'budget', public._anag_amount(p, 'budget', 'Budget', false),
    'contract_value', public._anag_amount(p, 'contract_value', 'Importo contrattuale', true),
    'foreman_id', v_foreman,
    'worker_ids', coalesce((select jsonb_agg(distinct x order by x) from jsonb_array_elements_text(coalesce(p->'worker_ids', '[]')) x), '[]'));
end $$;

-- Allinea il personale del cantiere alla lista (assegna chi manca, toglie chi non c'è più).
create or replace function public._anag_sync_workers(p_org uuid, p_site uuid, p_workers jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  for v_id in select public._as_uuid(x, 'Personale') from jsonb_array_elements_text(p_workers) x loop
    perform public._anag_assign(p_org, v_id, p_site, 'Assegnato dalla scheda cantiere');
  end loop;
  for v_id in select e.id from public.employees e
               where e.organization_id = p_org and e.site_id = p_site
                 and not (e.id::text in (select jsonb_array_elements_text(p_workers))) loop
    perform public._anag_assign(p_org, v_id, null, 'Rimosso dalla scheda cantiere');
  end loop;
end $$;

-- p: { operation_key, code, name, client, address, city, description, start_date, expected_end_date,
--      budget, contract_value, foreman_id, worker_ids[], status, progress, notes }
create or replace function public.create_site(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org    uuid := public.auth_org_id();
  v_key    text;
  v_f      jsonb;
  v_hash   text;
  v_id     uuid;
  v_status text := coalesce(nullif(p->>'status', ''), 'pianificazione');
  v_prog   integer;
begin
  -- Lock prima del controllo del ruolo: chi aspetta rilegge il ruolo aggiornato (corse tra titolari).
  perform public._anag_lock(v_org);
  perform public._anag_require_admin();
  v_key := public._op_key('site', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  v_id := public._anag_replay(v_org, v_key, 'create_site', v_hash);
  if v_id is not null then return jsonb_build_object('id', v_id, 'duplicate', true); end if;

  v_f := public._anag_site_fields(p, v_org, null);
  if v_status not in ('pianificazione', 'attivo', 'sospeso', 'in_ritardo') then
    perform public._fail('EC_DATI', 'un cantiere nuovo parte in pianificazione, attivo, sospeso o in ritardo');
  end if;
  if p ? 'progress' and jsonb_typeof(p->'progress') <> 'number' then
    perform public._fail('EC_DATI', 'avanzamento: inserisci un numero intero');
  end if;
  v_prog := coalesce(round((p->>'progress')::numeric)::integer, 0);
  if v_prog < 0 or v_prog > 100 then perform public._fail('EC_DATI', 'avanzamento: valore tra 0 e 100'); end if;

  insert into public.sites (organization_id, code, name, client, address, city, description, start_date, expected_end_date,
                            budget, contract_value, foreman_id, status, progress, notes)
  values (v_org, v_f->>'code', v_f->>'name', v_f->>'client', v_f->>'address', v_f->>'city', v_f->>'description',
          (v_f->>'start_date')::date, (v_f->>'expected_end_date')::date, (v_f->>'budget')::numeric,
          (v_f->>'contract_value')::numeric, (v_f->>'foreman_id')::uuid, v_status, v_prog, v_f->>'notes')
  returning id into v_id;
  perform public._anag_sync_workers(v_org, v_id, v_f->'worker_ids');
  perform public._anag_record(v_org, v_key, 'create_site', v_hash, v_id);
  perform public.write_audit(v_org, 'cantiere.creato', 'site', v_id, format('Creato il cantiere %s – %s', v_f->>'code', v_f->>'name'));
  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

-- p: come create_site, più id. Stato e avanzamento (facoltativi) passano dalle regole di set_site_status.
create or replace function public.update_site(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_f    jsonb;
  v_hash text;
  v_id   uuid;
  s      public.sites;
begin
  -- Lock prima del controllo del ruolo: chi aspetta rilegge il ruolo aggiornato (corse tra titolari).
  perform public._anag_lock(v_org);
  perform public._anag_require_admin();
  v_key := public._op_key('site', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  if public._anag_replay(v_org, v_key, 'update_site', v_hash) is not null then
    return jsonb_build_object('id', p->>'id', 'duplicate', true);
  end if;
  v_id := public._as_uuid(p->>'id', 'Cantiere');
  select * into s from public.sites where id = v_id and organization_id = v_org and deleted_at is null for update;
  if not found then perform public._fail('EC_DATI', 'cantiere non trovato'); end if;
  if s.status = 'archiviato' then perform public._fail('EC_STATO', 'il cantiere è archiviato: riaprilo prima di modificarlo'); end if;
  -- Campi non inviati: restano come sono (mai azzerati per omissione).
  v_f := public._anag_site_fields(
    (to_jsonb(s) - 'id' - 'organization_id' - 'status' - 'progress' - 'created_at' - 'updated_at' - 'deleted_at') || p, v_org, v_id);

  update public.sites
     set code = v_f->>'code', name = v_f->>'name', client = v_f->>'client', address = v_f->>'address', city = v_f->>'city',
         description = v_f->>'description', start_date = (v_f->>'start_date')::date,
         expected_end_date = (v_f->>'expected_end_date')::date, budget = (v_f->>'budget')::numeric,
         contract_value = (v_f->>'contract_value')::numeric, foreman_id = (v_f->>'foreman_id')::uuid,
         notes = v_f->>'notes', updated_at = now()
   where id = v_id;
  if p ? 'worker_ids' then perform public._anag_sync_workers(v_org, v_id, v_f->'worker_ids'); end if;
  -- Stato e avanzamento dalla scheda (facoltativi): stesse regole di set_site_status (archiviazione compresa).
  if p ? 'status' or p ? 'progress' then
    if p ? 'progress' and jsonb_typeof(p->'progress') <> 'number' then
      perform public._fail('EC_DATI', 'avanzamento: inserisci un numero intero');
    end if;
    if coalesce(p->>'status', s.status) is distinct from s.status
       or coalesce(round((p->>'progress')::numeric)::integer, s.progress) is distinct from s.progress then
      perform public._anag_site_status(v_id, coalesce(p->>'status', s.status), coalesce(round((p->>'progress')::numeric)::integer, s.progress));
    end if;
  end if;
  perform public._anag_record(v_org, v_key, 'update_site', v_hash, v_id);
  perform public.write_audit(v_org, 'cantiere.modificato', 'site', v_id,
    format('Modificato il cantiere %s – %s', v_f->>'code', v_f->>'name'),
    case when s.code <> v_f->>'code' then jsonb_build_object('codice_precedente', s.code) end);
  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

-- p: { operation_key, id, status, progress } · titolare o capocantiere (solo suoi cantieri)
create or replace function public.set_site_status(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_id   uuid;
  s      public.sites;
begin
  if v_org is null or public.auth_profile_id() is null or not public.has_role('admin', 'capocantiere') then
    perform public._fail('EC_PERMESSO', 'lo stato del cantiere lo cambia il titolare o il capocantiere');
  end if;
  perform public._anag_lock(v_org);
  v_key := public._op_key('site', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  if public._anag_replay(v_org, v_key, 'set_site_status', v_hash) is not null then
    return jsonb_build_object('id', p->>'id', 'duplicate', true);
  end if;
  v_id := public._as_uuid(p->>'id', 'Cantiere');
  if jsonb_typeof(p->'progress') is distinct from 'number' then
    perform public._fail('EC_DATI', 'avanzamento: inserisci un numero intero');
  end if;
  s := public._anag_site_status(v_id, p->>'status', round((p->>'progress')::numeric)::integer);
  perform public._anag_record(v_org, v_key, 'set_site_status', v_hash, v_id);
  return jsonb_build_object('id', v_id, 'status', s.status, 'progress', s.progress, 'duplicate', false);
end $$;

-- Firma della 0003 invariata (stessa chiamata dal client), regole della 0021.
create or replace function public.update_site_status(p_site uuid, p_status text, p_progress integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._anag_site_status(p_site, p_status, p_progress);
end $$;

-- -----------------------------------------------------------------------------
-- 5. Personale
-- -----------------------------------------------------------------------------
create or replace function public._anag_employee_fields(p jsonb, p_org uuid, p_except uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_email  text := lower(public._anag_text(p, 'email', 'Email', 200, false));
  v_status text := coalesce(nullif(p->>'status', ''), 'attivo');
begin
  if v_email <> '' and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    perform public._fail('EC_DATI', 'email non valida: controlla di averla scritta per intero');
  end if;
  if v_status not in ('attivo', 'ferie', 'malattia', 'non_attivo') then perform public._fail('EC_DATI', 'stato non valido'); end if;
  if v_email <> '' and v_status <> 'non_attivo' and exists (
       select 1 from public.employees where organization_id = p_org and lower(email) = v_email
          and status <> 'non_attivo' and id is distinct from p_except) then
    perform public._fail('EC_DATI', format('l''email %s è già usata da un''altra persona attiva', v_email));
  end if;
  if p ? 'skills' and jsonb_typeof(p->'skills') <> 'array' then perform public._fail('EC_DATI', 'competenze non valide'); end if;
  return jsonb_build_object(
    'first_name', public._anag_text(p, 'first_name', 'Nome', 60, true),
    'last_name', public._anag_text(p, 'last_name', 'Cognome', 60, true),
    'job_title', public._anag_text(p, 'job_title', 'Mansione', 100, true),
    'phone', public._anag_text(p, 'phone', 'Telefono', 30, false),
    'email', v_email, 'status', v_status,
    'hire_date', public._anag_date(p, 'hire_date', 'Data assunzione'),
    'skills', coalesce((select jsonb_agg(trim(x)) from jsonb_array_elements_text(coalesce(p->'skills', '[]')) x where trim(x) <> ''), '[]'),
    'hourly_cost', public._anag_amount(p, 'hourly_cost', 'Costo orario', false),
    'notes', public._anag_text(p, 'notes', 'Note', 1000, false),
    'site_id', public._as_uuid(p->>'site_id', 'Cantiere'));
end $$;

-- p: { operation_key, first_name, last_name, job_title, phone, email, site_id, status, hire_date, skills[], hourly_cost, notes }
create or replace function public.create_employee(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_f    jsonb;
  v_id   uuid;
begin
  -- Lock prima del controllo del ruolo: chi aspetta rilegge il ruolo aggiornato (corse tra titolari).
  perform public._anag_lock(v_org);
  perform public._anag_require_admin();
  v_key := public._op_key('emp', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  v_id := public._anag_replay(v_org, v_key, 'create_employee', v_hash);
  if v_id is not null then return jsonb_build_object('id', v_id, 'duplicate', true); end if;
  v_f := public._anag_employee_fields(p, v_org, null);
  insert into public.employees (organization_id, first_name, last_name, job_title, phone, email, status, hire_date,
                                skills, hourly_cost, notes)
  values (v_org, v_f->>'first_name', v_f->>'last_name', v_f->>'job_title', v_f->>'phone', v_f->>'email', v_f->>'status',
          (v_f->>'hire_date')::date, array(select jsonb_array_elements_text(v_f->'skills')),
          (v_f->>'hourly_cost')::numeric, v_f->>'notes')
  returning id into v_id;
  if v_f->>'site_id' is not null then
    perform public._anag_assign(v_org, v_id, (v_f->>'site_id')::uuid, 'Assegnazione iniziale');
  end if;
  perform public._anag_record(v_org, v_key, 'create_employee', v_hash, v_id);
  perform public.write_audit(v_org, 'dipendente.creato', 'employee', v_id,
    format('Creato il dipendente %s %s', v_f->>'first_name', v_f->>'last_name'));
  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

-- p: come create_employee, più id. site_id presente → assegnazione (storico).
create or replace function public.update_employee(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_f    jsonb;
  v_id   uuid;
  e      public.employees;
begin
  -- Lock prima del controllo del ruolo: chi aspetta rilegge il ruolo aggiornato (corse tra titolari).
  perform public._anag_lock(v_org);
  perform public._anag_require_admin();
  v_key := public._op_key('emp', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  if public._anag_replay(v_org, v_key, 'update_employee', v_hash) is not null then
    return jsonb_build_object('id', p->>'id', 'duplicate', true);
  end if;
  v_id := public._as_uuid(p->>'id', 'Persona');
  select * into e from public.employees where id = v_id and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'persona non trovata'); end if;
  -- Campi non inviati (es. costo orario): restano come sono (mai azzerati per omissione).
  v_f := public._anag_employee_fields(
    (to_jsonb(e) - 'id' - 'organization_id' - 'site_id' - 'availability' - 'created_at' - 'updated_at') || p, v_org, v_id);
  if v_f->>'status' = 'non_attivo' and e.status <> 'non_attivo' then
    perform public._anag_check_deactivation(v_org, v_id);
    -- Chi non è attivo non resta assegnato a un cantiere.
    perform public._anag_assign(v_org, v_id, null, 'Persona disattivata');
  elsif p ? 'site_id' then
    perform public._anag_assign(v_org, v_id, (v_f->>'site_id')::uuid, 'Assegnato dalla scheda persona');
  end if;
  update public.employees
     set first_name = v_f->>'first_name', last_name = v_f->>'last_name', job_title = v_f->>'job_title',
         phone = v_f->>'phone', email = v_f->>'email', status = v_f->>'status', hire_date = (v_f->>'hire_date')::date,
         skills = array(select jsonb_array_elements_text(v_f->'skills')), hourly_cost = (v_f->>'hourly_cost')::numeric,
         notes = v_f->>'notes', updated_at = now()
   where id = v_id;
  perform public._anag_record(v_org, v_key, 'update_employee', v_hash, v_id);
  perform public.write_audit(v_org,
    case when v_f->>'status' = 'non_attivo' and e.status <> 'non_attivo' then 'dipendente.disattivato' else 'dipendente.modificato' end,
    'employee', v_id, format('Modificato il dipendente %s %s', v_f->>'first_name', v_f->>'last_name'));
  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

-- p: { operation_key, employee_id, site_id (null = nessun cantiere), note }
create or replace function public.assign_employee_site(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_emp  uuid;
  v_site uuid;
begin
  -- Lock prima del controllo del ruolo: chi aspetta rilegge il ruolo aggiornato (corse tra titolari).
  perform public._anag_lock(v_org);
  perform public._anag_require_admin();
  v_key := public._op_key('emp', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  if public._anag_replay(v_org, v_key, 'assign_employee_site', v_hash) is not null then
    return jsonb_build_object('id', p->>'employee_id', 'duplicate', true);
  end if;
  v_emp := public._as_uuid(p->>'employee_id', 'Persona');
  v_site := public._as_uuid(p->>'site_id', 'Cantiere');
  if v_emp is null then perform public._fail('EC_DATI', 'scegli la persona'); end if;
  if not public._anag_assign(v_org, v_emp, v_site, public._anag_text(p, 'note', 'Nota', 500, false)) then
    perform public._fail('EC_DATI', 'nessun cambiamento: la persona è già su questo cantiere');
  end if;
  perform public._anag_record(v_org, v_key, 'assign_employee_site', v_hash, v_emp);
  perform public.write_audit(v_org, 'dipendente.assegnato', 'employee', v_emp,
    format('%s → %s', public._employee_label(v_emp), coalesce(nullif(public._site_label(v_site), ''), 'nessun cantiere')));
  return jsonb_build_object('id', v_emp, 'duplicate', false);
end $$;

-- -----------------------------------------------------------------------------
-- 6. Account (solo titolare; nessuna password dall'app: l'account nasce in Authentication)
-- -----------------------------------------------------------------------------
-- p: { operation_key, employee_id, email, role, confirm_admin }
create or replace function public.link_account(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org   uuid := public.auth_org_id();
  v_key   text;
  v_hash  text;
  v_emp   uuid;
  v_email text := lower(trim(coalesce(p->>'email', '')));
  v_role  text := coalesce(p->>'role', '');
  v_user  uuid;
  v_n     integer;
  v_id    uuid;
  e       public.employees;
begin
  -- Lock prima del controllo del ruolo: chi aspetta rilegge il ruolo aggiornato (corse tra titolari).
  perform public._anag_lock(v_org);
  perform public._anag_require_admin();
  v_key := public._op_key('acc', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  v_id := public._anag_replay(v_org, v_key, 'link_account', v_hash);
  if v_id is not null then return jsonb_build_object('id', v_id, 'duplicate', true); end if;

  v_emp := public._as_uuid(p->>'employee_id', 'Persona');
  if v_emp is null then perform public._fail('EC_DATI', 'scegli la persona da collegare'); end if;
  if v_role not in ('admin', 'capocantiere', 'operaio') then perform public._fail('EC_DATI', 'ruolo non valido'); end if;
  if v_role = 'admin' and coalesce((p->>'confirm_admin')::boolean, false) is not true then
    perform public._fail('EC_DATI', 'il ruolo titolare dà accesso a tutti i dati: conferma esplicitamente');
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then perform public._fail('EC_DATI', 'email non valida'); end if;
  select * into e from public.employees where id = v_emp and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'persona non trovata'); end if;
  if e.status = 'non_attivo' then perform public._fail('EC_STATO', 'la persona non è attiva: riattivala prima di collegare l''account'); end if;
  if exists (select 1 from public.profiles where employee_id = v_emp) then
    perform public._fail('EC_STATO', 'questa persona ha già un account collegato');
  end if;
  select count(*), min(id::text)::uuid into v_n, v_user from auth.users where lower(trim(email)) = v_email;
  if v_n = 0 then
    perform public._fail('EC_DATI', 'nessun account con questa email: crealo prima in Supabase → Authentication');
  elsif v_n > 1 then
    perform public._fail('EC_DATI', 'più account con questa email in Authentication: risolvi il duplicato prima di collegarlo');
  end if;
  if exists (select 1 from public.profiles where user_id = v_user) then
    perform public._fail('EC_STATO', 'questo account è già collegato a un profilo');
  end if;
  if exists (select 1 from public.profiles where lower(trim(email)) = v_email) then
    perform public._fail('EC_DATI', 'questa email è già usata da un altro profilo');
  end if;

  insert into public.profiles (user_id, organization_id, full_name, email, role, employee_id, title, active)
  values (v_user, v_org, trim(e.first_name || ' ' || e.last_name), v_email, v_role, v_emp, e.job_title, true)
  returning id into v_id;
  perform public._anag_record(v_org, v_key, 'link_account', v_hash, v_id);
  perform public.write_audit(v_org, 'account.collegato', 'profile', v_id,
    format('Account %s collegato a %s %s (%s)', v_email, e.first_name, e.last_name, v_role));
  if v_role = 'admin' then
    perform public.write_audit(v_org, 'account.titolare_concesso', 'profile', v_id,
      format('Ruolo titolare concesso a %s %s, confermato esplicitamente', e.first_name, e.last_name),
      jsonb_build_object('confirm_admin', true));
  end if;
  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

-- p: { operation_key, profile_id, role, confirm_admin }
create or replace function public.set_profile_role(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_id   uuid;
  v_role text := coalesce(p->>'role', '');
  pr     public.profiles;
begin
  -- Lock prima del controllo del ruolo: chi aspetta rilegge il ruolo aggiornato (corse tra titolari).
  perform public._anag_lock(v_org);
  perform public._anag_require_admin();
  v_key := public._op_key('acc', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  if public._anag_replay(v_org, v_key, 'set_profile_role', v_hash) is not null then
    return jsonb_build_object('id', p->>'profile_id', 'duplicate', true);
  end if;
  v_id := public._as_uuid(p->>'profile_id', 'Account');
  if v_role not in ('admin', 'capocantiere', 'operaio') then perform public._fail('EC_DATI', 'ruolo non valido'); end if;
  select * into pr from public.profiles where id = v_id and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'account non trovato'); end if;
  if pr.role = v_role then perform public._fail('EC_DATI', 'nessun cambiamento: il ruolo è già questo'); end if;
  if v_id = public.auth_profile_id() then
    perform public._fail('EC_STATO', 'non puoi cambiare il tuo ruolo: chiedi a un altro titolare');
  end if;
  if v_role = 'admin' and coalesce((p->>'confirm_admin')::boolean, false) is not true then
    perform public._fail('EC_DATI', 'il ruolo titolare dà accesso a tutti i dati: conferma esplicitamente');
  end if;
  if pr.role = 'admin' and pr.active then perform public._anag_keep_admin(v_org, v_id); end if;
  update public.profiles set role = v_role where id = v_id;
  perform public._anag_record(v_org, v_key, 'set_profile_role', v_hash, v_id);
  perform public.write_audit(v_org, case when v_role = 'admin' then 'account.titolare_concesso' else 'account.ruolo' end,
    'profile', v_id, format('Ruolo di %s: %s → %s', pr.full_name, pr.role, v_role),
    jsonb_build_object('da', pr.role, 'a', v_role, 'confirm_admin', v_role = 'admin'));
  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

-- p: { operation_key, profile_id, active }
create or replace function public.set_profile_active(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org    uuid := public.auth_org_id();
  v_key    text;
  v_hash   text;
  v_id     uuid;
  v_active boolean;
  pr       public.profiles;
begin
  -- Lock prima del controllo del ruolo: chi aspetta rilegge il ruolo aggiornato (corse tra titolari).
  perform public._anag_lock(v_org);
  perform public._anag_require_admin();
  v_key := public._op_key('acc', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  if public._anag_replay(v_org, v_key, 'set_profile_active', v_hash) is not null then
    return jsonb_build_object('id', p->>'profile_id', 'duplicate', true);
  end if;
  v_id := public._as_uuid(p->>'profile_id', 'Account');
  if jsonb_typeof(p->'active') is distinct from 'boolean' then perform public._fail('EC_DATI', 'indica se l''account è attivo'); end if;
  v_active := (p->>'active')::boolean;
  select * into pr from public.profiles where id = v_id and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'account non trovato'); end if;
  if pr.active = v_active then perform public._fail('EC_DATI', 'nessun cambiamento'); end if;
  if v_id = public.auth_profile_id() then
    perform public._fail('EC_STATO', 'non puoi disattivare il tuo account: chiedi a un altro titolare');
  end if;
  if not v_active and pr.role = 'admin' then perform public._anag_keep_admin(v_org, v_id); end if;
  if v_active and pr.employee_id is not null
     and exists (select 1 from public.employees where id = pr.employee_id and status = 'non_attivo') then
    perform public._fail('EC_STATO', 'la persona collegata non è attiva: riattivala prima');
  end if;
  update public.profiles set active = v_active where id = v_id;
  perform public._anag_record(v_org, v_key, 'set_profile_active', v_hash, v_id);
  perform public.write_audit(v_org, case when v_active then 'account.riattivato' else 'account.disattivato' end,
    'profile', v_id, format('Account di %s %s', pr.full_name, case when v_active then 'riattivato' else 'disattivato' end));
  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

-- -----------------------------------------------------------------------------
-- 7. Privilegi
-- -----------------------------------------------------------------------------
revoke all on function public.guard_registry_direct_write() from public, anon, authenticated;
revoke all on function public._anag_require_admin() from public, anon, authenticated;
revoke all on function public._anag_lock(uuid) from public, anon, authenticated;
revoke all on function public._anag_replay(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public._anag_record(uuid, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public._anag_text(jsonb, text, text, integer, boolean) from public, anon, authenticated;
revoke all on function public._anag_date(jsonb, text, text) from public, anon, authenticated;
revoke all on function public._anag_amount(jsonb, text, text, boolean) from public, anon, authenticated;
revoke all on function public._anag_assign(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public._anag_warehouse_has_stock(uuid) from public, anon, authenticated;
revoke all on function public._anag_site_status(uuid, text, integer) from public, anon, authenticated;
revoke all on function public._anag_check_deactivation(uuid, uuid) from public, anon, authenticated;
revoke all on function public._anag_keep_admin(uuid, uuid) from public, anon, authenticated;
revoke all on function public._anag_site_fields(jsonb, uuid, uuid) from public, anon, authenticated;
revoke all on function public._anag_sync_workers(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public._anag_employee_fields(jsonb, uuid, uuid) from public, anon, authenticated;
revoke all on function public.create_site(jsonb), public.update_site(jsonb), public.set_site_status(jsonb),
  public.create_employee(jsonb), public.update_employee(jsonb), public.assign_employee_site(jsonb),
  public.link_account(jsonb), public.set_profile_role(jsonb), public.set_profile_active(jsonb) from public, anon;
grant execute on function public.create_site(jsonb), public.update_site(jsonb), public.set_site_status(jsonb),
  public.create_employee(jsonb), public.update_employee(jsonb), public.assign_employee_site(jsonb),
  public.link_account(jsonb), public.set_profile_role(jsonb), public.set_profile_active(jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- 8. Controllo finale
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['sites', 'site_assignments', 'employees', 'profiles'] loop
    if exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and cmd <> 'SELECT') then
      raise exception '0021: %: restano policy di scrittura diretta', t;
    end if;
    if has_table_privilege('authenticated', 'public.' || t, 'INSERT') or has_table_privilege('authenticated', 'public.' || t, 'UPDATE')
       or has_table_privilege('authenticated', 'public.' || t, 'DELETE') or has_table_privilege('anon', 'public.' || t, 'INSERT') then
      raise exception '0021: %: privilegi di scrittura non attesi', t;
    end if;
    if not exists (select 1 from pg_trigger where tgrelid = ('public.' || t)::regclass and tgname = t || '_00_guard_direct') then
      raise exception '0021: %: guardia mancante', t;
    end if;
  end loop;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
               and (p.proname like '\_anag\_%' or p.proname in ('create_site', 'update_site', 'set_site_status', 'update_site_status',
                    'create_employee', 'update_employee', 'assign_employee_site', 'link_account', 'set_profile_role', 'set_profile_active'))
               and p.proname not in ('_anag_lock', '_anag_text', '_anag_date', '_anag_amount')
               and (not p.prosecdef or p.proconfig is null or not exists (select 1 from unnest(p.proconfig) c where c like 'search\_path=public%'))) then
    raise exception '0021: funzioni senza SECURITY DEFINER o senza search_path fisso';
  end if;
  if (select prosecdef from pg_proc where oid = 'public.guard_registry_direct_write()'::regprocedure) then
    raise exception '0021: la guardia deve essere SECURITY INVOKER';
  end if;
  if has_function_privilege('anon', 'public.create_site(jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.link_account(jsonb)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._anag_assign(uuid, uuid, uuid, text)', 'EXECUTE') then
    raise exception '0021: privilegi di esecuzione non attesi';
  end if;
end $$;
