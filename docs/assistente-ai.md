# Assistente digitale — AI Cloud (Cloudflare Workers AI)

Stato: implementato, **non ancora configurato**. Senza credenziali l'assistente risponde con il
motore a regole (`src/features/assistant/engine.ts`).

**Ambienti.** Nella demo ruolo e contesto arrivano dal browser e non sono verificati sul server,
quindi l'AI demo funziona solo:

| Ambiente | AI demo |
|---|---|
| Production (`VERCEL_ENV=production`) | **Sempre disattivata**: la POST riceve 503 `disabled` prima che il corpo venga letto, anche con le credenziali Cloudflare. |
| Preview (`VERCEL_ENV=preview`) | Solo con `ASSISTANT_DEMO_AI=on`. Le Preview vanno tenute protette con Vercel Authentication (impostazione del progetto: il codice non può verificarla). |
| Sviluppo locale (`npm run dev`) | Solo con `ASSISTANT_DEMO_AI=on` in `.env.local` e solo da `localhost`. |
| Qualsiasi altro ambiente (build di produzione fuori da Vercel, valori sconosciuti) | Disattivata. |

## Modello e piano

- Provider: Cloudflare Workers AI, REST API `POST /client/v4/accounts/{ACCOUNT_ID}/ai/run/{model}`.
- Modello: `@cf/google/gemma-4-26b-a4b-it` (verificato sulla documentazione ufficiale: disponibile,
  non incluso tra i modelli che richiedono Workers Paid).
- Piano: **Workers Free**, 10.000 Neurons al giorno per account, ripristino alle 00:00 UTC.
  Non attivare Workers Paid, crediti prepagati o pagamenti automatici.
- Prezzo di listino del modello: 9.091 Neurons per milione di token in ingresso e 27.273 per
  milione di token in uscita.

## Architettura

| File | Ruolo |
|---|---|
| `src/features/assistant/ai-context.ts` | Browser. Costruisce un riepilogo sintetico (max 6.000 caratteri) con il motore a regole, nel perimetro del ruolo. Le richieste di azione e le domande fuori perimetro non arrivano all'AI. |
| `src/features/assistant/ai-client.ts` | Browser. Una domanda = una `POST /api/assistant`; nessun nuovo tentativo automatico. |
| `src/app/api/assistant/route.ts` | Route Handler. `GET` = stato della configurazione (non chiama Cloudflare); `POST` = una chiamata al modello. |
| `src/features/assistant/ai-server.ts` | Solo server. Validazione, limiti, chiamata REST, gestione errori, fallback, blocco quota fino alle 00:00 UTC. |
| `src/features/assistant/ai-protocol.ts` | Tipi, limiti e messaggi condivisi (nessun segreto). |

Parametri inviati: `messages`, `max_completion_tokens: 500`, `temperature: 0.2`,
`chat_template_kwargs.enable_thinking: false` (niente ragionamento esteso, meno token generati),
`stream: true`. Il server legge lo stream SSE (`chat.completion.chunk`, testo in
`choices[0].delta.content`, chiusura `data: [DONE]`) e restituisce al browser un'unica risposta JSON.
Limiti: 15 s per il primo contenuto, 45 s complessivi; `maxDuration` della route 60 s; timeout
del browser 60 s. Misura reale (04/12/2026, contesto di circa 4.000 caratteri): primo contenuto
in circa 1 s, risposta completa (400 token) in circa 9 s, circa 28 Neurons.
Nessuno strumento (`tools`) e nessun function calling: il modello riceve testo e restituisce testo.

## Configurazione (da fare una volta)

1. Creare un account Cloudflare (piano Free) e annotare l'**Account ID** (dashboard → Workers AI).
2. Creare un **API Token** con i permessi `Workers AI - Read` e `Workers AI - Edit`, limitato all'account.
3. Su Vercel, nel progetto: Settings → Environment Variables, **solo** ambiente **Preview**:
   - `CLOUDFLARE_ACCOUNT_ID` = Account ID (32 caratteri esadecimali)
   - `CLOUDFLARE_API_TOKEN` = token (tipo "Sensitive")
   - `ASSISTANT_DEMO_AI` = `on`
   Verificare che le Preview siano protette da Vercel Authentication (Settings → Deployment Protection).
   Le variabili di sistema `VERCEL_ENV`, `VERCEL_URL` e `VERCEL_BRANCH_URL` devono essere esposte
   (impostazione predefinita): senza, l'AI resta spenta o rifiuta l'origine.
4. Ridistribuire la Preview del branch. Nella pagina Assistente il badge diventa «AI Cloud attiva».
5. In locale (facoltativo): le stesse tre variabili in `.env.local`, mai nel repository.

Le credenziali non vanno mai incollate in chat, nel codice, nei log o in variabili `NEXT_PUBLIC_`.

## Fallback

