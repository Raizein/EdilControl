-- =============================================================================
-- EDILCONTROL — 03 · Controllo di fine giornata (SOLA LETTURA)
-- =============================================================================
-- Da incollare nel SQL Editor a fine giornata (e dopo l'import). Non scrive nulla.
-- Confronta i risultati con docs/primo-giorno.md. Nessuna di queste query corregge qualcosa:
-- se un numero non torna NON toccare il registro dei movimenti, usa una rettifica dall'app.
-- =============================================================================

-- 1. Riepilogo (atteso dopo il solo import: movimenti = righe con quantità > 0 del file, operazioni = 1 per magazzino).
select (select count(*) from public.stock_movements)  as movimenti,
       (select count(*) from public.stock_operations) as operazioni,
       (select count(*) from public.products)         as articoli,
       (select count(*) from public.warehouses where active) as magazzini_attivi,
       (select count(*) from public.audit_logs)       as righe_di_controllo;

-- 2. Giacenze negative per articolo e magazzino (atteso: nessuna riga).
select p.sku as codice, w.code as magazzino, x.quantita
  from (select product_id, warehouse_id, sum(q) as quantita
          from (select product_id, to_warehouse_id as warehouse_id, quantity as q from public.stock_movements where to_warehouse_id is not null
                union all
                select product_id, from_warehouse_id, -quantity from public.stock_movements where from_warehouse_id is not null) m
         group by product_id, warehouse_id) x
  join public.products p on p.id = x.product_id
  join public.warehouses w on w.id = x.warehouse_id
 where x.quantita < 0
 order by p.sku;

-- 3. Movimenti senza operazione (atteso: nessuna riga per i movimenti fatti dall'app dopo il pacchetto 2).
select count(*) as movimenti_senza_operazione
  from public.stock_movements
 where operation_id is null and source_type <> 'seed';

-- 4. Inventario iniziale registrato più di una volta per lo stesso magazzino (atteso: nessuna riga).
select to_warehouse_id as magazzino, count(*) as inventari
  from public.stock_operations
 where operation_key like 'import:inventario:%'
 group by to_warehouse_id
having count(*) > 1;

-- 5. Giacenza totale per magazzino, da confrontare con il conteggio fisico a campione.
select w.code as magazzino, w.name as nome, count(distinct x.product_id) as articoli_con_giacenza, sum(x.quantita) as somma_quantita
  from (select product_id, warehouse_id, sum(q) as quantita
          from (select product_id, to_warehouse_id as warehouse_id, quantity as q from public.stock_movements where to_warehouse_id is not null
                union all
                select product_id, from_warehouse_id, -quantity from public.stock_movements where from_warehouse_id is not null) m
         group by product_id, warehouse_id) x
  join public.warehouses w on w.id = x.warehouse_id
 where x.quantita <> 0
 group by w.code, w.name
 order by w.code;

-- 6. Rapportini inviati due volte per lo stesso cantiere, giorno e autore (atteso: nessuna riga; più rapportini
--    in un giorno possono essere voluti: verifica a mano se compare qualcosa).
select site_id as cantiere, date as giorno, author_id as autore, count(*) as rapportini
  from public.daily_reports
 where status <> 'bozza'
 group by site_id, date, author_id
having count(*) > 1;
