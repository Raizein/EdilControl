-- =============================================================================
-- EDILCONTROL — Sicurezza: funzioni di contesto, Row Level Security, Storage
-- -----------------------------------------------------------------------------
-- Principi:
-- * Nessun accesso tra organizzazioni: ogni policy filtra per auth_org_id().
-- * Il ruolo NON arriva dal browser: si legge da `profiles` tramite auth.uid().
-- * Le scritture critiche (movimenti di magazzino, invio/revisione rapportini,
--   consegne, ricevimenti, cambi di stato) NON hanno policy di INSERT/UPDATE
--   dirette: passano solo dalle funzioni RPC SECURITY DEFINER che validano tutto
--   in un'unica transazione (vedi 20261203000003_functions.sql).
-- * La chiave service_role non deve mai essere usata nel browser.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Funzioni di contesto (SECURITY DEFINER: leggono `profiles` senza ricorsione RLS)
-- -----------------------------------------------------------------------------

create or replace function public.auth_profile_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.profiles where user_id = auth.uid() and active
$$;

create or replace function public.auth_org_id() returns uuid
language sql stable security definer set search_path = public as $$
  select organization_id from public.profiles where user_id = auth.uid() and active
$$;

create or replace function public.auth_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where user_id = auth.uid() and active
$$;

create or replace function public.auth_employee_id() returns uuid
language sql stable security definer set search_path = public as $$
  select employee_id from public.profiles where user_id = auth.uid() and active
$$;

create or replace function public.has_role(variadic roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.auth_role() = any(roles), false)
$$;

-- Accesso al cantiere: titolare = tutti i cantieri dell'organizzazione;
-- capocantiere = cantieri di cui è responsabile; operaio = cantiere assegnato.
create or replace function public.can_access_site(p_site uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.sites s
    join public.profiles p on p.user_id = auth.uid() and p.active
    where s.id = p_site
      and s.organization_id = p.organization_id
      and (
        p.role = 'admin'
        or (p.role = 'capocantiere' and s.foreman_id = p.employee_id)
        or (p.role = 'operaio' and exists (
              select 1 from public.employees e where e.id = p.employee_id and e.site_id = s.id))
      )
  )
$$;

revoke all on function public.auth_profile_id(), public.auth_org_id(), public.auth_role(),
  public.auth_employee_id(), public.can_access_site(uuid) from public, anon;
grant execute on function public.auth_profile_id(), public.auth_org_id(), public.auth_role(),
  public.auth_employee_id(), public.has_role(text[]), public.can_access_site(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Abilitazione RLS su tutte le tabelle applicative
-- -----------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array[
    'organizations','profiles','employees','sites','site_assignments','site_issues','activities',
    'warehouses','suppliers','products','stock_movements','daily_reports','daily_report_incidents',
    'daily_report_workers','daily_report_works','daily_report_materials','photos',
    'material_requests','material_request_items','material_request_deliveries','material_request_delivery_lines',
    'purchase_orders','purchase_order_items','purchase_order_deliveries','purchase_order_delivery_lines',
    'procurement_events','equipment','equipment_assignments','documents','expenses',
    'notifications','notification_reads','audit_logs','document_counters'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- Organizzazione, profili, personale
-- -----------------------------------------------------------------------------

create policy org_select on public.organizations for select to authenticated
  using (id = public.auth_org_id());
create policy org_update on public.organizations for update to authenticated
  using (id = public.auth_org_id() and public.has_role('admin'))
  with check (id = public.auth_org_id());

create policy profiles_select on public.profiles for select to authenticated
  using (organization_id = public.auth_org_id());
create policy profiles_admin_write on public.profiles for all to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));

create policy employees_select on public.employees for select to authenticated
  using (organization_id = public.auth_org_id()
         and (public.has_role('admin','capocantiere') or id = public.auth_employee_id()));
create policy employees_admin_write on public.employees for all to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));

