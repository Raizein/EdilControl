## Debug totale del sito

Ho provato ogni pagina, dialog e comando per **titolare, capocantiere e operaio** in modalità demo (Playwright, Chromium `it-IT`), ho riletto il codice di dominio e sistemato il layout tablet. Il dettaglio è in [`docs/debug-totale.md`](docs/debug-totale.md): **1824 righe** (elemento × ruolo), tutte chiuse.

Nessuna modifica a database, migrazioni, variabili di Vercel o regole di prodotto.

### In numeri
- **Pagine:** 53 rotte × 3 ruoli × 4 larghezze (375, 768, 1024, 1280) = 636 pagine nel giro automatico (console, risposte HTTP, schermo bianco, scorrimento orizzontale, accesso), ripetuto alla fine per le regressioni.
- **Comandi:** esplorazione automatica di ogni bottone, scheda e menu di ogni pagina per ogni ruolo, comprese le 106 schede di dettaglio dei dati demo; doppio clic su ogni invio; Esc e ritorno del fuoco in ogni dialog.
- **Operaio sul telefono (Fase D, rifatta per intero):** tutto a 375 px con il tocco: «Registra lavoro» in ogni passo con casi limite, materiali dal furgone, foto, tastiera dei campi numerici, doppio tocco, ricarica a metà, correzione chiesta dal capocantiere; ogni dialog e ogni pagina.
- **Accessibilità:** axe-core (WCAG 2.2 A/AA) su tutte le pagine per i tre ruoli: restano solo due falsi positivi (logo e campanella).
- **Bug trovati e corretti: 43** (8 dati, 1 sicurezza, 3 flusso bloccato, 27 errore visibile, 4 estetica), un commit per bug, con test quando la logica è testabile.

### I bug più gravi corretti
- **Numeri con la virgola (era D6):** nei campi `type="number"` «12,5» diventava **125** senza errore. Ora tutti i campi di quantità, prezzo, ore e misura accettano virgola e punto all'italiana («12,5», «12.5», «1.250,5», «1,250.5»). Vuoto, testo e numeri negativi restano respinti con il messaggio del modulo. Provato salvando spesa, ore delle attività, affidamento al furgone, conta del furgone e «Registra lavoro». Restano numerici solo i campi interi (avanzamento %, temperatura).
- **Dati:** il doppio clic creava due richieste, ordini, cantieri, rapportini, dipendenti, fornitori, attività, spese; il doppio clic su «Aggiorna attività» **sommava due volte le ore**; si poteva eliminare un'attività con lavori degli operai registrati (il server lo vieta).
- **Sicurezza:** la chiave API dell'ERP restava valida un'ora in più d'estate (scadenza a +01:00 fissa).
- **Flusso bloccato:** chiudere l'anteprima di una foto mandava la pagina in errore (rapportino, cantiere, lavori); in demo il capocantiere vedeva **vuoto** il furgone di un suo cantiere rifornito dal centrale e non poteva registrare consumo e rientro.
- **Tablet:** tra 768 e 1279 px le tabelle degli elenchi uscivano di 150–360 px nascondendo lo stato: ora usano le card (D9). Sistemate anche le home e la panoramica del magazzino a 1024 px e l'intestazione della scheda furgone.

### Da decidere (nessuna modifica fatta)
- D1 avviso all'uscita da moduli compilati
- D2 DDT in bozza senza righe
- D3 testo di /lavoro per il titolare
- D4 «DDT» o «Documenti di trasporto»
- D5 plurali nei messaggi del server: servirebbe una migrazione, da numerare 0036 o successiva, non scritta
- D7 storico del furgone per il capocantiere
- D8 furgone «non trovato» per il capocantiere
- D9 elenchi a card su tablet: scelta da confermare
- **D10 (nuovo):** in «Registra lavoro», se la pagina si ricarica a metà, si riparte dal passo 1 e quanto scritto si perde (manca una bozza)

Limite noto: nei moduli di modifica, un valore decimale già salvato compare ancora con il punto («6.8»). Si salva comunque correttamente.

### Non verificabile qui (come provarlo a mano è nel documento)
Supabase reale (RLS, funzioni sul progetto vero, coda invii), deploy e variabili Vercel, telefoni e tablet veri (in particolare il **tasto virgola** delle tastiere iPhone/Android), fotocamera, stampa, lettori di schermo, offline reale.

### Verifiche
- `npm run typecheck` ✔ · `npm run lint` ✔ · `npm test` ✔ 643 · `npm run db:verify` ✔ 798 · `npm run db:verify:rollback` ✔ 96 · `npm run build` ✔
- `tests/assistant-ai.test.ts` «10d» a volte fallisce sotto carico (da solo passa); succede già su `main`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
