# Debug totale — lista di controllo

Branch `fix/debug-totale` (da `origin/main` 0b46aa2). Prove nel browser in **modalità demo** (dati locali, ruolo
simulato) con Playwright (Chromium, `it-IT`, fuso `Europe/Rome`), più rilettura del codice di dominio.

**Ruoli:** T = titolare (Marco Ferretti), C = capocantiere (Luca Moretti), O = operaio (Giuseppe Esposito).
**Stati:** da fare · ok · bug · corretto · da decidere.

Ogni riga «Pagina …» elenca gli elementi realmente presenti nella pagina (raccolti dal browser a 1280 px per ogni
ruolo). Le righe dei record (una per riga di tabella) sono riassunte in «apri dettaglio (righe elenco)»; i menu
azioni di riga in «menu azioni di riga». Per ogni elemento si è controllato, dove ha senso: funzionamento con dati
vuoti, lunghi e con caratteri speciali, doppio clic, ricarica, Esc/Invio/Tab; stati di caricamento, vuoto ed
errore; console e richieste di rete; permessi (anche da URL diretto); testi; accessibilità di base.

## Riepilogo

Righe totali: **1012** — da fare: **871** · ok: **141**

## Controlli automatici su tutte le pagine

Giro automatico di **53 rotte × 3 ruoli × 4 larghezze (375, 768, 1024, 1280 px) = 636 pagine**: errori e avvisi
in console, risposte HTTP ≥ 400, schermo bianco, scorrimento orizzontale (`scrollWidth`), blocchi di accesso.

## Inventario

