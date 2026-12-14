# EDILCONTROL

Gestionale per un'impresa edile: cantieri, rapportini giornalieri, attività,
magazzino, richieste materiali, acquisti, personale, mezzi, documenti, costi e report.

> **Versione 1 — demo interattiva.** Tutti i dati sono **dimostrativi e fittizi**
> (aziende, persone, partite IVA "(fittizia)", importi). I dati vivono nel browser
> (localStorage + IndexedDB). Non è un sistema multiutente e non è sicuro per dati
> reali: il ruolo selezionato nel simulatore è un'impostazione del browser, non
> un'autenticazione.

## Marchio

Nome, sottotitolo e logo si configurano con `NEXT_PUBLIC_BRAND_NAME`, `NEXT_PUBLIC_BRAND_TAGLINE` e
`NEXT_PUBLIC_BRAND_LOGO` (senza variabili l'app resta com'è): `docs/marchio.md`.

## Avvio rapido

Requisiti: [Node.js](https://nodejs.org) 20.9 o successivo (include npm) e
[Git](https://git-scm.com). Il repository è pubblico e accessibile su GitHub.

```bash
git clone https://github.com/t3rmik/EdilControl.git
cd EdilControl
npm install
npm run dev
```

Aprire <http://localhost:3000>. Non serve alcuna configurazione: senza `.env.local`
l'app parte in modalità demo. Il server si ferma con `Ctrl+C`.

Per provare la versione ottimizzata di produzione: `npm run build` e poi `npm run start`.

## Comandi

| Comando | Cosa fa |
|---|---|
| `npm run dev` | Server di sviluppo (Turbopack) |
| `npm run build` | Build di produzione |
| `npm run start` | Avvia la build di produzione |
| `npm run lint` | ESLint |
| `npm run typecheck` | Controllo TypeScript (`next typegen`, poi `tsc --noEmit`) |
| `npm test` | Test automatici (Vitest) su seed e flussi di dominio |
| `npm run db:seed-sql` | Rigenera `supabase/seed.sql` dagli stessi dati della demo |
| `npm run db:types` | Rigenera `src/types/database.ts` dallo schema delle migrazioni |
| `npm run db:verify` | Esegue migrazioni + seed in PostgreSQL locale (PGlite) e verifica RLS e RPC impersonando utenti diversi |

## Come provare la demo

- **Ruoli.** Dal selettore in alto (contrassegnato come *simulazione*) si cambia utente:
  - Marco Ferretti — Titolare (admin): vede tutto;
  - Luca Moretti / Andrea Galli — Capocantiere: vedono solo i propri cantieri;
  - Giuseppe Esposito — Operaio: vista ridotta, consumi e segnalazioni sul proprio cantiere.
- **Flusso principale.** Cantiere → nuovo rapportino con materiali "dal magazzino" →
  invio → la giacenza scende esattamente della quantità indicata → movimento visibile in
  Magazzino, nella cronologia del cantiere e in dashboard.
- **Ripristino.** "Ripristina dati demo" (link nel banner demo → Impostazioni, profilo
  Titolare) cancella dati e file locali e ricarica i dati iniziali, previa conferma.

## Cosa è reale e cosa è simulato

| Area | Stato nella demo |
|---|---|
| Interfaccia, navigazione, moduli, validazioni | Reale (funzionante nel browser) |
| Persistenza | Reale ma **locale**: localStorage versionato con migrazioni; foto e file in IndexedDB |
| Calcolo giacenze | Reale: giacenza derivata dai movimenti, mai negativa, operazioni idempotenti |
| Magazzini temporanei, ubicazioni, operazioni a più righe | **Solo modello di dominio** (schema demo v3, con test): nessuna schermata ancora; i menu esistenti propongono solo i magazzini fissi. Lo schema SQL non li conosce ancora |
| Permessi per ruolo | Applicati nella UI e nei servizi di dominio **nel browser**: utili per la demo, **non** una protezione |
| Autenticazione / multiutente | Demo: selettore di ruolo simulato. Con `NEXT_PUBLIC_DEMO_MODE=false`: **login Supabase Auth** (dati ancora locali finché l'adattatore non è collegato) |
| Invio ordini ai fornitori | **Non presente.** "Segna come inviato" cambia solo lo stato; nessuna email/PEC |
| Presenze | Le ore sono quelle dichiarate nei rapportini: **non** sono rilevazioni certificate. Nessuna elaborazione paghe |
| Costi | Stime gestionali su dati dimostrativi, **non** dati contabili certificati |
| Assistente aziendale | **Pianificato**, non collegato ad alcun modello: la pagina lo dichiara |
| Supabase | Schema, RLS, RPC, Storage e seed **verificati in PGlite**; lettura dal database **collegata in sola lettura** (scritture e Storage da collegare; collaudo: `docs/collaudo-supabase.md`) |

Dettagli tecnici, modello dati e sicurezza: [docs/architettura.md](docs/architettura.md).
Esito delle verifiche eseguite: [docs/verifiche.md](docs/verifiche.md).

## Struttura

```
src/
  app/(app)/…            pagine (App Router), una cartella per sezione
  components/…           componenti UI per modulo + ui/ (shadcn)
  features/…             servizi di dominio puri: (db, input, ctx) => risultato
  lib/                   permessi, validazione Zod, seed, utilità, client Supabase
  repositories/          contratti di persistenza + implementazione locale e scheletro Supabase
  store/                 store dell'app (useSyncExternalStore) e hook
  types/                 modello di dominio + tipi database generati
supabase/
  migrations/            schema, sicurezza (RLS, Storage), funzioni RPC
  seed.sql               dati dimostrativi generati
scripts/                 generazione seed/tipi e verifica SQL
tests/                   test Vitest
```

## Passare a Supabase, GitHub e Vercel

La procedura completa è in [docs/architettura.md](docs/architettura.md#messa-in-produzione).
In sintesi:

1. **GitHub** — `git init`, primo commit, push su un repository **privato**.
   `.env.local` è escluso da `.gitignore`.
2. **Supabase** — creare un progetto (regione UE), poi applicare le migrazioni
   (`npx supabase link --project-ref <ref>` e `npx supabase db push`, oppure incollarle
   in ordine nel SQL Editor). Il seed è solo per ambienti di prova.
3. **Vercel** — importare il repository, impostare `NEXT_PUBLIC_DEMO_MODE`,
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Con
   `NEXT_PUBLIC_DEMO_MODE=true` il deploy è una demo statica senza database.

Prima di usare dati reali bisogna completare l'autenticazione e l'adattatore Supabase
(vedi "Lavoro restante" nella documentazione di architettura).
info nuovo aggiornamento, piano d'azione per sopralluogi: 
n1. sopralluogo e preventivo dati da prendere: posizione(locazione cantiere), risorse umane(nr. operai), materiali mezzi, costi e tempistiche(stima). input output
disporre. un reparto sopralluogo per realizzazione poi di un eventuale preventivo, se ne occupa il responsabile(capo cantiere) che dovrà fornire Piu informazioni possibili, per poter poi realizzare un progetto, con attività del cantiere(pavimento, pittura, cartongesso cucina, rifare balconata/facciata etc.) , e fornire un preventivo al cliente compito che non sarà del capocantiere ma serviranno i dati del capo cantiere presi durante il sopralluogo misure particolari, planimetria le stime su tempi, costi e materiali. possibilità di aggiunte fotografiche, e possibilità di fare un audio che poi viene trascritto per bene

CAPOCANTIERE (in cantiere, da telefono)        TITOLARE / UFFICIO
───────────────────────────────────────        ─────────────────────────────────
1. Crea il sopralluogo (bozza)
2. Posizione, cliente, accessi
3. Lavorazioni con misure, materiali,
   ore e foto
4. Planimetria e foto generali
5. Note vocali → trascrizione
6. Squadra, mezzi, tempi, costi stimati
7. "Invia all'ufficio" ─────────────────►      8. Rivede (o rimanda in bozza con una nota)
                                               9. "Crea preventivo" dal sopralluogo
                                              10. Prezzi, ricarico, IVA → "Scarica PDF"
                                              ─────────── fine del perimetro dell'app ───────────
                                              (invio al cliente, accettazione, apertura del
                                               cantiere: fuori, via email; il cantiere si crea
                                               a mano con "Nuovo cantiere" come oggi)

Fase	Contenuto
1	Tipi, migrazione 3→4, seed, permessi, servizi sopralluogo con test
2	Procedura a passi su telefono e scheda sopralluogo, con foto e planimetrie
3	Note vocali: registrazione, archiviazione, trascrizione
4	Preventivo: generazione dal sopralluogo, modifica, definitivo, revisioni, PDF
5	Migrazione Supabase (senza la RPC di conversione), RLS, db:verify
6	Navigazione, elementi in home, notifica "sopralluogo inviato"



Chi compila il preventivo: solo il titolare o un nuovo ruolo "ufficio"?
Il capocantiere vede i costi stimati?
Il prezzo è costo + ricarico, oppure serve un listino lavorazioni?
Va bene la trascrizione su Cloudflare?
Servono sopralluoghi su un cantiere già esistente?


 il capo cantiere prepara il il preventivo, che deve essere accettato poi dal reparto di produzione, il passaggio è ( teorico perché prima del sopralluogo avviene tutto al di fuori,: cliente invia richiesta- reparto commerciale che verifica se serve un sopralluogo ecc o dati particolari- reaprto produttivo, che assegna il lavoro a un capo cantiere,  che va a  fare il sopraluogo sapendo già alcuni dati ovvero quelli forniti dal cliente  nella primka domanda, va a fare il delle stime,e realizza una prima bozza di preventivo, passa tutto al ufficio tecnico che si occupa di sistemare il progetto , presenta ikl progetto al ufficio produttivo, che valida il progetto e organizza tutte le attività del progetto quindi balcone, rifare il pavimento, etc. e infine passa tutto al ufficio commerciale che si occupa di di finalizzare il preventivo da dare la cliente



FUORI DALL'APP (per ora)                  NELL'APP (adesso)                          PIÙ AVANTI
───────────────────────                   ─────────────────────────────              ─────────────────────
Cliente → richiesta                       Capocantiere:                              Ufficio tecnico: sistema il progetto
Commerciale → serve sopralluogo?   ──►    • sopralluogo (dati del cliente       ──►  Produzione: valida, organizza attività
Produzione → assegna capocantiere           già noti + rilievo sul posto)            Commerciale: preventivo finale al cliente
                                          • stime di risorse, tempi, costi
                                          • prima bozza di preventivo
                                          • "Invia all'ufficio tecnico"

(gni passo si salva in bozza da solo: si può interrompere in cantiere e riprendere dopo.)

Procedura a passi del capocantiere
Passo	Contenuto
1. Richiesta	Dati già noti: cliente, contatti, indirizzo, testo della richiesta del cliente, dati particolari segnalati da commerciale o produzione, data del sopralluogo
2. Posizione e accessi	GPS ("Usa la mia posizione"), piano, ascensore, ZTL, condominio, occupazione suolo, ponteggio necessario
3. Lavorazioni	Per ognuna (pavimento, pittura, cartongesso, cucina, balcone, facciata…): zona, misure, materiali, ore stimate, foto, note vocali
4. Planimetria e foto	Planimetria (immagine o PDF) e foto generali
5. Risorse e tempi	N. operai, mezzi (da anagrafica o a noleggio) con giorni di utilizzo, data di inizio possibile, durata
6. Bozza di preventivo	Costi calcolati in automatico e modificabili: materiali, manodopera, mezzi, voci extra (smaltimento, ponteggio, oneri sicurezza)
7. Riepilogo e invio	Controllo dei dati mancanti, poi "Invia all'ufficio tecnico"


Ruoli, finché non esistono gli uffici
Capocantiere: crea, compila e invia i propri sopralluoghi. Vede i costi, perché la bozza la prepara lui.
Titolare: vede tutti i sopralluoghi e può rimandarli "da integrare". Fa le veci dell'ufficio tecnico finché quel ruolo non esiste.
Titolare, facoltativo: può creare un sopralluogo già con i dati della richiesta e assegnarlo a un capocantiere, che lo trova pronto.
Operaio: nessun accesso.
Cosa produce
Scheda sopralluogo completa: posizione su mappa, lavorazioni con misure, galleria foto, planimetrie, note vocali con trascrizione.
Bozza di preventivo stampabile / PDF per l'ufficio tecnico: costi per lavorazione e totali, tempi, risorse.


Fasi
Dominio:
tipi, migrazione dei dati demo dalla versione 3 alla 4 (la versione 3 è quella del magazzino), sopralluoghi di esempio;

Interfaccia: elenco, procedura a 7 passi per telefono, scheda, foto e planimetrie, voce di menu e scorciatoia nella home del capocantiere.
Note vocali: registrazione salvata subito sul telefono, poi trascrizione. Se la trascrizione non è disponibile, il testo si scrive a mano.
Bozza di preventivo: calcolo, stampa/PDF, invio all'ufficio tecnico con notifica.
Supabase: tabelle, RLS e bucket per i file del sopralluogo.
