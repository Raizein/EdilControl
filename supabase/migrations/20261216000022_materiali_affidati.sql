-- =============================================================================
-- 0022 · Materiali affidati: giacenza controllata già al salvataggio
-- =============================================================================
-- Difetto: il lavoro dell'operaio (register_work_entry / update_work_entry) e la bozza
-- del rapportino (save_daily_report / save_daily_report_with_work) accettavano qualsiasi
-- quantità di materiale «affidato», anche di un articolo a giacenza 0: il controllo
-- avveniva solo all'INVIO del rapportino (_post_movement → EC_GIACENZA). Il lavoro
-- dell'operaio risultava quindi «inviato» con 2 pezzi su 0.
--
-- Correzione: due trigger, senza ridefinire nessuna funzione (0017, 0018, 0021 restano):
--   * work_entries: le righe materiali non superano la giacenza del magazzino del lavoro;
--   * daily_report_materials: le righe «affidato» non ancora scaricate non superano (sommate
--     per magazzino e articolo nel rapportino) la giacenza; le righe già scaricate solo per
--     l'aumento. L'operaio non può usare «Già presente in cantiere» (nessuno scarico).
-- La giacenza al salvataggio NON è una prenotazione: il controllo definitivo resta all'invio,
-- sotto lock (_post_movement, invariato). Solo richieste di un utente (auth.uid() presente):
-- seed, SQL Editor e manutenzione non sono toccati.
-- Movimenti, _post_movement e lock: invariati.
-- Rollback: docs/rollback/0022_materiali_affidati.sql
-- =============================================================================

-- Giacenza di un articolo in un magazzino, dal registro (come close_warehouse / report_material_sources).
create or replace function public._mat_available(p_org uuid, p_product uuid, p_warehouse uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when m.to_warehouse_id = p_warehouse then m.quantity else -m.quantity end), 0)
    from public.stock_movements m
   where m.organization_id = p_org and m.product_id = p_product
     and (m.to_warehouse_id = p_warehouse or m.from_warehouse_id = p_warehouse)
$$;

create or replace function public._mat_label(p_product uuid, p_warehouse uuid) returns text
language sql stable security definer set search_path = public as $$
  select format('«%s» in %s', coalesce((select name from public.products where id = p_product), 'articolo'),
                coalesce((select name from public.warehouses where id = p_warehouse), 'magazzino'))
$$;

-- -----------------------------------------------------------------------------
-- 1. Lavori degli operai
-- -----------------------------------------------------------------------------
create or replace function public.guard_work_entry_stock() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_line  record;
  v_avail numeric;
begin
  if auth.uid() is null or current_setting('edilcontrol.seeding', true) = 'on' then return new; end if;
  if tg_op = 'UPDATE' and new.materials is not distinct from old.materials and new.warehouse_id is not distinct from old.warehouse_id then
    return new;
  end if;
  if jsonb_array_length(coalesce(new.materials, '[]')) = 0 then return new; end if;
  -- Il magazzino ammesso è già controllato dalle funzioni (0018, _consume_allowed «lavoro»).
  for v_line in
    select (x->>'product_id')::uuid as pid, sum((x->>'quantity')::numeric) as q
      from jsonb_array_elements(new.materials) x group by 1
  loop
    v_avail := public._mat_available(new.organization_id, v_line.pid, new.warehouse_id);
    if v_line.q > v_avail then
      raise exception using errcode = 'P0001', message = format(
        'EC_GIACENZA: %s: disponibili %s, indicati %s. Indica solo il materiale che hai davvero in carico',
        public._mat_label(v_line.pid, new.warehouse_id), trim_scale(greatest(v_avail, 0)), trim_scale(v_line.q));
    end if;
  end loop;
  return new;
end $$;
create trigger work_entries_10_stock before insert or update on public.work_entries
  for each row execute function public.guard_work_entry_stock();

-- -----------------------------------------------------------------------------
-- 2. Righe materiali del rapportino
-- -----------------------------------------------------------------------------
create or replace function public.guard_report_material_stock() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_avail  numeric;
  v_others numeric;
  v_need   numeric;
begin
  if auth.uid() is null or current_setting('edilcontrol.seeding', true) = 'on' then return new; end if;
  -- L'operaio non dichiara materiale «già presente in cantiere»: non scarica nulla e aggirerebbe la giacenza.
  if new.source = 'cantiere' and public.auth_role() = 'operaio'
     and (tg_op = 'INSERT' or old.source is distinct from 'cantiere' or new.product_id <> old.product_id or new.quantity <> old.quantity) then
    raise exception using errcode = 'P0001',
      message = 'EC_PERMESSO: «già presente in cantiere» lo indica il capocantiere; tu indica solo il materiale affidato a te';
  end if;
  if new.source <> 'affidato' or new.warehouse_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.product_id = old.product_id and new.quantity <= old.quantity
     and new.warehouse_id is not distinct from old.warehouse_id and old.source = 'affidato' then
    return new;   -- nessun aumento (anche l'aggancio del movimento all'invio)
  end if;
  v_avail := public._mat_available(new.organization_id, new.product_id, new.warehouse_id);
  if new.movement_id is not null then
    -- Riga già scaricata: conta solo l'aumento (il resto è già uscito dal magazzino).
    v_need := new.quantity - case when tg_op = 'UPDATE' and old.product_id = new.product_id then old.quantity else 0 end;
    v_others := 0;
  else
    v_need := new.quantity;
    select coalesce(sum(d.quantity), 0) into v_others
      from public.daily_report_materials d
     where d.report_id = new.report_id and d.id <> new.id and d.source = 'affidato' and d.movement_id is null
       and d.product_id = new.product_id and d.warehouse_id = new.warehouse_id;
  end if;
  if v_need + v_others > v_avail then
    raise exception using errcode = 'P0001', message = format(
      'EC_GIACENZA: %s: disponibili %s, indicati %s. Riduci la quantità al materiale affidato',
      public._mat_label(new.product_id, new.warehouse_id), trim_scale(greatest(v_avail, 0)), trim_scale(v_need + v_others));
  end if;
  return new;
end $$;
create trigger daily_report_materials_10_stock before insert or update on public.daily_report_materials
  for each row execute function public.guard_report_material_stock();

revoke all on function public._mat_available(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public._mat_label(uuid, uuid) from public, anon, authenticated;
revoke all on function public.guard_work_entry_stock() from public, anon, authenticated;
revoke all on function public.guard_report_material_stock() from public, anon, authenticated;

do $$
begin
  if (select count(*) from pg_trigger where tgname in ('work_entries_10_stock', 'daily_report_materials_10_stock')) <> 2 then
    raise exception '0022: trigger mancanti';
  end if;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
               and p.proname in ('_mat_available', '_mat_label', 'guard_work_entry_stock', 'guard_report_material_stock')
               and (not p.prosecdef or p.proconfig is null or not ('search_path=public' = any(p.proconfig)))) then
    raise exception '0022: funzioni senza SECURITY DEFINER o senza search_path fisso';
  end if;
end $$;
