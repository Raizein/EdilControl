-- =============================================================================
-- EDILCONTROL — Messa in sicurezza (correzioni della revisione tecnica)
-- -----------------------------------------------------------------------------
-- Non modifica dati: aggiunge vincoli, trigger di protezione, sostituisce policy
-- e ridefinisce i privilegi. Le policy permissive di PostgreSQL si combinano in
-- OR: ogni policy corretta viene ELIMINATA e ricreata, mai affiancata.
--
--  1. Contesto "privilegiato": le colonne di workflow (quantità consegnate,
--     stati, revisioni, numerazione) si modificano solo dentro le funzioni
--     SECURITY DEFINER (o da service_role / migrazioni), mai via API diretta.
--  2. material_request_items  (D1)   policy per ruolo/cantiere/stato + trigger.
--  3. material_requests       (D2)   colonne immutabili, transizioni di stato.
--  4. site_issues             (D3)   accesso al cantiere anche in scrittura.
--  5. daily_reports           (D4)   solo bozze; riapertura via RPC dedicata.
--  6. Integrità tra organizzazioni (D5): FK composite (organization_id, id).
--  7. Cancellazione organizzazioni (D6): vietata salvo consenso esplicito;
--     l'audit non genera più violazioni di FK durante le cascate.
--  8. Privilegi: grant espliciti e minimi ad `authenticated`, nulla ad `anon`.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Contesto privilegiato
-- -----------------------------------------------------------------------------
-- Vero quando il codice NON gira come ruolo API (authenticated/anon): dentro una
-- funzione SECURITY DEFINER current_user è il proprietario della funzione.
create or replace function public.is_privileged_context() returns boolean
language sql stable set search_path = public as $$
  select current_user not in ('authenticated', 'anon')
$$;

-- Numerazione: in inserimento diretto il numero è sempre assegnato dal sistema.
-- Nome "…_00_guard": i trigger BEFORE scattano in ordine alfabetico, quindi
-- questo precede "…_number".
create or replace function public.reset_document_number() returns trigger
language plpgsql set search_path = public as $$
begin
  if not public.is_privileged_context() then
    new.number := '';
  end if;
  return new;
end $$;

create trigger daily_reports_00_guard_number before insert on public.daily_reports
  for each row execute function public.reset_document_number();
create trigger material_requests_00_guard_number before insert on public.material_requests
  for each row execute function public.reset_document_number();
create trigger purchase_orders_00_guard_number before insert on public.purchase_orders
  for each row execute function public.reset_document_number();

-- -----------------------------------------------------------------------------
-- 2. Richieste materiali: testata (D2)
-- -----------------------------------------------------------------------------

drop policy if exists mr_insert on public.material_requests;
drop policy if exists mr_update on public.material_requests;

create policy mr_insert on public.material_requests for insert to authenticated
  with check (organization_id = public.auth_org_id()
              and public.has_role('admin','capocantiere')
              and public.can_access_site(site_id)
              and requester_id = public.auth_profile_id()
              and status = 'in_attesa'
              and purchase_order_id is null
              and rejection_reason = '');

-- Titolare: richieste della propria organizzazione.
-- Capocantiere: solo le proprie richieste, solo in attesa, solo sui cantieri accessibili.
create policy mr_update on public.material_requests for update to authenticated
  using (organization_id = public.auth_org_id()
         and public.can_access_site(site_id)
         and (public.has_role('admin')
              or (public.has_role('capocantiere') and requester_id = public.auth_profile_id() and status = 'in_attesa')))
  with check (organization_id = public.auth_org_id()
              and public.can_access_site(site_id)
              and (public.has_role('admin')
                   or (public.has_role('capocantiere') and requester_id = public.auth_profile_id()
                       and status in ('in_attesa','annullata'))));

create or replace function public.guard_material_request() returns trigger
language plpgsql set search_path = public as $$
declare
  v_admin boolean := public.has_role('admin');
