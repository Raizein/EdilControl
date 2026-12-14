-- =============================================================================
-- EDILCONTROL — 0020 · Mezzi e attrezzature: registro delle assegnazioni
-- =============================================================================
-- Cosa aggiunge (non modifica 0001–0019, né movimenti, lock o _post_movement):
--   1. equipment.vehicle_id: il mezzo (veicolo) su cui sta un'attrezzatura.
--      Mezzi        = categorie veicoli, mezzi_movimento_terra, sollevamento (responsabile + commessa);
--      Attrezzature = macchinari, utensili, opere_provvisionali (responsabile + mezzo + commessa).
--   2. equipment_assignment_log: registro IMMUTABILE delle assegnazioni, numerato ASS-AAAA-NNN
--      (next_document_number: contatore in riga, dentro la stessa transazione → nessun buco, nessun doppione).
--      Ogni riga porta lo stato nuovo, quello precedente e le etichette leggibili (codice, nome, targa) del momento.
--      Un errore si corregge con un ANNULLAMENTO (nuova riga che rimanda alla prima), mai cancellando.
--   3. Guardia su equipment: responsabile, commessa e mezzo cambiano SOLO con register_assignment /
--      cancel_assignment (SECURITY DEFINER). Nessuna policy di scrittura sul registro.
--   4. Lo storico precedente (equipment_assignments) diventa di sola lettura: tolta la policy ea_admin_write
--      (unica modifica non additiva; il rollback la ricrea).
--   5. Le attrezzature NON sono giacenza: queste funzioni non toccano stock_movements, stock_operations né warehouses.
--      Il magazzino-furgone (warehouses.kind = 'furgone') resta separato: il suo responsabile del materiale si
--      cambia con le funzioni di magazzino.
--
-- Regole degli annullamenti:
--   - si annulla l'ULTIMA assegnazione NON ANNULLATA del mezzo (le annullate e gli annullamenti si saltano);
--   - dopo averla annullata si può annullare quella prima, una per volta, fino all'inizio del registro;
--   - un annullamento non si annulla (per rifare, si registra una nuova assegnazione);
--   - l'annullamento riporta il mezzo ai valori precedenti della riga annullata.
--
-- Idempotenza: la chiave si controlla PRIMA di prendere il numero ASS: un reinvio con la stessa chiave
-- restituisce lo stesso numero e non consuma il contatore.
--
-- Permessi (dentro le funzioni, non nelle policy):
--   titolare: tutto; capocantiere: solo se la commessa attuale E quella nuova sono cantieri suoi;
--   operaio: mai. Lettura (RLS): titolare tutto; capocantiere le righe dei suoi cantieri (prima o dopo) e dei
--   mezzi di cui è responsabile; operaio le righe in cui è (o era) il responsabile. L'operaio legge i mezzi
--   che ha in carico con my_equipment(), senza accesso alla tabella equipment (privacy 0010 invariata).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Mezzo di un'attrezzatura
-- -----------------------------------------------------------------------------
alter table public.equipment add column vehicle_id uuid;
alter table public.equipment
  add constraint equipment_vehicle_not_self check (vehicle_id is distinct from id),
  add constraint equipment_vehicle_id_same_org
    foreign key (organization_id, vehicle_id) references public.equipment (organization_id, id);
create index equipment_vehicle_idx on public.equipment (organization_id, vehicle_id) where vehicle_id is not null;
-- Lettura per colonna (0009): la colonna nuova va concessa esplicitamente.
grant select (vehicle_id) on public.equipment to authenticated;

create or replace function public._is_vehicle_category(p_category text) returns boolean
language sql immutable set search_path = public as $$
  select p_category in ('veicoli', 'mezzi_movimento_terra', 'sollevamento')
$$;

