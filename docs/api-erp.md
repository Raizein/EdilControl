# API per l'ERP (`/api/v1`)

L'ERP aziendale legge il magazzino di EdilControl e invia gli scarichi dei lavori. Il magazzino vive solo in EdilControl.
Migrazioni: **0027** (API) e **0028** (guardia sul lock dei movimenti). Specifica completa: `GET /api/v1/openapi.json`.

## Chiavi

- Il **titolare** le crea in *Impostazioni → Integrazione ERP*: nome, ambiti (`read`, `write`, `commesse:write`), scadenza facoltativa. Gli ambiti sono separati: `write` non crea commesse e `commesse:write` non scarica né legge.
- Formato `ec_<prefisso 8>_<segreto>`. È mostrata **una sola volta**; il database salva solo `sha256(chiave)`.
  Nessuna funzione accetta l'hash: chi legge la tabella non può usarlo per autenticarsi.
- Si inviano in `Authorization: Bearer <chiave>`. Revocabili; l'elenco mostra ultimo uso e scadenza.
- Chiavi mancanti, errate, revocate o scadute → **401** identico in tutti i casi.

### Come la route parla al database (niente service_role)

Le route usano solo la chiave pubblica (anon), senza sessione, e chiamano le funzioni `api_v1_*`
(SECURITY DEFINER, `search_path` fisso): la chiave è verificata **dentro il database**, che applica
ambito, limiti, registro e regole del magazzino. Chiamare `api_v1_*` direttamente con PostgREST
equivale a chiamare la route: stessa chiave, stesso limite, stesso registro.