create policy site_assignments_select on public.site_assignments for select to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin','capocantiere'));
create policy site_assignments_admin_write on public.site_assignments for all to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));

-- -----------------------------------------------------------------------------
-- Cantieri, segnalazioni, attività
-- -----------------------------------------------------------------------------

create policy sites_select on public.sites for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_site(id));
-- Anagrafica: solo titolare. Stato/avanzamento del capocantiere: RPC update_site_status.
create policy sites_admin_write on public.sites for all to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));

create policy site_issues_select on public.site_issues for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_site(site_id));
create policy site_issues_insert on public.site_issues for insert to authenticated
  with check (organization_id = public.auth_org_id() and public.can_access_site(site_id)
              and reported_by = public.auth_profile_id() and status = 'aperta');
create policy site_issues_resolve on public.site_issues for update to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_site(site_id)
         and public.has_role('admin','capocantiere'))
  with check (organization_id = public.auth_org_id());

create policy activities_select on public.activities for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_site(site_id));
-- Gli operai aggiornano l'avanzamento solo tramite RPC update_activity_progress.
create policy activities_manage on public.activities for all to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin','capocantiere')
         and public.can_access_site(site_id))
  with check (organization_id = public.auth_org_id() and public.has_role('admin','capocantiere')
              and public.can_access_site(site_id));

-- -----------------------------------------------------------------------------
-- Magazzino, fornitori
-- -----------------------------------------------------------------------------

create policy warehouses_select on public.warehouses for select to authenticated
  using (organization_id = public.auth_org_id());
create policy warehouses_admin_write on public.warehouses for all to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));

create policy products_select on public.products for select to authenticated
  using (organization_id = public.auth_org_id());
create policy products_admin_write on public.products for all to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));

create policy suppliers_select on public.suppliers for select to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy suppliers_admin_write on public.suppliers for all to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));

-- Movimenti: SOLO lettura. Nessuna policy di insert/update/delete: si scrive
-- esclusivamente con le RPC transazionali (controllo giacenza + idempotenza).
create policy stock_movements_select on public.stock_movements for select to authenticated
  using (organization_id = public.auth_org_id()
         and (public.has_role('admin','capocantiere')
              or (site_id is not null and public.can_access_site(site_id))));

-- -----------------------------------------------------------------------------
-- Rapportini
-- -----------------------------------------------------------------------------

create policy daily_reports_select on public.daily_reports for select to authenticated
  using (organization_id = public.auth_org_id()
         and public.has_role('admin','capocantiere')
         and public.can_access_site(site_id)
         and (status <> 'bozza' or author_id = public.auth_profile_id() or public.has_role('admin')));
create policy daily_reports_insert on public.daily_reports for insert to authenticated
  with check (organization_id = public.auth_org_id() and public.has_role('admin','capocantiere')
              and public.can_access_site(site_id) and author_id = public.auth_profile_id()
              and status = 'bozza' and submitted_at is null and reviewed_by is null);
-- Modifica solo delle proprie bozze/respinti; i cambi di stato passano dalle RPC.
create policy daily_reports_update_draft on public.daily_reports for update to authenticated
  using (organization_id = public.auth_org_id() and author_id = public.auth_profile_id()
         and status in ('bozza','respinto'))
  with check (organization_id = public.auth_org_id() and author_id = public.auth_profile_id()
              and status in ('bozza','respinto') and public.can_access_site(site_id));
create policy daily_reports_delete_draft on public.daily_reports for delete to authenticated
  using (organization_id = public.auth_org_id() and author_id = public.auth_profile_id() and status = 'bozza');

-- Righe figlie: visibili se è visibile il rapportino; modificabili se è una bozza propria.
create or replace function public.can_edit_report(p_report uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.daily_reports r
                 where r.id = p_report and r.author_id = public.auth_profile_id()
                   and r.status in ('bozza','respinto'))
