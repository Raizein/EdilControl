-- =============================================================================
-- 0024 · Anagrafiche su database (parte B): fornitori, mezzi e attrezzature
-- =============================================================================
-- Prima della 0024 fornitori e mezzi si scrivevano solo con policy dirette del
-- titolare (suppliers 0006, equipment 0002) che l'app non usava: in modalità
-- Supabase le azioni rispondevano «Disponibile a breve». Stesso schema della 0021:
--   * funzioni SECURITY DEFINER con search_path fisso, solo titolare, chiave di
--     idempotenza e hash (registry_operations, 0021), errori EC_*, audit;
--   * nessuna cancellazione: si disattiva (fornitore, mezzo);
--   * policy di scrittura diretta tolte, GRANT revocati, guardia trigger
--     SECURITY INVOKER con is_privileged_context();
--   * fornitori: codice facoltativo (univoco se compilato), partita IVA univoca
--     con controllo formale (solo per valori nuovi o cambiati: i valori già
--     presenti non si toccano), condizioni di pagamento e IBAN RISERVATI al
--     titolare: authenticated legge suppliers solo per colonna (schema 0009),
--     il titolare legge i due campi con supplier_private();
--   * mezzi: colonna active (disattivato = dismesso, diverso da «fuori servizio»).
--     Responsabile, commessa e mezzo restano delle assegnazioni (0020). Un mezzo
--     non si disattiva se assegnato, se porta attrezzature o se ha un
--     magazzino-furgone aperto; un mezzo non attivo non si assegna e non riceve
--     un furgone (trigger che controllano solo lo stato, non i privilegi).
-- Non tocca movimenti, _post_movement, lock, DDT, ordini né Storage; nessuna
-- funzione esistente viene ridefinita. Solo additiva rispetto ai dati.
-- Rollback: docs/rollback/0024_anagrafiche_mezzi_fornitori.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Colonne nuove
-- -----------------------------------------------------------------------------
alter table public.suppliers
  add column code          text not null default '' check (length(code) <= 20),
  add column payment_terms text not null default '' check (length(payment_terms) <= 200),
  add column iban          text not null default '' check (length(iban) <= 34);

alter table public.equipment add column active boolean not null default true;

-- Chiave di confronto della partita IVA: maiuscole, solo lettere e cifre, prefisso IT tolto
-- se seguito da 11 cifre («IT 012…», «01234567890» e «IT01234567890» sono la stessa).
create or replace function public._vat_key(p text) returns text
language sql immutable set search_path = public as $$
  select regexp_replace(regexp_replace(upper(coalesce(p, '')), '[^0-9A-Z]', '', 'g'), '^IT([0-9]{11})$', '\1')
$$;

-- Duplicati già presenti (dati reali): la migrazione si ferma con un messaggio chiaro, senza toccare nulla.
do $$
declare
  v text;
begin
  select string_agg(distinct s.name, ', ') into v
    from public.suppliers s
   where s.vat_number <> ''
     and exists (select 1 from public.suppliers o where o.organization_id = s.organization_id and o.id <> s.id
                   and o.vat_number <> '' and public._vat_key(o.vat_number) = public._vat_key(s.vat_number));
  if v is not null then
    raise exception '0024: fornitori con la stessa partita IVA (%): correggili prima di applicare la migrazione', v;
  end if;
end $$;

create unique index suppliers_code_uq on public.suppliers (organization_id, upper(code)) where code <> '';
create unique index suppliers_vat_uq on public.suppliers (organization_id, public._vat_key(vat_number)) where vat_number <> '';

-- -----------------------------------------------------------------------------
-- 2. Lettura per colonna (schema 0009): condizioni di pagamento e IBAN riservati
-- -----------------------------------------------------------------------------
do $$
declare
  cols text;
begin
  revoke select on public.suppliers from authenticated, anon;
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'suppliers' and column_name not in ('payment_terms', 'iban');
  execute format('grant select (%s) on public.suppliers to authenticated', cols);
end $$;
-- equipment è già per colonna dalla 0009: la colonna nuova va concessa.
grant select (active) on public.equipment to authenticated;