begin
  if public.is_privileged_context() then
    return new;
  end if;
  -- Campi di identità: mai modificabili via API.
  if new.organization_id is distinct from old.organization_id
     or new.number is distinct from old.number
     or new.site_id is distinct from old.site_id
     or new.requester_id is distinct from old.requester_id
     or new.request_date is distinct from old.request_date
     or new.created_at is distinct from old.created_at then
    raise exception 'Richiesta materiali: cantiere, richiedente e numero non sono modificabili';
  end if;
  if not v_admin then
    if new.purchase_order_id is distinct from old.purchase_order_id
       or new.rejection_reason is distinct from old.rejection_reason then
      raise exception 'Richiesta materiali: campo riservato al titolare';
    end if;
    if new.status is distinct from old.status and not (old.status = 'in_attesa' and new.status = 'annullata') then
      raise exception 'Il richiedente può solo annullare una richiesta in attesa';
    end if;
  elsif new.status is distinct from old.status
        and (old.status, new.status) not in (
          ('in_attesa','approvata'), ('in_attesa','rifiutata'), ('in_attesa','annullata'),
          ('approvata','in_ordine'), ('approvata','annullata'), ('in_ordine','annullata')) then
    -- Consegne (parziali/totali) solo tramite deliver_material_request.
    raise exception 'Cambio di stato non consentito: % → %', old.status, new.status;
  end if;
  return new;
end $$;

create trigger material_requests_00_guard before update on public.material_requests
  for each row execute function public.guard_material_request();

-- -----------------------------------------------------------------------------
-- 3. Richieste materiali: righe (D1)
-- -----------------------------------------------------------------------------

drop policy if exists mri_write on public.material_request_items;

-- Condizione comune: la richiesta padre è modificabile dall'utente corrente.
--   titolare     → richiesta in attesa o approvata (approvazione delle quantità);
--   capocantiere → propria richiesta, in attesa, su un cantiere accessibile;
--   operaio      → mai.
create or replace function public.can_edit_request_items(p_request uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.material_requests r
    where r.id = p_request
      and r.organization_id = public.auth_org_id()
      and public.can_access_site(r.site_id)
      and (
        (public.has_role('admin') and r.status in ('in_attesa','approvata'))
        or (public.has_role('capocantiere') and r.requester_id = public.auth_profile_id() and r.status = 'in_attesa')
      )
  )
$$;

create policy mri_insert on public.material_request_items for insert to authenticated
  with check (organization_id = public.auth_org_id() and public.can_edit_request_items(request_id));
create policy mri_update on public.material_request_items for update to authenticated
  using (organization_id = public.auth_org_id() and public.can_edit_request_items(request_id))
  with check (organization_id = public.auth_org_id() and public.can_edit_request_items(request_id));
create policy mri_delete on public.material_request_items for delete to authenticated
  using (organization_id = public.auth_org_id() and public.can_edit_request_items(request_id));

create or replace function public.guard_material_request_item() returns trigger
language plpgsql set search_path = public as $$
begin
  if public.is_privileged_context() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.quantity_delivered <> 0 then
      raise exception 'La quantità consegnata si registra solo con la consegna';
    end if;
    if new.quantity_approved is not null and not public.has_role('admin') then
      raise exception 'Solo il titolare approva le quantità';
    end if;
    return new;
  end if;
  if new.request_id is distinct from old.request_id or new.organization_id is distinct from old.organization_id then
    raise exception 'Riga di richiesta: richiesta di appartenenza non modificabile';
  end if;
  if new.quantity_delivered is distinct from old.quantity_delivered then
    raise exception 'La quantità consegnata si registra solo con la consegna';
  end if;
  if new.quantity_approved is distinct from old.quantity_approved and not public.has_role('admin') then
    raise exception 'Solo il titolare approva le quantità';
  end if;
  return new;
end $$;

create trigger material_request_items_00_guard before insert or update on public.material_request_items
  for each row execute function public.guard_material_request_item();

-- -----------------------------------------------------------------------------
-- 4. Ordini di acquisto: quantità ricevute e stati di consegna solo da RPC
-- -----------------------------------------------------------------------------

create or replace function public.guard_purchase_order() returns trigger
language plpgsql set search_path = public as $$
begin
  if public.is_privileged_context() then
    return new;
  end if;
  if tg_op = 'UPDATE' and (new.number is distinct from old.number or new.organization_id is distinct from old.organization_id) then
    raise exception 'Ordine: numero e organizzazione non modificabili';
  end if;
  if new.status in ('parzialmente_consegnato','consegnato')
     and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    raise exception 'Lo stato di consegna si imposta solo con il ricevimento merce';
  end if;
  return new;
end $$;
create trigger purchase_orders_00_guard before insert or update on public.purchase_orders
  for each row execute function public.guard_purchase_order();

