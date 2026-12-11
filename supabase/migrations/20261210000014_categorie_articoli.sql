-- =============================================================================
-- 0014 — Categorie e sottocategorie degli articoli (due livelli)
-- =============================================================================
-- Anagrafica `product_categories` con genitore (come warehouse_locations):
-- parent_id null = categoria principale, altrimenti sottocategoria. Gli articoli
-- ricevono due colonne facoltative, category_id e subcategory_id.
--
-- Solo aggiunte: la colonna storica products.category e il suo CHECK restano,
-- nessun dato esistente viene modificato, il registro dei movimenti non cambia.
-- Unica modifica a una colonna esistente: products.category riceve il default
-- 'varie', così i nuovi articoli non devono più sceglierla.
--
-- Una futura API per l'ERP espone entrambi i livelli: category_id/subcategory_id
-- sugli articoli e l'anagrafica (id, parent_id, name).
-- =============================================================================

create table public.product_categories (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  parent_id       uuid,
  name            text not null check (length(trim(name)) between 1 and 80),
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  constraint product_categories_org_id_key unique (organization_id, id),
  constraint product_categories_not_self check (parent_id is distinct from id),
  constraint product_categories_parent_same_org
    foreign key (organization_id, parent_id) references public.product_categories (organization_id, id)
);
-- Nome unico allo stesso livello (maiuscole e minuscole indifferenti); il nome
-- si salva com'è scritto, es. «PASSANTI a SIGILLO».
create unique index product_categories_sibling_name on public.product_categories
  (organization_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(trim(name)));

-- Al massimo due livelli; il genitore non si cambia.
create or replace function public.guard_product_category() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.parent_id is distinct from old.parent_id then
    raise exception using errcode = 'P0001', message = 'EC_DATI: la categoria superiore non si può cambiare';
  end if;
  if new.parent_id is not null
     and exists (select 1 from public.product_categories p where p.id = new.parent_id and p.parent_id is not null) then
    raise exception using errcode = 'P0001', message = 'EC_DATI: al massimo due livelli (categoria › sottocategoria)';
  end if;
  return new;
end $$;
create trigger product_categories_00_guard before insert or update on public.product_categories
  for each row execute function public.guard_product_category();

-- -----------------------------------------------------------------------------
-- Classificazione dell'articolo
-- -----------------------------------------------------------------------------
alter table public.products
  add column category_id    uuid,
  add column subcategory_id uuid,
  add constraint products_category_same_org
    foreign key (organization_id, category_id) references public.product_categories (organization_id, id),
  add constraint products_subcategory_same_org
    foreign key (organization_id, subcategory_id) references public.product_categories (organization_id, id),
  add constraint products_subcategory_needs_category
    check (subcategory_id is null or category_id is not null);
alter table public.products alter column category set default 'varie';

create index products_category_idx on public.products (category_id) where category_id is not null;
create index products_subcategory_idx on public.products (subcategory_id) where subcategory_id is not null;

-- category_id è una categoria principale; subcategory_id è figlia proprio di quella.
create or replace function public.guard_product_classification() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.category_id is not null
     and not exists (select 1 from public.product_categories c where c.id = new.category_id and c.parent_id is null) then
    raise exception using errcode = 'P0001', message = 'EC_DATI: la categoria indicata non è una categoria principale';
  end if;
  if new.subcategory_id is not null
     and not exists (select 1 from public.product_categories c where c.id = new.subcategory_id and c.parent_id = new.category_id) then
    raise exception using errcode = 'P0001', message = 'EC_DATI: la sottocategoria non appartiene alla categoria scelta';
  end if;
  return new;
end $$;
create trigger products_10_classification before insert or update of category_id, subcategory_id on public.products
  for each row execute function public.guard_product_classification();

-- -----------------------------------------------------------------------------
-- RLS e privilegi
-- -----------------------------------------------------------------------------
alter table public.product_categories enable row level security;
create policy product_categories_select on public.product_categories for select to authenticated
  using (organization_id = public.auth_org_id());

-- Scrittura solo da create_product_category (e import_initial_inventory, 0015).
revoke all on public.product_categories from public, anon, authenticated;
grant select (id, organization_id, parent_id, name, active, created_at) on public.product_categories to authenticated;

-- products: la lettura è per colonne (0006, costi riservati): le nuove vanno concesse.
grant select (category_id, subcategory_id) on public.products to authenticated;

create trigger product_categories_audit after insert or update or delete on public.product_categories
  for each row execute function public.audit_row();

-- -----------------------------------------------------------------------------
-- Creazione (titolare). Idempotente: se il nome esiste già allo stesso livello
-- (maiuscole indifferenti) restituisce l'id esistente.
-- -----------------------------------------------------------------------------
create or replace function public._ensure_product_category(p_org uuid, p_parent uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_name text := trim(coalesce(p_name, ''));
  par    public.product_categories;
  v_id   uuid;
begin
  if length(v_name) = 0 or length(v_name) > 80 then perform public._fail('EC_DATI', 'nome della categoria: da 1 a 80 caratteri'); end if;
  if p_parent is not null then
    select * into par from public.product_categories where id = p_parent and organization_id = p_org;
    if not found then perform public._fail('EC_DATI', 'categoria superiore non trovata'); end if;
    if par.parent_id is not null then perform public._fail('EC_DATI', 'al massimo due livelli (categoria › sottocategoria)'); end if;
  end if;
  select id into v_id from public.product_categories
  where organization_id = p_org
    and coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid)
        = coalesce(p_parent, '00000000-0000-0000-0000-000000000000'::uuid)
    and lower(trim(name)) = lower(v_name);
  if found then return v_id; end if;
  begin
    insert into public.product_categories (organization_id, parent_id, name)
    values (p_org, p_parent, v_name) returning id into v_id;
  exception when unique_violation then
    -- Creata nel frattempo da un'altra transazione: stesso nome = stessa categoria.
    select id into v_id from public.product_categories
    where organization_id = p_org
      and coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid)
          = coalesce(p_parent, '00000000-0000-0000-0000-000000000000'::uuid)
      and lower(trim(name)) = lower(v_name);
  end;
  return v_id;
end $$;

create or replace function public.create_product_category(p_parent uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  return public._ensure_product_category(public.auth_org_id(), p_parent, p_name);
end $$;

revoke all on function public.guard_product_category(), public.guard_product_classification(),
  public._ensure_product_category(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.create_product_category(uuid, text) from public, anon;
grant execute on function public.create_product_category(uuid, text) to authenticated;
