-- =============================================================================
-- 0031 · Perimetro del capocantiere: magazzini fissi, movimenti, scorta minima
-- =============================================================================
-- Regole (il titolare vede tutto come prima, l'operaio non cambia):
--   1. can_access_warehouse: il capocantiere non vede più né il principale né i depositi.
--      Vede solo i magazzini di cantiere dei suoi cantieri e i furgoni/squadre di cui è
--      responsabile o membro (0030) o che stanno sui suoi cantieri. Le giacenze
--      (stock_levels), ubicazioni, conte e storico dei nomi seguono, perché usano la stessa
--      funzione.
--   2. can_see_movement: il capocantiere non vede i movimenti e le operazioni che toccano un
--      magazzino fisso (principale o deposito), neanche quelli dei suoi cantieri.
--   3. return_destinations(): per scegliere dove rendere il materiale (reso da cantiere,
--      rientro da furgone o squadra) il capocantiere riceve SOLO id, nome e tipo dei magazzini
--      fissi attivi. Nessuna giacenza, nessun prodotto. Il reso resta come prima:
--      register_stock_operation accetta solo un magazzino fisso come destinazione e registra
--      il movimento sul cantiere del capocantiere (can_access_site).
--   4. Scorta minima: products.min_stock non è più leggibile dalla tabella; il titolare la
--      legge con product_min_stock(). Gli avvisi «scorta bassa» erano già solo per il
--      titolare (0013).
-- Rollback: docs/rollback/0031_perimetro_capocantiere.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Visibilità dei magazzini
-- -----------------------------------------------------------------------------
create or replace function public.can_access_warehouse(p_warehouse uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.warehouses w
    join public.profiles p on p.user_id = auth.uid() and p.active
    where w.id = p_warehouse
      and w.organization_id = p.organization_id
      and (
        p.role = 'admin'
        or (p.role in ('capocantiere', 'operaio') and w.kind not in ('principale', 'deposito')
            and ((p.employee_id is not null and w.responsible_employee_id = p.employee_id)
                 or public._is_warehouse_member(w.id, p.employee_id)
                 or (w.site_id is not null and public.can_access_site(w.site_id))))
      )
  )
$$;

-- -----------------------------------------------------------------------------
-- 2. Movimenti
-- -----------------------------------------------------------------------------
-- Come la 0006, più: il capocantiere non vede ciò che tocca un magazzino fisso.
create or replace function public.can_see_movement(p_site uuid, p_from uuid, p_to uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.auth_role() is null then false
    when public.auth_role() = 'admin' then true
    when public.auth_role() = 'capocantiere'
         and exists (select 1 from public.warehouses w
                      where w.id in (p_from, p_to) and w.kind in ('principale', 'deposito')) then false
    else (p_site is null or public.can_access_site(p_site))
         and public._warehouse_visible(p_from)
         and public._warehouse_visible(p_to)
         and (p_site is not null
              or public.auth_role() = 'capocantiere'
              or exists (select 1 from public.warehouses w
                         where w.id in (p_from, p_to) and w.kind not in ('principale', 'deposito')))
  end
$$;

-- -----------------------------------------------------------------------------
-- 3. Destinazioni di reso e rientro: solo id, nome e tipo
-- -----------------------------------------------------------------------------
create or replace function public.return_destinations()
returns table (id uuid, name text, kind text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_org  uuid := public.auth_org_id();
  v_role text := public.auth_role();
begin
  if v_org is null or v_role is null
     or not (public._can_stock_operation(v_role, 'reso_cantiere') or public._can_stock_operation(v_role, 'rientro')) then
    perform public._fail('EC_PERMESSO', 'non puoi rendere materiale a un magazzino');
  end if;
  return query
    select w.id, w.name, w.kind from public.warehouses w
     where w.organization_id = v_org and w.active and w.kind in ('principale', 'deposito')
     order by (w.kind <> 'principale'), w.name;
end $$;

-- -----------------------------------------------------------------------------
-- 4. Scorta minima riservata al titolare
-- -----------------------------------------------------------------------------
revoke select (min_stock) on public.products from authenticated, anon;

create or replace function public.product_min_stock()
returns table (product_id uuid, min_stock numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role('admin') then
    perform public._fail('EC_PERMESSO', 'la scorta minima è riservata al titolare');
  end if;
  return query select p.id, p.min_stock::numeric from public.products p
               where p.organization_id = public.auth_org_id() order by p.id;
end $$;

-- -----------------------------------------------------------------------------
-- 5. Privilegi e controlli
-- -----------------------------------------------------------------------------
revoke all on function public.return_destinations(), public.product_min_stock() from public, anon;
grant execute on function public.return_destinations(), public.product_min_stock() to authenticated;

do $$
begin
  if has_column_privilege('authenticated', 'public.products', 'min_stock', 'select')
     or has_column_privilege('anon', 'public.products', 'min_stock', 'select') then
    raise exception '0031: products.min_stock ancora leggibile dalla tabella';
  end if;
  if not has_column_privilege('authenticated', 'public.products', 'name', 'select') then
    raise exception '0031: le altre colonne di products devono restare leggibili';
  end if;
end $$;
