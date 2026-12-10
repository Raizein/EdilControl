-- =============================================================================
-- EDILCONTROL — Operazioni di magazzino e anagrafica dei magazzini (RPC)
-- -----------------------------------------------------------------------------
-- Stesse regole e permessi del TypeScript del pacchetto 1:
--   register_stock_operation  ↔ src/features/inventory/operations.ts
--   create_warehouse, close_warehouse, set_warehouse_responsible,
--   create_location, set_product_location ↔ src/features/inventory/warehouses.ts
-- Tutte SECURITY DEFINER con search_path fisso; eseguibili solo da authenticated.
-- =============================================================================

-- Permessi per tipo di operazione (stockOperationPermission + MATRIX, TS).
create or replace function public._can_stock_operation(p_role text, p_kind text) returns boolean
language sql immutable set search_path = public as $$
  select case p_role
    when 'admin' then true
    when 'capocantiere' then p_kind in ('consumo', 'rientro', 'reso_cantiere')
    when 'operaio' then p_kind = 'consumo'
    else false
  end
$$;

create or replace function public._operation_label(p_kind text) returns text
language sql immutable set search_path = public as $$
  select case p_kind
    when 'carico' then 'Carico'
    when 'acquisto' then 'Acquisto'
    when 'trasferimento' then 'Trasferimento'
    when 'affidamento' then 'Affidamento'
    when 'rientro' then 'Rientro'
    when 'consumo' then 'Consumo in cantiere'
    when 'rettifica' then 'Rettifica inventario'
    when 'reso_fornitore' then 'Reso a fornitore'
    when 'reso_cantiere' then 'Reso da cantiere'
  end
$$;

-- Tipo di movimento generato da ogni tipo di operazione (STOCK_OPERATION_KIND.movement, TS).
create or replace function public._operation_movement_type(p_kind text) returns text
language sql immutable set search_path = public as $$
  select case p_kind
    when 'carico' then 'carico_iniziale'
    when 'consumo' then 'scarico_cantiere'
    else p_kind
  end
$$;