**Per questo l'unico interruttore degli scarichi è il flag per azienda nel database**
(*Impostazioni → Integrazione ERP → Scarichi dall'ERP*, spento di default). Non esiste una variabile
d'ambiente: non potrebbe fermare una chiamata che non passa dalla route.

## Letture

| Endpoint | Note |
| --- | --- |
| `GET /articoli?after=<id>&limit≤500` | id, sku, nome, unità, categoria, sottocategoria, attivo (la scorta minima non è esposta) |
| `GET /magazzini` | codice, nome, tipo, attivo, cantiere (`site_code`) |
| `GET /cantieri?after=<id>&limit≤500` | codice, `erp_code` (commessa), nome, stato, date |
| `GET /giacenze?after_seq=<n>` | per articolo e magazzino; `cursor_seq` da riusare. `updated_since` è approssimato |
| `GET /disponibilita?site_code=…&operator_code=…` | materiale con giacenza > 0 che l'operatore può usare in quel cantiere, con quantità e provenienza (furgone/squadra o magazzino del cantiere) |
| `GET /movimenti?after=<seq>&limit≤500` | ordinati per `seq`; ripetere con `after=next_cursor` finché `has_more` è false |

Mai prezzi, costi, fornitori, IBAN, budget, committenti o dati personali (solo `operator_code`).

**Novità senza buchi**: ogni scrittura di movimenti prende il lock `mov:<azienda>` prima di
assegnare il `seq` e lo tiene fino al commit (la 0028 rifiuta qualunque inserimento senza lock),
quindi nella stessa azienda i `seq` diventano visibili in ordine e il cursore non salta righe.
Webhook: non previsti; eventualmente in futuro, sempre affiancati dal cursore.

## Scarichi: `POST /scarichi`

```json
{ "event_id": "LAV-2026-000123", "product_id": "<uuid da /articoli>", "quantity": 2,
  "site_code": "COMM-001", "operator_code": "OP-001", "warehouse": "auto",
  "occurred_at": "2026-12-16T10:30:00+01:00" }
```

- `site_code` = codice commessa ERP nella scheda del cantiere; `operator_code` = codice operatore ERP nella scheda della persona.
- Provenienze ammesse (le stesse di `GET /disponibilita`, regola dei rapportini dell'operaio):
  - `furgone`: furgone o squadra di cui l'operatore è **responsabile** o **membro** (0030: i membri li indica il
    titolare, o il capocantiere per i furgoni e le squadre dei suoi cantieri);
  - `commessa`: magazzino del cantiere, se l'operatore è assegnato al cantiere o ne è capocantiere
    (il server non crea magazzini: se il cantiere non ne ha uno, lo scarico è rifiutato);
  - `auto` (predefinito se `warehouse` manca): prima furgone/squadra, poi cantiere; a parità la giacenza
    maggiore. Lo scarico avviene sempre da **un solo** magazzino.
- `centrale` **non è più accettato** (422): dal magazzino principale l'operatore non scarica; il materiale va
  prima affidato al furgone o al cantiere. Un evento `centrale` già registrato (prima della 0029) ripetuto con gli
  stessi dati restituisce il risultato salvato, senza ricalcolare la provenienza.
- Giacenza insufficiente → 422 `giacenza_insufficiente` con messaggio che nomina articolo, cantiere, operatore e
  dove si trova («disponibili per OP-001 … in: Furgone FUR-01 (2), Magazzino cantiere … (1)»), più `available`
  (massimo in un solo magazzino ammesso) e `sources` (elenco delle provenienze con giacenza).
- **Origine salvata sull'operazione** (`stock_operations.origin = 'erp'`, colonna `erp`, immutabile): nome della
  chiave, `event_id`, codice e nome operatore, `site_code`, `occurred_at` dichiarata e `received_at` di ricezione.
  Nessun indirizzo IP. La risposta la restituisce in `origin`; nell'app è nel dettaglio dell'operazione con il
  filtro «Origine: ERP» nel registro movimenti.
- Stesse regole dell'app: `_post_movement`, giacenza mai negativa, audit, numero `MOV-…`.
- **Idempotenza per azienda + `event_id`** (qualunque chiave): stesso evento con gli stessi dati → **200** con lo
  stesso risultato e `duplicate: true`; con dati diversi → **409**, nulla cambia.

| Stato | Codice | Quando |
| --- | --- | --- |
| 201 / 200 | — | registrato / già registrato |
| 401 | `chiave_non_valida` | chiave assente, errata, revocata, scaduta |
| 403 | `ambito_non_concesso`, `scritture_disabilitate` | chiave senza `write`, interruttore spento |
| 404 | `non_trovato` | articolo, `site_code`, `operator_code` |
| 409 | `event_id_in_conflitto` | stesso `event_id`, dati diversi |
| 413 / 415 | — | corpo oltre 4 KB / non JSON |
| 422 | `dati_non_validi`, `stato_non_valido`, `giacenza_insufficiente` | con `available` e `sources` per la giacenza |
| 429 | `limite_superato`, `troppi_tentativi` | header `Retry-After: 60` |
| 503 | `servizio_non_disponibile` | riprovare |

**Ritentativi**: su 429, 5xx o rete, ripetere con **lo stesso `event_id`** e attesa crescente. Mai su 4xx diversi da 429.

## Commesse in bozza: `POST /commesse`

Ambito chiave **`commesse:write`**: crea solo commesse in bozza; non legge (serve `read`) e non scarica
(serve `write`). Si sceglie in Impostazioni → Integrazione ERP. Vale lo stesso interruttore delle scritture
dell'azienda (`api_settings.writes_enabled`, spento di default).

```json
{ "event_id": "COMM-2026-0042", "site_code": "COMM-042", "name": "Ristrutturazione di prova",
  "client": "Cliente di prova", "address": "Via Prova 1", "city": "Città di prova" }
```

- Campi ammessi: `event_id`, `site_code`, `name` (obbligatori), `client`, `address`, `city`, e `occurred_at`
  facoltativo (solo come dato dell'origine). **Qualunque altro campo → 422** (budget, importo, capocantiere,
  squadra, stato, avanzamento, date, codice interno, note).
- La commessa nasce in stato **pianificazione**, avanzamento 0, budget 0, senza importo, capocantiere né
  personale; date di inizio e fine = giorno di ricezione. La rende attiva (e completa date e importi) il
  titolare dall'app.
- Codice interno generato dal server (`ERP-<anno>-<n>`); `site_code` diventa il codice commessa ERP.
- Idempotenza su azienda + `event_id`: stesso contenuto → **200** con la risposta salvata e `duplicate: true`;
  contenuto diverso → **409** `event_id_in_conflitto`. `site_code` già usato da una commessa (anche creata
  dall'app) → **409** `commessa_esistente`. Nessuna commessa esistente viene modificata o cancellata.
- Origine ERP salvata sulla commessa (immutabile: nome chiave, `event_id`, `site_code`, `occurred_at`,
  `received_at`; nessun IP) e nell'audit (`api.commessa_bozza`). La risposta la restituisce in `origin`.

## Limiti e registro

- 120 letture e 30 scritture al minuto per chiave (`_api_rate_limit`).
- Tentativi con chiave non valida: **nessuna riga per tentativo**. Un contatore globale per minuto
  (`api_auth_failures`), al massimo 5 righe di registro al minuto; oltre 600 tentativi al minuto → 429.
- Registro (`api_call_log`): endpoint, stato, codice errore, `event_id`, durata. Nessun corpo, header, chiave o IP. Conservato 90 giorni.

Se non c'è nessuna provenienza, il messaggio dice che l'articolo «non è affidato a OP-001 …, né a un furgone o una
squadra di cui fa parte, né disponibile nel magazzino del cantiere …» (0030).

## Rollback

`docs/rollback/0030_membri_furgoni_squadre.sql` (si rifiuta se esiste almeno un membro; da eseguire prima della 0029),
`docs/rollback/0032_api_erp_commesse.sql` (si rifiuta se esistono commesse create dall'ERP o chiavi `commesse:write`; da eseguire per primo),
`docs/rollback/0029_api_erp_disponibilita.sql` (si rifiuta se esistono scarichi `furgone`/`auto` o operazioni con origine ERP; da eseguire prima della 0028/0027),
`docs/rollback/0028_guardia_lock_movimenti.sql` (solo trigger, indipendente) e `docs/rollback/0027_api_erp.sql`
(si rifiuta se esistono chiavi, scarichi ERP o codici ERP).