create or replace function public.guard_purchase_order_item() returns trigger
language plpgsql set search_path = public as $$
begin
  if public.is_privileged_context() then
    return new;
  end if;
  if (tg_op = 'INSERT' and new.quantity_received <> 0)
     or (tg_op = 'UPDATE' and new.quantity_received is distinct from old.quantity_received) then
    raise exception 'La quantità ricevuta si registra solo con il ricevimento merce';
  end if;
  if tg_op = 'UPDATE' and (new.order_id is distinct from old.order_id or new.organization_id is distinct from old.organization_id) then
    raise exception 'Riga d''ordine: ordine di appartenenza non modificabile';
  end if;
  return new;
end $$;
create trigger purchase_order_items_00_guard before insert or update on public.purchase_order_items
  for each row execute function public.guard_purchase_order_item();

-- -----------------------------------------------------------------------------
-- 5. Segnalazioni di cantiere (D3)
-- -----------------------------------------------------------------------------

drop policy if exists site_issues_resolve on public.site_issues;

create policy site_issues_resolve on public.site_issues for update to authenticated
  using (organization_id = public.auth_org_id()
         and public.has_role('admin','capocantiere')
         and public.can_access_site(site_id))
  with check (organization_id = public.auth_org_id()
              and public.has_role('admin','capocantiere')
              and public.can_access_site(site_id));

create or replace function public.guard_site_issue() returns trigger
language plpgsql set search_path = public as $$
begin
  if public.is_privileged_context() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.resolved_at := null;
    new.resolved_by := null;
    new.resolution_note := '';
    return new;
  end if;
  if new.organization_id is distinct from old.organization_id
     or new.site_id is distinct from old.site_id
     or new.reported_by is distinct from old.reported_by
     or new.report_id is distinct from old.report_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Segnalazione: cantiere, autore e origine non sono modificabili';
  end if;
  -- Chi risolve e quando lo stabilisce il sistema, non il client.
  if new.status = 'risolta' and old.status <> 'risolta' then
    new.resolved_by := public.auth_profile_id();
    new.resolved_at := now();
  elsif new.status = 'aperta' then
    new.resolved_by := null;
    new.resolved_at := null;
  else
    new.resolved_by := old.resolved_by;
    new.resolved_at := old.resolved_at;
  end if;
  return new;
end $$;
create trigger site_issues_00_guard before insert or update on public.site_issues
  for each row execute function public.guard_site_issue();

-- -----------------------------------------------------------------------------
-- 6. Rapportini (D4)
-- -----------------------------------------------------------------------------

-- Righe figlie (operai, lavorazioni, materiali, infortuni) modificabili solo
-- finché il rapportino è una bozza dell'utente corrente.
create or replace function public.can_edit_report(p_report uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.daily_reports r
                 where r.id = p_report
                   and r.organization_id = public.auth_org_id()
                   and r.author_id = public.auth_profile_id()
                   and r.status = 'bozza')
$$;

drop policy if exists daily_reports_insert on public.daily_reports;
drop policy if exists daily_reports_update_draft on public.daily_reports;
drop policy if exists daily_reports_delete_draft on public.daily_reports;

create policy daily_reports_insert on public.daily_reports for insert to authenticated
  with check (organization_id = public.auth_org_id() and public.has_role('admin','capocantiere')
              and public.can_access_site(site_id) and author_id = public.auth_profile_id()
              and status = 'bozza' and submitted_at is null and reviewed_by is null
              and reviewed_at is null and rejection_reason = '');
create policy daily_reports_update_draft on public.daily_reports for update to authenticated
  using (organization_id = public.auth_org_id() and author_id = public.auth_profile_id()
         and status = 'bozza')
  with check (organization_id = public.auth_org_id() and author_id = public.auth_profile_id()
              and status = 'bozza' and public.can_access_site(site_id));
create policy daily_reports_delete_draft on public.daily_reports for delete to authenticated
  using (organization_id = public.auth_org_id() and author_id = public.auth_profile_id() and status = 'bozza');

create or replace function public.guard_daily_report() returns trigger
language plpgsql set search_path = public as $$
begin
  if public.is_privileged_context() then
    return new;
  end if;
  -- Stato, revisione e numero cambiano solo con submit/review/reopen (RPC).
  if new.organization_id is distinct from old.organization_id
     or new.number is distinct from old.number
     or new.author_id is distinct from old.author_id
     or new.status is distinct from old.status
     or new.submitted_at is distinct from old.submitted_at
     or new.reviewed_at is distinct from old.reviewed_at
     or new.reviewed_by is distinct from old.reviewed_by
     or new.rejection_reason is distinct from old.rejection_reason
     or new.created_at is distinct from old.created_at then
    raise exception 'Rapportino: stato, revisione e numero si modificano solo tramite invio e revisione';
  end if;
  return new;
