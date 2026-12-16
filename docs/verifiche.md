# Verifiche eseguite — 3 dicembre 2026

Esito delle verifiche effettivamente eseguite sulla versione 1. Dove una verifica non
è stata fatta, è indicato.

## Controlli automatici

| Comando | Esito |
|---|---|
| `npm run typecheck` | 0 errori |
| `npm run lint` | 0 errori, 0 avvisi |
| `npm test` | 17 test superati su 17 (seed + flussi di dominio) |
| `npm run build` | build di produzione riuscita, 33 percorsi |
| `npm run db:verify` | 29 controlli superati su 29 (migrazioni + seed + RLS + RPC in PGlite) |

## Test obbligatori nel browser (Next.js dev, Chromium)

| # | Test | Come è stato verificato | Esito |
|---|---|---|---|
| 1 | Nuovo cantiere in elenco e in dashboard | Creato "Palazzina Via Verdi (test)" dal form: presente in /cantieri (6 righe), nelle schede della dashboard e nel KPI "2 in pianificazione" | Superato |
| 2 | Rapportino nello storico del cantiere | Rapportino RAP-2026-011 (Luca, Villa Rossi) visibile nella cronologia del cantiere con il relativo scarico | Superato |
| 3 | Consumo di 5 sacchi di cemento: −5 esatti | Rapportino con 5 sacchi CEM-001 dal Magazzino Centrale: 125 → 120 (totale 165 → 160), un solo movimento collegato | Superato |
| 4 | Scarico oltre giacenza bloccato | Consumo di 25 l di idropittura con 20 l disponibili: rifiutato con messaggio, movimenti invariati (71). Nella consegna di una richiesta il pulsante di conferma resta disattivato con "giacenza insufficiente" | Superato |
| 5 | Approvazione richiesta senza scarico | Approvata RIC-2026-008: stato "approvata", movimenti invariati (69) | Superato |
| 6 | Consegna = un solo movimento | Consegna parziale di 30 l: movimenti 69 → 70, un solo "scarico_cantiere", giacenza 50 → 20, stato "parzialmente_consegnata" | Superato |
| 7 | Dati persistenti dopo ricaricamento | Ogni verifica sopra è passata da ricaricamenti completi della pagina; dati e ruolo simulato conservati | Superato |
| 8 | Ripristino dati iniziali | "Ripristina dati demo" con conferma: 5 cantieri, 10 rapportini, 68 movimenti, CEM-001 = 165, RIC-2026-008 di nuovo "in attesa"; stato confermato dopo ricaricamento | Superato |
| 9 | Navigazione mobile | Viewport 375×812: menu laterale e barra inferiore navigano correttamente; 37 viste (tutte le sezioni, schede di dettaglio, form e tutte le schede del cantiere) senza scorrimento orizzontale | Superato |
| 10 | `npm run build` | Vedi sopra | Superato |

Altre verifiche nel browser:

- ricevimento merce su ORD-2026-005: 1 carico "acquisto" da 200 m, ordine "parzialmente_consegnato";
- approvazione del rapportino da parte del titolare: nessun movimento aggiuntivo;
- profilo operaio: vede 1 cantiere e 5 voci di menu; `/costi`, `/magazzino`, `/rapportini`,
  `/personale`, un ordine e un cantiere non assegnato mostrano "Sezione non disponibile";
- foto: un'immagine JPEG 2400×1600 caricata da "Segnalazione con foto" è stata ridimensionata
  a 1600×1067 (15 KB) e salvata in IndexedDB; in localStorage resta solo il record da ~430 byte;
  la foto è visibile nella scheda Fotografie dopo il ricaricamento; il ripristino demo
  svuota anche IndexedDB (0 file). Il file è stato iniettato via script nel campo di
  caricamento, non scelto da una finestra di sistema;
- nessun errore nella console durante il giro di tutte le sezioni.

## Problemi trovati e corretti durante le verifiche

- Scorrimento orizzontale su smartphone (fino a 104 px) in dashboard operaio e scheda
  cantiere, e di 8 px in /report su desktop: griglie a colonna singola implicita che si
  allargavano al contenuto. Corrette con `grid-cols-1` (115 griglie) e liste in flex.
