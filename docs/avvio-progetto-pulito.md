# Avviare un progetto Supabase NUOVO e pulito

Obiettivo: un progetto Supabase **vuoto**, con le 21 migrazioni, l'azienda, il titolare e il magazzino principale, **senza nessun dato dimostrativo**. Poi si importa l'inventario vero (`docs/inventario-iniziale.md`).

> **Regole che non si aggirano**
> - Il registro dei movimenti è immutabile (anche per il titolare): un dato di prova entrato in un progetto vero **non si cancella**. Se succede, l'unico modo per ripartire pulito è un progetto nuovo.
> - **Non incollare mai `supabase/seed.sql`** (azienda, utenti e magazzini dimostrativi).
> - **Non usare `supabase db reset`** sul progetto vero: `supabase/config.jsonc` ha `seed.enabled: true` (serve alla demo locale) e il comando caricherebbe il seed. In produzione le migrazioni si incollano nel SQL Editor (o `supabase db push`, che non carica il seed).
> - Nessuna chiave o password in questo repository. `service_role` non va mai nel codice dell'app.

## 1. Progetto

1. Crea un progetto nuovo, **regione UE** (per esempio Frankfurt o Paris), piano a scelta. Annota la password del database in un gestore di password, non in un file del repository.
2. Authentication → URL Configuration: imposta Site URL e Redirect URLs con l'indirizzo dell'app (Vercel).
3. Authentication → Providers → Email: lascia attivo l'accesso con e-mail e password.

## 2. Migrazioni (nell'ordine, una alla volta)

SQL Editor → New query → incolla il **contenuto intero** del file → Run. Se una dà errore, **fermati** e non proseguire: leggi il messaggio, non saltare file.

| # | File in `supabase/migrations/` |
|---|---|
| 1 | `20261203000001_schema.sql` |
| 2 | `20261203000002_security.sql` |
| 3 | `20261203000003_functions.sql` |
| 4 | `20261203000004_security_hardening.sql` |
| 5 | `20261210000005_magazzino_v3.sql` |
| 6 | `20261210000006_integrita_registro.sql` |
| 7 | `20261210000007_operazioni_magazzino.sql` |
| 8 | `20261210000008_salva_rapportino.sql` |
| 9 | `20261210000009_dati_economici_riservati.sql` |
| 10 | `20261210000010_privacy_ruoli.sql` |
| 11 | `20261210000011_privacy_dipendenti.sql` |
| 12 | `20261210000012_invio_rapportino_idempotente.sql` |
| 13 | `20261210000013_scorta_magazzini_fissi.sql` |
| 14 | `20261210000014_categorie_articoli.sql` |
| 15 | `20261210000015_inventario_iniziale.sql` |
| 16 | `20261210000016_magazzini_temporanei.sql` |
| 17 | `20261210000017_consumi_affidati.sql` |
| 18 | `20261210000018_lavori_operai.sql` |
| 19 | `20261210000019_rinomina_disattiva.sql` |
| 20 | `20261214000020_assegnazioni.sql` |
| 21 | `20261215000021_anagrafiche_cantieri_personale.sql` |
| 22 | `20261216000022_materiali_affidati.sql` |
| 23 | `20261216000023_ubicazioni_livelli.sql` |
| 24 | `20261217000024_anagrafiche_mezzi_fornitori.sql` |
| 25 | `20261217000025_ddt.sql` |
| 26 | `20261218000026_ddt_operazioni.sql` |
| 27 | `20261219000027_api_erp.sql` |
| 28 | `20261219000028_guardia_lock_movimenti.sql` |
| 29 | `20261219000029_api_erp_disponibilita.sql` |
| 30 | `20261220000030_membri_furgoni_squadre.sql` |
| 33 | `20261220000033_elimina_ubicazione_impatto.sql` |
| 31 | `20261221000031_perimetro_capocantiere.sql` |
| 32 | `20261222000032_api_erp_commesse.sql` |

Non esistono altri file da incollare. Un test (`tests/documentazione-avvio.test.ts`) controlla che questa tabella coincida con la cartella `supabase/migrations/`: se aggiungi una migrazione, aggiorna anche questa pagina.

## 3. Controllo «progetto pulito» (sola lettura)

Incolla `supabase/avvio/00-controllo-progetto-pulito.sql`. Atteso: tutte le tabelle a **0 righe**, nessuna riga nelle verifiche dei marcatori demo, nessun utente di Authentication che non conosci. Se qualcosa non è zero: **non proseguire** (probabile seed incollato).

## 4. Azienda e titolare

1. Authentication → Users → Add user → Create new user: e-mail del titolare, password scelta da lui, «Auto Confirm User» attivo.
2. Apri `supabase/avvio/01-azienda-e-titolare.sql` **in locale** (non nel repository: salva una copia con i dati veri fuori dal repo), sostituisci i tre segnaposto `<<…>>`, incollalo nel SQL Editor e premi Run. Se un segnaposto resta, lo script si ferma senza scrivere nulla; se esiste già un'azienda o manca l'utente Authentication, lo dice e si ferma.
3. Crea gli altri utenti (capocantiere, operai) come in `docs/primo-giorno.md`, con `02-utenti.sql`.

## 5. Dopo l'avvio

- Variabili dell'app (`.env.local` in locale, Vercel in produzione): `NEXT_PUBLIC_SUPABASE_URL` e la chiave **anon**. Mai la `service_role`.
- Collegamento: accedi come titolare → Magazzino → importa l'inventario (`docs/inventario-iniziale.md`).
- Attiva i backup **prima** dei dati veri (`docs/backup-server-interno.md`) e fai la prova di ripristino su un progetto di prova (`docs/primo-giorno.md`).

## Cosa è verificato e cosa no

- Verificato qui (`npm run db:verify:clean`, PGlite): le 21 migrazioni su database vuoto senza seed lasciano tutte le tabelle a zero e nessuna contiene marcatori demo; i file `supabase/avvio/` funzionano con dati finti; l'import dell'inventario finto produce le giacenze attese; saltando la 0020 il controllo fallisce.
- **Non verificato**: l'esecuzione nel SQL Editor di un progetto Supabase vero (versione di PostgreSQL, ruoli gestiti da Supabase, Auth reale). Per questo la prova generale va fatta su un progetto di prova (`docs/primo-giorno.md`).