end $$;
create trigger daily_reports_00_guard before update on public.daily_reports
  for each row execute function public.guard_daily_report();

-- Riapertura di un rapportino respinto: torna bozza dell'autore per la correzione.
create or replace function public.reopen_daily_report(p_report uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.daily_reports;
begin
  select * into r from public.daily_reports
   where id = p_report and organization_id = public.auth_org_id() for update;
  if not found then
    raise exception 'Rapportino non trovato';
  end if;
  if r.author_id is distinct from public.auth_profile_id() then
    raise exception 'Solo l''autore può riaprire il rapportino';
  end if;
  if r.status <> 'respinto' then
    raise exception 'Si possono riaprire solo i rapportini respinti';
  end if;
  if not public.can_access_site(r.site_id) then
    raise exception 'Cantiere non accessibile';
  end if;
  update public.daily_reports set status = 'bozza' where id = r.id;
  perform public.write_audit(r.organization_id, 'rapportino.riaperto', 'daily_report', r.id,
                             format('Riaperto il rapportino %s', r.number));
end $$;

-- -----------------------------------------------------------------------------
-- 7. Notifiche lette: solo notifiche visibili all'utente
-- -----------------------------------------------------------------------------

drop policy if exists notification_reads_own on public.notification_reads;
create policy notification_reads_own on public.notification_reads for all to authenticated
  using (profile_id = public.auth_profile_id())
  with check (profile_id = public.auth_profile_id()
              -- la sottoquery è soggetta alla RLS di notifications
              and exists (select 1 from public.notifications n where n.id = notification_id));

-- -----------------------------------------------------------------------------
-- 8. Integrità tra organizzazioni (D5): FK composite (organization_id, id)
-- -----------------------------------------------------------------------------
-- Le FK semplici restano (con le loro azioni on delete); quelle composite, in
-- NO ACTION, verificano a fine istruzione che la riga collegata sia della stessa
-- organizzazione. Con colonna nulla (MATCH SIMPLE) non scattano.

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles','employees','sites','site_issues','activities','warehouses','suppliers','products',
    'stock_movements','daily_reports','material_requests','material_request_items',
    'material_request_deliveries','purchase_orders','purchase_order_items','purchase_order_deliveries',
    'equipment','notifications'
  ] loop
    execute format('alter table public.%I add constraint %I unique (organization_id, id)', t, t || '_org_id_key');
  end loop;
end $$;

do $$
declare
  fk text[];