- Barre di schede scorrevoli che sporgevano di 4 px per lato su mobile: margini allineati
  al padding della pagina.
- Documento del seed da 18,4 MB oltre il limite di 10 MB del bucket: ridotto.
- Numerazione richieste/ordini in SQL non allineata alle chiavi dell'app: corretta.

## Migrazione 0004 (messa in sicurezza)

`npm run db:verify` (privilegi predefiniti di Supabase simulati prima delle migrazioni):
**90 controlli superati, 0 falliti**. Oltre ai controlli precedenti dimostra che:

- `anon` non legge tabelle né esegue funzioni; `authenticated` non esegue funzioni interne,
  non legge `document_counters`, non scrive l'audit; le RPC di revisione e consegna rifiutano
  chi non è titolare;
- l'operaio non modifica quantità approvate/consegnate né aggiunge righe; il capocantiere
  non approva quantità, non registra consegne, non tocca richieste altrui o di cantieri non
  assegnati, non cambia cantiere/richiedente/ordine collegato né approva da sé;
- il capocantiere non risolve né sposta segnalazioni di altri cantieri; chi risolve è
  registrato dal sistema;
- l'autore non approva, non si assegna la revisione, non cambia numero; un rapportino
  respinto si riapre solo dall'autore e il nuovo invio non duplica gli scarichi;
- un'impresa non collega dipendenti, prodotti o notifiche di un'altra (anche senza RLS);
- la cancellazione di un'organizzazione senza consenso è rifiutata; con consenso l'intera
  impresa demo viene eliminata senza errori (verificato in una transazione annullata);
- restano operativi: richieste e consegne, ricevimento merce, stato cantiere, avanzamento
  attività dell'operaio, rapportini e consumi.

## Autenticazione (Supabase Auth)

Build di produzione con `NEXT_PUBLIC_DEMO_MODE=false` contro un **finto** server Supabase
locale (Auth + `profiles`), nel browser:

- senza sessione ogni pagina porta a `/login?next=…`; dopo l'accesso si torna alla pagina
  richiesta (anche con parametri); `/login` da autenticato porta alla dashboard;
- password errata → "Email o password non corretti."; account senza profilo → rifiutato,
  nessun cookie residuo; Supabase spento → "Servizio di accesso non raggiungibile";
- titolare e operaio vedono le rispettive dashboard; uscita e nuovo accesso con un altro
  utente nella stessa scheda aggiornano utente e permessi; "Esci" cancella il cookie;
- cambio password (conferma diversa → errore; valida → dashboard); recupero password con
  link verso `/auth/confirm?next=/aggiorna-password`; link email non valido → messaggio;
  `next` esterni (`//host`, `https://…`) ignorati;
- modalità demo invariata (selettore di ruolo, `/login` → dashboard, pagine statiche).

## Pacchetto 2 — magazzino v3 e blindatura del registro (10 dicembre 2026)

| Comando | Esito |
|---|---|
| `npm run typecheck` | 0 errori |
| `npm run lint` | 0 errori, 0 avvisi |
| `npm test` | 205 test superati su 205 (15 file) |
| `npm run db:verify` | **167 controlli superati, 0 falliti** (migrazioni 0001–0007 + seed in PGlite) |

Le nuove sezioni di `db:verify` coprono: operazioni a più righe (atomicità, reinvio identico, chiavi),
chiavi non dirottabili (formato UUID, `%` rifiutato, nessun `LIKE` nelle funzioni, stessa chiave con
contenuto diverso → `EC_CHIAVE`), lock dei movimenti come prima istruzione delle RPC che scrivono e `seq`
crescente, permessi per ruolo e tipo, magazzini temporanei (affidamento, rientro, chiusura con giacenza →
`EC_STATO`, principale non chiudibile, magazzino di cantiere creato dal server), visibilità per titolare,
capocantiere e operaio, ubicazioni, costi (colonne negate, funzioni solo titolare), immutabilità del registro
anche come proprietario e `service_role` (UPDATE, DELETE, TRUNCATE, TRUNCATE CASCADE), FK senza `SET NULL`,
anagrafiche non cancellabili, audit `{old, new}`, bozza di rapportino con movimenti, numerazione 999 → 1000 →
1001, Storage e funzioni eseguibili da `anon` (nessuna).

