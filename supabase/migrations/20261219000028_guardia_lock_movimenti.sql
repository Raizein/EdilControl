-- =============================================================================
-- 0028 — Guardia: nessun movimento senza il lock «mov:<org>»
-- =============================================================================
-- Il cursore dei movimenti (GET /api/v1/movimenti?after=<seq>) è corretto solo se
-- il seq di ogni movimento viene assegnato mentre la transazione tiene il lock
-- consultivo «mov:<org>», tenuto fino al commit: così, nella stessa azienda, un
-- movimento con seq minore non può diventare visibile dopo uno con seq maggiore
-- e l'ERP non salta righe.
--
-- Tutte le funzioni che scrivono movimenti prendono già il lock come prima
-- istruzione; questo trigger lo rende obbligatorio per qualunque percorso,
-- presente o futuro, compresi SQL Editor e script (anche in contesto privilegiato).
-- Se un percorso non prende il lock si corregge il percorso, non la guardia.
--
-- Migrazione separata dalla 0027: si applica e si toglie da sola
-- (docs/rollback/0028_guardia_lock_movimenti.sql).
-- =============================================================================

-- SECURITY INVOKER: legge pg_locks del backend corrente (visibile a tutti i ruoli).
-- pg_advisory_xact_lock(bigint) registra la chiave come classid = 32 bit alti, objid = 32 bit bassi, objsubid = 1.
create or replace function public.guard_movement_lock() returns trigger
language plpgsql security invoker set search_path = public as $$
declare
  k bigint := hashtext('mov:' || new.organization_id::text)::bigint;
begin
  if not exists (select 1 from pg_catalog.pg_locks l
                  where l.locktype = 'advisory' and l.pid = pg_catalog.pg_backend_pid() and l.granted
                    and l.objsubid = 1
                    and l.classid = ((k >> 32) & 4294967295)::oid
                    and l.objid = (k & 4294967295)::oid) then
    raise exception using errcode = 'P0001',
      message = 'EC_INTERNO: movimento di magazzino senza il lock dell''azienda: nulla è stato registrato';
  end if;
  return new;
end $$;

-- «00»: prima degli altri trigger BEFORE INSERT (ordine alfabetico).
create trigger stock_movements_00_lock before insert on public.stock_movements
  for each row execute function public.guard_movement_lock();

revoke all on function public.guard_movement_lock() from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'stock_movements_00_lock' and tgenabled = 'O') then
    raise exception '0028: trigger della guardia mancante';
  end if;
  if (select prosecdef from pg_proc where oid = 'public.guard_movement_lock()'::regprocedure) then
    raise exception '0028: la guardia deve essere SECURITY INVOKER';
  end if;
end $$;