create or replace function public.supplier_private()
returns table (supplier_id uuid, payment_terms text, iban text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role('admin') then
    perform public._fail('EC_PERMESSO', 'condizioni di pagamento e IBAN dei fornitori sono riservati al titolare');
  end if;
  return query select s.id, s.payment_terms, s.iban
                 from public.suppliers s
                where s.organization_id = public.auth_org_id()
                order by s.id;
end $$;

-- Audit automatico dei fornitori: audit_row (0006) salva la riga intera {old, new} in audit_logs.details.
-- Per i fornitori si usa una variante che non scrive mai IBAN e condizioni di pagamento in chiaro
-- (IBAN: solo le ultime 4 cifre; condizioni: solo «modificate» / «invariate»). audit_row resta com'è per le altre tabelle.
create or replace function public._iban_mask(p text) returns text
language sql immutable set search_path = public as $$
  select case when coalesce(p, '') = '' then 'nessuno' else '…' || right(p, 4) end
$$;

create or replace function public.audit_supplier_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_row     jsonb;
  v_old     jsonb;
  v_new     jsonb;
  v_org     uuid;
begin
  if current_setting('edilcontrol.seeding', true) = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op <> 'INSERT' then
    v_old := to_jsonb(old) || jsonb_build_object('iban', public._iban_mask(old.iban),
                                                 'payment_terms', case when old.payment_terms = '' then '' else 'riservate' end);
  end if;
  if tg_op <> 'DELETE' then
    v_new := to_jsonb(new) || jsonb_build_object('iban', public._iban_mask(new.iban),
                                                 'payment_terms', case
                                                   when new.payment_terms = '' then ''
                                                   when tg_op = 'UPDATE' and new.payment_terms is distinct from old.payment_terms then 'riservate (modificate)'
                                                   else 'riservate' end);
  end if;
  v_row := coalesce(v_new, v_old);
  v_org := (v_row->>'organization_id')::uuid;
  if not exists (select 1 from public.organizations where id = v_org) then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  insert into public.audit_logs (organization_id, profile_id, action, entity_type, entity_id, summary, details)
  values (v_org, public.audit_actor(v_org), lower(tg_op), tg_table_name, (v_row->>'id')::uuid,
          format('%s %s', lower(tg_op), tg_table_name), jsonb_build_object('old', v_old, 'new', v_new));
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger suppliers_audit on public.suppliers;
create trigger suppliers_audit after insert or update or delete on public.suppliers
  for each row execute function public.audit_supplier_row();

-- -----------------------------------------------------------------------------
-- 3. Scrittura diretta: tolta
-- -----------------------------------------------------------------------------
drop policy if exists suppliers_admin_insert on public.suppliers;
drop policy if exists suppliers_admin_update on public.suppliers;
drop policy if exists equipment_admin_write on public.equipment;
revoke insert, update, delete, truncate on public.suppliers, public.equipment from authenticated, anon;

-- SECURITY INVOKER: is_privileged_context() guarda current_user (in una definer sarebbe sempre il proprietario).
create or replace function public.guard_fleet_direct_write() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if not public.is_privileged_context() then
    raise exception using errcode = 'P0001',
      message = 'EC_PERMESSO: fornitori, mezzi e attrezzature si modificano solo dalle funzioni dell''app';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger suppliers_00_guard_direct before insert or update or delete on public.suppliers
  for each row execute function public.guard_fleet_direct_write();
create trigger equipment_00_guard_direct before insert or update or delete on public.equipment
  for each row execute function public.guard_fleet_direct_write();

-- -----------------------------------------------------------------------------
-- 4. Stato del mezzo (solo stato, nessun controllo di privilegi)
-- -----------------------------------------------------------------------------
-- Mezzo non attivo: non riceve responsabile, commessa o mezzo; un'attrezzatura non va su un mezzo non attivo;
-- un mezzo con assegnazioni non si disattiva. FOR SHARE sul veicolo: una disattivazione in corso si attende.
create or replace function public.guard_equipment_inactive() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_active boolean;
begin
  if not new.active and (
       (new.responsible_id is not null and new.responsible_id is distinct from old.responsible_id)
    or (new.site_id is not null and new.site_id is distinct from old.site_id)
    or (new.vehicle_id is not null and new.vehicle_id is distinct from old.vehicle_id)) then
    raise exception using errcode = 'P0001', message = 'EC_STATO: il mezzo non è attivo: riattivalo prima di assegnarlo';
  end if;
  if old.active and not new.active
     and (new.responsible_id is not null or new.site_id is not null or new.vehicle_id is not null) then
    raise exception using errcode = 'P0001', message = 'EC_STATO: il mezzo è assegnato: prima riassegna o restituisci';
  end if;
  if new.vehicle_id is not null and new.vehicle_id is distinct from old.vehicle_id then
    select e.active into v_active from public.equipment e where e.id = new.vehicle_id for share;
    if not coalesce(v_active, false) then
      raise exception using errcode = 'P0001', message = 'EC_STATO: il mezzo scelto non è attivo';
    end if;
  end if;
  return new;
end $$;
create trigger equipment_01_guard_inactive before update on public.equipment
  for each row execute function public.guard_equipment_inactive();

-- Magazzino-furgone: si apre (o si collega) solo su un mezzo attivo. Chiusura e altre modifiche: invariate.
create or replace function public.guard_warehouse_inactive_equipment() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_active boolean;
begin
  if new.equipment_id is null or not new.active then return new; end if;
  if tg_op = 'UPDATE' and new.equipment_id is not distinct from old.equipment_id and old.active then return new; end if;
  select e.active into v_active from public.equipment e where e.id = new.equipment_id for share;
  if v_active is false then
    raise exception using errcode = 'P0001', message = 'EC_STATO: il mezzo non è attivo: riattivalo prima di collegarlo a un furgone';
  end if;
  return new;
end $$;
create trigger warehouses_02_guard_inactive_equipment before insert or update on public.warehouses
  for each row execute function public.guard_warehouse_inactive_equipment();

-- -----------------------------------------------------------------------------
-- 5. Funzioni interne
-- -----------------------------------------------------------------------------
create or replace function public._fleet_require_admin() returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.auth_org_id() is null or public.auth_profile_id() is null or not public.has_role('admin') then
    perform public._fail('EC_PERMESSO', 'solo il titolare gestisce fornitori, mezzi e attrezzature');
  end if;
end $$;

-- Partita IVA: italiana (11 cifre con cifra di controllo, prefisso IT facoltativo) o UE (prefisso + 2–13 caratteri).
-- Restituisce la forma normalizzata (maiuscole, senza spazi, punti o trattini).
create or replace function public._vat_check(p text) returns text
language plpgsql immutable set search_path = public as $$
declare
  v   text := regexp_replace(upper(coalesce(p, '')), '[\s.\-]', '', 'g');
  d   text;
  s   integer := 0;
  x   integer;
  i   integer;
begin
  if v = '' then return ''; end if;
  if v ~ '^(IT)?[0-9]{11}$' then
    d := right(v, 11);
    for i in 1..10 loop
      x := substr(d, i, 1)::integer;
      if i % 2 = 0 then x := x * 2; if x > 9 then x := x - 9; end if; end if;
      s := s + x;
    end loop;
    if (10 - s % 10) % 10 <> substr(d, 11, 1)::integer then
      perform public._fail('EC_DATI', 'partita IVA non valida: controlla le 11 cifre');
    end if;
    return v;
  end if;
  if v ~ '^(AT|BE|BG|CY|CZ|DE|DK|EE|EL|ES|FI|FR|HR|HU|IE|LT|LU|LV|MT|NL|PL|PT|RO|SE|SI|SK|XI)[0-9A-Z]{2,13}$' then
    return v;
  end if;
  perform public._fail('EC_DATI', 'partita IVA non valida: 11 cifre per l''Italia, oppure prefisso UE di 2 lettere e il numero');
end $$;

-- IBAN: formato e controllo mod 97. Restituisce la forma normalizzata (maiuscole, senza spazi).
create or replace function public._iban_check(p text) returns text
language plpgsql immutable set search_path = public as $$
declare
  v   text := regexp_replace(upper(coalesce(p, '')), '\s', '', 'g');
  r   text;
  c   text;
  m   integer := 0;
  i   integer;
  n   text;
begin
  if v = '' then return ''; end if;
  if v !~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$' or (v like 'IT%' and length(v) <> 27) then
    perform public._fail('EC_DATI', 'IBAN non valido: controlla lunghezza e caratteri');
  end if;
  r := substr(v, 5) || substr(v, 1, 4);
  for i in 1..length(r) loop
    c := substr(r, i, 1);
    n := case when c ~ '[0-9]' then c else (ascii(c) - 55)::text end;
    m := (m * (case when length(n) = 2 then 100 else 10 end) + n::integer) % 97;
  end loop;
  if m <> 1 then perform public._fail('EC_DATI', 'IBAN non valido: il codice di controllo non torna'); end if;
  return v;
end $$;

-- Campi del fornitore. p: { code, name, contact_name, phone, email, address, city, vat_number, categories[],
-- payment_terms, iban, notes }. p_old_vat: partita IVA attuale (in modifica); se non cambia non si ricontrolla.
create or replace function public._sup_fields(p jsonb, p_org uuid, p_except uuid, p_old_vat text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_code  text := upper(public._anag_text(p, 'code', 'Codice', 20, false));
  v_name  text := public._anag_text(p, 'name', 'Ragione sociale', 160, true);
  v_email text := lower(public._anag_text(p, 'email', 'Email', 200, false));
  v_vat   text := public._anag_text(p, 'vat_number', 'Partita IVA', 40, false);
  v_iban  text := public._iban_check(public._anag_text(p, 'iban', 'IBAN', 40, false));
  v_cat   jsonb := coalesce(p->'categories', '[]');
begin
  if v_code <> '' and v_code !~ '^[A-Z0-9][A-Z0-9._-]*$' then
    perform public._fail('EC_DATI', 'codice: solo lettere, cifre, punto, trattino e trattino basso');
  end if;
  if v_email <> '' and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    perform public._fail('EC_DATI', 'email non valida: controlla di averla scritta per intero');
  end if;
  -- I valori già presenti (anche non conformi, come quelli dimostrativi) restano: si controlla solo un valore nuovo.
  if p_old_vat is null or public._vat_key(v_vat) is distinct from public._vat_key(p_old_vat) then
    v_vat := public._vat_check(v_vat);
  end if;
  if jsonb_typeof(v_cat) <> 'array' or exists (
       select 1 from jsonb_array_elements(v_cat) x
        where jsonb_typeof(x) <> 'string' or x #>> '{}' not in ('cementi_leganti','laterizi','materiali_edili','ferramenta',
              'impiantistica','elettrico','idraulica','pitture','attrezzature','dpi','varie')) then
    perform public._fail('EC_DATI', 'categorie merceologiche non valide');
  end if;
  if exists (select 1 from public.suppliers where organization_id = p_org and id is distinct from p_except
               and lower(trim(name)) = lower(v_name)) then
    perform public._fail('EC_DATI', 'esiste già un fornitore con questa ragione sociale');
  end if;
  if v_code <> '' and exists (select 1 from public.suppliers where organization_id = p_org and id is distinct from p_except
                                and code <> '' and upper(code) = v_code) then
    perform public._fail('EC_DATI', format('il codice %s è già usato da un altro fornitore', v_code));
  end if;
  if v_vat <> '' and exists (select 1 from public.suppliers where organization_id = p_org and id is distinct from p_except
                               and vat_number <> '' and public._vat_key(vat_number) = public._vat_key(v_vat)) then
    perform public._fail('EC_DATI', 'esiste già un fornitore con questa partita IVA');
  end if;
  return jsonb_build_object(
    'code', v_code, 'name', v_name, 'email', v_email, 'vat_number', v_vat, 'iban', v_iban,
    'contact_name', public._anag_text(p, 'contact_name', 'Referente', 80, false),
    'phone', public._anag_text(p, 'phone', 'Telefono', 30, false),
    'address', public._anag_text(p, 'address', 'Indirizzo', 160, false),
    'city', public._anag_text(p, 'city', 'Città', 80, false),
    'payment_terms', public._anag_text(p, 'payment_terms', 'Condizioni di pagamento', 200, false),
    'notes', public._anag_text(p, 'notes', 'Note', 1000, false),
    'categories', coalesce((select jsonb_agg(distinct x #>> '{}') from jsonb_array_elements(v_cat) x), '[]'));
end $$;

-- Campi del mezzo. p: { code, name, category, status, purchase_date, next_maintenance, daily_cost, notes }.
-- Lo stato «in uso» non si sceglie: deriva dalla commessa (come register_assignment, 0020).
create or replace function public._eq_fields(p jsonb, p_org uuid, p_except uuid, p_site uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_code   text := upper(public._anag_text(p, 'code', 'Codice inventario', 20, true));
  v_cat    text := coalesce(p->>'category', '');
  v_status text := coalesce(nullif(p->>'status', ''), 'disponibile');
begin
  if v_cat not in ('mezzi_movimento_terra','veicoli','sollevamento','opere_provvisionali','macchinari','utensili') then
    perform public._fail('EC_DATI', 'categoria non valida');
  end if;
  if v_status not in ('disponibile','in_uso','manutenzione','fuori_servizio') then perform public._fail('EC_DATI', 'stato non valido'); end if;
  if v_status in ('disponibile', 'in_uso') then
    v_status := case when p_site is not null then 'in_uso' else 'disponibile' end;
  end if;
  if exists (select 1 from public.equipment where organization_id = p_org and id is distinct from p_except and upper(code) = v_code) then
    perform public._fail('EC_DATI', format('codice %s già utilizzato', v_code));
  end if;
  return jsonb_build_object(
    'code', v_code, 'category', v_cat, 'status', v_status,
    'name', public._anag_text(p, 'name', 'Nome', 120, true),
    'purchase_date', public._anag_date(p, 'purchase_date', 'Data acquisto'),
    'next_maintenance', public._anag_date(p, 'next_maintenance', 'Prossima manutenzione'),
    'daily_cost', public._anag_amount(p, 'daily_cost', 'Costo giornaliero', false),
    'notes', public._anag_text(p, 'notes', 'Note', 1000, false));
end $$;

-- -----------------------------------------------------------------------------
-- 6. Fornitori
-- -----------------------------------------------------------------------------
create or replace function public.create_supplier(p jsonb) returns jsonb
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
  perform public._fleet_require_admin();
  v_key := public._op_key('sup', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  v_id := public._anag_replay(v_org, v_key, 'create_supplier', v_hash);
  if v_id is not null then return jsonb_build_object('id', v_id, 'duplicate', true); end if;

  v_f := public._sup_fields(p, v_org, null, null);
  insert into public.suppliers (organization_id, code, name, contact_name, phone, email, address, city, vat_number,
                                categories, payment_terms, iban, notes)
  values (v_org, v_f->>'code', v_f->>'name', v_f->>'contact_name', v_f->>'phone', v_f->>'email', v_f->>'address',
          v_f->>'city', v_f->>'vat_number', array(select jsonb_array_elements_text(v_f->'categories')),
          v_f->>'payment_terms', v_f->>'iban', v_f->>'notes')
  returning id into v_id;
  perform public._anag_record(v_org, v_key, 'create_supplier', v_hash, v_id);
  -- Audit senza dati riservati: mai IBAN o condizioni in chiaro.
  perform public.write_audit(v_org, 'fornitore.creato', 'supplier', v_id, format('Creato il fornitore %s', v_f->>'name'));
  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

-- p: come create_supplier, più id. I campi non inviati restano come sono.
create or replace function public.update_supplier(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org     uuid := public.auth_org_id();
  v_key     text;
  v_hash    text;
  v_f       jsonb;
  v_id      uuid;
  s         public.suppliers;
  v_changes text[] := '{}';
begin
  perform public._anag_lock(v_org);
  perform public._fleet_require_admin();
  v_key := public._op_key('sup', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  if public._anag_replay(v_org, v_key, 'update_supplier', v_hash) is not null then
    return jsonb_build_object('id', p->>'id', 'duplicate', true);
  end if;
  v_id := public._as_uuid(p->>'id', 'Fornitore');
  select * into s from public.suppliers where id = v_id and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'fornitore non trovato'); end if;
  v_f := public._sup_fields(
    (to_jsonb(s) - 'id' - 'organization_id' - 'active' - 'created_at' - 'updated_at') || (p - 'id' - 'active'), v_org, v_id, s.vat_number);

  update public.suppliers
     set code = v_f->>'code', name = v_f->>'name', contact_name = v_f->>'contact_name', phone = v_f->>'phone',
         email = v_f->>'email', address = v_f->>'address', city = v_f->>'city', vat_number = v_f->>'vat_number',
         categories = array(select jsonb_array_elements_text(v_f->'categories')),
         payment_terms = v_f->>'payment_terms', iban = v_f->>'iban', notes = v_f->>'notes', updated_at = now()
   where id = v_id;
  if (v_f->>'payment_terms') is distinct from s.payment_terms then v_changes := v_changes || 'condizioni di pagamento modificate'::text; end if;
  if (v_f->>'iban') is distinct from s.iban then
    v_changes := v_changes || format('IBAN modificato (%s)', public._iban_mask(v_f->>'iban'));
  end if;
  perform public._anag_record(v_org, v_key, 'update_supplier', v_hash, v_id);
  perform public.write_audit(v_org, 'fornitore.modificato', 'supplier', v_id,
    format('Aggiornato il fornitore %s', v_f->>'name')
      || case when cardinality(v_changes) > 0 then ': ' || array_to_string(v_changes, ', ') else '' end);
  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

-- p: { operation_key, id, active }. Un fornitore con ordini aperti non si disattiva.
create or replace function public.set_supplier_active(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org    uuid := public.auth_org_id();
  v_key    text;
  v_hash   text;
  v_id     uuid;
  v_active boolean;
  s        public.suppliers;
  v_open   integer;
begin
  perform public._anag_lock(v_org);
  perform public._fleet_require_admin();
  v_key := public._op_key('sup', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  if public._anag_replay(v_org, v_key, 'set_supplier_active', v_hash) is not null then
    return jsonb_build_object('id', p->>'id', 'duplicate', true);
  end if;
  v_id := public._as_uuid(p->>'id', 'Fornitore');
  if jsonb_typeof(p->'active') is distinct from 'boolean' then perform public._fail('EC_DATI', 'indica se il fornitore è attivo'); end if;
  v_active := (p->>'active')::boolean;
  select * into s from public.suppliers where id = v_id and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'fornitore non trovato'); end if;
  if s.active = v_active then perform public._fail('EC_DATI', 'nessun cambiamento'); end if;
  if not v_active then
    select count(*) into v_open from public.purchase_orders
     where organization_id = v_org and supplier_id = v_id
       and status in ('bozza', 'inviato', 'confermato', 'parzialmente_consegnato');
    if v_open > 0 then
      perform public._fail('EC_STATO', format('%s ha %s ordini aperti: chiudili o annullali prima di disattivarlo', s.name, v_open));
    end if;
  end if;
  update public.suppliers set active = v_active, updated_at = now() where id = v_id;
  perform public._anag_record(v_org, v_key, 'set_supplier_active', v_hash, v_id);
  perform public.write_audit(v_org, case when v_active then 'fornitore.riattivato' else 'fornitore.disattivato' end,
    'supplier', v_id, format('Fornitore %s %s', s.name, case when v_active then 'riattivato' else 'disattivato' end));
  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

-- -----------------------------------------------------------------------------
-- 7. Mezzi e attrezzature
-- -----------------------------------------------------------------------------
-- p: { operation_key, code, name, category, status, purchase_date, next_maintenance, daily_cost, notes }.
-- Nasce in deposito: responsabile, commessa e mezzo si danno con register_assignment (0020).
create or replace function public.create_equipment(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_f    jsonb;
  v_id   uuid;
begin
  perform public._anag_lock(v_org);
  perform public._fleet_require_admin();
  v_key := public._op_key('eq', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  v_id := public._anag_replay(v_org, v_key, 'create_equipment', v_hash);
  if v_id is not null then return jsonb_build_object('id', v_id, 'duplicate', true); end if;

  if coalesce(p->>'responsible_id', '') <> '' or coalesce(p->>'site_id', '') <> '' or coalesce(p->>'vehicle_id', '') <> '' then
    perform public._fail('EC_DATI', 'responsabile, commessa e mezzo si assegnano con una registrazione di assegnazione (dopo aver creato il mezzo)');
  end if;
  v_f := public._eq_fields(p, v_org, null, null);
  insert into public.equipment (organization_id, code, name, category, status, purchase_date, next_maintenance, daily_cost, notes)
  values (v_org, v_f->>'code', v_f->>'name', v_f->>'category', v_f->>'status', (v_f->>'purchase_date')::date,
          (v_f->>'next_maintenance')::date, (v_f->>'daily_cost')::numeric, v_f->>'notes')
  returning id into v_id;
  perform public._anag_record(v_org, v_key, 'create_equipment', v_hash, v_id);
  perform public.write_audit(v_org, 'attrezzatura.creata', 'equipment', v_id, format('Creata l''attrezzatura %s – %s', v_f->>'code', v_f->>'name'));
  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

-- p: come create_equipment, più id. I campi non inviati restano; responsabile, commessa e mezzo non si cambiano qui.
create or replace function public.update_equipment(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_key  text;
  v_hash text;
  v_f    jsonb;
  v_id   uuid;
  e      public.equipment;
begin
  perform public._anag_lock(v_org);
  perform public._fleet_require_admin();
  v_key := public._op_key('eq', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  if public._anag_replay(v_org, v_key, 'update_equipment', v_hash) is not null then
    return jsonb_build_object('id', p->>'id', 'duplicate', true);
  end if;
  v_id := public._as_uuid(p->>'id', 'Mezzo');
  select * into e from public.equipment where id = v_id and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'mezzo o attrezzatura non trovato'); end if;
  if not e.active then perform public._fail('EC_STATO', format('%s non è attivo: riattivalo prima di modificarlo', e.code)); end if;
  if (p ? 'responsible_id' and public._as_uuid(p->>'responsible_id', 'Responsabile') is distinct from e.responsible_id)
     or (p ? 'site_id' and public._as_uuid(p->>'site_id', 'Commessa') is distinct from e.site_id)
     or (p ? 'vehicle_id' and public._as_uuid(p->>'vehicle_id', 'Mezzo') is distinct from e.vehicle_id) then
    perform public._fail('EC_DATI', 'responsabile, commessa e mezzo si cambiano solo con una registrazione di assegnazione');
  end if;
  v_f := public._eq_fields(
    jsonb_build_object('code', e.code, 'name', e.name, 'category', e.category, 'status', e.status,
                       'purchase_date', e.purchase_date, 'next_maintenance', e.next_maintenance,
                       'daily_cost', e.daily_cost, 'notes', e.notes)
      || (p - 'id' - 'responsible_id' - 'site_id' - 'vehicle_id' - 'active'), v_org, v_id, e.site_id);
  -- Mezzo ↔ attrezzatura: non con assegnazioni, attrezzature a bordo o un magazzino-furgone aperto.
  if public._is_vehicle_category(v_f->>'category') <> public._is_vehicle_category(e.category)
     or ((v_f->>'category') <> e.category and e.category = 'veicoli') then
    if e.responsible_id is not null or e.site_id is not null or e.vehicle_id is not null
       or exists (select 1 from public.equipment x where x.vehicle_id = v_id)
       or exists (select 1 from public.warehouses w where w.equipment_id = v_id and w.active) then
      perform public._fail('EC_STATO', 'categoria: il mezzo è assegnato o collegato a un furgone: prima riassegna o restituisci');
    end if;
  end if;
  update public.equipment
     set code = v_f->>'code', name = v_f->>'name', category = v_f->>'category', status = v_f->>'status',
         purchase_date = (v_f->>'purchase_date')::date, next_maintenance = (v_f->>'next_maintenance')::date,
         daily_cost = (v_f->>'daily_cost')::numeric, notes = v_f->>'notes', updated_at = now()
   where id = v_id;
  perform public._anag_record(v_org, v_key, 'update_equipment', v_hash, v_id);
  perform public.write_audit(v_org, 'attrezzatura.modificata', 'equipment', v_id, format('Aggiornata l''attrezzatura %s', v_f->>'code'));
  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

-- p: { operation_key, id, active }. Non si disattiva un mezzo assegnato, con attrezzature a bordo o un furgone aperto.
create or replace function public.set_equipment_active(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org    uuid := public.auth_org_id();
  v_key    text;
  v_hash   text;
  v_id     uuid;
  v_active boolean;
  e        public.equipment;
begin
  perform public._anag_lock(v_org);
  perform public._fleet_require_admin();
  v_key := public._op_key('eq', p->>'operation_key');
  v_hash := md5((p - 'operation_key')::text);
  if public._anag_replay(v_org, v_key, 'set_equipment_active', v_hash) is not null then
    return jsonb_build_object('id', p->>'id', 'duplicate', true);
  end if;
  v_id := public._as_uuid(p->>'id', 'Mezzo');
  if jsonb_typeof(p->'active') is distinct from 'boolean' then perform public._fail('EC_DATI', 'indica se il mezzo è attivo'); end if;
  v_active := (p->>'active')::boolean;
  select * into e from public.equipment where id = v_id and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'mezzo o attrezzatura non trovato'); end if;
  if e.active = v_active then perform public._fail('EC_DATI', 'nessun cambiamento'); end if;
  if not v_active then
    if e.responsible_id is not null or e.site_id is not null or e.vehicle_id is not null then
      perform public._fail('EC_STATO', format('%s è assegnato a una persona, a una commessa o a un mezzo: prima riassegna o restituisci', e.code));
    end if;
    if exists (select 1 from public.equipment x where x.vehicle_id = v_id) then
      perform public._fail('EC_STATO', format('su %s ci sono attrezzature: prima riassegna o restituisci', e.code));
    end if;
    if exists (select 1 from public.warehouses w where w.equipment_id = v_id and w.active) then
      perform public._fail('EC_STATO', format('%s ha un magazzino-furgone aperto (materiale affidato): prima restituisci il materiale e chiudi il magazzino', e.code));
    end if;
  end if;
  update public.equipment set active = v_active, updated_at = now() where id = v_id;
  perform public._anag_record(v_org, v_key, 'set_equipment_active', v_hash, v_id);
  perform public.write_audit(v_org, case when v_active then 'attrezzatura.riattivata' else 'attrezzatura.disattivata' end,
    'equipment', v_id, format('%s – %s %s', e.code, e.name, case when v_active then 'riattivato' else 'disattivato' end));
  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

-- -----------------------------------------------------------------------------
-- 8. Privilegi
-- -----------------------------------------------------------------------------
revoke all on function public.guard_fleet_direct_write() from public, anon, authenticated;
revoke all on function public.guard_equipment_inactive() from public, anon, authenticated;
revoke all on function public.guard_warehouse_inactive_equipment() from public, anon, authenticated;
revoke all on function public._fleet_require_admin() from public, anon, authenticated;
revoke all on function public._vat_check(text) from public, anon, authenticated;
revoke all on function public._iban_check(text) from public, anon, authenticated;
revoke all on function public._iban_mask(text) from public, anon, authenticated;
revoke all on function public.audit_supplier_row() from public, anon, authenticated;
revoke all on function public._sup_fields(jsonb, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public._eq_fields(jsonb, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public._vat_key(text) from public, anon, authenticated;
revoke all on function public.supplier_private(), public.create_supplier(jsonb), public.update_supplier(jsonb),
  public.set_supplier_active(jsonb), public.create_equipment(jsonb), public.update_equipment(jsonb),
  public.set_equipment_active(jsonb) from public, anon;
grant execute on function public.supplier_private(), public.create_supplier(jsonb), public.update_supplier(jsonb),
  public.set_supplier_active(jsonb), public.create_equipment(jsonb), public.update_equipment(jsonb),
  public.set_equipment_active(jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- 9. Controllo finale
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['suppliers', 'equipment'] loop
    if exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and cmd <> 'SELECT') then
      raise exception '0024: %: restano policy di scrittura diretta', t;
    end if;
    if has_table_privilege('authenticated', 'public.' || t, 'INSERT') or has_table_privilege('authenticated', 'public.' || t, 'UPDATE')
       or has_table_privilege('authenticated', 'public.' || t, 'DELETE') or has_table_privilege('anon', 'public.' || t, 'INSERT')
       or has_table_privilege('authenticated', 'public.' || t, 'SELECT') then
      raise exception '0024: %: privilegi di tabella non attesi', t;
    end if;
    if not exists (select 1 from pg_trigger where tgrelid = ('public.' || t)::regclass and tgname = t || '_00_guard_direct') then
      raise exception '0024: %: guardia mancante', t;
    end if;
  end loop;
  if has_column_privilege('authenticated', 'public.suppliers', 'payment_terms', 'SELECT')
     or has_column_privilege('authenticated', 'public.suppliers', 'iban', 'SELECT')
     or has_column_privilege('anon', 'public.suppliers', 'iban', 'SELECT')
     or not has_column_privilege('authenticated', 'public.suppliers', 'name', 'SELECT')
     or not has_column_privilege('authenticated', 'public.equipment', 'active', 'SELECT')
     or has_column_privilege('authenticated', 'public.equipment', 'daily_cost', 'SELECT') then
    raise exception '0024: privilegi di colonna non attesi';
  end if;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
               and p.proname in ('supplier_private', 'create_supplier', 'update_supplier', 'set_supplier_active',
                                 'create_equipment', 'update_equipment', 'set_equipment_active', '_fleet_require_admin',
                                 '_sup_fields', '_eq_fields', 'guard_equipment_inactive', 'guard_warehouse_inactive_equipment', 'audit_supplier_row')
               and (not p.prosecdef or p.proconfig is null or not exists (select 1 from unnest(p.proconfig) c where c like 'search\_path=public%'))) then
    raise exception '0024: funzioni senza SECURITY DEFINER o senza search_path fisso';
  end if;
  if (select prosecdef from pg_proc where oid = 'public.guard_fleet_direct_write()'::regprocedure) then
    raise exception '0024: la guardia deve essere SECURITY INVOKER';
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.suppliers'::regclass and tgname = 'suppliers_audit'
                   and tgfoid = 'public.audit_supplier_row()'::regprocedure) then
    raise exception '0024: audit dei fornitori senza mascheramento';
  end if;
  if has_function_privilege('anon', 'public.create_supplier(jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.supplier_private()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._sup_fields(jsonb, uuid, uuid, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._eq_fields(jsonb, uuid, uuid, uuid)', 'EXECUTE') then
    raise exception '0024: privilegi di esecuzione non attesi';
  end if;
end $$;