$$;
create or replace function public.can_view_report(p_report uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.daily_reports r
                 join public.profiles p on p.user_id = auth.uid() and p.active
                 where r.id = p_report and r.organization_id = p.organization_id
                   and p.role in ('admin','capocantiere') and public.can_access_site(r.site_id)
                   and (r.status <> 'bozza' or r.author_id = p.id or p.role = 'admin'))
$$;
grant execute on function public.can_edit_report(uuid), public.can_view_report(uuid) to authenticated;

create policy drw_select on public.daily_report_workers for select to authenticated using (public.can_view_report(report_id));
create policy drw_write on public.daily_report_workers for all to authenticated
  using (public.can_edit_report(report_id)) with check (public.can_edit_report(report_id) and organization_id = public.auth_org_id());

create policy drwk_select on public.daily_report_works for select to authenticated using (public.can_view_report(report_id));
create policy drwk_write on public.daily_report_works for all to authenticated
  using (public.can_edit_report(report_id)) with check (public.can_edit_report(report_id) and organization_id = public.auth_org_id());

create policy drm_select on public.daily_report_materials for select to authenticated using (public.can_view_report(report_id));
-- movement_id è impostato solo dalla RPC submit_daily_report; le righe già scaricate sono bloccate.
create policy drm_insert on public.daily_report_materials for insert to authenticated
  with check (public.can_edit_report(report_id) and organization_id = public.auth_org_id() and movement_id is null);
create policy drm_update on public.daily_report_materials for update to authenticated
  using (public.can_edit_report(report_id) and movement_id is null)
  with check (public.can_edit_report(report_id) and movement_id is null);
create policy drm_delete on public.daily_report_materials for delete to authenticated
  using (public.can_edit_report(report_id) and movement_id is null);

-- Infortuni: solo titolare e autore.
create policy dri_select on public.daily_report_incidents for select to authenticated
  using (organization_id = public.auth_org_id()
         and (public.has_role('admin')
              or exists (select 1 from public.daily_reports r where r.id = report_id and r.author_id = public.auth_profile_id())));
create policy dri_write on public.daily_report_incidents for all to authenticated
  using (public.can_edit_report(report_id))
  with check (public.can_edit_report(report_id) and organization_id = public.auth_org_id());

create policy photos_select on public.photos for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_site(site_id));
create policy photos_insert on public.photos for insert to authenticated
  with check (organization_id = public.auth_org_id() and public.can_access_site(site_id)
              and uploaded_by = public.auth_profile_id());
create policy photos_delete on public.photos for delete to authenticated
  using (organization_id = public.auth_org_id() and (public.has_role('admin') or uploaded_by = public.auth_profile_id()));

-- -----------------------------------------------------------------------------
-- Richieste e ordini
-- -----------------------------------------------------------------------------

create policy mr_select on public.material_requests for select to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin','capocantiere') and public.can_access_site(site_id));
create policy mr_insert on public.material_requests for insert to authenticated
  with check (organization_id = public.auth_org_id() and public.has_role('admin','capocantiere')
              and public.can_access_site(site_id) and requester_id = public.auth_profile_id() and status = 'in_attesa');
-- Approvazione/rifiuto: titolare. Annullamento: richiedente finché in attesa.
create policy mr_update on public.material_requests for update to authenticated
  using (organization_id = public.auth_org_id()
         and (public.has_role('admin') or (requester_id = public.auth_profile_id() and status = 'in_attesa')))
  with check (organization_id = public.auth_org_id()
              and (public.has_role('admin') or status in ('in_attesa','annullata')));

create policy mri_select on public.material_request_items for select to authenticated
  using (exists (select 1 from public.material_requests r where r.id = request_id));
create policy mri_write on public.material_request_items for all to authenticated
  using (organization_id = public.auth_org_id()
         and exists (select 1 from public.material_requests r where r.id = request_id
                     and (public.has_role('admin') or (r.requester_id = public.auth_profile_id() and r.status = 'in_attesa'))))
  with check (organization_id = public.auth_org_id());