| Situazione | Comportamento |
|---|---|
| Production, ambiente non ammesso o `ASSISTANT_DEMO_AI` diverso da `on` | Badge «AI Cloud non attiva», 503 `disabled` prima di leggere il corpo, nessuna chiamata a Cloudflare. |
| `Origin` assente o non ammesso | 403 `forbidden`, prima di leggere il corpo. Ammessi solo `https://$VERCEL_URL` e `https://$VERCEL_BRANCH_URL` in Preview, `localhost` in sviluppo. |
| `Content-Type` diverso da `application/json` | 415, prima di leggere il corpo. |
| Variabili assenti o non valide | Badge «AI Cloud non configurata», risposte del motore locale (a regole). |
| `NEXT_PUBLIC_DEMO_MODE=false` | AI disattivata: con dati reali serve prima l'autorizzazione verificata sul server. |
| 429 con codice 3036 (quota giornaliera) | Badge «AI Cloud: limite di oggi esaurito» e messaggio «Il limite gratuito giornaliero di AI Cloud è esaurito…», niente altri tentativi fino alle 00:00 UTC (per istanza) e per il resto della sessione nel browser. |
| 429 senza codice quota | «Il servizio AI Cloud è momentaneamente occupato», risposta del motore locale. |
| 401 / 403 | Badge «AI Cloud non autorizzata», messaggio «Le credenziali di AI Cloud non sono valide…», nessun nuovo tentativo nella sessione. |
| Nessun contenuto entro 15 s, oltre 45 s complessivi, o errore di rete | Risposta del motore a regole; nel log fase e durata. |
| Stream senza `[DONE]`, evento non valido o errore nello stream | Risposta del motore a regole (mai una risposta parziale). |
| `finish_reason: length` | Risposta mostrata con l'avviso «Risposta incompleta. Risposta interrotta per il limite di lunghezza.» |

## Interfaccia (pagina Assistente)

- **Avvio**: saluto, perimetro del ruolo, indicatori del momento e domande proposte raggruppate per tema
  (Priorità, Cantieri, Materiali e magazzino, Verifiche; per l'operaio un elenco unico).
- **Provenienza sempre dichiarata**: ogni risposta ha l'etichetta «Motore locale» o «AI Cloud». Le
  risposte AI riportano che non sono una conferma ufficiale e permettono di confrontarle con i dati del
  motore locale («Confronta con i dati del motore locale»).
- **Stato del servizio**: badge sotto il titolo e sezione «Come funziona» (pannello laterale da
  desktop, sezione espandibile su smartphone) con chi risponde, cosa consulta il ruolo, i limiti e
  dove vanno i dati.
- **Interrompi**: durante l'attesa di AI Cloud il pulsante «Invia» diventa «Interrompi» (anche Esc nel
  campo). Il browser smette di attendere e mostra la risposta del motore locale; la richiesta già
  inviata non viene annullata sul server. Finché non si chiude, le nuove domande ricevono la risposta
  del motore locale: mai due chiamate in parallelo.
- **Accessibilità**: annunci brevi in un'unica regione `role="status"` (mai il testo intero della
  risposta), fuoco che torna al campo dopo le domande scelte da tastiera, nessun pulsante disattivato
  mentre ha il fuoco.

## Perimetro dei dati

- **Attività**: «oggi» comprende solo le attività aperte già iniziate (o in corso) con scadenza oggi
  o successiva. Le attività con scadenza superata sono «in ritardo»: restano nei riepiloghi (in
  coda alla risposta «oggi» con l'etichetta «In ritardo», nella sezione «attività in ritardo» e nei
  conteggi), ma non sono mai presentate come attività di oggi. Le attività future sono nelle scadenze.
- **Dati economici** (valore del magazzino, budget dei cantieri, costi): solo con il permesso
  `costs.view`, come nelle pagine del gestionale. Senza il permesso non compaiono nel motore a
  regole, nel contesto per l'AI né nella gravità degli avvisi dei cantieri.
- **Domande riservate**: prima di qualsiasi POST, un controllo locale e deterministico
  (`restrictedTopic` in `engine.ts`) risponde «Informazione non disponibile per il tuo ruolo» a:
  - domande economiche (costi, budget, margini, guadagni, fatturato, prezzi, valori, stipendi,
    paghe) di chi non ha `costs.view`;
  - domande dell'operaio su attività, lavori o dati di altri dipendenti, quando identificabili
    (nome o cognome di un collega, «colleghi», «altri operai»…).

  Queste domande non arrivano al server e non consumano quota; il blocco non dipende dalle
  istruzioni del modello.

## Limiti noti

- Nella demo il ruolo è simulato nel browser e il contesto è costruito nel browser: il filtro per
  ruolo **non** è un'autorizzazione verificata sul server. Per questo l'AI demo è limitata alle
  Preview protette e allo sviluppo locale. Prima di usare l'AI in Production servono autenticazione
  (Supabase Auth), contesto costruito sul server e limiti condivisi tra istanze.
- Il controllo di `Origin` blocca le chiamate da altri siti nel browser, ma non autentica: un
  client diverso da un browser può impostare qualsiasi intestazione.
- Il limite di frequenza (6 domande/minuto per IP, 30/minuto per istanza) e il blocco della quota
  sono in memoria della singola istanza Vercel: sono una protezione di base, non un contatore
  globale della quota.
- Non esiste un contatore affidabile dei Neurons residui: il consumo reale si legge nella
  dashboard Cloudflare.
- Il controllo delle domande riservate si basa su parole chiave e nomi: una formulazione non
  prevista arriva all'AI, che però riceve solo il contesto già filtrato per ruolo. Non sostituisce
  l'autorizzazione verificata sul server.