begin
  -- {tabella, colonna, tabella referenziata}
  foreach fk slice 1 in array array[
    ['profiles','employee_id','employees'],
    ['employees','site_id','sites'],
    ['sites','foreman_id','employees'],
    ['site_assignments','employee_id','employees'],
    ['site_assignments','site_id','sites'],
    ['site_assignments','created_by','profiles'],
    ['site_issues','site_id','sites'],
    ['site_issues','reported_by','profiles'],
    ['site_issues','resolved_by','profiles'],
    ['site_issues','report_id','daily_reports'],
    ['activities','site_id','sites'],
    ['activities','assignee_id','employees'],
    ['products','supplier_id','suppliers'],
    ['stock_movements','product_id','products'],
    ['stock_movements','user_id','profiles'],
    ['stock_movements','from_warehouse_id','warehouses'],
    ['stock_movements','to_warehouse_id','warehouses'],
    ['stock_movements','site_id','sites'],
    ['stock_movements','supplier_id','suppliers'],
    ['daily_reports','site_id','sites'],
    ['daily_reports','author_id','profiles'],
    ['daily_reports','reviewed_by','profiles'],
    ['daily_report_incidents','report_id','daily_reports'],
    ['daily_report_workers','report_id','daily_reports'],
    ['daily_report_workers','employee_id','employees'],
    ['daily_report_works','report_id','daily_reports'],
    ['daily_report_works','activity_id','activities'],
    ['daily_report_materials','report_id','daily_reports'],
    ['daily_report_materials','product_id','products'],
    ['daily_report_materials','warehouse_id','warehouses'],
    ['daily_report_materials','movement_id','stock_movements'],
    ['photos','site_id','sites'],
    ['photos','report_id','daily_reports'],
    ['photos','issue_id','site_issues'],
    ['photos','uploaded_by','profiles'],
    ['material_requests','site_id','sites'],
    ['material_requests','requester_id','profiles'],
    ['material_requests','purchase_order_id','purchase_orders'],
    ['material_request_items','request_id','material_requests'],
    ['material_request_items','product_id','products'],
    ['material_request_deliveries','request_id','material_requests'],
    ['material_request_deliveries','warehouse_id','warehouses'],
    ['material_request_deliveries','user_id','profiles'],
    ['material_request_delivery_lines','delivery_id','material_request_deliveries'],
    ['material_request_delivery_lines','item_id','material_request_items'],
    ['material_request_delivery_lines','movement_id','stock_movements'],
    ['purchase_orders','supplier_id','suppliers'],
    ['purchase_orders','site_id','sites'],
    ['purchase_orders','request_id','material_requests'],
    ['purchase_orders','created_by','profiles'],
    ['purchase_order_items','order_id','purchase_orders'],
    ['purchase_order_items','product_id','products'],
    ['purchase_order_deliveries','order_id','purchase_orders'],
    ['purchase_order_deliveries','warehouse_id','warehouses'],
    ['purchase_order_deliveries','user_id','profiles'],
    ['purchase_order_delivery_lines','delivery_id','purchase_order_deliveries'],
    ['purchase_order_delivery_lines','item_id','purchase_order_items'],
    ['purchase_order_delivery_lines','movement_id','stock_movements'],
    ['procurement_events','request_id','material_requests'],
    ['procurement_events','order_id','purchase_orders'],
    ['procurement_events','user_id','profiles'],
    ['equipment','site_id','sites'],
    ['equipment','responsible_id','employees'],
    ['equipment_assignments','equipment_id','equipment'],
    ['equipment_assignments','site_id','sites'],
    ['equipment_assignments','responsible_id','employees'],
    ['equipment_assignments','created_by','profiles'],
    ['documents','site_id','sites'],
    ['documents','author_id','profiles'],
    ['expenses','site_id','sites'],
    ['expenses','supplier_id','suppliers'],
    ['expenses','created_by','profiles'],
    ['notifications','site_id','sites'],
    ['audit_logs','profile_id','profiles']
  ] loop
    execute format(
      'alter table public.%I add constraint %I foreign key (organization_id, %I) references public.%I (organization_id, id)',
      fk[1], left(fk[1] || '_' || fk[2] || '_same_org', 63), fk[2], fk[3]);
  end loop;
end $$;

-- notification_reads non ha organization_id: stessa organizzazione verificata da trigger.
create or replace function public.guard_notification_read() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.notifications n join public.profiles p on p.id = new.profile_id
                 where n.id = new.notification_id and n.organization_id = p.organization_id) then
    raise exception 'Notifica e profilo appartengono a organizzazioni diverse';
  end if;
  return new;
end $$;
create trigger notification_reads_00_guard before insert or update on public.notification_reads
  for each row execute function public.guard_notification_read();

-- -----------------------------------------------------------------------------
-- 9. Cancellazione delle organizzazioni (D6)
-- -----------------------------------------------------------------------------
-- Comportamento esplicito: cancellare un'organizzazione elimina a cascata TUTTI
-- i suoi dati. È vietato salvo consenso esplicito nella stessa transazione:
--   begin;
--   select set_config('edilcontrol.allow_org_delete', 'on', true);
--   delete from public.organizations where id = '<uuid>';
--   commit;
-- Gli utenti dell'app non hanno comunque privilegio né policy di DELETE.
create or replace function public.guard_organization_delete() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('edilcontrol.allow_org_delete', true), '') <> 'on' then
    raise exception 'Cancellazione dell''organizzazione non consentita: elimina tutti i dati. Vedi 20261203000004_security_hardening.sql';
  end if;
  return old;
end $$;
create trigger organizations_00_guard_delete before delete on public.organizations
  for each row execute function public.guard_organization_delete();