### Concorrenza su PostgreSQL 16 reale

PGlite ha una sola connessione, quindi la concorrenza è stata provata su un cluster PostgreSQL 16 locale
temporaneo con le stesse migrazioni, gli stub di `auth`/`storage` e il seed:

- due sessioni che registrano movimenti nella stessa organizzazione: la seconda (avviata 0,5 s dopo) attende
  il commit della prima; `seq` della prima < `seq` della seconda;
- la stessa chiave inviata da due sessioni insieme: una `duplicate = false`, l'altra `duplicate = true`;
  un solo movimento e una sola operazione registrati;
- come superutente: UPDATE, DELETE, TRUNCATE e TRUNCATE CASCADE sulle tabelle del registro falliscono
  (`EC_STATO`); come `service_role` la DELETE fallisce;
- nessuna funzione di `public` eseguibile da `anon`;
- cancellazione di un'organizzazione con il flag (in una transazione annullata): zero righe residue.

## Pacchetto 7a — consumi solo da materiale affidato (migrazione 0017, 11 dicembre 2026)

| Tipo | Comando | Esito |
|---|---|---|
| TypeScript | `npm run typecheck` | 0 errori |
| Lint | `npm run lint` | 0 errori, 0 avvisi |
| Vitest | `npm test` | **358 test superati su 358** (29 file); i test esistenti sono stati adattati alla nuova regola, nessuno eliminato |
| PGlite | `npm run db:verify` | **399 controlli superati, 0 falliti** (0001–0017 + seed) |
| PGlite, controprova | `EDIL_SKIP_MIGRATIONS=20261210000017 EDIL_VERIFY_ONLY=consumiAffidati npm run db:verify` | con la 0017: 79 superati su 79; senza: 48 falliti su 78 eseguiti (attesi: i controlli che non dipendono dalla 0017 restano verdi) |
| PGlite, rollback | `npm run db:verify:rollback` | 6 superati: up → down → definizioni identiche a prima → up; la down si rifiuta con dati nuovi |
| PostgreSQL 16 reale | `npm run db:verify:concurrency` | 14 superati (invii concorrenti oltre il disponibile, stessa chiave con contenuti diversi, lock) |
| Build | `npm run build` | riuscita |
| Demo Chromium 375 px | Playwright | titolare affida 6 sacchi a FUR-01; Luca compila il rapportino (riga «Materiale affidato», FUR-01, usato da Giuseppe) e lo invia: un movimento. «Affida e consuma» a due righe: due testate da 2 righe. Nessuno sbordo orizzontale (corretti due sbordi: riga articolo del rapportino e dialog). |

Nuove sezioni: `consumiAffidati` (magazzini ammessi per contesto e ruolo, isolamento, campi protetti, resi
dall'origine con l'utilizzatore originale, origine chiusa e «Regolarizza reso», idempotenza completa delle
operazioni, «Affida e consuma» anche multi-riga, consegne come affidamento, righe storiche, privilegi e catalogo,
coerenza TS↔SQL di `_consume_allowed`).

## Pacchetto 7b — lavori degli operai (migrazione 0018, 11 dicembre 2026)