-- Magazzino di cantiere aperto per un cantiere; se manca lo crea (responsabile: il capocantiere del cantiere).
create or replace function public._site_warehouse(p_org uuid, p_site uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s      public.sites;
  v_id   uuid;
  v_code text;
  v_n    integer := 1;
begin
  select id into v_id from public.warehouses
   where organization_id = p_org and kind = 'cantiere' and active and site_id = p_site;
  if found then
    return v_id;
  end if;
  select * into s from public.sites where id = p_site and organization_id = p_org;
  if not found or s.deleted_at is not null then
    perform public._fail('EC_DATI', 'cantiere non valido');
  end if;
  if s.status = 'archiviato' then
    perform public._fail('EC_STATO', 'il cantiere è archiviato: non puoi aprire un magazzino');
  end if;
  if s.foreman_id is null then
    perform public._fail('EC_DATI', format('%s non ha un capocantiere: crea il magazzino di cantiere indicando il responsabile', s.name));
  end if;
  v_code := left('CANT-' || s.code, 20);
  while exists (select 1 from public.warehouses where organization_id = p_org and code = v_code) loop
    v_n := v_n + 1;
    v_code := left('CANT-' || s.code, 17) || '-' || v_n;
  end loop;
  insert into public.warehouses (organization_id, name, code, address, is_main, kind, responsible_employee_id, site_id)
  values (p_org, left('Magazzino ' || s.name, 80), v_code, s.address, false, 'cantiere', s.foreman_id, s.id)
  returning id into v_id;
  perform public.write_audit(p_org, 'magazzino.creato', 'warehouse', v_id,
                             format('Creato automaticamente il magazzino di cantiere %s', v_code));
  return v_id;
end $$;

-- -----------------------------------------------------------------------------
-- register_stock_operation
-- -----------------------------------------------------------------------------
-- p_operation: { kind, operation_key (UUID), from_warehouse_id, to_warehouse_id,
--   site_id, supplier_id, employee_id, adjustment ('aumento'|'diminuzione', solo
--   rettifica), note, reason, document_ref, client_recorded_at,
--   lines: [{ product_id, quantity }] (1–100) }.
-- Chiavi: testata op:{uuid}; righe op:{uuid}:line:{n}, righe ordinate per articolo.
-- Restituisce { id, number, duplicate, movements: [{ id, seq, product_id, quantity }] }.
create or replace function public.register_stock_operation(p_operation jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org       uuid := public.auth_org_id();
  v_role      text := public.auth_role();
  v_my_emp    uuid := public.auth_employee_id();
  v_kind      text;
  v_label     text;
  v_key       text;
  v_lines     jsonb;
  v_products  uuid[];
  v_qtys      numeric[];
  v_distinct  integer;
  v_n         integer;
  v_from      uuid;
  v_to        uuid;
  v_site      uuid;
  v_derived   uuid;
  v_supplier  uuid;
  v_employee  uuid;
  v_adjust    text;
  v_reason    text;
  v_note      text;
  v_docref    text;
  v_number    text;
  v_op        public.stock_operations;
  v_op_id     uuid;
  wf          public.warehouses;
  wt          public.warehouses;
  s           public.sites;
  sup         public.suppliers;
  emp         public.employees;
  v_temp      public.warehouses;
  v_client_at timestamptz;
  v_perm      text[] := array['principale', 'deposito'];
  i           integer;
  v_mv        uuid;
  v_result    jsonb := '[]'::jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('mov:' || coalesce(public.auth_org_id()::text, '')));
  if v_org is null then
    perform public._fail('EC_PERMESSO', 'utente non autenticato o profilo non attivo');
  end if;
  if p_operation is null or jsonb_typeof(p_operation) <> 'object' then
    perform public._fail('EC_DATI', 'operazione non valida');
  end if;
  v_kind := p_operation->>'kind';
  if v_kind is null or v_kind not in ('carico','acquisto','trasferimento','affidamento','rientro',
                                      'consumo','rettifica','reso_fornitore','reso_cantiere') then
    perform public._fail('EC_DATI', 'tipo di operazione non valido');
  end if;
  v_label := public._operation_label(v_kind);
  if not public._can_stock_operation(v_role, v_kind) then
    perform public._fail('EC_PERMESSO', format('%s: operazione non consentita per il tuo ruolo', v_label));
  end if;
  v_key := public._op_key('op', p_operation->>'operation_key');

  -- Righe: 1–100, ordinate per articolo, un articolo una sola volta.
  v_lines := p_operation->'lines';
  if v_lines is null or jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) = 0 then
    perform public._fail('EC_DATI', 'aggiungi almeno un articolo');
  end if;
  if jsonb_array_length(v_lines) > 100 then
    perform public._fail('EC_DATI', 'al massimo 100 articoli per operazione');
  end if;
  select array_agg(x.pid order by x.pid), array_agg(x.q order by x.pid), count(distinct x.pid), count(*)
    into v_products, v_qtys, v_distinct, v_n
  from (select public._as_uuid(l->>'product_id', 'Articolo') as pid, public._as_qty(l->>'quantity') as q
        from jsonb_array_elements(v_lines) l) x;
  if array_position(v_products, null) is not null then
    perform public._fail('EC_DATI', 'indica l''articolo di ogni riga');
  end if;
  if v_distinct <> v_n then
    perform public._fail('EC_DATI', 'un articolo compare due volte: unisci le righe in una sola');
  end if;

  -- Origine e destinazione per tipo (la rettifica usa un solo magazzino e un verso).
  v_from := public._as_uuid(p_operation->>'from_warehouse_id', 'Magazzino di origine');
  v_to := public._as_uuid(p_operation->>'to_warehouse_id', 'Magazzino di destinazione');
  v_site := public._as_uuid(p_operation->>'site_id', 'Cantiere');
  if v_kind in ('carico', 'acquisto', 'reso_cantiere') then
    v_from := null;
  elsif v_kind in ('consumo', 'reso_fornitore') then
    v_to := null;
  elsif v_kind = 'rettifica' then
    if v_from is not null and v_to is not null and v_from <> v_to then
      perform public._fail('EC_DATI', 'rettifica: si registra su un solo magazzino');
    end if;
    v_adjust := p_operation->>'adjustment';
    if v_adjust is null or v_adjust not in ('aumento', 'diminuzione') then
      perform public._fail('EC_DATI', 'rettifica: indica se la quantità aumenta o diminuisce');
    end if;
    if v_adjust = 'aumento' then
      v_to := coalesce(v_from, v_to); v_from := null;
    else
      v_from := coalesce(v_from, v_to); v_to := null;
    end if;
  end if;

  -- Magazzino di cantiere: se manca per affidamento o consumo verso un cantiere, lo crea il server.
  if v_kind = 'affidamento' and v_to is null and v_site is not null then
    v_to := public._site_warehouse(v_org, v_site);
  elsif v_kind = 'consumo' and v_from is null and v_site is not null then
    v_from := public._site_warehouse(v_org, v_site);
  end if;

  -- Idempotenza a livello di operazione: stesso contenuto → duplicato, diverso → errore.
  select * into v_op from public.stock_operations where organization_id = v_org and operation_key = v_key;
  if found then
    if v_op.kind <> v_kind
       or v_op.from_warehouse_id is distinct from v_from or v_op.to_warehouse_id is distinct from v_to
       or (v_kind in ('consumo', 'reso_cantiere') and v_op.site_id is distinct from v_site)
       or (select count(*) from public.stock_movements m where m.operation_id = v_op.id) <> v_n
       or exists (select 1 from unnest(v_products, v_qtys) as l(pid, q)
                  where not exists (select 1 from public.stock_movements m
                                    where m.operation_id = v_op.id and m.product_id = l.pid and m.quantity = l.q)) then
      perform public._fail('EC_CHIAVE', 'questa operazione risulta già registrata con dati diversi: nulla è stato modificato. Ricarica la pagina e controlla i movimenti');
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'seq', m.seq, 'product_id', m.product_id, 'quantity', m.quantity) order by m.seq), '[]'::jsonb)
      into v_result from public.stock_movements m where m.operation_id = v_op.id;
    return jsonb_build_object('id', v_op.id, 'number', v_op.number, 'duplicate', true, 'movements', v_result);
  end if;

  -- Magazzini ammessi per tipo.
  if v_from is not null then
    select * into wf from public.warehouses where id = v_from and organization_id = v_org;
    if not found then perform public._fail('EC_DATI', 'magazzino non valido: scegline uno dall''elenco'); end if;
    if not wf.active then perform public._fail('EC_STATO', format('%s è chiuso: scegli un altro magazzino', wf.name)); end if;
  end if;
  if v_to is not null then
    select * into wt from public.warehouses where id = v_to and organization_id = v_org;
    if not found then perform public._fail('EC_DATI', 'magazzino non valido: scegline uno dall''elenco'); end if;
    if not wt.active then perform public._fail('EC_STATO', format('%s è chiuso: scegli un altro magazzino', wt.name)); end if;
  end if;
  if v_kind = 'rettifica' and v_from is null and v_to is null then
    perform public._fail('EC_DATI', 'rettifica: indica il magazzino');
  end if;
  if v_kind in ('carico', 'acquisto', 'reso_cantiere', 'trasferimento', 'rientro') then
    if v_to is null then perform public._fail('EC_DATI', format('%s: indica il magazzino di destinazione', v_label)); end if;
    if not (wt.kind = any(v_perm)) then
      perform public._fail('EC_DATI', format('%s: il magazzino di destinazione deve essere un magazzino fisso (principale o deposito), non %s', v_label, wt.name));
    end if;
  end if;
  if v_kind in ('reso_fornitore', 'trasferimento', 'affidamento') then
    if v_from is null then perform public._fail('EC_DATI', format('%s: indica il magazzino di origine', v_label)); end if;
    if not (wf.kind = any(v_perm)) then
      perform public._fail('EC_DATI', format('%s: il magazzino di origine deve essere un magazzino fisso (principale o deposito), non %s', v_label, wf.name));
    end if;
  end if;
  if v_kind = 'trasferimento' and v_from = v_to then
    perform public._fail('EC_DATI', 'trasferimento: origine e destinazione devono essere diverse');
  end if;
  if v_kind = 'affidamento' then
    if v_to is null then perform public._fail('EC_DATI', 'affidamento: indica il magazzino di destinazione'); end if;
    if wt.kind = any(v_perm) then
      perform public._fail('EC_DATI', format('affidamento: il magazzino di destinazione deve essere un furgone, una squadra o un magazzino di cantiere, non %s', wt.name));
    end if;
  end if;
  if v_kind in ('rientro', 'consumo') then
    if v_from is null then perform public._fail('EC_DATI', format('%s: indica il magazzino di origine', v_label)); end if;
    if wf.kind = any(v_perm) then
      perform public._fail('EC_DATI', format('%s: il magazzino di origine deve essere un furgone, una squadra o un magazzino di cantiere, non %s', v_label, wf.name));
    end if;
  end if;

  -- Cantiere: indicato per consumo e reso; per affidamento e rientro è quello del magazzino temporaneo.
  if v_kind in ('consumo', 'reso_cantiere') then
    if v_site is null then perform public._fail('EC_DATI', format('%s: indica il cantiere', v_label)); end if;
    select * into s from public.sites where id = v_site and organization_id = v_org;
    if not found or s.deleted_at is not null then perform public._fail('EC_DATI', 'seleziona un cantiere valido'); end if;
    if v_kind = 'consumo' and wf.kind = 'cantiere' and wf.site_id is distinct from v_site then
      perform public._fail('EC_DATI', format('%s: il materiale di %s si usa solo nel suo cantiere', v_label, wf.name));
    end if;
  else
    v_derived := case v_kind when 'affidamento' then wt.site_id when 'rientro' then wf.site_id end;
    if v_site is not null and v_site is distinct from v_derived then
      perform public._fail('EC_DATI', case when v_derived is null
        then format('%s: questa operazione non riguarda un cantiere', v_label)
        else format('%s: il cantiere è quello del magazzino scelto', v_label) end);
    end if;
    v_site := v_derived;
  end if;

  -- Fornitore: obbligatorio per acquisto e reso a fornitore, non previsto altrove.
  v_supplier := public._as_uuid(p_operation->>'supplier_id', 'Fornitore');
  if v_kind in ('acquisto', 'reso_fornitore') then
    if v_supplier is null then perform public._fail('EC_DATI', format('%s: indica il fornitore', v_label)); end if;
    select * into sup from public.suppliers where id = v_supplier and organization_id = v_org;
    if not found then perform public._fail('EC_DATI', 'fornitore non trovato: scegline uno dall''elenco'); end if;
    if v_kind = 'acquisto' and not sup.active then
      perform public._fail('EC_STATO', format('%s non è attivo: scegli un altro fornitore', sup.name));
    end if;
  elsif v_supplier is not null then
    perform public._fail('EC_DATI', 'il fornitore si indica solo per acquisti e resi a fornitore');
  end if;

  -- Persona: a chi è affidato (predefinito il responsabile) o chi ha usato (predefinito chi registra).
  v_employee := public._as_uuid(p_operation->>'employee_id', 'Dipendente');
  if v_kind = 'affidamento' then v_employee := coalesce(v_employee, wt.responsible_employee_id); end if;
  if v_kind = 'consumo' then v_employee := coalesce(v_employee, v_my_emp); end if;
  if v_kind = 'affidamento' and v_employee is null then
    perform public._fail('EC_DATI', format('affidamento: %s non ha un responsabile. Indicalo prima di affidare materiale', wt.name));
  end if;
  if v_employee is not null then
    select * into emp from public.employees where id = v_employee and organization_id = v_org;
    if not found then perform public._fail('EC_DATI', 'dipendente non trovato: scegline uno dall''elenco'); end if;
    if emp.status = 'non_attivo' then
      perform public._fail('EC_STATO', format('%s %s non è attivo: scegli un''altra persona', emp.first_name, emp.last_name));
    end if;
  end if;
  if v_role = 'operaio' and v_employee is distinct from v_my_emp then
    perform public._fail('EC_PERMESSO', 'puoi registrare solo il materiale che hai usato tu');
  end if;

  v_reason := left(trim(coalesce(p_operation->>'reason', '')), 500);
  v_note := left(trim(coalesce(p_operation->>'note', '')), 500);
  v_docref := left(trim(coalesce(p_operation->>'document_ref', '')), 100);
  if v_kind = 'rettifica' and length(v_reason) < 3 then
    perform public._fail('EC_DATI', 'rettifica: scrivi il motivo (ad esempio «differenza da inventario fisico»)');
  end if;
  begin
    v_client_at := nullif(p_operation->>'client_recorded_at', '')::timestamptz;
  exception when others then
    perform public._fail('EC_DATI', 'ora del dispositivo non valida');
  end;

  -- Perimetro dell'utente: magazzino temporaneo e cantiere.
  if v_role <> 'admin' then
    if v_kind = 'affidamento' then v_temp := wt;
    elsif v_kind in ('consumo', 'rientro') then v_temp := wf;
    end if;
    if v_temp.id is not null and not public.can_access_warehouse(v_temp.id) then
      perform public._fail('EC_PERMESSO', format('%s: puoi usare solo i magazzini temporanei di cui sei responsabile o dei tuoi cantieri', v_label));
    end if;
    if v_site is not null and not public.can_access_site(v_site) then
      perform public._fail('EC_PERMESSO', 'non hai accesso a questo cantiere');
    end if;
  end if;

  -- Righe senza testata con le stesse chiavi: stato incoerente, meglio fermarsi.
  if exists (select 1 from public.stock_movements m
             where m.organization_id = v_org and m.operation_key = any(
               array(select v_key || ':line:' || g from generate_series(1, v_n) g))) then
    perform public._fail('EC_CHIAVE', 'righe dell''operazione già presenti: ricarica la pagina e controlla i movimenti');
  end if;

  perform public._lock_products(v_org, v_products);

  -- Testata e righe nella stessa transazione: tutto o niente.
  v_number := public.next_document_number(v_org, 'operazioni', 'MOV');
  begin
    insert into public.stock_operations (
      organization_id, number, kind, from_warehouse_id, to_warehouse_id, site_id, supplier_id, employee_id,
      plate_snapshot, note, reason, document_ref, user_id, operation_key, occurred_at, client_recorded_at
    ) values (
      v_org, v_number, v_kind, v_from, v_to, v_site, v_supplier, v_employee,
      case when wf.kind = 'furgone' then wf.plate when wt.kind = 'furgone' then wt.plate end,
      v_note, v_reason, v_docref, public.auth_profile_id(), v_key, now(), v_client_at
    ) returning id into v_op_id;
  exception when unique_violation then
    perform public._fail('EC_CHIAVE', 'duplicato: operazione già registrata. Ricarica la pagina e controlla i movimenti');
  end;

  for i in 1 .. v_n loop
    v_mv := public._post_movement(v_org, jsonb_build_object(
      'product_id', v_products[i], 'quantity', v_qtys[i], 'type', public._operation_movement_type(v_kind),
      'from_warehouse_id', v_from, 'to_warehouse_id', v_to, 'site_id', v_site,
      'supplier_id', v_supplier, 'employee_id', v_employee, 'operation_id', v_op_id,
      'reason', coalesce(nullif(v_reason, ''), nullif(v_note, ''), v_label || ' ' || v_number),
      'document_ref', coalesce(nullif(v_docref, ''), v_number),
      'source_type', 'operazione', 'source_id', v_op_id,
      'operation_key', v_key || ':line:' || i,
      'client_recorded_at', v_client_at));
  end loop;

  perform public.write_audit(v_org, 'magazzino.operazione', 'stock_operation', v_op_id,
                             format('%s %s: %s %s', v_label, v_number, v_n, case when v_n = 1 then 'articolo' else 'articoli' end));
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'seq', m.seq, 'product_id', m.product_id, 'quantity', m.quantity) order by m.seq), '[]'::jsonb)
    into v_result from public.stock_movements m where m.operation_id = v_op_id;
  return jsonb_build_object('id', v_op_id, 'number', v_number, 'duplicate', false, 'movements', v_result);
