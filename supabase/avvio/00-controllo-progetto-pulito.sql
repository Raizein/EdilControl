-- =============================================================================
-- EDILCONTROL — 00 · Controllo «progetto pulito» (SOLA LETTURA)
-- =============================================================================
-- Da incollare nel SQL Editor del progetto NUOVO, dopo le migrazioni e PRIMA di 01-azienda-e-titolare.sql.
-- Non scrive nulla. Esito atteso: la prima tabella è tutta a zero, la seconda e la terza sono vuote.
--
-- Se compare un numero diverso da zero: NON proseguire. Probabile causa: è stato incollato supabase/seed.sql
-- (dati dimostrativi) oppure `supabase db reset` ha caricato il seed. Il registro dei movimenti è immutabile:
-- l'unico modo per ripartire pulito è un progetto nuovo.
-- =============================================================================

-- 1. Righe per tabella (atteso: ogni «righe» = 0; nel progetto con `profiles` 0 e `organizations` 0).
select table_name as tabella,
       (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::int as righe
  from information_schema.tables
 where table_schema = 'public' and table_type = 'BASE TABLE'
 order by righe desc, table_name;

-- 2. Marcatori dei dati dimostrativi (atteso: nessuna riga).
select 'azienda dimostrativa' as problema, name as dettaglio from public.organizations
 where id::text like 'de000000-%' or name ilike '%demo%' or name ilike '%fittizi%'
union all
select 'profilo dimostrativo', email from public.profiles where email ilike '%@demo.%' or email ilike '%.example'
union all
select 'cantiere dimostrativo', name from public.sites where id::text like 'de000000-%'
union all
select 'articolo dimostrativo', sku from public.products where id::text like 'de000000-%'
union all
select 'movimento dimostrativo', id::text from public.stock_movements where id::text like 'de000000-%' limit 20;

-- 3. Utenti già presenti in Authentication (atteso: nessuno, oppure solo quelli creati da te).
select count(*) as utenti_auth from auth.users;