| Tipo | Comando | Esito |
|---|---|---|
| TypeScript | `npm run typecheck` | 0 errori |
| Lint | `npm run lint` | 0 errori, 0 avvisi |
| Vitest | `npm test` | **368 test superati su 368** (30 file): 10 nuovi in `tests/lavori-operai.test.ts`; 4 esistenti adattati alle regole 0018 (magazzino ammesso nel contesto «lavoro», bozza con lavori collegati non eliminabile), nessuno eliminato |
| PGlite | `npm run db:verify` | **431 controlli superati, 0 falliti** (0001–0018 + seed); sezione `lavoriOperai`: 52 su 52 |
| PGlite, controprova 0018 | `EDIL_SKIP_MIGRATIONS=20261210000018 EDIL_VERIFY_ONLY=lavoriOperai npm run db:verify` | senza la 0018: **31 falliti**, 20 superati (solo migrazioni, seed e coerenza del seed) |
| PGlite, autonomia 0017 | `EDIL_SKIP_MIGRATIONS=20261210000018 EDIL_VERIFY_ONLY=consumiAffidati npm run db:verify` | 79 superati su 79 |
| PGlite, rollback | `npm run db:verify:rollback` | 12 superati (0017 e 0018: catalogo identico dopo la down, riapplicazione identica, rifiuto con dati, nessuna modifica parziale) |
| PostgreSQL 16 reale | `npm run db:verify:concurrency` | **22 superati**: doppio collegamento concorrente (uno riesce, l'altro attende ~1,2 s e riceve `EC_STATO` annullando il proprio salvataggio), retry concorrente dello stesso salvataggio (un solo effetto), stessa chiave evento in revisione e registrazione (un evento), ordine dei lock `lav:` → `mov:` (con `lav:` tenuto da un'altra sessione l'invio non attende — 41 ms — la registrazione sì — 1,7 s), carico misto senza giacenze negative |
| Build | `npm run build` | riuscita |
| Demo Chromium 375 px | Playwright | titolare affida 10 sacchi a FUR-01; Giuseppe registra il lavoro (4 sacchi, «Preso da: Furgone FUR-01», il fisso non è più proposto); Luca conferma, inserisce il lavoro nel rapportino e lo invia: lavoro collegato (eventi 1 `lav`, 2 `lavrev`, 3 `link`), **un** `scarico_cantiere` da 4 da FUR-01 con `user_id` Luca ed `employee_id` Giuseppe. Nessuno sbordo orizzontale. |

Sezione `lavoriOperai` (PGlite): registrazione per ruolo, autore dall'autenticazione, idempotenza ed `EC_CHIAVE` su
registrazione, correzione e revisione, sequenza degli eventi, immutabilità di eventi e richieste (UPDATE, DELETE,
TRUNCATE), nessuna scrittura diretta, collegamento e scollegamento, doppio collegamento, errore durante il
collegamento con rollback completo (stato SQL confrontato prima e dopo), retry del salvataggio atomico e stessa
chiave con contenuto diverso, due lavori oltre il disponibile rifiutati all'invio, privilegi e catalogo.
**Nessuna prova su Supabase reale**; il client in modalità Supabase usa le RPC della 0018 dal pacchetto 7c.

## Pacchetto 7c — lavori degli operai con Supabase (client, 12 dicembre 2026)

Nessun SQL nuovo né modificato.

| Tipo | Comando | Cosa prova |
|---|---|---|
| Vitest | `npm test` (`tests/lavori-supabase.test.ts`) | payload di `register_work_entry`, `update_work_entry`, `review_work_entry` (foto sempre vuote, chiave UUID) e di `save_daily_report_with_work` (lavori ordinati e senza doppioni); ripiego su `save_daily_report` solo con PGRST202 / 42883 della funzione, mai con rete, `EC_*` o permessi; risposta persa e reinvio dalla coda con chiave e payload identici, un solo salvataggio; vecchie voci `save_daily_report` ancora inviate; `EC_CHIAVE` riconosciuto e «Nuova chiave e rileggi»; mapper eventi → storico; campi cambiati per il titolare. Server finto (`tests/helpers/outbox-fakes.ts`) che imita `report_save_requests` |
| PGlite | `npm run db:verify` | invariato (SQL non toccato): le RPC della 0018 come nel 7b |
| PostgreSQL 16 reale | — | non rieseguito: SQL invariato rispetto al 7b |
| Demo Chromium 375 px | Playwright | operaio registra, capocantiere conferma, lavoro importato nel rapportino, salvato e inviato; storico per il titolare; nessuno sbordo |

**Nessuna prova su Supabase reale:** grant e RLS via PostgREST per i tre ruoli, codice reale di funzione mancante
(ripiego dal vivo), coda offline su telefono, avanzamento aggiornato dal server. Procedura in
`docs/collaudo-supabase.md`, sezione 13b.

## Pacchetto Impostazioni › Magazzino (migrazione 0019, 11 dicembre 2026)

Esiti nella sezione «Impostazioni › Magazzino» del riepilogo di consegna; qui la sintesi per tipo di prova.

| Tipo | Comando | Cosa prova |
|---|---|---|
| Vitest | `npm test` (`tests/impostazioni-magazzino.test.ts`) | azioni TypeScript: permessi, rinomine, duplicati, cascata e riattivazione, chiusura dell'ultimo fisso, nome storico, comandi remoti fuori coda, «Carico cliente» / «Inventario iniziale», «Generato il» (CET, CEST, mezzanotte, capodanno, cambio d'ora) |
| PGlite | `npm run db:verify` (sezione `impostazioniMagazzino`) | funzioni della 0019 con capocantiere, operaio e anon rifiutati, duplicati tra fratelli, ubicazione di un altro magazzino, cascata con audit, storico immutabile, `UPDATE` diretto revocato, registro dei movimenti invariato, privilegi e catalogo |
| PGlite, controprova | `EDIL_SKIP_MIGRATIONS=20261210000019 EDIL_VERIFY_ONLY=impostazioniMagazzino npm run db:verify` | senza la 0019 i controlli nuovi falliscono |
| PGlite, rollback | `npm run db:verify:rollback` | 0019: catalogo identico dopo la down, riapplicazione identica, rifiuto con storico presente |
| PostgreSQL 16 reale | `npm run db:verify:concurrency` (scenario 11) | due chiusure concorrenti degli ultimi due depositi: una riesce, l'altra attende il lock e riceve `EC_STATO`; resta un fisso attivo |
| Demo Chromium 375 px | Playwright | pagina Impostazioni › Magazzino, «Carico cliente» e DDT del cliente nel modulo, PDF A4 di una pagina con «Generato il», nome d'epoca dopo una rinomina |

