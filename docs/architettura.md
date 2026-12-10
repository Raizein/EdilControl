# EDILCONTROL — Architettura

Documento tecnico della versione 1 (demo interattiva) e della predisposizione per
la versione reale su Supabase + Vercel.

## 1. Panoramica

| Livello | Demo (oggi) | Versione reale (predisposta) |
|---|---|---|
| UI | Next.js 16 App Router, React 19, Tailwind 4, shadcn/ui | invariata |
| Logica di dominio | `src/features/**`: funzioni pure `(db, input, ctx) => ActionResult` | stesse regole replicate nelle RPC PostgreSQL |
| Dati strutturati | `LocalStorageRepository` (JSON versionato, chiave `edilcontrol:db`) | PostgreSQL Supabase, tabelle con `organization_id` e RLS |
| File | `IndexedDbBlobRepository` | Supabase Storage, bucket privati |
| Identità | selettore di ruolo **simulato** (`edilcontrol:session`) | Supabase Auth + `profiles.user_id` (**attivo** con `NEXT_PUBLIC_DEMO_MODE=false`) |
| Autorizzazione | matrice permessi nel browser (`src/lib/permissions`) | policy RLS + controlli nelle funzioni `SECURITY DEFINER` |

Le pagine (`src/app/(app)/**/page.tsx`) sono Server Components minimi che esportano
`metadata` e montano un componente client. Tutto lo stato vive nello store client
(`src/store/app-store.ts`, `useSyncExternalStore`): nessun dato passa dal server
nella demo, quindi il deploy su Vercel è di fatto statico.

## 2. Flusso dei dati nella demo

```
componente → useActions().run(azione, input)
           → azione pura (features/…) valida input, permessi, regole
           → nuovo DemoDatabase immutabile + audit log + notifiche
           → store → LocalStorageRepository.save() → re-render
```

- **Versionamento.** `schemaVersion` nel documento; all'avvio il repository applica le
  migrazioni in sequenza e rifiuta un documento più recente dell'app.
- **Validazione.** Ogni input passa da schemi Zod (`src/lib/validation/schemas.ts`)
  sia nei form (React Hook Form) sia nelle azioni.
- **Sincronizzazione tra schede.** L'evento `storage` ricarica lo store se un'altra
  scheda modifica i dati.
- **File.** Foto e documenti stanno in IndexedDB; in localStorage resta solo il riferimento.
  Le immagini vengono ridimensionate prima del salvataggio.
- **Ripristino.** `appStore.resetDemo()` svuota localStorage e IndexedDB e ricarica il seed.

## 3. Regole di magazzino

La giacenza **non è un campo**: è la somma dei movimenti per prodotto e magazzino.

- Tipi: `carico`, `acquisto`, `scarico` (consumo in cantiere), `trasferimento`, `reso`,
  `reso_fornitore`, `rettifica`.
