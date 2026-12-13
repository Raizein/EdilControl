# Checklist del primo giorno (avvio con dati veri)

Regola di base: **il registro dei movimenti non si cancella e non si corregge** (nemmeno dal titolare) e c'è **un solo inventario iniziale per magazzino**. Quindi tutto ciò che è una prova si fa su un **progetto di prova**, mai su quello vero.

## A. Giorni prima

- [ ] **Progetto vero** creato in regione UE, migrazioni 1–19 nell'ordine (`docs/avvio-progetto-pulito.md`), `supabase/avvio/00-controllo-progetto-pulito.sql` tutto a zero.
- [ ] **Prova del ripristino su un progetto Supabase di prova (anche gratuito e vuoto) — PRIMA dei dati veri.** Il ripristino è provato in questo repository solo su PostgreSQL 16 con gli stub; dentro Supabase (ruoli gestiti, `auth.users` vero, versione del servizio) **non è stato provato**. Procedura:
  1. Crea un progetto Supabase di prova, **vuoto** (nessuna migrazione).
  2. Dal progetto di prova del punto B (o da uno qualsiasi con le migrazioni e qualche dato finto) fai un backup con lo script (`docs/backup-server-interno.md`) e ripristinalo nel progetto vuoto con `edilcontrol-restore.sh` (indirizzo della sessione/pooler del progetto vuoto in `RESTORE_DATABASE_URL`).
  3. Controlla che lo script termini con tutti i confronti coincidenti, poi entra nell'app con il titolare di prova e guarda movimenti e giacenze.
  4. Se qualcosa fallisce **non andare avanti con i dati veri**: scrivi il messaggio d'errore e risolvilo prima.
- [ ] **Backup attivi sul server** (cron ogni poche ore, copia fuori dal server, email di avviso provata) e prima copia riuscita.
- [ ] **Chiave privata age** in due copie fuori dal server (mai nel repository).
- [ ] App su Vercel con `NEXT_PUBLIC_SUPABASE_URL` e la chiave **anon** (mai la `service_role`).
- [ ] Esportazione di sicurezza provata una volta a vuoto (Impostazioni › Esportazione di sicurezza).

## B. Prova generale su dati finti (progetto di prova, NON quello vero)

Stesso procedimento del giorno vero, con i file finti `tests/fixtures/inventario-finto-articoli-ok.csv` e `inventario-finto-quantita-ok.csv` (e `-errori.csv` per vedere i messaggi).

1. Progetto di prova: migrazioni 1–19 + `01-azienda-e-titolare.sql` con un titolare finto + `02-utenti.sql` per un capocantiere e un operaio finti.
2. Titolare: Magazzino → Importa inventario → carica i file finti → controlla l'anteprima (articoli nuovi, **ubicazioni nuove**) → Importa.
3. Prova i file con errori: deve elencare ogni riga e scaricare `errori-import.csv`; nulla viene importato.
4. Reinvia lo stesso file: «già registrato, nulla di nuovo».
5. Capocantiere e operaio: accedi con il loro account e controlla cosa vedono (tabella sotto). Fai un rapportino di prova e un movimento di prova.
6. `supabase/avvio/03-controllo-fine-giornata.sql`: i numeri devono tornare.
7. Impostazioni › Esportazione di sicurezza: scarica lo ZIP, apri `controllo.csv`, confronta le righe con il riepilogo.

## C. Utenti da creare e ruoli

Per ogni persona: Authentication → Users → **Add user** con **e-mail e una password scelta da lei** (non scritta in file, e-mail, chat o repository), «Auto Confirm User». Poi `02-utenti.sql` (il titolare si crea con `01`).

| Ruolo | Vede | Non vede | Chi lo crea |
|---|---|---|---|
| **Titolare** (admin) | tutto, compresi costi, paghe, impostazioni, esportazione di sicurezza | — | `01-azienda-e-titolare.sql` |
| **Capocantiere** | i cantieri a lui assegnati, rapportini e lavori da verificare | costi, paghe, dati personali degli altri, impostazioni | `02-utenti.sql` (ruolo `capocantiere`), poi assegnazioni dall'app |
| **Operaio** | i propri lavori e rapportini, il materiale affidato | costi, paghe, dati degli altri | `02-utenti.sql` (ruolo `operaio`) |

I permessi sono imposti dal database (RLS), non solo dall'app (dettagli e prove: `docs/collaudo-supabase.md` §§ 8, 9, 13b): la prova nel punto B serve a vederli con i propri occhi.

## D. Il giorno (ordine)

1. **Prima di tutto un backup a mano** (prima dell'import) e controlla che la mail di avviso non sia arrivata.
2. Titolare: carica il file articoli e il file inventario → **anteprima** → leggi gli errori (se ce ne sono: «Scarica errori», correggi, ricarica) → leggi le **ubicazioni nuove** (nomi sbagliati si correggono nel file, non dopo).
3. **Importa una sola volta.** Se l'app dice «già registrato», non rifarlo.
4. Controllo a campione: scegli 10–20 articoli e contali **fisicamente** in magazzino, poi confrontali con la giacenza nell'app.
5. Solo dopo, apri l'app a capocantiere e operai.

**Da non fare**: importare due volte con quantità diverse (il secondo import viene rifiutato: la correzione è una **rettifica** dall'app); toccare a mano il registro dei movimenti o le tabelle dal SQL Editor; incollare `seed.sql`; usare `supabase db reset`.

## E. Fine giornata

- [ ] `supabase/avvio/03-controllo-fine-giornata.sql` (sola lettura):
  - **movimenti** = righe con quantità > 0 del file di inventario (più i movimenti della giornata); **operazioni** = 1 per magazzino importato;
  - **nessuna giacenza negativa**; nessun movimento senza operazione; nessun inventario doppio; nessun rapportino doppio;
  - la **somma per magazzino** torna con il conteggio fisico a campione.
  - Le righe di controllo (`audit_logs`) ci sono (non devono essere zero).
- [ ] **Esportazione di sicurezza** scaricata e archiviata (cartella protetta: contiene costi): `controllo.csv` coincide con il riepilogo.
- [ ] **Backup della sera** riuscito: `last-success` di oggi e copia fuori dal server aggiornata; nessuna email di allarme.
- [ ] Se qualcosa non torna: **non correggere il registro**. Annota codice, magazzino, quantità attesa e trovata, e usa una **rettifica** dall'app con il motivo. Se è un errore grosso (import sbagliato), **fermati** e chiedi prima di fare altro: il progetto vero non si azzera.

## F. Cosa non è verificato qui (da vedere nella prova)

Un progetto Supabase vero (migrazioni nel SQL Editor, `01`/`02` con Auth reale, RLS dei tre ruoli), il server vero (cron, posta in uscita, IPv4/pooler, versione di `pg_dump`), il ripristino dentro Supabase, il formato reale del file dell'ERP, lo scarico dello ZIP sul telefono.