-- -----------------------------------------------------------------------------
-- 2. Registro delle assegnazioni
-- -----------------------------------------------------------------------------
create table public.equipment_assignment_log (
  id                     uuid primary key default gen_random_uuid(),
  organization_id        uuid not null references public.organizations(id) on delete cascade,
  -- Ordine di registrazione (il numero ASS è testo: «ASS-2026-1000» viene prima di «ASS-2026-999» in ordine alfabetico)
  seq                    bigint generated always as identity,
  number                 text not null,
  kind                   text not null check (kind in ('assegnazione', 'annullamento')),
  equipment_id           uuid not null,
  responsible_id         uuid,
  vehicle_id             uuid,
  site_id                uuid,
  prev_responsible_id    uuid,
  prev_vehicle_id        uuid,
  prev_site_id           uuid,
  -- Etichette del momento (il foglio stampato resta uguale anche se un nome cambia dopo)
  equipment_label        text not null default '',
  responsible_label      text not null default '',
  vehicle_label          text not null default '',
  site_label             text not null default '',
  prev_responsible_label text not null default '',
  prev_vehicle_label     text not null default '',
  prev_site_label        text not null default '',
  cancels_id             uuid,
  note                   text not null default '' check (length(note) <= 500),
  created_by             uuid,
  created_by_label       text not null default '',
  created_at             timestamptz not null default now(),
  operation_key          text not null,
  content_hash           text not null,
  constraint equipment_assignment_log_org_id_key unique (organization_id, id),
  constraint equipment_assignment_log_number_key unique (organization_id, number),
  constraint equipment_assignment_log_key_key unique (organization_id, operation_key),
  -- Una riga si annulla una volta sola
  constraint equipment_assignment_log_cancels_key unique (cancels_id),
  constraint equipment_assignment_log_kind_cancels check ((kind = 'annullamento') = (cancels_id is not null)),
  constraint equipment_assignment_log_cancel_note check (kind <> 'annullamento' or length(trim(note)) > 0),
  constraint equipment_assignment_log_equipment_same_org
    foreign key (organization_id, equipment_id) references public.equipment (organization_id, id),
  constraint equipment_assignment_log_responsible_same_org
    foreign key (organization_id, responsible_id) references public.employees (organization_id, id),
  constraint equipment_assignment_log_vehicle_same_org
    foreign key (organization_id, vehicle_id) references public.equipment (organization_id, id),
  constraint equipment_assignment_log_site_same_org
    foreign key (organization_id, site_id) references public.sites (organization_id, id),
  constraint equipment_assignment_log_prev_responsible_same_org
    foreign key (organization_id, prev_responsible_id) references public.employees (organization_id, id),
  constraint equipment_assignment_log_prev_vehicle_same_org
    foreign key (organization_id, prev_vehicle_id) references public.equipment (organization_id, id),
  constraint equipment_assignment_log_prev_site_same_org
    foreign key (organization_id, prev_site_id) references public.sites (organization_id, id),
  constraint equipment_assignment_log_cancels_same_org
    foreign key (organization_id, cancels_id) references public.equipment_assignment_log (organization_id, id),
  constraint equipment_assignment_log_created_by_same_org
    foreign key (organization_id, created_by) references public.profiles (organization_id, id)
);
create index equipment_assignment_log_equipment_idx on public.equipment_assignment_log (organization_id, equipment_id, seq);
create index equipment_assignment_log_responsible_idx on public.equipment_assignment_log (organization_id, responsible_id);
create index equipment_assignment_log_prev_responsible_idx on public.equipment_assignment_log (organization_id, prev_responsible_id);
create index equipment_assignment_log_site_idx on public.equipment_assignment_log (organization_id, site_id);

-- Immutabile come gli altri registri (0006): UPDATE, DELETE e TRUNCATE falliscono sempre.
create trigger equipment_assignment_log_00_immutable before update or delete on public.equipment_assignment_log
  for each row execute function public.guard_ledger_immutable();
create trigger equipment_assignment_log_00_immutable_truncate before truncate on public.equipment_assignment_log
  for each statement execute function public.guard_ledger_immutable();

alter table public.equipment_assignment_log enable row level security;
revoke all on public.equipment_assignment_log from public, anon, authenticated;
grant select on public.equipment_assignment_log to authenticated;