**Nessuna prova su Supabase reale.**

## Pacchetto «Partenza lunedì» — avvio con dati veri (13 dicembre 2026)

Nessuna nuova migrazione, nessuna migrazione modificata. Distinguiamo **dove** è stato provato ciascun controllo.

| Controllo | Dove | Esito |
|---|---|---|
| `npm run typecheck`, `npm run lint` | locale | 0 errori, 0 avvisi |
| `npm test` (Vitest) | locale | 435 superati su 435 (baseline 409 + inventario-avvio 12, zip 4, safety-export 6, documentazione-avvio 4) |
| `npm run db:verify` | PGlite | 465 superati, 0 falliti (invariato) |
| `npm run db:verify:clean` | PGlite, senza seed | 63 superati, 0 falliti: 19 migrazioni su database vuoto, tabelle a zero, file `supabase/avvio/` con dati finti, import dei CSV finti (tutto o niente, duplicato, EC_STATO, EC_CHIAVE, EC_PERMESSO, registro immutabile), controllo di fine giornata `03`; con la 0019 saltata il controllo fallisce (prova della prova) |
| `npm run db:verify:backup` | **PostgreSQL 16.15 reale** (cluster temporaneo, age, rsync) | 52 superati, 0 falliti: backup, ripristino su database vuoto con conteggi, impronta del registro, struttura e **permessi** identici, registro ancora immutabile, file alterato / chiave sbagliata / destinazione non vuota / destinazione di produzione / set incompleto rifiutati, ritenzione a livelli, copia fuori dal server, avvisi |
| `npm run build` | locale | riuscita |
| Chromium 375 px, demo, server di produzione | browser | pagina import (errori con «Scarica errori», anteprima con ubicazioni nuove) e Impostazioni › Esportazione di sicurezza: nessuno sbordo, ZIP scaricato e riaperto, `controllo.csv` coincide con gli SHA-256 dei file |

**Problema trovato e corretto dalla prova su PostgreSQL 16:** ripristinando in un database con i privilegi predefiniti di Supabase (`grant all on functions to anon…`), le funzioni ripristinate restavano eseguibili da `anon`/`authenticated` anche se nell'originale non lo erano (il dump scrive i soli GRANT espliciti). `edilcontrol-restore.sh` ora dà prima gli stessi `alter default privileges … revoke` della migrazione 0004; il test confronta i permessi di tabelle, colonne e funzioni.

**Non verificato:** un progetto Supabase reale (migrazioni nel SQL Editor, `01`/`02` con Auth vero, RLS dei tre ruoli, `count exact` e `stock_levels` via PostgREST, versione di PostgreSQL); un server interno vero (cron, posta in uscita, IPv4/IPv6/pooler, versione di `pg_dump`); il ripristino **dentro** un progetto Supabase (da provare su un progetto di prova prima dei dati veri: `docs/primo-giorno.md`); il formato reale del file dell'ERP; lo scarico dello ZIP su un telefono vero. Il controllo delle 26 ore **non** copre il server spento.

