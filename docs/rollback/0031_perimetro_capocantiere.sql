-- =============================================================================
-- Rollback della 0031 (perimetro del capocantiere)
-- =============================================================================
-- Da eseguire a mano SOLO se serve tornare alla 0030. Non è una migrazione.
-- Nessun dato nuovo: ripristina can_access_warehouse (0030), can_see_movement (0006) e
-- la lettura di products.min_stock; toglie return_destinations e product_min_stock.
-- =============================================================================
begin;
drop function if exists public.return_destinations();
drop function if exists public.product_min_stock();
grant select (min_stock) on public.products to authenticated;

-- Definizione della 0030 (copiata senza modifiche).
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
        or (p.role = 'capocantiere' and w.kind = 'deposito')
        or (p.role in ('capocantiere', 'operaio') and w.kind not in ('principale', 'deposito')
            and ((p.employee_id is not null and w.responsible_employee_id = p.employee_id)
                 or public._is_warehouse_member(w.id, p.employee_id)
                 or (w.site_id is not null and public.can_access_site(w.site_id))))
      )
  )
$$;

-- Definizione della 0006 (copiata senza modifiche).
create or replace function public.can_see_movement(p_site uuid, p_from uuid, p_to uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.auth_role() is null then false
    when public.auth_role() = 'admin' then true
    else (p_site is null or public.can_access_site(p_site))
         and public._warehouse_visible(p_from)
         and public._warehouse_visible(p_to)
         and (p_site is not null
              or public.auth_role() = 'capocantiere'
              or exists (select 1 from public.warehouses w
                         where w.id in (p_from, p_to) and w.kind not in ('principale', 'deposito')))
  end
$$;

commit;