-- Lettura: titolare tutto; capocantiere righe dei suoi cantieri (dopo o prima) e dei mezzi di cui è
-- responsabile oggi; operaio righe in cui è o era il responsabile.
create or replace function public.can_access_assignment_row(
  p_equipment uuid, p_site uuid, p_prev_site uuid, p_responsible uuid, p_prev_responsible uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from public.profiles p
     where p.user_id = auth.uid() and p.active
       and (
         p.role = 'admin'
         or (p.role = 'capocantiere'
             and ((p_site is not null and public.can_access_site(p_site))
                  or (p_prev_site is not null and public.can_access_site(p_prev_site))
                  or (p.employee_id is not null
                      and (p_responsible = p.employee_id or p_prev_responsible = p.employee_id
                           or exists (select 1 from public.equipment e where e.id = p_equipment and e.responsible_id = p.employee_id)))))
         or (p.role = 'operaio' and p.employee_id is not null
             and (p_responsible = p.employee_id or p_prev_responsible = p.employee_id))
       )
  )
$$;

create policy equipment_assignment_log_select on public.equipment_assignment_log for select to authenticated
  using (organization_id = public.auth_org_id()
         and public.can_access_assignment_row(equipment_id, site_id, prev_site_id, responsible_id, prev_responsible_id));

-- -----------------------------------------------------------------------------
-- 3. Guardia su equipment
-- -----------------------------------------------------------------------------
-- SECURITY INVOKER (non definer): is_privileged_context() guarda current_user, che in una funzione definer
-- sarebbe sempre il proprietario e lascerebbe passare tutto.
create or replace function public.guard_equipment_assignment() returns trigger
language plpgsql security invoker set search_path = public as $$
declare
  v_category text;
begin
  if new.vehicle_id is not null then
    if public._is_vehicle_category(new.category) then
      raise exception using errcode = 'P0001', message = 'EC_DATI: un mezzo non sta su un altro mezzo: il mezzo si indica solo per le attrezzature';
    end if;
    -- Colonne esplicite: chi invoca non legge daily_cost (0009).
    select e.category into v_category from public.equipment e where e.id = new.vehicle_id;
    if v_category is distinct from 'veicoli' then
      raise exception using errcode = 'P0001', message = 'EC_DATI: il mezzo di un''attrezzatura deve essere un veicolo (furgone)';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.category is distinct from old.category and old.category = 'veicoli'
     and exists (select 1 from public.equipment e where e.vehicle_id = new.id) then
    raise exception using errcode = 'P0001', message = 'EC_STATO: su questo veicolo ci sono attrezzature: spostale prima di cambiarne la categoria';
  end if;
  if not public.is_privileged_context() then
    if tg_op = 'INSERT' and (new.responsible_id is not null or new.site_id is not null or new.vehicle_id is not null) then
      raise exception using errcode = 'P0001', message = 'EC_PERMESSO: responsabile, commessa e mezzo si assegnano con una registrazione di assegnazione (dopo aver creato il mezzo)';
    end if;
    if tg_op = 'UPDATE' and (new.responsible_id is distinct from old.responsible_id
                             or new.site_id is distinct from old.site_id
                             or new.vehicle_id is distinct from old.vehicle_id) then
      raise exception using errcode = 'P0001', message = 'EC_PERMESSO: responsabile, commessa e mezzo si cambiano solo con una registrazione di assegnazione';
    end if;
  end if;
  return new;
end $$;
create trigger equipment_00_guard_assignment before insert or update on public.equipment
  for each row execute function public.guard_equipment_assignment();

-- -----------------------------------------------------------------------------
-- 4. Storico precedente: sola lettura
-- -----------------------------------------------------------------------------
drop policy if exists ea_admin_write on public.equipment_assignments;
revoke insert, update, delete, truncate on public.equipment_assignments from authenticated, anon;

-- -----------------------------------------------------------------------------
-- 5. Funzioni
-- -----------------------------------------------------------------------------
-- Un'assegnazione alla volta per organizzazione: la chiave si controlla e il numero si prende sotto lo stesso lock.
create or replace function public._ass_lock(p_org uuid) returns void
language sql set search_path = public as $$
  select pg_advisory_xact_lock(hashtext('ass:' || coalesce(p_org::text, '')));
$$;