### Elementi comuni (intestazione, menu, scorciatoie)

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Link «Vai al contenuto» | T, C, O | da fare |  |
| Logo → Home | T, C, O | da fare |  |
| Menu laterale: gruppi e voci per ruolo | T, C, O | da fare |  |
| Menu laterale: voce attiva evidenziata | T, C, O | da fare |  |
| Contatori nel menu (lavori, notifiche) | T, C, O | da fare |  |
| Bottone «Registra lavoro» nel menu | O | da fare |  |
| Barra in basso su telefono (5 voci) e «Altro» | T, C, O | da fare |  |
| Menu a scomparsa su telefono (apri, chiudi, Esc) | T, C, O | da fare |  |
| Breadcrumb | T, C, O | da fare |  |
| Cerca… (Ctrl K / ⌘K) | T, C, O | da fare |  |
| Campanella notifiche | T, C, O | da fare |  |
| Selettore ruolo simulato | T, C, O | da fare |  |
| Banner demo e «Percorso demo» | T, C, O | da fare |  |
| Indicatore invii in attesa | T, C, O | da fare |  |
| Pagina non trovata (404) | T, C, O | da fare |  |
| Errore di pagina (error.tsx) | T, C, O | da fare |  |
| Login / password dimenticata / aggiorna password (solo modalità reale) | — | da fare |  |
| API /api/v1/* e /api/assistant (solo modalità reale) | — | da fare |  |

### Pagina /dashboard

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Assistente digitale | T, C | da fare |  |
| link · Nuovo cantiere | T | da fare |  |
| link · apri dettaglio (righe elenco) | T, C, O | da fare |  |
| link · Cantieri , elenco completo | T | da fare |  |
| link · Attività , elenco completo | T | da fare |  |
| link · Coordinamento subappalto impianto elettrico Ristrutturazione | T | da fare |  |
| link · Montaggio strutture prefabbricate Capannone Industriale · Ma | T | da fare |  |
| link · Isolamento a cappotto facciata nord Scadenza #/#/# · #% · Co | T | da fare |  |
| link · Muratura nuove partizioni interne Scadenza #/#/# · #% · Rist | T | da fare |  |
| link · Magazzino , prodotti sotto scorta | T | da fare |  |
| link · Tutti i prodotti sotto scorta (#) | T | da fare |  |
| link · Costi e contabilità | T | da fare |  |
| link · Report e statistiche | T | da fare |  |
| link · Intonaci interni piano primo Inizio · Ristrutturazione Villa | T | da fare |  |
| link · Rifacimento impianto idraulico bagni Scadenza a rischio · #% | T | da fare |  |
| link · Tinteggiatura vano scala Inizio · Condominio Via Roma | T | da fare |  |
| link · Scadenze documenti → | T | da fare |  |
| bottone · Ristrutturazione Villa Rossi | C | da fare |  |
| bottone · Capannone Industriale | C | da fare |  |
| bottone · Appartamento Bianchi | C | da fare |  |
| link · Compila rapportino | C | da fare |  |
| link · Verifica lavori Nessuno da verificare | C | da fare |  |
| link · Richiedi materiali Al titolare, con la data in cui servono | C | da fare |  |
| bottone · Registra consumo Materiale preso dal magazzino | C | da fare |  |
| bottone · Segnala un problema Blocchi, danni, sicurezza | C | da fare |  |
| link · Segnalazioni , elenco completo | C | da fare |  |
| link · Coordinamento subappalto impianto elettrico Scadenza #/#/# · | C | da fare |  |
| link · Infiltrazione dal solaio bagno piano primo Aperta # giorni f | C | da fare |  |
| link · Attività , elenco completo del cantiere | C | da fare |  |
| link · Muratura nuove partizioni interne Doveva finire il #/#/# · # | C | da fare |  |
| bottone · Aggiorna avanzamento: Muratura nuove partizioni interne | C | da fare |  |
| link · Rifacimento impianto idraulico bagni Scadenza #/#/# · #% · D | C | da fare |  |
| bottone · Aggiorna avanzamento: Rifacimento impianto idraulico bagni | C | da fare |  |
| link · Intonaci interni piano primo Inizio previsto #/#/# · Giusepp | C | da fare |  |
| link · Richieste , elenco completo del cantiere | C | da fare |  |
| link · Registra lavoro Su: Muratura nuove partizioni interne | O | da fare |  |
| bottone · Aggiungi foto | O | da fare |  |
| bottone · Segnala un problema | O | da fare |  |
| link · Le mie attività | O | da fare |  |
| bottone · Aggiorna avanzamento : Muratura nuove partizioni interne | O | da fare |  |

### Pagina /cantieri

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Nuovo cantiere | T | da fare |  |
| campo · Cerca per nome, codice, cliente, indirizzo… | T, C, O | da fare |  |
| campo · Stato | T, C, O | da fare |  |
| campo · Capocantiere | T | da fare |  |
| campo · Città | T, C | da fare |  |
| bottone · Cantiere | T, C, O | da fare |  |
| bottone · Città | T, C, O | da fare |  |
| bottone · Stato | T, C, O | da fare |  |
| bottone · Avanzamento | T, C, O | da fare |  |
| bottone · Capocantiere | T, C, O | da fare |  |
| bottone · Inizio | T, C, O | da fare |  |
| bottone · Fine prevista | T, C, O | da fare |  |
| bottone · Budget | T | da fare |  |

### Pagina /cantieri/nuovo

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Cantieri | T | da fare |  |
| campo · Nome cantiere * | T | da fare |  |
| campo · Codice univoco * | T | da fare |  |
| campo · Cliente / committente * | T | da fare |  |
| campo · Indirizzo * | T | da fare |  |
| campo · Città * | T | da fare |  |
| campo · Descrizione lavori | T | da fare |  |
| campo · Data inizio * | T | da fare |  |
| campo · Fine prevista * | T | da fare |  |
| campo · Budget preventivato (€) * | T | da fare |  |
| campo · Importo contrattuale (€) | T | da fare |  |
| campo · Non assegnato | T | da fare |  |
| campo · Pianificazione | T | da fare |  |
| campo · Avanzamento (%) | T | da fare |  |
| campo · Note interne | T | da fare |  |
| bottone · Annulla | T | da fare |  |
| bottone · Crea cantiere | T | da fare |  |

### Pagina /cantieri/:site

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Cantieri | T, C, O | da fare |  |
| link · Nuovo rapportino | T, C | da fare |  |
| bottone · Altre azioni | T, C, O | da fare |  |
| scheda · Panoramica | T, C, O | da fare |  |
| scheda · Attività | T, C, O | da fare |  |
| scheda · Rapportini | T, C | da fare |  |
| scheda · Materiali | T, C, O | da fare |  |
| scheda · Personale | T, C | da fare |  |
| scheda · Fotografie | T, C, O | da fare |  |
| scheda · Documenti | T, C | da fare |  |
| scheda · Costi | T | da fare |  |
| link · Tutte (#) | T, C, O | da fare |  |
| bottone · Tutti | T, C, O | da fare |  |
| bottone · Documenti | T, C, O | da fare |  |
| bottone · Richieste | T, C, O | da fare |  |
| bottone · Rapportini | T, C, O | da fare |  |
| bottone · Materiali | T, O | da fare |  |
| bottone · Segnalazioni | T, C, O | da fare |  |
| bottone · Attività | T, C, O | da fare |  |
| bottone · Spese | T | da fare |  |
| bottone · Cantiere | T, C, O | da fare |  |
| link · apri dettaglio (righe elenco) | T, C, O | da fare |  |
| bottone · Mostra altri (#) | T, C, O | da fare |  |
| link · Dettaglio costi | T | da fare |  |
| bottone · Segnala | T, C, O | da fare |  |
| bottone · Segna come risolta | T, C | da fare |  |

### Pagina /cantieri/:site/modifica

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · apri dettaglio (righe elenco) | T | da fare |  |
| campo · Nome cantiere * | T | da fare |  |
| campo · Codice univoco * | T | da fare |  |
| campo · Cliente / committente * | T | da fare |  |
| campo · Indirizzo * | T | da fare |  |
| campo · Città * | T | da fare |  |
| campo · Descrizione lavori | T | da fare |  |
| campo · Data inizio * | T | da fare |  |
| campo · Fine prevista * | T | da fare |  |
| campo · Budget preventivato (€) * | T | da fare |  |
| campo · Importo contrattuale (€) | T | da fare |  |
| campo · Luca Moretti | T | da fare |  |
| campo · Attivo | T | da fare |  |
| campo · Avanzamento (%) | T | da fare |  |
| campo · Note interne | T | da fare |  |
| bottone · Annulla | T | da fare |  |
| bottone · Salva modifiche | T | da fare |  |

### Pagina /attivita

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| bottone · Nuova attività | T, C | da fare |  |
| campo · Cerca attività… | T, C, O | da fare |  |
| campo · Cantiere | T, C | da fare |  |
| campo · Stato | T, C, O | da fare |  |
| campo · Responsabile | T, C, O | da fare |  |
| campo · Priorità | T, C, O | da fare |  |
| bottone · Solo in ritardo | T, C, O | da fare |  |
| bottone · Elenco | T, C, O | da fare |  |
| bottone · Colonne | T, C, O | da fare |  |
| bottone · Attività | T, C, O | da fare |  |
| bottone · Responsabile | T, C, O | da fare |  |
| bottone · Priorità | T, C, O | da fare |  |
| bottone · Scadenza | T, C, O | da fare |  |
| bottone · Ore lavorate / previste | T, C, O | da fare |  |
| bottone · Avanzamento | T, C, O | da fare |  |
| link · apri dettaglio (righe elenco) | T, C, O | da fare |  |
| bottone · Aggiorna avanzamento | T, C, O | da fare |  |
| bottone · Modifica Demolizione tramezzi piano terra | T, C | da fare |  |
| bottone · Modifica Scavi di fondazione | T, C | da fare |  |
| bottone · Modifica Rifacimento copertura | T | da fare |  |
| bottone · Modifica Getto platea di fondazione | T, C | da fare |  |
| bottone · Modifica Posa pavimenti in gres | T, C | da fare |  |
| bottone · Modifica Tinteggiatura finale | T, C | da fare |  |
| bottone · Modifica Isolamento a cappotto facciata nord | T | da fare |  |
| bottone · Modifica Muratura nuove partizioni interne | T, C | da fare |  |
| bottone · Modifica Rifacimento impianto idraulico bagni | T, C | da fare |  |
| bottone · Modifica Coordinamento subappalto impianto elettrico | T, C | da fare |  |
| bottone · Modifica Ripristino frontalini balconi | T | da fare |  |
| bottone · Modifica Predisposizione impianto elettrico area uffici | T, C | da fare |  |
| bottone · Pagina precedente | T | da fare |  |
| bottone · Pagina successiva | T | da fare |  |
| bottone · Modifica Intonaci interni piano primo | C | da fare |  |
| bottone · Modifica Montaggio strutture prefabbricate | C | da fare |  |

### Pagina /rapportini

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Nuovo rapportino | T, C | da fare |  |
| bottone · Da valutare # | T | da fare |  |
| bottone · Le mie bozze # | T, C | da fare |  |
| bottone · Respinti # | T, C | da fare |  |
| campo · Cerca numero, cantiere o lavorazione… | T, C | da fare |  |
| campo · Stato | T, C | da fare |  |
| campo · Cantiere | T, C | da fare |  |
| campo · Autore | T | da fare |  |
| campo · Periodo | T, C | da fare |  |
| bottone · Cantiere | T, C | da fare |  |
| bottone · Data | T, C | da fare |  |
| bottone · Autore | T, C | da fare |  |
| bottone · Persone | T, C | da fare |  |
| bottone · Ore | T, C | da fare |  |
| bottone · Materiali | T, C | da fare |  |
| bottone · Foto | T, C | da fare |  |
| bottone · Stato | T, C | da fare |  |

### Pagina /rapportini/nuovo

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Rapportini | T, C | da fare |  |
| campo · CNT-# · Ristrutturazione Villa Rossi | T, C | da fare |  |
| campo · Data * | T, C | da fare |  |
| campo · Temperatura (°C) | T, C | da fare |  |
| bottone · Sereno | T, C | da fare |  |
| bottone · Nuvoloso | T, C | da fare |  |
| bottone · Pioggia | T, C | da fare |  |
| bottone · Neve | T, C | da fare |  |
| bottone · Vento forte | T, C | da fare |  |
| bottone · Nebbia | T, C | da fare |  |
| bottone · Aggiungi persona | T, C | da fare |  |
| bottone · Aggiungi squadra del cantiere (#) | T, C | da fare |  |
| campo · Descrizione lavorazione | T, C | da fare |  |
| bottone · Rimuovi lavorazione | T, C | da fare |  |
| campo · Attività collegata | T, C | da fare |  |
| campo · Quantità eseguita | T, C | da fare |  |
| campo · Unità di misura | T, C | da fare |  |
| bottone · Aggiungi lavorazione | T, C | da fare |  |
| bottone · Aggiungi materiale | T, C | da fare |  |
| campo · Problemi riscontrati | T, C | da fare |  |
| campo · Ritardi e cause | T, C | da fare |  |
| bottone · Scatta foto | T, C | da fare |  |
| bottone · Dalla galleria | T, C | da fare |  |
| campo · Note | T, C | da fare |  |
| bottone · Annulla | T, C | da fare |  |
| bottone · Salva bozza | T, C | da fare |  |
| bottone · Invia rapportino | T, C | da fare |  |

### Pagina /rapportini/:report

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Rapportini | T | da fare |  |
| link · apri dettaglio (righe elenco) | T | da fare |  |

### Pagina /rapportini/:report/modifica

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → bloccata (messaggio di blocco) | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |

### Pagina /lavori-operai

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| campo · Cantiere | T, C | da fare |  |
| campo · Operaio | T, C | da fare |  |
| campo · Data del lavoro | T, C | da fare |  |
| scheda · Da verificare # | T, C | da fare |  |
| scheda · Confermati # | T, C | da fare |  |
| scheda · Da correggere # | T, C | da fare |  |

### Pagina /lavoro

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → bloccata (messaggio di blocco) | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| bottone · Coordinamento subappalto impianto elettrico Bloccata #% · en | C | da fare |  |
| bottone · Esci | C, O | da fare |  |
| bottone · Avanti | C, O | da fare |  |
| bottone · Muratura nuove partizioni interne In corso #% · entro il #/# | O | da fare |  |
| bottone · Intonaci interni piano primo Da iniziare #% · entro il #/#/# | O | da fare |  |

### Pagina /segnalazioni

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| bottone · Segnala un problema | T, C, O | da fare |  |
| campo · Stato | T, C, O | da fare |  |
| campo · Cantiere | T, C | da fare |  |
| campo · Autore | T, C, O | da fare |  |
| link · apri dettaglio (righe elenco) | T, C, O | da fare |  |
| bottone · Segna come risolta | T, C | da fare |  |

### Pagina /richieste

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Nuova richiesta | T, C | da fare |  |
| bottone · In attesa di approvazione # | T, C | da fare |  |
| bottone · Da consegnare # | T, C | da fare |  |
| campo · Cerca numero, cantiere o prodotto… | T, C | da fare |  |
| campo · Stato | T, C | da fare |  |
| campo · Cantiere | T, C | da fare |  |
| campo · Priorità | T, C | da fare |  |
| bottone · Cantiere | T, C | da fare |  |
| bottone · Data | T, C | da fare |  |
| bottone · Richiedente | T, C | da fare |  |
| bottone · Serve entro | T, C | da fare |  |
| bottone · Priorità | T, C | da fare |  |
| bottone · Consegnato | T, C | da fare |  |
| bottone · Stato | T, C | da fare |  |

### Pagina /richieste/nuova

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Richieste materiali | T, C | da fare |  |
| campo · CNT-# · Ristrutturazione Villa Rossi | T, C | da fare |  |
| campo · Serve entro il * | T, C | da fare |  |
| campo · Media | T, C | da fare |  |
| campo · Cerca prodotto… | T, C | da fare |  |
| bottone · Rimuovi prodotto | T, C | da fare |  |
| campo · Quantità | T, C | da fare |  |
| campo · Nota | T, C | da fare |  |
| bottone · Aggiungi prodotto | T, C | da fare |  |
| campo · Note | T, C | da fare |  |
| bottone · Annulla | T, C | da fare |  |
| bottone · Invia richiesta | T, C | da fare |  |

### Pagina /richieste/:request

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Richieste materiali | T | da fare |  |
| link · apri dettaglio (righe elenco) | T | da fare |  |

### Pagina /richieste/:request/modifica

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → bloccata (messaggio di blocco) | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |

### Pagina /magazzino

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| bottone · Registra operazione | T | da fare |  |
| link · Furgoni e squadre | T, C | da fare |  |
| bottone · Altre azioni di magazzino | T | da fare |  |
| scheda · Panoramica | T, C | da fare |  |
| scheda · Giacenze | T, C | da fare |  |
| scheda · Movimenti | T, C | da fare |  |
| campo · Nome o codice, es. cemento | T, C | da fare |  |
| link · Articoli attivi # In # magazzini | T, C | da fare |  |
| link · Sotto scorta Attenzione: # Da riordinare | T | da fare |  |
| link · Da consegnare # Richieste approvate, materiale ancora in mag | T | da fare |  |
| link · Movimenti (# giorni) # | T, C | da fare |  |
| link · Tutti | T | da fare |  |
| link · apri dettaglio (righe elenco) | T, C | da fare |  |
| link · Prepara ordine: Calce idraulica naturale NHL #,# – sacco # k | T | da fare |  |
| link · Prepara ordine: Guanti antitaglio (paio) | T | da fare |  |
| link · Prepara ordine: Idropittura traspirante bianca | T | da fare |  |
| link · Prepara ordine: Rete elettrosaldata Ø# #×# – pannello #×# m | T | da fare |  |
| link · Tutti i movimenti | T, C | da fare |  |
| link · Magazzino Centrale(principale) # articoli presenti · ultimo  | T | da fare |  |
| link · Deposito Bergamo # articoli presenti · ultimo movimento #/#/ | T | da fare |  |
| link · Furgone FUR-# # articoli presenti | T | da fare |  |
| link · Tutte | T, C | da fare |  |
| bottone · Registra consumo | C | da fare |  |
| bottone · Operazione | C | da fare |  |
| link · Richiedi materiale | C | da fare |  |
| link · Da consegnare # Richiesta approvata, materiale ancora in mag | C | da fare |  |

### Pagina /magazzino/:product

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Magazzino | T, C | da fare |  |
| bottone · Modifica | T | da fare |  |
| bottone · Registra operazione | T | da fare |  |
| bottone · Altre azioni sull'articolo | T | da fare |  |
| bottone · Esporta CSV | T, C | da fare |  |
| bottone · Data | T | da fare |  |
| link · apri dettaglio (righe elenco) | T | da fare |  |
| bottone · Registra consumo | C | da fare |  |
| link · Richiedi materiale | C | da fare |  |

### Pagina /magazzino/furgoni

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Magazzino | T | da fare |  |
| bottone · Affida e consuma | T | da fare |  |
| bottone · Nuovo | T | da fare |  |
| campo · Cerca | T, O | da fare |  |
| campo · Filtra per responsabile | T, O | da fare |  |
| link · apri dettaglio (righe elenco) | T, O | da fare |  |
| campo · Ultimi # giorni | T | da fare |  |

### Pagina /magazzino/furgoni/:van

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → non trovata | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → non trovata | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → non trovata | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |

### Pagina /magazzino/inventario-iniziale

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Magazzino | T | da fare |  |
| campo · Magazzino Centrale (MC) | T | da fare |  |
| bottone · Modello articoli | T | da fare |  |
| bottone · Modello articoli (percorso) | T | da fare |  |
| bottone · Modello inventario | T | da fare |  |
| campo · Articoli (facoltativo) | T | da fare |  |
| campo · Inventario: codice; magazzino; quantità | T | da fare |  |
| link · Annulla | T | da fare |  |
| bottone · Importa | T | da fare |  |

### Pagina /acquisti

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Nuovo ordine | T | da fare |  |
| link · Impegni aperti #,# € Merce ancora da ricevere | T | da fare |  |
| link · Ordini in bozza # Da completare e inviare | T | da fare |  |
| campo · Cerca numero, fornitore, cantiere… | T | da fare |  |
| campo · Stato | T | da fare |  |
| campo · Fornitore | T | da fare |  |
| campo · Cantiere | T | da fare |  |
| bottone · In ritardo (#) | T | da fare |  |
| bottone · Fornitore | T | da fare |  |
| bottone · Data ordine | T | da fare |  |
| bottone · Consegna prevista | T | da fare |  |
| bottone · Importo | T | da fare |  |
| bottone · Da ricevere | T | da fare |  |
| bottone · Ricevuto | T | da fare |  |
| bottone · Stato | T | da fare |  |

### Pagina /acquisti/nuovo

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Acquisti e ordini | T | da fare |  |
| campo · Seleziona il fornitore | T | da fare |  |
| campo · Scorta di magazzino | T | da fare |  |
| campo · Data ordine * | T | da fare |  |
| campo · Consegna prevista * | T | da fare |  |
| campo · Cerca prodotto… | T | da fare |  |
| bottone · Rimuovi riga | T | da fare |  |
| campo · Quantità | T | da fare |  |
| campo · Prezzo unitario | T | da fare |  |
| bottone · Aggiungi riga | T | da fare |  |
| campo · Note | T | da fare |  |
| bottone · Annulla | T | da fare |  |
| bottone · Crea ordine in bozza | T | da fare |  |

### Pagina /acquisti/:order

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Acquisti e ordini | T | da fare |  |
| link · apri dettaglio (righe elenco) | T | da fare |  |
| bottone · Registra DDT | T | da fare |  |

### Pagina /acquisti/:order/modifica

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → bloccata (messaggio di blocco) | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |

### Pagina /fornitori

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| bottone · Nuovo fornitore | T | da fare |  |
| campo · Cerca ragione sociale, referente, città… | T | da fare |  |
| campo · Stato | T | da fare |  |
| campo · Categoria | T | da fare |  |
| bottone · Fornitore | T | da fare |  |
| bottone · Città | T | da fare |  |
| bottone · Referente | T | da fare |  |
| bottone · Prodotti | T | da fare |  |
| bottone · Ordini | T | da fare |  |
| bottone · Ordinato | T | da fare |  |
| bottone · Da ricevere | T | da fare |  |
| bottone · Stato | T | da fare |  |

### Pagina /fornitori/:supplier

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Fornitori | T | da fare |  |
| bottone · Modifica | T | da fare |  |
| bottone · Altre azioni sul fornitore | T | da fare |  |
| bottone · Ordine | T | da fare |  |
| bottone · Data | T | da fare |  |
| bottone · Consegna prevista | T | da fare |  |
| bottone · Totale | T | da fare |  |
| bottone · Stato | T | da fare |  |
| bottone · Quantità | T | da fare |  |
| bottone · Valore | T | da fare |  |
| link · apri dettaglio (righe elenco) | T | da fare |  |
| link · +# # # # | T | da fare |  |
| link · ordini@edilforniture-demo.example | T | da fare |  |

### Pagina /ddt

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Nuovo DDT | T | da fare |  |
| link · apri dettaglio (righe elenco) | T | da fare |  |
| bottone · Registra DDT | T | da fare |  |
| campo · Numero, mittente, destinatario… | T | da fare |  |
| campo · Direzione | T | da fare |  |
| campo · Stato | T | da fare |  |
| campo · Origine | T | da fare |  |
| campo · Anno | T | da fare |  |
| campo · Nota di credito | T | da fare |  |

### Pagina /ddt/nuovo

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · DDT | T | da fare |  |
| campo · Ragione sociale * | T | da fare |  |
| campo · Indirizzo * | T | da fare |  |
| campo · P.IVA / C.F. | T | da fare |  |
| campo · Luogo di carico | T | da fare |  |
| campo · Luogo di destinazione | T | da fare |  |
| campo · Testo libero o scegli un articolo | T | da fare |  |
| campo · Cod. articolo | T | da fare |  |
| campo · Descrizione dei beni * | T | da fare |  |
| campo · Quantità * | T | da fare |  |
| campo · U.M. | T | da fare |  |
| bottone · Togli la riga # | T | da fare |  |
| bottone · Aggiungi riga | T | da fare |  |
| campo · Causale del trasporto * | T | da fare |  |
| campo · Aspetto esteriore dei beni | T | da fare |  |
| campo · Numero totale colli | T | da fare |  |
| campo · Peso (kg) | T | da fare |  |
| campo · Porto | T | da fare |  |
| campo · Trasporto a cura di | T | da fare |  |
| campo · Dati dell'eventuale vettore | T | da fare |  |
| campo · Inizio trasporto: data | T | da fare |  |
| campo · Inizio trasporto: ora | T | da fare |  |
| campo · Note | T | da fare |  |
| campo · Cantiere della commessa | T | da fare |  |
| campo · Rif. commessa: testo | T | da fare |  |
| bottone · Salva bozza | T | da fare |  |
| bottone · Emetti DDT | T | da fare |  |

### Pagina /personale

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| bottone · Nuovo dipendente | T | da fare |  |
| campo · Cerca nome, mansione, competenza… | T, C | da fare |  |
| campo · Stato | T, C | da fare |  |
| campo · Mansione | T, C | da fare |  |
| campo · Cantiere | T, C | da fare |  |
| bottone · Dipendente | T, C | da fare |  |
| bottone · Cantiere attuale | T, C | da fare |  |
| bottone · Ore ultimi # giorni | T, C | da fare |  |
| bottone · Costo orario (stima) | T | da fare |  |
| bottone · Stato | T, C | da fare |  |

### Pagina /personale/:employee

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Personale | T, C | da fare |  |
| bottone · Modifica | T | da fare |  |
| bottone · Assegna / trasferisci | T | da fare |  |
| link · apri dettaglio (righe elenco) | T, C | da fare |  |
| link · +# # # # | T, C | da fare |  |
| link · l.moretti@demo.edilcontrol.example | T, C | da fare |  |

### Pagina /attrezzature

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Registro assegnazioni | T, C | da fare |  |
| bottone · Nuovo mezzo | T | da fare |  |
| bottone · Manutenzioni scadute # | T, C | da fare |  |
| bottone · In scadenza entro # giorni # | T, C | da fare |  |
| campo · Cerca codice o nome… | T, C | da fare |  |
| campo · Stato | T, C | da fare |  |
| campo · Categoria | T, C | da fare |  |
| campo · Ubicazione | T, C | da fare |  |
| campo · Mostra | T, C | da fare |  |
| bottone · Mezzo / attrezzatura | T, C | da fare |  |
| bottone · Stato | T, C | da fare |  |
| bottone · Ubicazione | T, C | da fare |  |
| bottone · Responsabile | T, C | da fare |  |
| bottone · Prossima manutenzione | T, C | da fare |  |
| bottone · Costo giornaliero (stima) | T | da fare |  |
| bottone · Nuova assegnazione di Betoniera # l | T, C | da fare |  |
| bottone · Nuova assegnazione di Compressore #.# l/min | T, C | da fare |  |
| bottone · Nuova assegnazione di Furgone cassonato # q | T, C | da fare |  |
| bottone · Nuova assegnazione di Gru a torre automontante | T, C | da fare |  |
| bottone · Nuova assegnazione di Martello demolitore # kg | T, C | da fare |  |
| bottone · Nuova assegnazione di Miniescavatore #,# t | T, C | da fare |  |
| bottone · Nuova assegnazione di Ponteggio a telaio (circa # m²) | T, C | da fare |  |

### Pagina /attrezzature/:equipment

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Mezzi e attrezzature | T, C | da fare |  |
| bottone · Modifica | T | da fare |  |
| bottone · Nuova assegnazione | T, C | da fare |  |
| bottone · Altre azioni sul mezzo | T | da fare |  |
| link · apri dettaglio (righe elenco) | T, C | da fare |  |
| link · Registro | T, C | da fare |  |

### Pagina /attrezzature/assegnazioni

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Mezzi e attrezzature | T, C | da fare |  |
| campo · Mezzo | T, C, O | da fare |  |
| campo · Attrezzatura | T, C, O | da fare |  |
| campo · Dipendente | T, C | da fare |  |
| campo · Commessa | T, C, O | da fare |  |
| campo · Dal giorno | T, C, O | da fare |  |
| campo · Al giorno | T, C, O | da fare |  |

### Pagina /documenti

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| bottone · Carica documento | T | da fare |  |
| bottone · Documenti scaduti # | T, C | da fare |  |
| bottone · In scadenza entro # giorni # | T, C | da fare |  |
| bottone · Tutti i documenti # | T, C | da fare |  |
| bottone · Documenti aziendali # | T | da fare |  |
| bottone · Ristrutturazione Villa Rossi # | T, C | da fare |  |
| bottone · Condominio Via Roma # | T | da fare |  |
| bottone · Capannone Industriale # | T, C | da fare |  |
| bottone · Appartamento Bianchi # | T, C | da fare |  |
| bottone · Palazzina Via Verdi # | T | da fare |  |
| campo · Cerca nome o file… | T, C | da fare |  |
| campo · Categoria | T, C | da fare |  |
| campo · Stato | T, C | da fare |  |
| campo · Scadenza | T, C | da fare |  |
| bottone · Documento | T, C | da fare |  |
| bottone · Cantiere | T, C | da fare |  |
| bottone · Scadenza | T, C | da fare |  |
| bottone · Stato | T, C | da fare |  |
| bottone · menu azioni di riga | T | da fare |  |

### Pagina /scadenze

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| campo · Tipo di scadenza | T, C | da fare |  |
| campo · Periodo | T, C | da fare |  |
| link · Isolamento a cappotto facciata nord Attività · Avanzamento # | T | da fare |  |
| link · apri dettaglio (righe elenco) | T, C | da fare |  |
| link · Muratura nuove partizioni interne Attività · Avanzamento #%  | T, C | da fare |  |
| link · Rifacimento impianto idraulico bagni Attività · Avanzamento  | T, C | da fare |  |
| link · Coordinamento subappalto impianto elettrico Attività · Avanz | T, C | da fare |  |
| link · Ripristino frontalini balconi Attività · Avanzamento #% · Co | T | da fare |  |
| link · Predisposizione impianto elettrico area uffici Attività · Av | T, C | da fare |  |
| link · Tinteggiatura vano scala Attività · Avanzamento #% · Condomi | T | da fare |  |
| link · Intonaci interni piano primo Attività · Avanzamento #% · Ris | T, C | da fare |  |
| link · Montaggio strutture prefabbricate Attività · Avanzamento #%  | T, C | da fare |  |

### Pagina /report

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| campo · Periodo | T | da fare |  |
| campo · Cantiere | T | da fare |  |
| bottone · Esporta | T | da fare |  |

### Pagina /costi

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| bottone · Esporta | T | da fare |  |
| bottone · Nuova spesa | T | da fare |  |
| campo · Periodo | T | da fare |  |
| campo · Cantiere | T | da fare |  |
| bottone · Cantiere | T | da fare |  |
| bottone · Budget | T | da fare |  |
| bottone · Totale costi | T | da fare |  |
| bottone · % budget | T | da fare |  |
| bottone · Impegni | T | da fare |  |
| bottone · Margine previsto | T | da fare |  |
| bottone · Margine proiettato | T | da fare |  |
| link · apri dettaglio (righe elenco) | T | da fare |  |
| campo · Cerca descrizione o documento… | T | da fare |  |
| campo · Categoria | T | da fare |  |
| campo · Natura | T | da fare |  |
| bottone · Data | T | da fare |  |
| bottone · Descrizione | T | da fare |  |
| bottone · Categoria | T | da fare |  |
| bottone · Natura | T | da fare |  |
| bottone · Importo | T | da fare |  |
| bottone · menu azioni di riga | T | da fare |  |
| bottone · Pagina precedente | T | da fare |  |
| bottone · Pagina successiva | T | da fare |  |

### Pagina /assistente

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| bottone · Cosa devo gestire oggi? | T | da fare |  |
| bottone · Quali attività sono in ritardo? | T | da fare |  |
| bottone · Quali sono le prossime scadenze? | T | da fare |  |
| bottone · Quali cantieri richiedono attenzione? | T | da fare |  |
| bottone · Quanti cantieri sono attivi? | T | da fare |  |
| bottone · Quali richieste di materiale sono in attesa? | T | da fare |  |
| bottone · Quali prodotti sono sotto la scorta minima? | T | da fare |  |
| bottone · Qual è la situazione del magazzino? | T | da fare |  |
| bottone · Quali rapportini devono essere verificati? | T | da fare |  |
| bottone · Quali lavori degli operai sono ancora da verificare? | T | da fare |  |
| campo · La tua domanda | T | da fare |  |
| bottone · Invia la domanda | T | da fare |  |

### Pagina /notifiche

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| bottone · Segna tutte come lette | T, C, O | da fare |  |
| bottone · Tutte | T, C, O | da fare |  |
| bottone · Da leggere (#) | T, C | da fare |  |
| campo · Tipo | T, C, O | da fare |  |
| bottone · Segna come letta | T, C | da fare |  |
| bottone · Apri | T, C | da fare |  |
| bottone · Da leggere | O | da fare |  |

### Pagina /profilo

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Impostazioni e cambio profilo demo | T, C, O | da fare |  |
| link · +# # # # | C, O | da fare |  |
| link · apri dettaglio (righe elenco) | C, O | da fare |  |

### Pagina /impostazioni

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| bottone · In uso | T, C, O | da fare |  |
| bottone · Usa questo profilo | T, C, O | da fare |  |
| link · Apri le impostazioni del magazzino | T | da fare |  |
| link · Apri l'integrazione ERP | T | da fare |  |
| bottone · Modifica | T | da fare |  |
| bottone · Scarica copia di backup (JSON) | T, C, O | da fare |  |
| bottone · Ripristina dati demo | T, C, O | da fare |  |
| bottone · Scarica esportazione di sicurezza | T | da fare |  |

### Pagina /impostazioni/utenti

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| bottone · Collega account | T | da fare |  |
| link · apri dettaglio (righe elenco) | T | da fare |  |
| bottone · Ruolo e accesso | T | da fare |  |

### Pagina /impostazioni/magazzino

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Impostazioni | T | da fare |  |
| bottone · Nuovo | T | da fare |  |
| bottone · Rinomina | T | da fare |  |
| bottone · Chiudi | T | da fare |  |
| link · Furgoni e squadre | T | da fare |  |
| campo · Magazzino Centrale · Magazzino principale | T | da fare |  |
| bottone · Apri tutto | T | da fare |  |
| bottone · Chiudi tutto | T | da fare |  |
| bottone · Apri «Area esterna B» | T | da fare |  |
| bottone · menu azioni di riga | T | da fare |  |
| bottone · Livello sotto | T | da fare |  |
| bottone · Apri «Scaffale A» | T | da fare |  |
| bottone · Nuova ubicazione | T | da fare |  |
| bottone · Apri «ATTREZZATURA» | T | da fare |  |
| bottone · Sottocategoria | T | da fare |  |
| bottone · Disattiva | T | da fare |  |
| bottone · Apri «COMPONENTI» | T | da fare |  |
| bottone · Apri «DISPOSITIVI» | T | da fare |  |
| bottone · Apri «DPI-VESTIARIO» | T | da fare |  |
| bottone · Nuova categoria | T | da fare |  |

### Pagina /impostazioni/erp

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| link · Impostazioni | T | da fare |  |

### Pagina /invii-in-attesa

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | C | ok | giro automatico: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico: blocco/visibilità coerenti con i permessi |

### Dialog e finestre di conferma

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Approva richiesta (quantità approvate) | T | da fare |  |
| Rifiuta richiesta (motivo) | T | da fare |  |
| Registra consegna al cantiere | T | da fare |  |
| Ordine al fornitore da richiesta | T | da fare |  |
| Annullare la richiesta? | T, C | da fare |  |
| Ricevimento merce (DDT fornitore, quantità, allegato) | T | da fare |  |
| Annullare l'ordine? / Conferma del fornitore / Segna come inviato | T | da fare |  |
| Nuova / modifica attività | T, C | da fare |  |
| Eliminare l'attività? | T, C | da fare |  |
| Aggiorna attività (avanzamento, ore) | T, C, O | da fare |  |
| Nuovo mezzo / modifica mezzo | T | da fare |  |
| Nuova assegnazione mezzo | T, C | da fare |  |
| Annulla assegnazione | T, C | da fare |  |
| Azione rapida mezzo (rientro / consegna) | T, C | da fare |  |
| Segna segnalazione come risolta | T, C | da fare |  |
| Aggiorna stato cantiere | T, C | da fare |  |
| Nuova spesa | T | da fare |  |
| Allega DDT del fornitore | T | da fare |  |
| DDT: dati di consegna / emissione / annullamento | T | da fare |  |
| Emettere il DDT? | T | da fare |  |
| DDT del cliente (operazione) | T | da fare |  |
| Restituisci al fornitore (reso) | T | da fare |  |
| Articoli della commessa (DDT) | T | da fare |  |
| Carica / modifica documento | T | da fare |  |
| Eliminare il documento? | T | da fare |  |
| Nuovo fornitore / modifica fornitore | T | da fare |  |
| Nuovo dipendente / modifica dipendente | T | da fare |  |
| Assegna / trasferisci dipendente | T | da fare |  |
| Account utente: collega / modifica / disattiva | T | da fare |  |
| Dati dell'azienda | T | da fare |  |
| Nuovo magazzino fisso / modifica magazzino | T | da fare |  |
| Nuova ubicazione / rinomina / sposta / riattiva | T | da fare |  |
| Eliminare l'ubicazione? (3 passi) | T | da fare |  |
| Nome (rinomina) generico | T | da fare |  |
| Ripristinare i dati dimostrativi? | T | da fare |  |
| Eliminare i dati senza scaricarli? (dati remoti) | T, C, O | da fare |  |
| Ci sono operazioni non ancora inviate (uscita) | T, C, O | da fare |  |
| Richiedi una correzione (lavoro operaio) | T, C | da fare |  |
| Respingi rapportino | T | da fare |  |
| Regolarizza reso (rapportino) | T | da fare |  |
| Inviare il rapportino? | T, C | da fare |  |
| Eliminare la bozza? | T, C | da fare |  |
| Registra operazione di magazzino (controlla, conferma, DDT) | T, C | da fare |  |
| Movimento manuale (avvisi ordine/richiesta aperti) | T | da fare |  |
| Nuovo / modifica prodotto (categorie, ubicazioni) | T | da fare |  |
| Affida e consuma | T, C | da fare |  |
| Conta furgone/squadra | T, C | da fare |  |
| Cambia responsabile / chiudi magazzino temporaneo | T | da fare |  |
| Nuovo magazzino temporaneo | T | da fare |  |
| Rabbocca furgone/squadra | T, C | da fare |  |
| Annullare questa operazione? (invii in attesa) | T, C, O | da fare |  |
| Registra consumo di materiale | T, C | da fare |  |
| Segnala un problema (con foto) | T, C, O | da fare |  |
| Aggiungi fotografie al cantiere | T, C, O | da fare |  |
| Chiudi residuo (richiesta/ordine) | T | da fare |  |
| Visualizzatore foto (galleria) | T, C, O | da fare |  |
| Filtri su telefono (pannello) | T, C, O | da fare |  |
| Percorso demo (7 passi) | T, C, O | da fare |  |
| Ricerca globale (Ctrl K) | T, C, O | da fare |  |

### Larghezza 375 px

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| /dashboard | T, C, O | da fare |  |
| /cantieri | T, C, O | da fare |  |
| /cantieri/nuovo | T, C, O | da fare |  |
| /cantieri/:site | T, C, O | da fare |  |
| /cantieri/:site/modifica | T, C, O | da fare |  |
| /attivita | T, C, O | da fare |  |
| /rapportini | T, C, O | da fare |  |
| /rapportini/nuovo | T, C, O | da fare |  |
| /rapportini/:report | T, C, O | da fare |  |
| /rapportini/:report/modifica | T, C, O | da fare |  |
| /lavori-operai | T, C, O | da fare |  |
| /lavoro | T, C, O | da fare |  |
| /segnalazioni | T, C, O | da fare |  |
| /richieste | T, C, O | da fare |  |
| /richieste/nuova | T, C, O | da fare |  |
| /richieste/:request | T, C, O | da fare |  |
| /richieste/:request/modifica | T, C, O | da fare |  |
| /magazzino | T, C, O | da fare |  |
| /magazzino/:product | T, C, O | da fare |  |
| /magazzino/furgoni | T, C, O | da fare |  |
| /magazzino/furgoni/:van | T, C, O | da fare |  |
| /magazzino/inventario-iniziale | T, C, O | da fare |  |
| /acquisti | T, C, O | da fare |  |
| /acquisti/nuovo | T, C, O | da fare |  |
| /acquisti/:order | T, C, O | da fare |  |
| /acquisti/:order/modifica | T, C, O | da fare |  |
| /fornitori | T, C, O | da fare |  |
| /fornitori/:supplier | T, C, O | da fare |  |
| /ddt | T, C, O | da fare |  |
| /ddt/nuovo | T, C, O | da fare |  |
| /personale | T, C, O | da fare |  |
| /personale/:employee | T, C, O | da fare |  |
| /attrezzature | T, C, O | da fare |  |
| /attrezzature/:equipment | T, C, O | da fare |  |
| /attrezzature/assegnazioni | T, C, O | da fare |  |
| /documenti | T, C, O | da fare |  |
| /scadenze | T, C, O | da fare |  |
| /report | T, C, O | da fare |  |
| /costi | T, C, O | da fare |  |
| /assistente | T, C, O | da fare |  |
| /notifiche | T, C, O | da fare |  |
| /profilo | T, C, O | da fare |  |
| /impostazioni | T, C, O | da fare |  |
| /impostazioni/utenti | T, C, O | da fare |  |
| /impostazioni/magazzino | T, C, O | da fare |  |
| /impostazioni/erp | T, C, O | da fare |  |
| /invii-in-attesa | T, C, O | da fare |  |

### Larghezza 768 px

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| /dashboard | T, C, O | da fare |  |
| /cantieri | T, C, O | da fare |  |
| /cantieri/nuovo | T, C, O | da fare |  |
| /cantieri/:site | T, C, O | da fare |  |
| /cantieri/:site/modifica | T, C, O | da fare |  |
| /attivita | T, C, O | da fare |  |
| /rapportini | T, C, O | da fare |  |
| /rapportini/nuovo | T, C, O | da fare |  |
| /rapportini/:report | T, C, O | da fare |  |
| /rapportini/:report/modifica | T, C, O | da fare |  |
| /lavori-operai | T, C, O | da fare |  |
| /lavoro | T, C, O | da fare |  |
| /segnalazioni | T, C, O | da fare |  |
| /richieste | T, C, O | da fare |  |
| /richieste/nuova | T, C, O | da fare |  |
| /richieste/:request | T, C, O | da fare |  |
| /richieste/:request/modifica | T, C, O | da fare |  |
| /magazzino | T, C, O | da fare |  |
| /magazzino/:product | T, C, O | da fare |  |
| /magazzino/furgoni | T, C, O | da fare |  |
| /magazzino/furgoni/:van | T, C, O | da fare |  |
| /magazzino/inventario-iniziale | T, C, O | da fare |  |
| /acquisti | T, C, O | da fare |  |
| /acquisti/nuovo | T, C, O | da fare |  |
| /acquisti/:order | T, C, O | da fare |  |
| /acquisti/:order/modifica | T, C, O | da fare |  |
| /fornitori | T, C, O | da fare |  |
| /fornitori/:supplier | T, C, O | da fare |  |
| /ddt | T, C, O | da fare |  |
| /ddt/nuovo | T, C, O | da fare |  |
| /personale | T, C, O | da fare |  |
| /personale/:employee | T, C, O | da fare |  |
| /attrezzature | T, C, O | da fare |  |
| /attrezzature/:equipment | T, C, O | da fare |  |
| /attrezzature/assegnazioni | T, C, O | da fare |  |
| /documenti | T, C, O | da fare |  |
| /scadenze | T, C, O | da fare |  |
| /report | T, C, O | da fare |  |
| /costi | T, C, O | da fare |  |
| /assistente | T, C, O | da fare |  |
| /notifiche | T, C, O | da fare |  |
| /profilo | T, C, O | da fare |  |
| /impostazioni | T, C, O | da fare |  |
| /impostazioni/utenti | T, C, O | da fare |  |
| /impostazioni/magazzino | T, C, O | da fare |  |
| /impostazioni/erp | T, C, O | da fare |  |
| /invii-in-attesa | T, C, O | da fare |  |

### Larghezza 1024 px

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| /dashboard | T, C, O | da fare |  |
| /cantieri | T, C, O | da fare |  |
| /cantieri/nuovo | T, C, O | da fare |  |
| /cantieri/:site | T, C, O | da fare |  |
| /cantieri/:site/modifica | T, C, O | da fare |  |
| /attivita | T, C, O | da fare |  |
| /rapportini | T, C, O | da fare |  |
| /rapportini/nuovo | T, C, O | da fare |  |
| /rapportini/:report | T, C, O | da fare |  |
| /rapportini/:report/modifica | T, C, O | da fare |  |
| /lavori-operai | T, C, O | da fare |  |
| /lavoro | T, C, O | da fare |  |
| /segnalazioni | T, C, O | da fare |  |
| /richieste | T, C, O | da fare |  |
| /richieste/nuova | T, C, O | da fare |  |
| /richieste/:request | T, C, O | da fare |  |
| /richieste/:request/modifica | T, C, O | da fare |  |
| /magazzino | T, C, O | da fare |  |
| /magazzino/:product | T, C, O | da fare |  |
| /magazzino/furgoni | T, C, O | da fare |  |
| /magazzino/furgoni/:van | T, C, O | da fare |  |
| /magazzino/inventario-iniziale | T, C, O | da fare |  |
| /acquisti | T, C, O | da fare |  |
| /acquisti/nuovo | T, C, O | da fare |  |
| /acquisti/:order | T, C, O | da fare |  |
| /acquisti/:order/modifica | T, C, O | da fare |  |
| /fornitori | T, C, O | da fare |  |
| /fornitori/:supplier | T, C, O | da fare |  |
| /ddt | T, C, O | da fare |  |
| /ddt/nuovo | T, C, O | da fare |  |
| /personale | T, C, O | da fare |  |
| /personale/:employee | T, C, O | da fare |  |
| /attrezzature | T, C, O | da fare |  |
| /attrezzature/:equipment | T, C, O | da fare |  |
| /attrezzature/assegnazioni | T, C, O | da fare |  |
| /documenti | T, C, O | da fare |  |
| /scadenze | T, C, O | da fare |  |
| /report | T, C, O | da fare |  |
| /costi | T, C, O | da fare |  |
| /assistente | T, C, O | da fare |  |
| /notifiche | T, C, O | da fare |  |
| /profilo | T, C, O | da fare |  |
| /impostazioni | T, C, O | da fare |  |
| /impostazioni/utenti | T, C, O | da fare |  |
| /impostazioni/magazzino | T, C, O | da fare |  |
| /impostazioni/erp | T, C, O | da fare |  |
| /invii-in-attesa | T, C, O | da fare |  |

### Larghezza 1280 px

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| /dashboard | T, C, O | da fare |  |
| /cantieri | T, C, O | da fare |  |
| /cantieri/nuovo | T, C, O | da fare |  |
| /cantieri/:site | T, C, O | da fare |  |
| /cantieri/:site/modifica | T, C, O | da fare |  |
| /attivita | T, C, O | da fare |  |
| /rapportini | T, C, O | da fare |  |
| /rapportini/nuovo | T, C, O | da fare |  |
| /rapportini/:report | T, C, O | da fare |  |
| /rapportini/:report/modifica | T, C, O | da fare |  |
| /lavori-operai | T, C, O | da fare |  |
| /lavoro | T, C, O | da fare |  |
| /segnalazioni | T, C, O | da fare |  |
| /richieste | T, C, O | da fare |  |
| /richieste/nuova | T, C, O | da fare |  |
| /richieste/:request | T, C, O | da fare |  |
| /richieste/:request/modifica | T, C, O | da fare |  |
| /magazzino | T, C, O | da fare |  |
| /magazzino/:product | T, C, O | da fare |  |
| /magazzino/furgoni | T, C, O | da fare |  |
| /magazzino/furgoni/:van | T, C, O | da fare |  |
| /magazzino/inventario-iniziale | T, C, O | da fare |  |
| /acquisti | T, C, O | da fare |  |
| /acquisti/nuovo | T, C, O | da fare |  |
| /acquisti/:order | T, C, O | da fare |  |
| /acquisti/:order/modifica | T, C, O | da fare |  |
| /fornitori | T, C, O | da fare |  |
| /fornitori/:supplier | T, C, O | da fare |  |
| /ddt | T, C, O | da fare |  |
| /ddt/nuovo | T, C, O | da fare |  |
| /personale | T, C, O | da fare |  |
| /personale/:employee | T, C, O | da fare |  |
| /attrezzature | T, C, O | da fare |  |
| /attrezzature/:equipment | T, C, O | da fare |  |
| /attrezzature/assegnazioni | T, C, O | da fare |  |
| /documenti | T, C, O | da fare |  |
| /scadenze | T, C, O | da fare |  |
| /report | T, C, O | da fare |  |
| /costi | T, C, O | da fare |  |
| /assistente | T, C, O | da fare |  |
| /notifiche | T, C, O | da fare |  |
| /profilo | T, C, O | da fare |  |
| /impostazioni | T, C, O | da fare |  |
| /impostazioni/utenti | T, C, O | da fare |  |
| /impostazioni/magazzino | T, C, O | da fare |  |
| /impostazioni/erp | T, C, O | da fare |  |
| /invii-in-attesa | T, C, O | da fare |  |

### Rilettura del codice di dominio

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| src/features/activities/service.ts | — | da fare |  |
| src/features/assistant/ai-client.ts | — | da fare |  |
| src/features/assistant/ai-context.ts | — | da fare |  |
| src/features/assistant/ai-protocol.ts | — | da fare |  |
| src/features/assistant/ai-server.ts | — | da fare |  |
| src/features/assistant/engine.ts | — | da fare |  |
| src/features/ddt/files.ts | — | da fare |  |
| src/features/ddt/format.ts | — | da fare |  |
| src/features/ddt/operations.ts | — | da fare |  |
| src/features/ddt/service.ts | — | da fare |  |
| src/features/employees/accounts.ts | — | da fare |  |
| src/features/employees/service.ts | — | da fare |  |
| src/features/equipment/assignments.ts | — | da fare |  |
| src/features/erp-api/actions.ts | — | da fare |  |
| src/features/erp-api/keys.ts | — | da fare |  |
| src/features/erp-api/openapi.ts | — | da fare |  |
| src/features/erp-api/server.ts | — | da fare |  |
| src/features/inventory/categories.ts | — | da fare |  |
| src/features/inventory/delete-location-copy.ts | — | da fare |  |
| src/features/inventory/import-csv.ts | — | da fare |  |
| src/features/inventory/locations.ts | — | da fare |  |
| src/features/inventory/operation-lines.ts | — | da fare |  |
| src/features/inventory/operations.ts | — | da fare |  |
| src/features/inventory/safety-export.ts | — | da fare |  |
| src/features/inventory/service.ts | — | da fare |  |
| src/features/inventory/temporary.ts | — | da fare |  |
| src/features/inventory/warehouses.ts | — | da fare |  |
| src/features/misc/service.ts | — | da fare |  |
| src/features/notifications/alerts.ts | — | da fare |  |
| src/features/procurement/orders.ts | — | da fare |  |
| src/features/procurement/requests.ts | — | da fare |  |
| src/features/reports/direct-unload-check.ts | — | da fare |  |
| src/features/reports/service.ts | — | da fare |  |
| src/features/reports/work-entry-import.ts | — | da fare |  |
| src/features/sites/service.ts | — | da fare |  |
| src/features/sites/timeline.ts | — | da fare |  |
| src/features/worker/service.ts | — | da fare |  |
| src/lib/domain/allowed-sources.ts | — | da fare |  |
| src/lib/domain/core.ts | — | da fare |  |
| src/lib/domain/integrity.ts | — | da fare |  |
| src/lib/domain/inventory.ts | — | da fare |  |
| src/lib/domain/key-conflict.ts | — | da fare |  |
| src/lib/domain/metrics.ts | — | da fare |  |
| src/lib/domain/parse.ts | — | da fare |  |
| src/lib/domain/people.ts | — | da fare |  |
| src/lib/domain/quantity.ts | — | da fare |  |
| src/lib/domain/work-history.ts | — | da fare |  |
| src/lib/permissions/index.ts | — | da fare |  |
| src/lib/utils/csv.ts | — | da fare |  |
| src/lib/utils/dates.ts | — | da fare |  |
| src/lib/utils/format.ts | — | da fare |  |
| src/lib/utils/id.ts | — | da fare |  |
| src/lib/utils/image.ts | — | da fare |  |
| src/lib/utils/submit-guard.ts | — | da fare |  |
| src/lib/utils/zip.ts | — | da fare |  |
| src/lib/validation/fiscal.ts | — | da fare |  |
| src/lib/validation/schemas.ts | — | da fare |  |
| src/store/app-store.ts | — | da fare |  |
| src/store/hooks.ts | — | da fare |  |
| src/store/outbox/commands.ts | — | da fare |  |
| src/store/outbox/idb-storage.ts | — | da fare |  |
| src/store/outbox/outbox.ts | — | da fare |  |
| src/store/outbox/types.ts | — | da fare |  |
| src/store/remote-commands.ts | — | da fare |  |

## Bug trovati

Ordinati per gravità (perdita o corruzione di dati → sicurezza → flusso bloccato → errore visibile → estetica).

| # | Gravità | Dove | Problema | Stato | Commit |
|---|---|---|---|---|---|
| 1 | dati | Nuova richiesta materiali | Doppio clic su «Invia richiesta»: due richieste uguali | corretto | 3aa4ac7 |
| 2 | dati | Nuovo ordine al fornitore | Doppio clic su «Crea ordine in bozza»: due ordini uguali | corretto | c72baf1 |
| 3 | dati | Personale → Nuovo dipendente | Doppio clic su «Crea dipendente»: due dipendenti uguali | corretto | ada9030 |
| 4 | dati | Costi → Nuova spesa | Doppio clic su «Registra spesa»: due spese uguali (costi raddoppiati) | corretto | 9f23128 |
| 5 | dati | Attività → Nuova attività | Doppio clic su «Crea attività»: due attività uguali | corretto | 268d45a |
| 6 | errore visibile | Nuovo cantiere | Doppio clic su «Crea cantiere»: cantiere creato ma messaggio d'errore «codice già usato» | corretto | f7586e8 |
| 7 | errore visibile | Nuovo rapportino | Doppio clic su «Invia rapportino»: inviato ma messaggio d'errore «già inviato» | corretto | b27c966 |
| 8 | errore visibile | Fornitori → Nuovo fornitore | Doppio clic: fornitore creato ma messaggio «esiste già» | corretto | 9b49eda |
| 9 | errore visibile | Mezzi → Nuovo mezzo | Doppio clic: mezzo creato ma messaggio «codice già utilizzato» | corretto | f597309 |
| 10 | errore visibile | Modifica ordine / rapportino / richiesta | Documento non più modificabile mostrato come «Sezione non disponibile per questo ruolo», anche al titolare | corretto | c7bee5c |

## Da decidere

_(in compilazione)_


## Cosa non è verificabile qui

_(in compilazione)_

