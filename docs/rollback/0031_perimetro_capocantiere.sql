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

-- GET /articoli torna con la scorta minima (versione 0027).
create or replace function public.api_v1_articoli(p_key text, p_after uuid default null, p_limit integer default 200)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a     jsonb := public._api_auth(p_key, 'read', 'GET /articoli');
  v_org uuid;
  v_lim integer := public._api_limit_arg(p_limit, 500);
  v_rows jsonb;
begin
  if not (a->>'ok')::boolean then return a->'response'; end if;
  v_org := (a->>'org')::uuid;
  select coalesce(jsonb_agg(r order by r->>'id'), '[]'::jsonb) into v_rows from (
    select jsonb_build_object('id', p.id, 'sku', p.sku, 'name', p.name, 'unit', p.unit,
             'category', coalesce(c.name, p.category), 'subcategory', sc.name,
             'min_stock', p.min_stock, 'active', p.active, 'updated_at', p.updated_at) r
      from public.products p
      left join public.product_categories c on c.id = p.category_id
      left join public.product_categories sc on sc.id = p.subcategory_id
     where p.organization_id = v_org and (p_after is null or p.id > p_after)
     order by p.id limit v_lim) x;
  perform public._api_log(v_org, (a->>'key_id')::uuid, 'GET /articoli', 200, null, null);
  return jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_rows,
    'next_cursor', case when jsonb_array_length(v_rows) = v_lim then v_rows->(v_lim - 1)->>'id' end));
end $$;

commit;