create or replace function public._employee_label(p_employee uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select trim(first_name || ' ' || last_name) from public.employees where id = p_employee), '')
$$;
create or replace function public._equipment_label(p_equipment uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select e.code || ' – ' || e.name
                          || coalesce((select ' (' || w.plate || ')' from public.warehouses w
                                        where w.equipment_id = e.id and w.plate is not null
                                        order by w.active desc, w.created_at desc limit 1), '')
                     from public.equipment e where e.id = p_equipment), '')
$$;
create or replace function public._site_label(p_site uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select code || ' – ' || name from public.sites where id = p_site), '')
$$;

-- Scrive una riga del registro e aggiorna lo stato del mezzo (contesto privilegiato: owner della funzione).
create or replace function public._ass_write(
  p_org uuid, p_profile uuid, p_kind text, eq public.equipment,
  p_responsible uuid, p_vehicle uuid, p_site uuid, p_cancels uuid, p_note text, p_key text, p_hash text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id     uuid := gen_random_uuid();
  v_number text;
  v_status text;
begin
  -- Il numero si prende per ULTIMO, dopo tutti i controlli: un errore annulla anche l'incremento del contatore.
  v_number := public.next_document_number(p_org, 'assegnazione', 'ASS');
  insert into public.equipment_assignment_log (
    id, organization_id, number, kind, equipment_id, responsible_id, vehicle_id, site_id,
    prev_responsible_id, prev_vehicle_id, prev_site_id,
    equipment_label, responsible_label, vehicle_label, site_label,
    prev_responsible_label, prev_vehicle_label, prev_site_label,
    cancels_id, note, created_by, created_by_label, operation_key, content_hash)
  values (
    v_id, p_org, v_number, p_kind, eq.id, p_responsible, p_vehicle, p_site,
    eq.responsible_id, eq.vehicle_id, eq.site_id,
    public._equipment_label(eq.id), public._employee_label(p_responsible), public._equipment_label(p_vehicle), public._site_label(p_site),
    public._employee_label(eq.responsible_id), public._equipment_label(eq.vehicle_id), public._site_label(eq.site_id),
    p_cancels, p_note, p_profile, coalesce((select full_name from public.profiles where id = p_profile), ''), p_key, p_hash);
  -- Stato del mezzo: «in uso» se ha una commessa; tornato in deposito, «disponibile» (manutenzione e fuori servizio restano).
  v_status := case when p_site is not null and eq.status = 'disponibile' then 'in_uso'
                   when p_site is null and eq.status = 'in_uso' then 'disponibile'
                   else eq.status end;
  update public.equipment
     set responsible_id = p_responsible, vehicle_id = p_vehicle, site_id = p_site, status = v_status, updated_at = now()
   where id = eq.id;
  perform public.write_audit(p_org, case p_kind when 'annullamento' then 'assegnazione.annullata' else 'assegnazione.registrata' end,
    'equipment', eq.id,
    format('%s %s: %s', v_number, case p_kind when 'annullamento' then 'annullamento' else 'assegnazione' end, public._equipment_label(eq.id)),
    jsonb_build_object('log_id', v_id, 'number', v_number));
  return jsonb_build_object('id', v_id, 'number', v_number, 'duplicate', false);
end $$;

-- Controllo dei permessi di scrittura del capocantiere: commessa di partenza e di arrivo sue.
create or replace function public._ass_check_role(p_role text, p_from_site uuid, p_to_site uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_role = 'admin' then return; end if;
  if p_role <> 'capocantiere' then
    perform public._fail('EC_PERMESSO', 'le assegnazioni le registra il titolare o il capocantiere');
  end if;
  if p_from_site is null or not public.can_access_site(p_from_site) then
    perform public._fail('EC_PERMESSO', 'il mezzo non è su un tuo cantiere: chiedi al titolare');
  end if;
  if p_to_site is null or not public.can_access_site(p_to_site) then
    perform public._fail('EC_PERMESSO', 'puoi assegnare solo a un tuo cantiere: per toglierlo dalla commessa chiedi al titolare');
  end if;
end $$;

-- p: { equipment_id, responsible_id, vehicle_id, site_id, note, operation_key }
create or replace function public.register_assignment(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org     uuid := public.auth_org_id();
  v_profile uuid := public.auth_profile_id();
  v_role    text := public.auth_role();
  v_key     text;
  v_hash    text;
  v_eq      uuid;
  v_resp    uuid;
  v_veh     uuid;
  v_site    uuid;
  v_note    text;
  eq        public.equipment;
  veh       public.equipment;
  s         public.sites;
  l         public.equipment_assignment_log;
begin
  if v_org is null or v_profile is null then
    perform public._fail('EC_PERMESSO', 'utente non autenticato o profilo non attivo');
  end if;
  if v_role not in ('admin', 'capocantiere') then
    perform public._fail('EC_PERMESSO', 'le assegnazioni le registra il titolare o il capocantiere');
  end if;
  perform public._ass_lock(v_org);
  v_key  := public._op_key('ass', p->>'operation_key');
  v_eq   := public._as_uuid(p->>'equipment_id', 'Mezzo o attrezzatura');
  v_resp := public._as_uuid(p->>'responsible_id', 'Responsabile');
  v_veh  := public._as_uuid(p->>'vehicle_id', 'Mezzo');
  v_site := public._as_uuid(p->>'site_id', 'Commessa');
  v_note := trim(coalesce(p->>'note', ''));
  v_hash := md5(jsonb_build_object('kind', 'assegnazione', 'equipment_id', v_eq, 'responsible_id', v_resp,
                                   'vehicle_id', v_veh, 'site_id', v_site, 'note', v_note)::text);

  -- Idempotenza PRIMA del numero: un reinvio non consuma il contatore.
  select * into l from public.equipment_assignment_log where organization_id = v_org and operation_key = v_key;
  if found then
    if l.content_hash is distinct from v_hash or l.created_by is distinct from v_profile then
      perform public._fail('EC_CHIAVE', 'questa assegnazione risulta già registrata con dati diversi: nulla è stato modificato');
    end if;
    return jsonb_build_object('id', l.id, 'number', l.number, 'duplicate', true);
  end if;

  if v_eq is null then perform public._fail('EC_DATI', 'scegli il mezzo o l''attrezzatura'); end if;
  if length(v_note) > 500 then perform public._fail('EC_DATI', 'note: al massimo 500 caratteri'); end if;
  select * into eq from public.equipment where id = v_eq and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'mezzo o attrezzatura non trovato'); end if;
  perform public._ass_check_role(v_role, eq.site_id, v_site);

  if v_resp is not null then perform public._active_employee(v_org, v_resp); end if;
  if v_veh is not null then
    if public._is_vehicle_category(eq.category) then
      perform public._fail('EC_DATI', 'un mezzo non sta su un altro mezzo: il mezzo si indica solo per le attrezzature');
    end if;
    select * into veh from public.equipment where id = v_veh and organization_id = v_org;
    if not found or veh.category <> 'veicoli' then
      perform public._fail('EC_DATI', 'il mezzo di un''attrezzatura deve essere un veicolo (furgone)');
    end if;
    if veh.status = 'fuori_servizio' then
      perform public._fail('EC_STATO', format('%s è fuori servizio: scegli un altro mezzo', veh.code));
    end if;
  end if;
  if v_site is not null then
    select * into s from public.sites where id = v_site and organization_id = v_org;
    if not found or s.deleted_at is not null then perform public._fail('EC_DATI', 'commessa non trovata'); end if;
    if s.status in ('completato', 'archiviato') then
      perform public._fail('EC_STATO', format('la commessa %s è completata o archiviata: scegline un''altra', s.code));
    end if;
    if v_site is distinct from eq.site_id and eq.status in ('manutenzione', 'fuori_servizio') then
      perform public._fail('EC_STATO', format('%s è in manutenzione o fuori servizio: non si assegna a una commessa', eq.code));
    end if;
  end if;
  if v_resp is not distinct from eq.responsible_id and v_veh is not distinct from eq.vehicle_id
     and v_site is not distinct from eq.site_id then
    perform public._fail('EC_DATI', 'nessun cambiamento: responsabile, mezzo e commessa sono già questi');
  end if;

  return public._ass_write(v_org, v_profile, 'assegnazione', eq, v_resp, v_veh, v_site, null, v_note, v_key, v_hash);
end $$;

-- p: { id (riga da annullare), note (obbligatoria), operation_key }
create or replace function public.cancel_assignment(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org     uuid := public.auth_org_id();
  v_profile uuid := public.auth_profile_id();
  v_role    text := public.auth_role();
  v_key     text;
  v_hash    text;
  v_id      uuid;
  v_note    text;
  t         public.equipment_assignment_log;
  last_open public.equipment_assignment_log;
  l         public.equipment_assignment_log;
  eq        public.equipment;
begin
  if v_org is null or v_profile is null then
    perform public._fail('EC_PERMESSO', 'utente non autenticato o profilo non attivo');
  end if;
  if v_role not in ('admin', 'capocantiere') then
    perform public._fail('EC_PERMESSO', 'le assegnazioni le annulla il titolare o il capocantiere');
  end if;
  perform public._ass_lock(v_org);
  v_key  := public._op_key('assann', p->>'operation_key');
  v_id   := public._as_uuid(p->>'id', 'Assegnazione');
  v_note := trim(coalesce(p->>'note', ''));
  v_hash := md5(jsonb_build_object('kind', 'annullamento', 'cancels_id', v_id, 'note', v_note)::text);

  -- Idempotenza PRIMA del numero.
  select * into l from public.equipment_assignment_log where organization_id = v_org and operation_key = v_key;
  if found then
    if l.content_hash is distinct from v_hash or l.created_by is distinct from v_profile then
      perform public._fail('EC_CHIAVE', 'questo annullamento risulta già registrato con dati diversi: nulla è stato modificato');
    end if;
    return jsonb_build_object('id', l.id, 'number', l.number, 'duplicate', true);
  end if;

  if v_id is null then perform public._fail('EC_DATI', 'scegli l''assegnazione da annullare'); end if;
  if length(v_note) = 0 then perform public._fail('EC_DATI', 'scrivi il motivo dell''annullamento'); end if;
  if length(v_note) > 500 then perform public._fail('EC_DATI', 'note: al massimo 500 caratteri'); end if;
  select * into t from public.equipment_assignment_log where id = v_id and organization_id = v_org;
  if not found then perform public._fail('EC_DATI', 'assegnazione non trovata'); end if;
  if t.kind = 'annullamento' then
    perform public._fail('EC_STATO', format('%s è un annullamento: non si annulla. Per rifare, registra una nuova assegnazione', t.number));
  end if;
  if exists (select 1 from public.equipment_assignment_log c where c.cancels_id = t.id) then
    perform public._fail('EC_STATO', format('%s è già annullata', t.number));
  end if;
  select * into eq from public.equipment where id = t.equipment_id and organization_id = v_org for update;
  -- Ultima assegnazione NON annullata del mezzo (annullamenti e righe annullate si saltano).
  select * into last_open from public.equipment_assignment_log a
   where a.organization_id = v_org and a.equipment_id = eq.id and a.kind = 'assegnazione'
     and not exists (select 1 from public.equipment_assignment_log c where c.cancels_id = a.id)
   order by a.seq desc
   limit 1;
  if last_open.id is distinct from t.id then
    perform public._fail('EC_STATO', format('si annulla solo l''ultima assegnazione ancora valida di %s (%s): annulla prima quella', eq.code, last_open.number));
  end if;
  -- Il mezzo deve essere ancora nello stato lasciato da quella riga (nessuna modifica fuori registro).
  if eq.responsible_id is distinct from t.responsible_id or eq.vehicle_id is distinct from t.vehicle_id
     or eq.site_id is distinct from t.site_id then
    perform public._fail('EC_STATO', 'lo stato del mezzo non corrisponde più a questa assegnazione: registra una nuova assegnazione');
  end if;
  perform public._ass_check_role(v_role, eq.site_id, t.prev_site_id);
  if t.prev_responsible_id is not null
     and exists (select 1 from public.employees e where e.id = t.prev_responsible_id and e.status = 'non_attivo') then
    perform public._fail('EC_STATO', 'il responsabile precedente non è più attivo: registra una nuova assegnazione invece di annullare');
  end if;
  if t.prev_site_id is not null
     and exists (select 1 from public.sites s where s.id = t.prev_site_id and (s.deleted_at is not null or s.status in ('completato', 'archiviato'))) then
    perform public._fail('EC_STATO', 'la commessa precedente è chiusa: registra una nuova assegnazione invece di annullare');
  end if;

  return public._ass_write(v_org, v_profile, 'annullamento', eq, t.prev_responsible_id, t.prev_vehicle_id, t.prev_site_id,
                           t.id, v_note, v_key, v_hash);
end $$;

-- Mezzi e attrezzature che l'utente ha in carico (anche l'operaio, che non legge la tabella equipment).
-- Nessun dato economico.
create or replace function public.my_equipment()
returns table (id uuid, code text, name text, category text, status text, responsible_id uuid, site_id uuid, site_label text,
               vehicle_id uuid, vehicle_label text)
language sql stable security definer set search_path = public as $$
  select e.id, e.code, e.name, e.category, e.status, e.responsible_id, e.site_id, public._site_label(e.site_id),
         e.vehicle_id, public._equipment_label(e.vehicle_id)
    from public.equipment e
   where e.organization_id = public.auth_org_id()
     and public.auth_employee_id() is not null
     and e.responsible_id = public.auth_employee_id()
   order by e.code
$$;

-- -----------------------------------------------------------------------------
-- 6. Privilegi
-- -----------------------------------------------------------------------------
revoke all on function public._is_vehicle_category(text) from public, anon;
grant execute on function public._is_vehicle_category(text) to authenticated;
revoke all on function public._ass_lock(uuid) from public, anon, authenticated;
revoke all on function public._employee_label(uuid) from public, anon, authenticated;
revoke all on function public._equipment_label(uuid) from public, anon, authenticated;
revoke all on function public._site_label(uuid) from public, anon, authenticated;
revoke all on function public._ass_write(uuid, uuid, text, public.equipment, uuid, uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public._ass_check_role(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.guard_equipment_assignment() from public, anon, authenticated;
revoke all on function public.can_access_assignment_row(uuid, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.can_access_assignment_row(uuid, uuid, uuid, uuid, uuid) to authenticated;
revoke all on function public.register_assignment(jsonb) from public, anon;
revoke all on function public.cancel_assignment(jsonb) from public, anon;
revoke all on function public.my_equipment() from public, anon;
grant execute on function public.register_assignment(jsonb) to authenticated;
grant execute on function public.cancel_assignment(jsonb) to authenticated;
grant execute on function public.my_equipment() to authenticated;

-- -----------------------------------------------------------------------------
-- 7. Controllo finale
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'equipment_assignment_log' and cmd <> 'SELECT') then
    raise exception '0020: il registro delle assegnazioni non deve avere policy di scrittura';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'equipment_assignments' and cmd <> 'SELECT') then
    raise exception '0020: lo storico precedente deve essere di sola lettura';
  end if;
  if has_table_privilege('authenticated', 'public.equipment_assignment_log', 'INSERT')
     or has_table_privilege('authenticated', 'public.equipment_assignment_log', 'UPDATE')
     or has_table_privilege('authenticated', 'public.equipment_assignment_log', 'DELETE')
     or has_table_privilege('anon', 'public.equipment_assignment_log', 'SELECT') then
    raise exception '0020: privilegi di tabella non attesi sul registro delle assegnazioni';
  end if;
  if (select count(*) from pg_trigger where tgrelid = 'public.equipment_assignment_log'::regclass
        and tgname in ('equipment_assignment_log_00_immutable', 'equipment_assignment_log_00_immutable_truncate')) <> 2 then
    raise exception '0020: trigger di immutabilità mancanti';
  end if;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
               and p.proname in ('register_assignment', 'cancel_assignment', 'my_equipment', '_ass_write', 'can_access_assignment_row')
               and (not p.prosecdef or p.proconfig is null or not ('search_path=public' = any(p.proconfig)))) then
    raise exception '0020: funzioni senza SECURITY DEFINER o senza search_path fisso';
  end if;
  if has_function_privilege('anon', 'public.register_assignment(jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.cancel_assignment(jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.my_equipment()', 'EXECUTE') then
    raise exception '0020: funzioni eseguibili da anon';
  end if;
end $$;
