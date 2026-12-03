# EDILCONTROL

Gestionale per un'impresa edile: cantieri, rapportini giornalieri, attività,
magazzino, richieste materiali, acquisti, personale, mezzi, documenti, costi e report.

> **Versione 1 — demo interattiva.** Tutti i dati sono **dimostrativi e fittizi**
> (aziende, persone, partite IVA "(fittizia)", importi). I dati vivono nel browser
> (localStorage + IndexedDB). Non è un sistema multiutente e non è sicuro per dati
> reali: il ruolo selezionato nel simulatore è un'impostazione del browser, non
> un'autenticazione.

## Avvio rapido

Requisiti: [Node.js](https://nodejs.org) 20.9 o successivo (include npm) e
[Git](https://git-scm.com). Il repository è privato: serve l'invito come collaboratore.

```bash
git clone https://github.com/Raizein/EdilControl.git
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
| `npm run typecheck` | Controllo TypeScript (`tsc --noEmit`) |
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
| Permessi per ruolo | Applicati nella UI e nei servizi di dominio **nel browser**: utili per la demo, **non** una protezione |
| Autenticazione / multiutente | Demo: selettore di ruolo simulato. Con `NEXT_PUBLIC_DEMO_MODE=false`: **login Supabase Auth** (dati ancora locali finché l'adattatore non è collegato) |
| Invio ordini ai fornitori | **Non presente.** "Segna come inviato" cambia solo lo stato; nessuna email/PEC |
| Presenze | Le ore sono quelle dichiarate nei rapportini: **non** sono rilevazioni certificate. Nessuna elaborazione paghe |
| Costi | Stime gestionali su dati dimostrativi, **non** dati contabili certificati |
| Assistente aziendale | **Pianificato**, non collegato ad alcun modello: la pagina lo dichiara |
| Supabase | Schema, RLS, RPC, Storage e seed **scritti e verificati in PGlite**; adattatore applicativo **non collegato** |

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