-- Autore registrato nell'audit: il profilo corrente solo se appartiene alla stessa
-- organizzazione del dato (operazioni di servizio o di sistema → null).
create or replace function public.audit_actor(p_org uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.profiles where user_id = auth.uid() and active and organization_id = p_org
$$;

create or replace function public.write_audit(p_org uuid, p_action text, p_entity text, p_entity_id uuid, p_summary text, p_details jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_logs (organization_id, profile_id, action, entity_type, entity_id, summary, details)
  values (p_org, public.audit_actor(p_org), p_action, p_entity, p_entity_id, p_summary, p_details)
$$;

-- Audit: durante la cancellazione a cascata dell'organizzazione non si scrive
-- (la riga di audit punterebbe a un'organizzazione già eliminata → violazione FK).
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb;
  v_org uuid;
begin
  if current_setting('edilcontrol.seeding', true) = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then v_row := to_jsonb(old); else v_row := to_jsonb(new); end if;
  v_org := (v_row->>'organization_id')::uuid;
  -- Anche gli UPDATE generati dalle cascate (ON DELETE SET NULL) vanno ignorati.
  if not exists (select 1 from public.organizations where id = v_org) then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  insert into public.audit_logs (organization_id, profile_id, action, entity_type, entity_id, summary)
  values (v_org, public.audit_actor(v_org), lower(tg_op), tg_table_name,
          nullif(v_row->>'id', '')::uuid, format('%s %s', lower(tg_op), tg_table_name));
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

-- FK in RESTRICT verso tabelle cancellate nella stessa cascata (prodotti, magazzini,
-- cantieri, ...) bloccherebbero la cancellazione dell'organizzazione: diventano
-- NO ACTION, verificate a fine istruzione. Per le cancellazioni singole il
-- comportamento resta identico (la riga collegata impedisce l'eliminazione).
do $$
declare
  c record;
begin
  for c in
    select con.conname, rel.relname, pg_get_constraintdef(con.oid) as def
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace n on n.oid = rel.relnamespace
    where n.nspname = 'public' and con.contype = 'f' and con.confdeltype = 'r'
  loop
    execute format('alter table public.%I drop constraint %I', c.relname, c.conname);
    execute format('alter table public.%I add constraint %I %s', c.relname, c.conname,
                   replace(c.def, 'ON DELETE RESTRICT', ''));
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 10. Privilegi
-- -----------------------------------------------------------------------------
-- Si parte da zero e si concede a `authenticated` solo ciò che ha una policy.
-- `anon` non ha alcun privilegio sui dati. Le RLS restano il filtro su ogni riga.

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant usage on schema public to authenticated;

grant select, update                 on public.organizations to authenticated;
grant select, insert, update, delete on
  public.profiles, public.employees, public.site_assignments, public.sites, public.activities,
  public.warehouses, public.products, public.suppliers,
  public.daily_reports, public.daily_report_incidents, public.daily_report_workers,
  public.daily_report_works, public.daily_report_materials,
  public.material_request_items, public.purchase_orders, public.purchase_order_items,
  public.equipment, public.equipment_assignments, public.documents, public.expenses,
  public.notification_reads
to authenticated;
grant select, insert, update         on public.site_issues, public.material_requests to authenticated;
grant select, insert, delete         on public.photos to authenticated;
-- Sola lettura: scritte esclusivamente da funzioni SECURITY DEFINER.
grant select on
  public.stock_movements, public.material_request_deliveries, public.material_request_delivery_lines,
  public.purchase_order_deliveries, public.purchase_order_delivery_lines, public.procurement_events,
  public.notifications, public.audit_logs
to authenticated;
-- document_counters: nessun privilegio (solo next_document_number).

-- Funzioni: nessuna eseguibile da PUBLIC/anon; ad `authenticated` solo le RPC e
-- le funzioni usate nelle policy (che le valutano con i privilegi dell'utente).
revoke all on all functions in schema public from public, anon, authenticated;

grant execute on function
  public.auth_profile_id(), public.auth_org_id(), public.auth_role(), public.auth_employee_id(),
  public.has_role(text[]), public.can_access_site(uuid), public.can_edit_report(uuid),
  public.can_view_report(uuid), public.can_edit_request_items(uuid),
  public.storage_path_allowed(text, text), public.is_privileged_context()
to authenticated;

-- RPC (ciascuna verifica al suo interno ruolo, organizzazione e cantiere;
-- review/deliver/receive rifiutano chi non è titolare).
grant execute on function
  public.stock_levels(),
  public.register_stock_movement(jsonb),
  public.submit_daily_report(uuid),
  public.reopen_daily_report(uuid),
  public.review_daily_report(uuid, text, text),
  public.update_site_status(uuid, text, integer),
  public.update_activity_progress(uuid, text, integer, numeric),
  public.deliver_material_request(uuid, uuid, jsonb, text, text),
  public.receive_purchase_order(uuid, uuid, text, jsonb, text, text)
to authenticated;

-- Oggetti creati in futuro in `public` da questo ruolo: niente privilegi automatici
-- ad anon/authenticated (ogni nuova migrazione dovrà concederli esplicitamente).
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