## Pacchetto «Materiali affidati nel rapportino» (migrazione 0022, 15 dicembre 2026)

| Controllo | Dove | Esito |
|---|---|---|
| `npm run typecheck`, `npm run lint` | locale | 0 errori, 0 avvisi |
| `npm test` (Vitest) | locale | 462 superati su 462 (+ `materiali-affidati` 9: filtro a giacenza > 0, etichette, quantità massima, furgone altrui escluso) |
| `npm run db:verify` | PGlite | 497 superati, 0 falliti (sezione «Materiali affidati: giacenza al salvataggio (0022)») |
| controprova `EDIL_SKIP_MIGRATIONS=20261216000022 npm run db:verify` | PGlite | 3 falliti (i controlli al salvataggio), gli altri verdi |
| `npm run db:verify:clean` | PGlite, senza seed | 70 superati; con la 0022 saltata 2 falliti |
| `npm run db:verify:rollback` | PGlite | 28 superati (0022: catalogo identico dopo rollback e riapplicazione; nessun dato, nessun rifiuto) |
| `npm run db:verify:concurrency` | **PostgreSQL 16 reale** | 30 superati; scenario 15: bozze in parallelo (4+4 su 5 salvate, 6 su 5 → EC_GIACENZA), invii paralleli → un solo scarico, giacenza mai negativa |
| `npm run build` | locale | riuscita |
| Chromium 375 px, demo | browser | Giuseppe: stato vuoto senza affidamenti; dopo un affidamento di 3 sacchi al suo furgone vede solo quell'articolo, «affidato a te: 3 sacchi (Furgone FUR-01…)»; 5 bloccati. Capocantiere: stesso elenco, «Già presente in cantiere / non scarica il magazzino», 5 su 3 non salvato con messaggio in schermata; nessuno sbordo |

**Non verificato:** progetto Supabase reale (PostgREST, RLS, dati di Giuseppe), coda offline su telefono vero, rapportino dell'operaio in Supabase (in demo l'operaio non compila rapportini).

## Pacchetto «Mezzi e attrezzature: assegnazioni» (migrazione 0020, 14 dicembre 2026)

| Controllo | Dove | Esito |
|---|---|---|
| `npm run typecheck`, `npm run lint` | locale | 0 errori, 0 avvisi |
| `npm test` (Vitest) | locale | 446 superati su 446 (baseline 435 + `assegnazioni` 11) |
| `npm run db:verify` | PGlite | 491 superati, 0 falliti (sezione `assegnazioni`: numerazione, duplicato senza numero, EC_*, scrittura diretta bloccata, immutabilità, permessi per ruolo, sequenza di annullamenti, nessun effetto su giacenze e magazzini) |
| `npm run db:verify:clean` | PGlite, senza seed | 67 superati, 0 falliti; con la 0020 saltata fallisce |
| `npm run db:verify:rollback` | PGlite | 24 superati, 0 falliti (0020: catalogo identico dopo rollback e riapplicazione, rifiuto con dati) |
| `npm run db:verify:concurrency` | **PostgreSQL 16 reale** | 28 superati, 0 falliti: 7 assegnazioni parallele + una transazione fallita dopo il numero → numeri consecutivi; 4 invii concorrenti con la stessa chiave → 1 numero; due annullamenti concorrenti → uno solo |
| `npm run build` | locale | riuscita |
| Chromium 375 px, demo | browser | titolare: due assegnazioni, annullamento dell'ultima, registro, foglio A4 (1 pagina nel PDF); capocantiere e operaio: sola lettura dove previsto; nessuno sbordo |

**Non verificato:** progetto Supabase reale (RLS via PostgREST, i tre ruoli con Auth vero), stampa su stampante vera o PDF da telefono.

## Pacchetto «Nome e logo generici» — marchio configurabile (14 dicembre 2026)

Nessuna migrazione. Marchio da `NEXT_PUBLIC_BRAND_NAME` / `_TAGLINE` / `_LOGO` (`docs/marchio.md`); senza variabili l'app è invariata.