- Nessun movimento può portare una giacenza sotto zero (controllo prima della scrittura).
- **Idempotenza**: ogni movimento generato da un processo ha una `operationKey` univoca;
  ripetere l'operazione non crea un secondo movimento.
  - riga di rapportino: `report:{id}:line:{lineId}` (scritta all'invio del rapportino);
  - consegna richiesta: `request:{id}:delivery:{op}:{itemId}`;
  - ricevimento ordine: `order:{id}:delivery:{op}:{itemId}`.
- **Approvare** una richiesta materiali non muove la merce; solo la **consegna** (anche
  parziale) crea lo scarico. Il **ricevimento** di un ordine crea il carico `acquisto`.
- I materiali "già in cantiere" in un rapportino sono registrati ma non toccano il magazzino.
- **Stessa chiave, contenuto diverso = errore.** Se una `operationKey` esiste già ma prodotto, quantità, tipo o
  magazzini sono diversi, `applyMovements` rifiuta l'intera scrittura: un movimento registrato non viene mai
  sostituito né modificato.

### Modello v3 (solo dominio locale, schema demo versione 3)

Niente di questa sezione è ancora nello schema SQL né ha schermate dedicate.

- **Magazzini con tipo** (`Warehouse.kind`): permanenti `principale` e `deposito`; temporanei `furgone`,
  `squadra`, `cantiere`. I temporanei hanno sempre un responsabile; il furgone può avere targa (maiuscolo, senza
  spazi) e collegamento al mezzo (categoria veicoli); il magazzino di cantiere ha il suo cantiere, uno solo aperto
  per cantiere. `isMain` resta per compatibilità (vero solo per `principale`). Chiusura solo a giacenza zero; il
  principale non si chiude. I menu esistenti propongono solo i magazzini permanenti attivi.
- **Ubicazioni** (`WarehouseLocation`): due livelli al massimo, padre nello stesso magazzino, nome unico tra
  fratelli senza distinzione di maiuscole. `ProductLocation` dice dove si trova un articolo in un magazzino (una
  riga per coppia): la giacenza resta per magazzino. `Product.location` resta come «Nota ubicazione (vecchia)».
- **Operazioni** (`StockOperation`, numerate `MOV-AAAA-NNN`): testata con più righe; ogni riga è un movimento con
  `operationId`, chiave `operazione:{chiave operazione}:{prodotto}`. Atomiche, idempotenti, articoli duplicati
  rifiutati (`src/features/inventory/operations.ts`).

  | Operazione | Movimento | Da → A | Obbligatorio |
  |---|---|---|---|
  | carico | `carico_iniziale` | → permanente | |
  | acquisto | `acquisto` | → permanente | fornitore |
  | trasferimento | `trasferimento` | permanente → permanente | |
  | affidamento | `affidamento` | permanente → temporaneo attivo | responsabile |
  | rientro | `rientro` | temporaneo → permanente | |
  | consumo | `scarico_cantiere` | temporaneo → cantiere | cantiere dell'operazione |
  | rettifica | `rettifica` | un solo magazzino | motivo |
  | reso_fornitore | `reso_fornitore` | permanente → | fornitore |
  | reso_cantiere | `reso_cantiere` | cantiere → permanente | entro il netto consegnato |

  Il consumo resta `scarico_cantiere`: i costi di cantiere continuano a basarsi su quel tipo.
- **Permessi** (`stock.<tipo>`): titolare tutto; capocantiere consumo e rientro dai temporanei dei suoi cantieri o
  di cui è responsabile, reso dei suoi cantieri, **nessun affidamento** finché il titolare non risponde alla
  domanda 2; operaio solo consumo dai temporanei di cui è responsabile o del suo cantiere, sul suo cantiere e a
  suo nome. Carico, acquisto, trasferimento, rettifica e reso a fornitore: solo titolare.
- **Migrazione 2→3** dei dati locali: tipo dei magazzini da `isMain`, nuove collezioni vuote, movimenti invariati.
  I movimenti precedenti non hanno `operationId`/`employeeId` (si leggono come `null`). La migrazione 3→4 è
  riservata al modulo Sopralluoghi.

## 4. Modello dati (Supabase)

Migrazioni in `supabase/migrations/`, da applicare in ordine:

1. `…0001_schema.sql` — tabelle, chiavi esterne, vincoli `CHECK`, indici.
2. `…0002_security.sql` — funzioni di supporto, RLS su ogni tabella, bucket e policy Storage.
3. `…0003_functions.sql` — trigger (`updated_at`, audit, numerazione), funzioni RPC.
4. `…0004_security_hardening.sql` — messa in sicurezza (vedi § 5, "Migrazione 0004").

Tabelle principali (tutte con `organization_id`): `organizations`, `profiles`,
`employees`, `sites`, `site_assignments`, `site_issues`, `activities`, `warehouses`,
`suppliers`, `products`, `stock_movements`, `daily_reports` (+ `_workers`, `_works`,
`_materials`, `daily_report_incidents`), `photos`, `material_requests` (+ righe,
consegne), `purchase_orders` (+ righe, ricevimenti), `procurement_events`, `equipment`,
`equipment_assignments`, `documents`, `expenses`, `notifications`,
`notification_reads`, `audit_logs`, `document_counters`.

Scelte rilevanti:

- `profiles.user_id` è nullable e punta ad `auth.users`: i profili del seed non hanno
  un login. Le colonne "autore" puntano a `profiles(id)`.
- Gli **infortuni** sono in una tabella separata (`daily_report_incidents`) con policy
  dedicate: li vedono solo l'autore del rapportino e il titolare.
- `stock_movements` ha `unique (organization_id, operation_key)` e `quantity > 0`.
- Numerazione progressiva per anno (`RAP-2026-001`, `RIC-…`, `ORD-…`) assegnata da
  trigger con un upsert atomico su `document_counters`: nessun doppione in concorrenza.
- Tipi TypeScript generati in `src/types/database.ts` (`npm run db:types`).

## 5. Sicurezza

**Nella demo non c'è sicurezza reale**: tutto gira nel browser e chiunque può
cambiare ruolo o modificare localStorage. I permessi servono a mostrare le schermate
giuste per ogni ruolo.

Nella versione reale:

- **RLS attiva su tutte le tabelle**, nessun accesso per `anon`. Ogni policy filtra per
  `organization_id = auth_org_id()`: nessun accesso tra organizzazioni.
- Funzioni di supporto `SECURITY DEFINER` con `search_path` fissato:
  `auth_profile_id()`, `auth_org_id()`, `auth_role()`, `auth_employee_id()`,
  `has_role(...)`, `can_access_site(site)`, `can_edit_report(id)`, `can_view_report(id)`,
  `storage_path_allowed(path, bucket)`.
- Visibilità per ruolo:
  - **titolare**: tutta l'organizzazione;
  - **capocantiere**: i cantieri di cui è responsabile o a cui è assegnato; niente
    fornitori, costi, ordini;
  - **operaio**: il proprio cantiere, le proprie attività; nessun rapportino altrui.
- **Le scritture critiche passano solo da RPC** (`SECURITY DEFINER`, verificano ruolo e
  cantiere): `stock_movements` non ha policy di insert, quindi un client non può creare
  movimenti direttamente.

  | RPC | Effetto |
  |---|---|
  | `register_stock_movement(p_movement)` | movimento manuale (consumo, carico, rettifica…) |
  | `submit_daily_report(p_report)` | invia il rapportino e crea gli scarichi, una volta sola |
  | `review_daily_report(p_report, p_decision, p_reason)` | presa in carico / approvazione / rifiuto |
  | `update_site_status(p_site, p_status, p_progress)` | stato e avanzamento cantiere |
  | `update_activity_progress(...)` | stato, avanzamento e ore di un'attività |
  | `deliver_material_request(...)` | consegna (anche parziale), un movimento per riga |
  | `receive_purchase_order(...)` | ricevimento merce con DDT, carico `acquisto` |
  | `stock_levels()` | giacenze visibili all'utente |

  Il controllo di giacenza avviene dentro la transazione con lock `FOR UPDATE` sulla
  riga del prodotto, così due consumi simultanei non possono mandare sotto zero.
- **Audit log** via trigger sulle tabelle rilevanti e dentro le RPC (`write_audit`).
- **Storage**: bucket privati `site-photos` (5 MB) e `documents` (10 MB); percorso
  `{organization_id}/{site_id|generale}/…` verificato dalle policy. Download con URL
  firmati a scadenza breve.
- **Chiavi**: nel browser solo `NEXT_PUBLIC_SUPABASE_ANON_KEY`. La service role non ha
  mai il prefisso `NEXT_PUBLIC_` e non è usata dall'app.
- Password gestite da Supabase Auth (mai salvate dall'app); nessun dato sensibile nei log.

### Migrazione 0004 — messa in sicurezza

- **Colonne di workflow protette da trigger** (`*_00_guard`): quantità consegnate e
  ricevute, stati di consegna, revisione dei rapportini e numerazione si modificano solo
  dentro le funzioni `SECURITY DEFINER` (`is_privileged_context()`), mai via API.
- **Richieste materiali**: righe modificabili solo da titolare (richiesta in attesa o
  approvata) o dal capocantiere richiedente (propria richiesta in attesa, cantiere
  accessibile); l'operaio mai. `quantity_approved` solo dal titolare. Testata: cantiere,
  richiedente e numero immutabili; il richiedente può solo modificare note/scadenza/priorità
  o annullare; il titolare segue transizioni di stato esplicite.
- **Segnalazioni**: scrittura solo sui cantieri accessibili; `resolved_by`/`resolved_at`
  impostati dal sistema.
- **Rapportini**: modificabili solo in bozza; stato, revisione e numero solo tramite RPC.
  Un rapportino respinto torna bozza con `reopen_daily_report(id)` (solo l'autore).
- **Integrità tra organizzazioni**: 74 FK composite `(organization_id, colonna)` →
  `(organization_id, id)`; `notification_reads` verificata da trigger. Valgono anche per
  service_role e SQL Editor.
- **Cancellazione di un'organizzazione**: vietata salvo consenso esplicito
  (`set_config('edilcontrol.allow_org_delete', 'on', true)` nella stessa transazione);
  elimina tutti i dati. Le FK in RESTRICT sono diventate NO ACTION e l'audit non scrive
  durante la cascata, così la cancellazione non fallisce a metà.
- **Privilegi**: `anon` non ha alcun privilegio su tabelle e funzioni; `authenticated` ha
  solo i comandi per cui esiste una policy (tabelle scritte solo da RPC: sola lettura;
  `document_counters`: nessuno); `EXECUTE` solo su RPC e funzioni usate dalle policy.
  I privilegi predefiniti per oggetti futuri sono revocati: **ogni nuova migrazione deve
  concedere esplicitamente** i privilegi alle tabelle e funzioni che crea.

### Verifica senza progetto Supabase

`npm run db:verify` applica i privilegi predefiniti di Supabase, poi le migrazioni e il seed in **PGlite** (PostgreSQL in
WebAssembly) con schemi `auth`/`storage` simulati, poi impersona utenti diversi e
controlla RLS e RPC. Esito: [verifiche.md](verifiche.md). **PGlite non è Supabase**:
PostgREST, Auth e Storage reali non sono coinvolti, quindi un collaudo sul progetto
reale resta necessario.

## 6. Codice Supabase nell'app

- `src/lib/supabase/client.ts` — client browser (`createBrowserClient`, chiave anon).
- `src/lib/supabase/server.ts` — client server (`createServerClient`, cookie via
  `await cookies()`), marcato `server-only`.
- `src/repositories/supabase/supabase-repository.ts` — **scheletro non attivo**:
  `SupabaseDataRepository` (load/save non implementati, lanciano un errore esplicito),
  `supabaseCommands()` con le chiamate RPC tipizzate, `SupabaseBlobRepository` per Storage.

## 6bis. Autenticazione (Supabase Auth)

Attiva quando `NEXT_PUBLIC_DEMO_MODE=false`. Senza URL e chiave Supabase l'app resta
bloccata sulla pagina di accesso: non ricade mai sul selettore simulato.

| File | Ruolo |
|---|---|
| `src/proxy.ts` + `src/lib/supabase/proxy.ts` | rinnovo della sessione a ogni richiesta (`getClaims()`), redirect a `/login?next=…` senza sessione, da `/login` all'app con sessione |
| `src/app/(app)/layout.tsx` + `src/lib/auth/session.ts` | seconda verifica sul server: utente + profilo attivo letto via RLS; account senza profilo → schermata "Account non abilitato" |
| `src/lib/auth/actions.ts` | Server Action `signIn`, `signOut`, `requestPasswordReset`, `updatePassword` (ognuna verifica da sé) |
| `src/app/(auth)/…` | pagine `/login`, `/password-dimenticata`, `/aggiorna-password` |
| `src/app/auth/confirm/route.ts` | link email (invito, recupero): `token_hash`+`type` oppure `code` |
| `src/lib/auth/paths.ts` | percorsi pubblici e `safeRedirectPath` contro gli open redirect (test in `tests/auth-paths.test.ts`) |

- Il ruolo arriva da `profiles` (RLS), lo store usa quel profilo come utente corrente e il
  selettore di ruolo è sostituito dal menu utente (Cambia password, Esci).
- **Stato intermedio:** i dati restano ancora quelli locali del browser finché
  l'adattatore Supabase (punto 2 del lavoro restante) non è completato; un banner lo dichiara.
- Messaggi d'errore che non rivelano se un'email esiste.

Configurazione Supabase (Authentication):
1. **URL Configuration** → Site URL = dominio dell'app; Redirect URLs: `https://<dominio>/auth/confirm`
   (e `http://localhost:3000/auth/confirm` per lo sviluppo).
2. **Email Templates** → nei modelli *Invite user* e *Reset password* usare
   `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite` (rispettivamente
   `type=recovery`): il link porta a `/aggiorna-password`.
3. Disattivare le registrazioni libere; invitare gli utenti e collegarli a `profiles.user_id`.

## 7. Messa in produzione

### GitHub
```bash
git init
git add .
git commit -m "EDILCONTROL v1 demo"
git branch -M main
git remote add origin git@github.com:<organizzazione>/edilcontrol.git
git push -u origin main
```
Repository privato. `.env.local` è ignorato; `.env.example` è versionato.

### Supabase
1. Creare il progetto (regione UE, es. Francoforte) e annotare URL e chiave anon.
2. Applicare le migrazioni:
   ```bash
   npx supabase init        # crea supabase/config.toml (non tocca le migrazioni)
   npx supabase login
   npx supabase link --project-ref <ref>
   npx supabase db push --dry-run
   npx supabase db push
   ```
   In alternativa incollare i quattro file di `supabase/migrations/` in ordine nel SQL Editor.
3. Solo per un ambiente di prova: eseguire `supabase/seed.sql`. Poi creare gli utenti in
   Auth e collegarli: `update profiles set user_id = '<uuid auth>' where id = '<profilo>';`
4. Authentication → disattivare le registrazioni libere; invitare gli utenti.
5. Rigenerare i tipi se lo schema cambia: `npm run db:types` (oppure
   `npx supabase gen types typescript --project-id <ref> > src/types/database.ts`).

### Vercel
1. Importare il repository (framework Next.js rilevato automaticamente).
2. Variabili d'ambiente: `NEXT_PUBLIC_DEMO_MODE`, `NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` (Production e Preview).
3. Con `NEXT_PUBLIC_DEMO_MODE=true` il deploy è la demo: ogni visitatore ha i propri dati
   nel proprio browser.

## 8. Lavoro restante per la versione reale

1. ~~Login con Supabase Auth~~ — fatto (§ 6bis); da collaudare su un progetto reale.
2. Completare `SupabaseDataRepository.load()` (lettura tabelle → modello di dominio) e
   sostituire nello store le azioni critiche con `supabaseCommands()`; le altre scritture
   via insert/update soggetti a RLS.
3. Caricamento file su Storage con percorso `{org}/{site}/…` e URL firmati.
4. Notifiche in tempo reale (Supabase Realtime) e invio email solo dopo configurazione esplicita.
5. Collaudo RLS sul progetto reale con utenti veri dei tre ruoli; backup e PITR attivi.
6. Valutazione del titolare su obblighi normativi (privacy, sicurezza nei cantieri):
   l'app non dichiara alcuna conformità o certificazione.