create policy mrd_select on public.material_request_deliveries for select to authenticated
  using (exists (select 1 from public.material_requests r where r.id = request_id));
create policy mrdl_select on public.material_request_delivery_lines for select to authenticated
  using (exists (select 1 from public.material_request_deliveries d where d.id = delivery_id));

create policy po_admin on public.purchase_orders for all to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy poi_admin on public.purchase_order_items for all to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy pod_select on public.purchase_order_deliveries for select to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy podl_select on public.purchase_order_delivery_lines for select to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'));

create policy pe_select on public.procurement_events for select to authenticated
  using (organization_id = public.auth_org_id()
         and (public.has_role('admin')
              or (request_id is not null and exists (select 1 from public.material_requests r where r.id = request_id))));

-- -----------------------------------------------------------------------------
-- Mezzi, documenti, costi
-- -----------------------------------------------------------------------------

create policy equipment_select on public.equipment for select to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin','capocantiere'));
create policy equipment_admin_write on public.equipment for all to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));
create policy ea_select on public.equipment_assignments for select to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin','capocantiere'));
create policy ea_admin_write on public.equipment_assignments for all to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));

create policy documents_select on public.documents for select to authenticated
  using (organization_id = public.auth_org_id() and deleted_at is null
         and (public.has_role('admin')
              or (public.has_role('capocantiere') and site_id is not null and public.can_access_site(site_id))));
create policy documents_admin_write on public.documents for all to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));

create policy expenses_admin on public.expenses for all to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'))
  with check (organization_id = public.auth_org_id() and public.has_role('admin'));

-- -----------------------------------------------------------------------------
-- Notifiche e audit
-- -----------------------------------------------------------------------------

create policy notifications_select on public.notifications for select to authenticated
  using (organization_id = public.auth_org_id()
         and public.auth_role() = any(audience)
         and (site_id is null or public.can_access_site(site_id)));

create policy notification_reads_own on public.notification_reads for all to authenticated
  using (profile_id = public.auth_profile_id())
  with check (profile_id = public.auth_profile_id());

-- Audit: lettura per il titolare; scrittura solo da trigger/funzioni; mai update/delete.
create policy audit_select on public.audit_logs for select to authenticated
  using (organization_id = public.auth_org_id() and public.has_role('admin'));

-- document_counters: nessuna policy → accessibile solo da funzioni SECURITY DEFINER.

-- -----------------------------------------------------------------------------
-- Storage: bucket privati, percorso {organization_id}/{site_id | generale}/...
-- -----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('site-photos', 'site-photos', false, 5242880, array['image/jpeg','image/png','image/webp']),
  ('documents', 'documents', false, 10485760, array[
     'application/pdf','image/jpeg','image/png','image/webp',
     'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
     'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do nothing;

create or replace function public.storage_path_allowed(p_name text, p_bucket text) returns boolean
language sql stable security definer set search_path = public as $$
  select
    (storage.foldername(p_name))[1] = public.auth_org_id()::text
    and (
      public.has_role('admin')
      or (
        (storage.foldername(p_name))[2] ~ '^[0-9a-f-]{36}$'
        and public.can_access_site(((storage.foldername(p_name))[2])::uuid)
        and (p_bucket = 'site-photos' or public.has_role('capocantiere'))
      )
    )
$$;
grant execute on function public.storage_path_allowed(text, text) to authenticated;

create policy storage_select on storage.objects for select to authenticated
  using (bucket_id in ('site-photos','documents') and public.storage_path_allowed(name, bucket_id));
create policy storage_insert on storage.objects for insert to authenticated
  with check (
    (bucket_id = 'site-photos' and public.storage_path_allowed(name, bucket_id))
    or (bucket_id = 'documents' and public.has_role('admin') and public.storage_path_allowed(name, bucket_id))
  );
create policy storage_delete on storage.objects for delete to authenticated
  using (bucket_id in ('site-photos','documents') and public.has_role('admin') and public.storage_path_allowed(name, bucket_id));