| Controllo | Dove | Esito |
|---|---|---|
| `npm run typecheck`, `npm run lint` | locale | 0 errori, 0 avvisi |
| `npm test` (Vitest) | locale | 443 superati su 443 (baseline 435 + `marchio` 8: variabili assenti e presenti, prefisso dei file, manifest, logo, esportazione, il manifest fuori dal controllo di accesso) |
| `npm run build` | locale | riuscita, senza variabili e con le tre variabili |
| Chromium 375 px, demo, build **senza** variabili | browser | titolo, `<link rel=icon>` e manifest dal logo attuale; foglio di affidamento A4 senza marchio, 1 pagina nel PDF; nessuno sbordo |
| Chromium 375 px, demo, build **con** le tre variabili | browser | «Gestionale Aziendale / Magazzino e cantieri» in barra laterale e pagina 404; manifest e icone di `/brand/generico/` raggiungibili senza accesso; foglio A4 con logo e nome, 1 pagina nel PDF; nessuno sbordo |

**Non verificato:** pagina di accesso con Supabase Auth (in demo `/login` rimanda alla home: il marchio è lo stesso componente, provato nella 404 e nei test), installazione reale della PWA su un telefono, comportamento dei browser con un'app già installata.

## Pacchetto «Anagrafiche su database» — parte A: cantieri, personale, account (migrazione 0021, 15 dicembre 2026)

| Controllo | Dove | Esito |
|---|---|---|
| `npm run typecheck`, `npm run lint` | locale | 0 errori, 0 avvisi |
| `npm test` (Vitest) | locale | 470 superati su 470 (baseline 454 + `anagrafiche` 16: regole demo, payload, comandi solo online, lettura `active`) |
| `npm run db:verify` | PGlite | 550 superati, 0 falliti (sezione `anagrafiche`: `_require_admin` e `_anag_require_admin` passano solo il titolare, permessi per ruolo, scrittura diretta rifiutata anche con un GRANT ripristinato, codici duplicati, idempotenza, dati economici e riservati nascosti, archiviazione con affidamenti o giacenza, disattivazione con mezzi, magazzini o bozze, collegamento account, ultimo titolare, audit, nessun effetto sui movimenti). Tre controlli esistenti (0009, 0011, D5) ora scrivono con le funzioni invece che con INSERT/UPDATE diretti |
| `npm run db:verify:clean` | PGlite, senza seed | 82 superati, 0 falliti: 01 e 02 funzionano dopo la 0021, nessun trigger su `auth.users`, modifica e cancellazione di un account in `auth.users` funzionano; con la 0021 saltata fallisce |
| `npm run db:verify:rollback` | PGlite | 30 superati, 0 falliti (0021: catalogo identico dopo rollback e riapplicazione, rifiuto con righe in `registry_operations`) |
| `npm run db:verify:concurrency` | **PostgreSQL 16 reale** | 31 superati, 0 falliti: stesso codice cantiere da due sessioni → uno solo; due titolari che si declassano o disattivano a vicenda → resta un titolare attivo |
| `npm run build` | locale | riuscita |
| Chromium 375 px, demo | browser | titolare: nuovo cantiere (codice in maiuscolo), codice duplicato rifiutato, nuova persona (e-mail in minuscolo), «Collega account» con conferma del ruolo titolare, disattivazione dell'account; capocantiere: Completato/Archiviato non selezionabili, stato del suo cantiere salvato; capocantiere e operaio senza «Collega account»; nessuno sbordo, nessun errore di pagina |

**Non verificato:** progetto Supabase reale (RLS via PostgREST, collegamento con un account vero di Authentication, e-mail
di conferma); «Serve la connessione» si vede solo in modalità Supabase (in demo le azioni restano locali).

## Pacchetto «Anagrafiche su database» — parte B: fornitori, mezzi e attrezzature (migrazione 0024, 17 dicembre 2026)