end $$;

-- -----------------------------------------------------------------------------
-- Anagrafica dei magazzini (solo titolare, permesso warehouses.manage)
-- -----------------------------------------------------------------------------

create or replace function public._require_admin() returns void
language plpgsql set search_path = public as $$
begin
  if public.auth_org_id() is null or not public.has_role('admin') then
    perform public._fail('EC_PERMESSO', 'solo il titolare gestisce magazzini e ubicazioni');
  end if;
end $$;

create or replace function public._active_employee(p_org uuid, p_employee uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  e public.employees;
begin
  select * into e from public.employees where id = p_employee and organization_id = p_org;
  if not found then
    perform public._fail('EC_DATI', 'responsabile non trovato: scegli una persona dall''elenco');
  end if;
  if e.status = 'non_attivo' then
    perform public._fail('EC_STATO', format('%s %s non è attivo: scegli un altro responsabile', e.first_name, e.last_name));
  end if;
end $$;

-- p_warehouse: { name, code, address, kind, responsible_employee_id, plate, site_id, equipment_id }
create or replace function public.create_warehouse(p_warehouse jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_org   uuid := public.auth_org_id();
  v_kind  text := p_warehouse->>'kind';
  v_name  text := trim(coalesce(p_warehouse->>'name', ''));
  v_code  text := upper(trim(coalesce(p_warehouse->>'code', '')));
  v_plate text := nullif(upper(regexp_replace(coalesce(p_warehouse->>'plate', ''), '\s+', '', 'g')), '');
  v_resp  uuid := public._as_uuid(p_warehouse->>'responsible_employee_id', 'Responsabile');
  v_site  uuid := public._as_uuid(p_warehouse->>'site_id', 'Cantiere');
  v_eq    uuid := public._as_uuid(p_warehouse->>'equipment_id', 'Mezzo');
  v_perm  boolean;
  s       public.sites;
  eq      public.equipment;
  v_id    uuid;
begin
  perform public._require_admin();
  if v_kind is null or v_kind not in ('principale', 'deposito', 'furgone', 'squadra', 'cantiere') then
    perform public._fail('EC_DATI', 'tipo di magazzino non valido');
  end if;
  v_perm := v_kind in ('principale', 'deposito');
  if length(v_name) = 0 or length(v_name) > 80 then perform public._fail('EC_DATI', 'nome: da 1 a 80 caratteri'); end if;
  if v_code !~ '^[A-Z0-9-]{1,20}$' then perform public._fail('EC_DATI', 'codice: solo lettere, numeri e trattini (massimo 20)'); end if;
  if exists (select 1 from public.warehouses where organization_id = v_org and upper(code) = v_code) then
    perform public._fail('EC_DATI', format('il codice %s è già usato da un altro magazzino', v_code));
  end if;
  if exists (select 1 from public.warehouses where organization_id = v_org and active and lower(trim(name)) = lower(v_name)) then
    perform public._fail('EC_DATI', format('esiste già un magazzino aperto con il nome «%s»', v_name));
  end if;
  if v_kind = 'principale' and exists (select 1 from public.warehouses where organization_id = v_org and active and kind = 'principale') then
    perform public._fail('EC_DATI', 'esiste già un magazzino principale: crea un deposito');
  end if;
  if not v_perm and v_resp is null then perform public._fail('EC_DATI', 'magazzino temporaneo: indica il responsabile'); end if;
  if v_resp is not null then perform public._active_employee(v_org, v_resp); end if;
  if v_kind <> 'furgone' and v_plate is not null then perform public._fail('EC_DATI', 'la targa si indica solo per i furgoni'); end if;
  if v_kind <> 'furgone' and v_eq is not null then perform public._fail('EC_DATI', 'il collegamento a un mezzo si indica solo per i furgoni'); end if;
  if v_plate is not null and v_plate !~ '^[A-Z0-9]{5,10}$' then perform public._fail('EC_DATI', 'targa: da 5 a 10 lettere e numeri'); end if;
  if v_eq is not null then
    select * into eq from public.equipment where id = v_eq and organization_id = v_org;
    if not found then perform public._fail('EC_DATI', 'mezzo non trovato'); end if;
    if eq.category <> 'veicoli' then perform public._fail('EC_DATI', format('%s non è un veicolo: scegli un mezzo della categoria Veicoli', eq.name)); end if;
    if exists (select 1 from public.warehouses where organization_id = v_org and active and equipment_id = v_eq) then
      perform public._fail('EC_DATI', format('%s è già collegato a un altro magazzino', eq.name));
    end if;
  end if;
  if v_plate is not null and exists (select 1 from public.warehouses where organization_id = v_org and active and plate = v_plate) then
    perform public._fail('EC_DATI', format('la targa %s è già usata da un altro furgone', v_plate));
  end if;
  if v_perm and v_site is not null then perform public._fail('EC_DATI', 'un magazzino fisso non è legato a un cantiere'); end if;
  if v_kind = 'cantiere' and v_site is null then perform public._fail('EC_DATI', 'magazzino di cantiere: indica il cantiere'); end if;
  if v_site is not null then
    select * into s from public.sites where id = v_site and organization_id = v_org;
    if not found or s.deleted_at is not null then perform public._fail('EC_DATI', 'seleziona un cantiere valido'); end if;
    if s.status = 'archiviato' then perform public._fail('EC_STATO', 'il cantiere è archiviato: non puoi aprire un magazzino'); end if;
    if v_kind = 'cantiere' and exists (select 1 from public.warehouses where organization_id = v_org and active and kind = 'cantiere' and site_id = v_site) then
      perform public._fail('EC_DATI', format('%s ha già un magazzino di cantiere aperto', s.name));
    end if;
  end if;

  insert into public.warehouses (organization_id, name, code, address, is_main, kind, responsible_employee_id, plate, site_id, equipment_id)
  values (v_org, v_name, v_code, left(trim(coalesce(p_warehouse->>'address', '')), 200), v_kind = 'principale', v_kind,
          v_resp, v_plate, case when v_perm then null else v_site end, v_eq)
  returning id into v_id;
  perform public.write_audit(v_org, 'magazzino.creato', 'warehouse', v_id, format('Creato il magazzino %s – %s', v_code, v_name));
  return v_id;
end $$;

-- Chiude un magazzino solo a giacenza zero. Il principale non si chiude.
-- Restituisce true se era già chiuso (ripetizione innocua).
create or replace function public.close_warehouse(p_warehouse uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_org       uuid := public.auth_org_id();
  w           public.warehouses;
  v_remaining integer;
begin
  -- Stesso lock dei movimenti: nessun movimento può entrare mentre si controlla la giacenza.
  perform pg_advisory_xact_lock(hashtext('mov:' || coalesce(public.auth_org_id()::text, '')));
  perform public._require_admin();
  select * into w from public.warehouses where id = p_warehouse and organization_id = v_org for update;
  if not found then perform public._fail('EC_DATI', 'magazzino non trovato'); end if;
  if not w.active then return true; end if;
  if w.kind = 'principale' then perform public._fail('EC_STATO', 'il magazzino principale non si può chiudere'); end if;
  select count(*) into v_remaining from (
    select product_id, sum(q) as q from (
      select product_id, quantity as q from public.stock_movements where to_warehouse_id = w.id
      union all
      select product_id, -quantity from public.stock_movements where from_warehouse_id = w.id) x
    group by product_id having sum(q) <> 0) y;
  if v_remaining > 0 then
    perform public._fail('EC_STATO', format('non puoi chiudere %s: contiene ancora %s %s. Registra prima un rientro%s oppure una rettifica',
                                            w.name, v_remaining, case when v_remaining = 1 then 'articolo' else 'articoli' end,
                                            case when w.kind in ('principale', 'deposito') then ' o un trasferimento' else '' end));
  end if;
  update public.warehouses set active = false, closed_at = now() where id = w.id;
  perform public.write_audit(v_org, 'magazzino.chiuso', 'warehouse', w.id, format('Chiuso il magazzino %s – %s', w.code, w.name));
  return false;
end $$;

-- Cambia il responsabile; per i temporanei non può mancare. Scritto nell'audit.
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
  perform public.write_audit(v_org, 'magazzino.responsabile', 'warehouse', w.id, format('Cambiato il responsabile di %s', w.name),
                             jsonb_build_object('old', w.responsible_employee_id, 'new', p_employee));
end $$;

-- Ubicazione: al massimo due livelli, padre di primo livello nello stesso magazzino, nome unico tra fratelli.
create or replace function public.create_location(p_warehouse uuid, p_parent uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_name text := trim(coalesce(p_name, ''));
  w      public.warehouses;
  par    public.warehouse_locations;
  v_id   uuid;
begin
  perform public._require_admin();
  select * into w from public.warehouses where id = p_warehouse and organization_id = v_org;
  if not found then perform public._fail('EC_DATI', 'magazzino non trovato'); end if;
  if not w.active then perform public._fail('EC_STATO', format('%s è chiuso: non puoi modificarlo', w.name)); end if;
  if length(v_name) = 0 or length(v_name) > 40 then perform public._fail('EC_DATI', 'nome: da 1 a 40 caratteri'); end if;
  if p_parent is not null then
    select * into par from public.warehouse_locations where id = p_parent and organization_id = v_org;
    if not found then perform public._fail('EC_DATI', 'ubicazione superiore non trovata'); end if;
    if par.warehouse_id <> w.id then perform public._fail('EC_DATI', 'l''ubicazione superiore appartiene a un altro magazzino'); end if;
    if par.parent_id is not null then perform public._fail('EC_DATI', 'puoi creare al massimo due livelli di ubicazione (es. «Scaffale A» › «A1»)'); end if;
    if not par.active then perform public._fail('EC_STATO', format('l''ubicazione «%s» non è attiva', par.name)); end if;
  end if;
  begin
    insert into public.warehouse_locations (organization_id, warehouse_id, parent_id, name)
    values (v_org, w.id, p_parent, v_name) returning id into v_id;
  exception when unique_violation then
    perform public._fail('EC_DATI', format('esiste già l''ubicazione «%s» allo stesso livello', v_name));
  end;
  return v_id;
end $$;

-- Ubicazione di un articolo in un magazzino (una sola); p_location null la toglie.
create or replace function public.set_product_location(p_product uuid, p_warehouse uuid, p_location uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.auth_org_id();
  w     public.warehouses;
  loc   public.warehouse_locations;
begin
  perform public._require_admin();
  if not exists (select 1 from public.products where id = p_product and organization_id = v_org) then
    perform public._fail('EC_DATI', 'articolo non trovato');
  end if;
  select * into w from public.warehouses where id = p_warehouse and organization_id = v_org;
  if not found then perform public._fail('EC_DATI', 'magazzino non trovato'); end if;
  if not w.active then perform public._fail('EC_STATO', format('%s è chiuso: non puoi modificarlo', w.name)); end if;
  if p_location is null then
    delete from public.product_locations where organization_id = v_org and product_id = p_product and warehouse_id = w.id;
    return;
  end if;
  select * into loc from public.warehouse_locations where id = p_location and organization_id = v_org;
  if not found then perform public._fail('EC_DATI', 'ubicazione non trovata'); end if;
  if loc.warehouse_id <> w.id then perform public._fail('EC_DATI', format('l''ubicazione «%s» non è in %s', loc.name, w.name)); end if;
  if not loc.active then perform public._fail('EC_STATO', format('l''ubicazione «%s» non è attiva', loc.name)); end if;
  insert into public.product_locations (organization_id, product_id, warehouse_id, location_id)
  values (v_org, p_product, w.id, loc.id)
  on conflict (organization_id, product_id, warehouse_id)
  do update set location_id = excluded.location_id, updated_at = now();
end $$;

-- -----------------------------------------------------------------------------
-- Privilegi
-- -----------------------------------------------------------------------------
revoke all on all functions in schema public from public, anon;
revoke all on function
  public._can_stock_operation(text, text), public._operation_label(text), public._operation_movement_type(text),
  public._site_warehouse(uuid, uuid), public._require_admin(), public._active_employee(uuid, uuid)
from authenticated;
grant execute on function
  public.register_stock_operation(jsonb),
  public.create_warehouse(jsonb),
  public.close_warehouse(uuid),
  public.set_warehouse_responsible(uuid, uuid),
  public.create_location(uuid, uuid, text),
  public.set_product_location(uuid, uuid, uuid)
to authenticated;