| Controllo | Dove | Esito |
|---|---|---|
| `npm run typecheck`, `npm run lint` | locale | 0 errori, 0 avvisi |
| `npm test` (Vitest) | locale | 512 superati su 512 (baseline 498 + `anagrafiche-b` 14: partita IVA e IBAN, regole demo, audit senza dati riservati, comandi solo online, payload, lettura senza `supplier_private`, dati locali v7 → v8) |
| `npm run db:verify` | PGlite | 623 superati, 0 falliti (sezione 0024: catalogo e privilegi, solo titolare, EC_PERMESSO per capocantiere e operaio, scrittura diretta rifiutata anche con GRANT e policy ripristinati, duplicati di codice/P.IVA/ragione sociale, idempotenza, pagamento e IBAN non leggibili da capocantiere, operaio, anon e nemmeno dal titolare sulla tabella, audit senza dati riservati in chiaro, disattivazioni bloccate, flusso furgone, nessun effetto su movimenti e giacenze) |
| Controprova `EDIL_SKIP_MIGRATIONS=20261217000024 npm run db:verify` | PGlite | fallisce (codice 1): controlli 0024 falliti, scrittura diretta del titolare ancora possibile |
| `npm run db:verify:clean` | PGlite, senza seed | 91 superati, 0 falliti; con la 0024 saltata fallisce |
| `npm run db:verify:rollback` | PGlite | 46 superati, 0 falliti (0024: catalogo identico dopo rollback e riapplicazione; rifiuto con IBAN o mezzo disattivato, nessuna modifica a metà) |
| `npm run db:verify:concurrency` | **PostgreSQL 16 reale** | 36 superati, 0 falliti: stessa partita IVA da due sessioni → un solo fornitore (l'altra EC_DATI); disattivazione del furgone contro assegnazione di un'attrezzatura a bordo, nei due ordini → mai un'attrezzatura su un mezzo disattivato |
| `npm run build` | locale | riuscita |
| Chromium 375 px, demo (build di produzione) | browser | tre ruoli su Fornitori, Mezzi e scheda mezzo: nessuno sbordo, nessun errore di console; capocantiere e operaio: Fornitori «riservata al titolare», nessun pulsante di gestione mezzi. Titolare: nuovo fornitore (codice maiuscolo, P.IVA e IBAN normalizzati nei dati salvati), IBAN errato segnalato sul campo, P.IVA doppia scritta diversa rifiutata e non salvata, audit senza IBAN; nuovo mezzo disattivato (sparisce dall'elenco, niente Modifica/Assegna), mezzo assegnato non disattivabile |

Test esistenti modificati (nessuno indebolito): in `scripts/verify-sql.ts` «titolare: disattiva un articolo e un fornitore»
(ora con `set_supplier_active` e in più verifica che l'UPDATE diretto sia rifiutato), «titolare: crea e modifica cantieri e
mezzi» (mezzo con `create_equipment`/`update_equipment`, stessi valori economici riletti), «responsabile, commessa e mezzo
non si cambiano con UPDATE/INSERT diretti» (ora tutto rifiutato, note comprese; aggiunta la prova con GRANT ripristinato che
la guardia 0020 risponde ancora EC_PERMESSO e una prova che le note si cambiano con `update_equipment`); in
`scripts/verify-clean-start.ts` le guardie attese passano da 4 a 6. Vitest: versione dei dati 7 → 8 e lista bianca 41 → 47.

**Non verificato:** progetto Supabase reale (lettura per colonna via PostgREST, `supplier_private()` dall'app, tipi generati
dal progetto remoto); «Serve la connessione» si vede solo in modalità Supabase (in demo le azioni restano locali);
il blocco della migrazione con partite IVA doppie già presenti (scritto nella migrazione, non provato con dati).

## Non verificato

- Nessun progetto Supabase reale è stato creato: RLS e RPC sono verificate solo in PGlite
  (e la concorrenza su un PostgreSQL 16 locale). Da provare sul progetto reale: grant per colonna con
  PostgREST e supabase-js (nessun `select *` sulle tabelle con costi), policy di Storage, claim JWT di Auth,
  prestazioni delle funzioni usate dalle policy e del lock dei movimenti, tipi generati dal progetto remoto;
  il login è stato provato solo contro un server Supabase simulato (email reali di invito e
  recupero non provate).
- Nessun deploy su Vercel è stato eseguito.
- Caricamento e download di **documenti** (IndexedDB) non provati nel browser; le foto sì.
- Fotocamera reale di uno smartphone (`capture`) non provata.
- Browser diversi da Chromium e dispositivi fisici non provati.
