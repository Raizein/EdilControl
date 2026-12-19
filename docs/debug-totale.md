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

Righe totali: **1808** — ok: **709** · da fare: **1051** · corretto: **48**

## Controlli automatici su tutte le pagine

Giro automatico di **53 rotte × 3 ruoli × 4 larghezze (375, 768, 1024, 1280 px) = 636 pagine**: errori e avvisi
in console, risposte HTTP ≥ 400, schermo bianco, scorrimento orizzontale (`scrollWidth`), blocchi di accesso.

Esito: nessun errore in console, nessuna risposta HTTP in errore, nessuno schermo bianco, nessuno scorrimento
orizzontale della pagina. Limite scoperto dopo: le schede di dettaglio erano provate con un id fisso (a volte senza
dati o di un magazzino non temporaneo); per questo le schede sono state riprovate con **ogni id dei dati demo**
(106 pagine) e con dati creati apposta (assegnazione, affidamento al furgone, lavoro dell'operaio).

## Avanzamento per fase

**Fase B — titolare (chiusa).** Ogni comando di ogni pagina premuto in automatico (anche su tutte le schede del
cantiere e sulle schede con dati), doppio clic su ogni invio, Esc/fuoco su ogni dialog, axe-core (WCAG 2.2 A/AA)
a 1280 e 375 px su tutte le pagine, flussi completi (furgone: affida → conta → stampa; rapportino: revisione →
approvazione; notifiche; ricerca globale; assegnazione mezzo → stampa). Trovati e corretti tra l'altro: doppi
invii in 9 moduli, la pagina che andava in errore chiudendo l'anteprima di una foto, pulsanti fuori schermo nella
scheda furgone, link del percorso verso pagine inesistenti, fuoco perso alla chiusura di ricerca/menu/filtri/foto,
plurali («1 sacchi», «1 articoli contati»), etichette e nomi accessibili. Restano solo due segnalazioni axe che
sono falsi positivi (logo e campanella: axe conta anche il testo nascosto ai lettori di schermo).

**Fase C — capocantiere, Fase D — operaio:** in corso (axe già pulito per entrambi; ciclo lavoro
operaio → capocantiere provato). **Fase E — tablet e grafica, Fase F — ripasso:** da fare.

## Inventario

### Elementi comuni (intestazione, menu, scorciatoie)

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Link «Vai al contenuto» | T | ok | titolare: provato a 375 e 1280 px |
| Link «Vai al contenuto» | C | da fare |  |
| Link «Vai al contenuto» | O | da fare |  |
| Logo → Home | T | corretto | 7a567e3: nome accessibile con il testo visibile |
| Logo → Home | C | da fare |  |
| Logo → Home | O | da fare |  |
| Menu laterale: gruppi e voci per ruolo | T | ok | titolare: provato a 375 e 1280 px |
| Menu laterale: gruppi e voci per ruolo | C | da fare |  |
| Menu laterale: gruppi e voci per ruolo | O | da fare |  |
| Menu laterale: voce attiva evidenziata | T | ok | titolare: provato a 375 e 1280 px |
| Menu laterale: voce attiva evidenziata | C | da fare |  |
| Menu laterale: voce attiva evidenziata | O | da fare |  |
| Contatori nel menu (lavori, notifiche) | T | ok | titolare: provato a 375 e 1280 px |
| Contatori nel menu (lavori, notifiche) | C | da fare |  |
| Contatori nel menu (lavori, notifiche) | O | da fare |  |
| Bottone «Registra lavoro» nel menu | O | da fare |  |
| Barra in basso su telefono (5 voci) e «Altro» | T | ok | titolare: provato a 375 e 1280 px |
| Barra in basso su telefono (5 voci) e «Altro» | C | da fare |  |
| Barra in basso su telefono (5 voci) e «Altro» | O | da fare |  |
| Menu a scomparsa su telefono (apri, chiudi, Esc) | T | corretto | d2afbd2: il fuoco torna a «Apri menu» |
| Menu a scomparsa su telefono (apri, chiudi, Esc) | C | da fare |  |
| Menu a scomparsa su telefono (apri, chiudi, Esc) | O | da fare |  |
| Breadcrumb | T | corretto | b8deed2: niente link a pagine inesistenti o negate; etichette leggibili |
| Breadcrumb | C | da fare |  |
| Breadcrumb | O | da fare |  |
| Cerca… (Ctrl K / ⌘K) | T | corretto | 10b6b7f: il fuoco torna dove era alla chiusura |
| Cerca… (Ctrl K / ⌘K) | C | da fare |  |
| Cerca… (Ctrl K / ⌘K) | O | da fare |  |
| Campanella notifiche | T | corretto | 7a567e3: nome accessibile con il testo visibile |
| Campanella notifiche | C | da fare |  |
| Campanella notifiche | O | da fare |  |
| Selettore ruolo simulato | T | corretto | 7a567e3: nome accessibile con il testo visibile |
| Selettore ruolo simulato | C | da fare |  |
| Selettore ruolo simulato | O | da fare |  |
| Banner demo e «Percorso demo» | T | ok | titolare: provato a 375 e 1280 px |
| Banner demo e «Percorso demo» | C | da fare |  |
| Banner demo e «Percorso demo» | O | da fare |  |
| Indicatore invii in attesa | T | ok | titolare: provato a 375 e 1280 px |
| Indicatore invii in attesa | C | da fare |  |
| Indicatore invii in attesa | O | da fare |  |
| Pagina non trovata (404) | T | ok | titolare: provato a 375 e 1280 px |
| Pagina non trovata (404) | C | da fare |  |
| Pagina non trovata (404) | O | da fare |  |
| Errore di pagina (error.tsx) | T | ok | titolare: provato a 375 e 1280 px |
| Errore di pagina (error.tsx) | C | da fare |  |
| Errore di pagina (error.tsx) | O | da fare |  |
| Login / password dimenticata / aggiorna password (solo modalità reale) | — | da fare |  |
| API /api/v1/* e /api/assistant (solo modalità reale) | — | da fare |  |

### Pagina /dashboard

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Assistente digitale | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Assistente digitale | C | da fare |  |
| link · Nuovo cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | C | da fare |  |
| link · apri dettaglio (righe elenco) | O | da fare |  |
| link · Cantieri , elenco completo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Attività , elenco completo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Coordinamento subappalto impianto elettrico Ristrutturazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Montaggio strutture prefabbricate Capannone Industriale · Ma | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Isolamento a cappotto facciata nord Scadenza #/#/# · #% · Co | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Muratura nuove partizioni interne Scadenza #/#/# · #% · Rist | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Magazzino , prodotti sotto scorta | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Tutti i prodotti sotto scorta (#) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Costi e contabilità | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Report e statistiche | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Intonaci interni piano primo Inizio · Ristrutturazione Villa | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Rifacimento impianto idraulico bagni Scadenza a rischio · #% | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Tinteggiatura vano scala Inizio · Condominio Via Roma | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Scadenze documenti → | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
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
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Nuovo cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca per nome, codice, cliente, indirizzo… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca per nome, codice, cliente, indirizzo… | C | da fare |  |
| campo · Cerca per nome, codice, cliente, indirizzo… | O | da fare |  |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | C | da fare |  |
| campo · Stato | O | da fare |  |
| campo · Capocantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Città | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Città | C | da fare |  |
| bottone · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Cantiere | C | da fare |  |
| bottone · Cantiere | O | da fare |  |
| bottone · Città | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Città | C | da fare |  |
| bottone · Città | O | da fare |  |
| bottone · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Stato | C | da fare |  |
| bottone · Stato | O | da fare |  |
| bottone · Avanzamento | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Avanzamento | C | da fare |  |
| bottone · Avanzamento | O | da fare |  |
| bottone · Capocantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Capocantiere | C | da fare |  |
| bottone · Capocantiere | O | da fare |  |
| bottone · Inizio | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Inizio | C | da fare |  |
| bottone · Inizio | O | da fare |  |
| bottone · Fine prevista | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Fine prevista | C | da fare |  |
| bottone · Fine prevista | O | da fare |  |
| bottone · Budget | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Correzione: Barre di avanzamento/budget senza nome accessibile (a0b4d77) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /cantieri/nuovo

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Cantieri | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Nome cantiere * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Codice univoco * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cliente / committente * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Indirizzo * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Città * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Descrizione lavori | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Data inizio * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Fine prevista * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Budget preventivato (€) * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Importo contrattuale (€) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Non assegnato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Pianificazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Avanzamento (%) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Note interne | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Annulla | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Crea cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Correzione: Doppio clic su «Crea cantiere» creava due cantieri (f7586e8) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /cantieri/:site

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Cantieri | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Cantieri | C | da fare |  |
| link · Cantieri | O | da fare |  |
| link · Nuovo rapportino | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Nuovo rapportino | C | da fare |  |
| bottone · Altre azioni | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Altre azioni | C | da fare |  |
| bottone · Altre azioni | O | da fare |  |
| scheda · Panoramica | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Panoramica | C | da fare |  |
| scheda · Panoramica | O | da fare |  |
| scheda · Attività | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Attività | C | da fare |  |
| scheda · Attività | O | da fare |  |
| scheda · Rapportini | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Rapportini | C | da fare |  |
| scheda · Materiali | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Materiali | C | da fare |  |
| scheda · Materiali | O | da fare |  |
| scheda · Personale | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Personale | C | da fare |  |
| scheda · Fotografie | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Fotografie | C | da fare |  |
| scheda · Fotografie | O | da fare |  |
| scheda · Documenti | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Documenti | C | da fare |  |
| scheda · Costi | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Tutte (#) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Tutte (#) | C | da fare |  |
| link · Tutte (#) | O | da fare |  |
| bottone · Tutti | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Tutti | C | da fare |  |
| bottone · Tutti | O | da fare |  |
| bottone · Documenti | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Documenti | C | da fare |  |
| bottone · Documenti | O | da fare |  |
| bottone · Richieste | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Richieste | C | da fare |  |
| bottone · Richieste | O | da fare |  |
| bottone · Rapportini | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Rapportini | C | da fare |  |
| bottone · Rapportini | O | da fare |  |
| bottone · Materiali | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Materiali | O | da fare |  |
| bottone · Segnalazioni | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Segnalazioni | C | da fare |  |
| bottone · Segnalazioni | O | da fare |  |
| bottone · Attività | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Attività | C | da fare |  |
| bottone · Attività | O | da fare |  |
| bottone · Spese | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Cantiere | C | da fare |  |
| bottone · Cantiere | O | da fare |  |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | C | da fare |  |
| link · apri dettaglio (righe elenco) | O | da fare |  |
| bottone · Mostra altri (#) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Mostra altri (#) | C | da fare |  |
| bottone · Mostra altri (#) | O | da fare |  |
| link · Dettaglio costi | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Segnala | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Segnala | C | da fare |  |
| bottone · Segnala | O | da fare |  |
| bottone · Segna come risolta | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Segna come risolta | C | da fare |  |
| Correzione: Chiudere l'anteprima di una foto mandava la pagina in errore (9b39747) | T | corretto | verificato nel browser dopo la correzione |
| Correzione: «Registra consumo»: avviso NaN all'apertura (c00be98) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /cantieri/:site/modifica

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Nome cantiere * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Codice univoco * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cliente / committente * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Indirizzo * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Città * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Descrizione lavori | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Data inizio * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Fine prevista * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Budget preventivato (€) * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Importo contrattuale (€) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Luca Moretti | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Attivo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Avanzamento (%) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Note interne | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Annulla | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Salva modifiche | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |

### Pagina /attivita

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| bottone · Nuova attività | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova attività | C | da fare |  |
| campo · Cerca attività… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca attività… | C | da fare |  |
| campo · Cerca attività… | O | da fare |  |
| campo · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cantiere | C | da fare |  |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | C | da fare |  |
| campo · Stato | O | da fare |  |
| campo · Responsabile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Responsabile | C | da fare |  |
| campo · Responsabile | O | da fare |  |
| campo · Priorità | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Priorità | C | da fare |  |
| campo · Priorità | O | da fare |  |
| bottone · Solo in ritardo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Solo in ritardo | C | da fare |  |
| bottone · Solo in ritardo | O | da fare |  |
| bottone · Elenco | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Elenco | C | da fare |  |
| bottone · Elenco | O | da fare |  |
| bottone · Colonne | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Colonne | C | da fare |  |
| bottone · Colonne | O | da fare |  |
| bottone · Attività | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Attività | C | da fare |  |
| bottone · Attività | O | da fare |  |
| bottone · Responsabile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Responsabile | C | da fare |  |
| bottone · Responsabile | O | da fare |  |
| bottone · Priorità | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Priorità | C | da fare |  |
| bottone · Priorità | O | da fare |  |
| bottone · Scadenza | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Scadenza | C | da fare |  |
| bottone · Scadenza | O | da fare |  |
| bottone · Ore lavorate / previste | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ore lavorate / previste | C | da fare |  |
| bottone · Ore lavorate / previste | O | da fare |  |
| bottone · Avanzamento | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Avanzamento | C | da fare |  |
| bottone · Avanzamento | O | da fare |  |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | C | da fare |  |
| link · apri dettaglio (righe elenco) | O | da fare |  |
| bottone · Aggiorna avanzamento | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Aggiorna avanzamento | C | da fare |  |
| bottone · Aggiorna avanzamento | O | da fare |  |
| bottone · Modifica Demolizione tramezzi piano terra | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Demolizione tramezzi piano terra | C | da fare |  |
| bottone · Modifica Scavi di fondazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Scavi di fondazione | C | da fare |  |
| bottone · Modifica Rifacimento copertura | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Getto platea di fondazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Getto platea di fondazione | C | da fare |  |
| bottone · Modifica Posa pavimenti in gres | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Posa pavimenti in gres | C | da fare |  |
| bottone · Modifica Tinteggiatura finale | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Tinteggiatura finale | C | da fare |  |
| bottone · Modifica Isolamento a cappotto facciata nord | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Muratura nuove partizioni interne | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Muratura nuove partizioni interne | C | da fare |  |
| bottone · Modifica Rifacimento impianto idraulico bagni | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Rifacimento impianto idraulico bagni | C | da fare |  |
| bottone · Modifica Coordinamento subappalto impianto elettrico | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Coordinamento subappalto impianto elettrico | C | da fare |  |
| bottone · Modifica Ripristino frontalini balconi | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Predisposizione impianto elettrico area uffici | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Predisposizione impianto elettrico area uffici | C | da fare |  |
| bottone · Pagina precedente | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Pagina successiva | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Intonaci interni piano primo | C | da fare |  |
| bottone · Modifica Montaggio strutture prefabbricate | C | da fare |  |

### Pagina /rapportini

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Nuovo rapportino | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Nuovo rapportino | C | da fare |  |
| bottone · Da valutare # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Le mie bozze # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Le mie bozze # | C | da fare |  |
| bottone · Respinti # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Respinti # | C | da fare |  |
| campo · Cerca numero, cantiere o lavorazione… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca numero, cantiere o lavorazione… | C | da fare |  |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | C | da fare |  |
| campo · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cantiere | C | da fare |  |
| campo · Autore | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Periodo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Periodo | C | da fare |  |
| bottone · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Cantiere | C | da fare |  |
| bottone · Data | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Data | C | da fare |  |
| bottone · Autore | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Autore | C | da fare |  |
| bottone · Persone | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Persone | C | da fare |  |
| bottone · Ore | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ore | C | da fare |  |
| bottone · Materiali | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Materiali | C | da fare |  |
| bottone · Foto | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Foto | C | da fare |  |
| bottone · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Stato | C | da fare |  |

### Pagina /rapportini/nuovo

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Rapportini | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Rapportini | C | da fare |  |
| campo · CNT-# · Ristrutturazione Villa Rossi | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · CNT-# · Ristrutturazione Villa Rossi | C | da fare |  |
| campo · Data * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Data * | C | da fare |  |
| campo · Temperatura (°C) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Temperatura (°C) | C | da fare |  |
| bottone · Sereno | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Sereno | C | da fare |  |
| bottone · Nuvoloso | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuvoloso | C | da fare |  |
| bottone · Pioggia | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Pioggia | C | da fare |  |
| bottone · Neve | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Neve | C | da fare |  |
| bottone · Vento forte | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Vento forte | C | da fare |  |
| bottone · Nebbia | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nebbia | C | da fare |  |
| bottone · Aggiungi persona | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Aggiungi persona | C | da fare |  |
| bottone · Aggiungi squadra del cantiere (#) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Aggiungi squadra del cantiere (#) | C | da fare |  |
| campo · Descrizione lavorazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Descrizione lavorazione | C | da fare |  |
| bottone · Rimuovi lavorazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Rimuovi lavorazione | C | da fare |  |
| campo · Attività collegata | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Attività collegata | C | da fare |  |
| campo · Quantità eseguita | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Quantità eseguita | C | da fare |  |
| campo · Unità di misura | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Unità di misura | C | da fare |  |
| bottone · Aggiungi lavorazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Aggiungi lavorazione | C | da fare |  |
| bottone · Aggiungi materiale | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Aggiungi materiale | C | da fare |  |
| campo · Problemi riscontrati | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Problemi riscontrati | C | da fare |  |
| campo · Ritardi e cause | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Ritardi e cause | C | da fare |  |
| bottone · Scatta foto | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Scatta foto | C | da fare |  |
| bottone · Dalla galleria | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Dalla galleria | C | da fare |  |
| campo · Note | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Note | C | da fare |  |
| bottone · Annulla | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Annulla | C | da fare |  |
| bottone · Salva bozza | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Salva bozza | C | da fare |  |
| bottone · Invia rapportino | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Invia rapportino | C | da fare |  |
| Correzione: Doppio clic su «Salva bozza»/«Invia» creava due rapportini (b27c966) | T | corretto | verificato nel browser dopo la correzione |
| Correzione: «1 persone», «1 ore» nel personale presente (8fdef37) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /rapportini/:report

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Rapportini | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Correzione: Chiudere l'anteprima di una foto mandava la pagina in errore (9b39747) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /rapportini/:report/modifica

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → bloccata (messaggio di blocco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Correzione: Rapportino inviato mostrato come «sezione non disponibile» (c7bee5c) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /lavori-operai

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| campo · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cantiere | C | da fare |  |
| campo · Operaio | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Operaio | C | da fare |  |
| campo · Data del lavoro | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Data del lavoro | C | da fare |  |
| scheda · Da verificare # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Da verificare # | C | da fare |  |
| scheda · Confermati # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Confermati # | C | da fare |  |
| scheda · Da correggere # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Da correggere # | C | da fare |  |
| link · Registra lavoro | O | da fare |  |

### Pagina /lavoro

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Torna alla home | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Coordinamento subappalto impianto elettrico Bloccata #% · en | C | da fare |  |
| bottone · Esci | C | da fare |  |
| bottone · Esci | O | da fare |  |
| bottone · Avanti | C | da fare |  |
| bottone · Avanti | O | da fare |  |
| bottone · Muratura nuove partizioni interne In corso #% · entro il #/# | O | da fare |  |
| bottone · Intonaci interni piano primo Da iniziare #% · entro il #/#/# | O | da fare |  |

### Pagina /segnalazioni

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| bottone · Segnala un problema | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Segnala un problema | C | da fare |  |
| bottone · Segnala un problema | O | da fare |  |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | C | da fare |  |
| campo · Stato | O | da fare |  |
| campo · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cantiere | C | da fare |  |
| campo · Autore | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Autore | C | da fare |  |
| campo · Autore | O | da fare |  |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | C | da fare |  |
| link · apri dettaglio (righe elenco) | O | da fare |  |
| bottone · Segna come risolta | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Segna come risolta | C | da fare |  |

### Pagina /richieste

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Nuova richiesta | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Nuova richiesta | C | da fare |  |
| bottone · In attesa di approvazione # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · In attesa di approvazione # | C | da fare |  |
| bottone · Da consegnare # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Da consegnare # | C | da fare |  |
| campo · Cerca numero, cantiere o prodotto… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca numero, cantiere o prodotto… | C | da fare |  |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | C | da fare |  |
| campo · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cantiere | C | da fare |  |
| campo · Priorità | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Priorità | C | da fare |  |
| bottone · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Cantiere | C | da fare |  |
| bottone · Data | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Data | C | da fare |  |
| bottone · Richiedente | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Richiedente | C | da fare |  |
| bottone · Serve entro | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Serve entro | C | da fare |  |
| bottone · Priorità | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Priorità | C | da fare |  |
| bottone · Consegnato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Consegnato | C | da fare |  |
| bottone · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Stato | C | da fare |  |

### Pagina /richieste/nuova

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Richieste materiali | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Richieste materiali | C | da fare |  |
| campo · CNT-# · Ristrutturazione Villa Rossi | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · CNT-# · Ristrutturazione Villa Rossi | C | da fare |  |
| campo · Serve entro il * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Serve entro il * | C | da fare |  |
| campo · Media | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Media | C | da fare |  |
| campo · Cerca prodotto… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca prodotto… | C | da fare |  |
| bottone · Rimuovi prodotto | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Rimuovi prodotto | C | da fare |  |
| campo · Quantità | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Quantità | C | da fare |  |
| campo · Nota | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Nota | C | da fare |  |
| bottone · Aggiungi prodotto | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Aggiungi prodotto | C | da fare |  |
| campo · Note | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Note | C | da fare |  |
| bottone · Annulla | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Annulla | C | da fare |  |
| bottone · Invia richiesta | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Invia richiesta | C | da fare |  |
| Correzione: Doppio clic su invio creava due richieste (3aa4ac7) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /richieste/:request

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Richieste materiali | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |

### Pagina /richieste/:request/modifica

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → bloccata (messaggio di blocco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Correzione: Doppio clic su invio creava due richieste (3aa4ac7) | T | corretto | verificato nel browser dopo la correzione |
| Correzione: Richiesta non modificabile mostrata come «sezione non disponibile» (c7bee5c) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /magazzino

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| bottone · Registra operazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Furgoni e squadre | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Furgoni e squadre | C | da fare |  |
| bottone · Altre azioni di magazzino | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Panoramica | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Panoramica | C | da fare |  |
| scheda · Giacenze | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Giacenze | C | da fare |  |
| scheda · Movimenti | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Movimenti | C | da fare |  |
| campo · Nome o codice, es. cemento | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Nome o codice, es. cemento | C | da fare |  |
| link · Articoli attivi # In # magazzini | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Articoli attivi # In # magazzini | C | da fare |  |
| link · Sotto scorta Attenzione: # Da riordinare | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Da consegnare # Richieste approvate, materiale ancora in mag | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Movimenti (# giorni) # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Movimenti (# giorni) # | C | da fare |  |
| link · Tutti | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | C | da fare |  |
| link · Prepara ordine: Calce idraulica naturale NHL #,# – sacco # k | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Prepara ordine: Guanti antitaglio (paio) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Prepara ordine: Idropittura traspirante bianca | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Prepara ordine: Rete elettrosaldata Ø# #×# – pannello #×# m | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Tutti i movimenti | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Tutti i movimenti | C | da fare |  |
| link · Magazzino Centrale(principale) # articoli presenti · ultimo  | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Deposito Bergamo # articoli presenti · ultimo movimento #/#/ | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Furgone FUR-# # articoli presenti | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Tutte | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Tutte | C | da fare |  |
| bottone · Registra consumo | C | da fare |  |
| bottone · Operazione | C | da fare |  |
| link · Richiedi materiale | C | da fare |  |
| link · Da consegnare # Richiesta approvata, materiale ancora in mag | C | da fare |  |
| Correzione: Riga indicatori con <dl> non valido (2935661) | T | corretto | verificato nel browser dopo la correzione |
| Correzione: Pulsante «Altro»: nome accessibile senza il testo visibile (7a567e3) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /magazzino/:product

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Magazzino | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Magazzino | C | da fare |  |
| bottone · Modifica | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Registra operazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Altre azioni sull'articolo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Esporta CSV | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Esporta CSV | C | da fare |  |
| bottone · Data | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Registra consumo | C | da fare |  |
| link · Richiedi materiale | C | da fare |  |

### Pagina /magazzino/furgoni

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Magazzino | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Magazzino | C | da fare |  |
| bottone · Affida e consuma | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuovo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca | C | da fare |  |
| campo · Cerca | O | da fare |  |
| campo · Filtra per responsabile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Filtra per responsabile | C | da fare |  |
| campo · Filtra per responsabile | O | da fare |  |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | O | da fare |  |
| campo · Ultimi # giorni | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |

### Pagina /magazzino/furgoni/:van

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → non trovata | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → non trovata | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → non trovata | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Correzione: Pulsanti dell'intestazione fuori schermo (768–1024) e titolo schiacciato (97e444a) | T | corretto | verificato nel browser dopo la correzione |
| Correzione: Conta: «1 articoli contati», «1 differenze rettificate», avviso sul motivo (00f190c) | T | corretto | verificato nel browser dopo la correzione |
| Correzione: Titolo «magazzino non trovato» in minuscolo (3acb579) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /magazzino/inventario-iniziale

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Magazzino | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Magazzino Centrale (MC) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modello articoli | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modello articoli (percorso) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modello inventario | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Articoli (facoltativo) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Inventario: codice; magazzino; quantità | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Annulla | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Importa | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Correzione: «1 articoli nuovi», «1 righe caricate» (8fdef37) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /acquisti

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Nuovo ordine | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Impegni aperti #,# € Merce ancora da ricevere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Ordini in bozza # Da completare e inviare | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca numero, fornitore, cantiere… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Fornitore | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · In ritardo (#) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Fornitore | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Data ordine | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Consegna prevista | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Importo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Da ricevere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ricevuto | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Correzione: Riga indicatori con <dl> non valido (2935661) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /acquisti/nuovo

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Acquisti e ordini | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Seleziona il fornitore | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Scorta di magazzino | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Data ordine * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Consegna prevista * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca prodotto… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Rimuovi riga | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Quantità | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Prezzo unitario | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Aggiungi riga | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Note | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Annulla | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Crea ordine in bozza | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Correzione: Doppio clic su «Crea ordine» creava due ordini (c72baf1) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /acquisti/:order

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Acquisti e ordini | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Registra DDT | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Correzione: Articoli ricevuti: area di tocco di 16 px (375f890) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /acquisti/:order/modifica

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → bloccata (messaggio di blocco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Correzione: Ordine non modificabile mostrato come «sezione non disponibile» (c7bee5c) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /fornitori

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| bottone · Nuovo fornitore | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca ragione sociale, referente, città… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Categoria | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Fornitore | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Città | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Referente | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Prodotti | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ordini | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ordinato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Da ricevere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |

### Pagina /fornitori/:supplier

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Fornitori | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Altre azioni sul fornitore | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ordine | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Data | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Consegna prevista | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Totale | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Quantità | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Valore | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · +# # # # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · ordini@edilforniture-demo.example | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |

### Pagina /ddt

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Nuovo DDT | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Registra DDT | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Numero, mittente, destinatario… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Direzione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Origine | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Anno | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Nota di credito | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Correzione: Link all'ordine riconoscibile solo dal colore (6be9ab8) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /ddt/nuovo

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · DDT | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Ragione sociale * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Indirizzo * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · P.IVA / C.F. | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Luogo di carico | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Luogo di destinazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Testo libero o scegli un articolo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cod. articolo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Descrizione dei beni * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Quantità * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · U.M. | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Togli la riga # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Aggiungi riga | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Causale del trasporto * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Aspetto esteriore dei beni | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Numero totale colli | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Peso (kg) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Porto | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Trasporto a cura di | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Dati dell'eventuale vettore | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Inizio trasporto: data | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Inizio trasporto: ora | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Note | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cantiere della commessa | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Rif. commessa: testo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Salva bozza | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Emetti DDT | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |

### Pagina /personale

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| bottone · Nuovo dipendente | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca nome, mansione, competenza… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca nome, mansione, competenza… | C | da fare |  |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | C | da fare |  |
| campo · Mansione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Mansione | C | da fare |  |
| campo · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cantiere | C | da fare |  |
| bottone · Dipendente | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Dipendente | C | da fare |  |
| bottone · Cantiere attuale | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Cantiere attuale | C | da fare |  |
| bottone · Ore ultimi # giorni | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ore ultimi # giorni | C | da fare |  |
| bottone · Costo orario (stima) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Stato | C | da fare |  |

### Pagina /personale/:employee

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Personale | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Personale | C | da fare |  |
| bottone · Modifica | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Assegna / trasferisci | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | C | da fare |  |
| link · +# # # # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · +# # # # | C | da fare |  |
| link · l.moretti@demo.edilcontrol.example | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · l.moretti@demo.edilcontrol.example | C | da fare |  |

### Pagina /attrezzature

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Registro assegnazioni | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Registro assegnazioni | C | da fare |  |
| bottone · Nuovo mezzo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Manutenzioni scadute # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Manutenzioni scadute # | C | da fare |  |
| bottone · In scadenza entro # giorni # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · In scadenza entro # giorni # | C | da fare |  |
| campo · Cerca codice o nome… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca codice o nome… | C | da fare |  |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | C | da fare |  |
| campo · Categoria | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Categoria | C | da fare |  |
| campo · Ubicazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Ubicazione | C | da fare |  |
| campo · Mostra | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Mostra | C | da fare |  |
| bottone · Mezzo / attrezzatura | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Mezzo / attrezzatura | C | da fare |  |
| bottone · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Stato | C | da fare |  |
| bottone · Ubicazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ubicazione | C | da fare |  |
| bottone · Responsabile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Responsabile | C | da fare |  |
| bottone · Prossima manutenzione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Prossima manutenzione | C | da fare |  |
| bottone · Costo giornaliero (stima) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione di Betoniera # l | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione di Betoniera # l | C | da fare |  |
| bottone · Nuova assegnazione di Compressore #.# l/min | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione di Compressore #.# l/min | C | da fare |  |
| bottone · Nuova assegnazione di Furgone cassonato # q | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione di Furgone cassonato # q | C | da fare |  |
| bottone · Nuova assegnazione di Gru a torre automontante | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione di Gru a torre automontante | C | da fare |  |
| bottone · Nuova assegnazione di Martello demolitore # kg | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione di Martello demolitore # kg | C | da fare |  |
| bottone · Nuova assegnazione di Miniescavatore #,# t | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione di Miniescavatore #,# t | C | da fare |  |
| bottone · Nuova assegnazione di Ponteggio a telaio (circa # m²) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione di Ponteggio a telaio (circa # m²) | C | da fare |  |
| Correzione: Pulsante «Assegna»: nome accessibile senza il testo visibile (7a567e3) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /attrezzature/:equipment

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Mezzi e attrezzature | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Mezzi e attrezzature | C | da fare |  |
| bottone · Modifica | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione | C | da fare |  |
| bottone · Altre azioni sul mezzo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | C | da fare |  |
| link · Registro | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Registro | C | da fare |  |

### Pagina /attrezzature/assegnazioni

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Mezzi e attrezzature | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Mezzi e attrezzature | C | da fare |  |
| campo · Mezzo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Mezzo | C | da fare |  |
| campo · Mezzo | O | da fare |  |
| campo · Attrezzatura | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Attrezzatura | C | da fare |  |
| campo · Attrezzatura | O | da fare |  |
| campo · Dipendente | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Dipendente | C | da fare |  |
| campo · Commessa | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Commessa | C | da fare |  |
| campo · Commessa | O | da fare |  |
| campo · Dal giorno | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Dal giorno | C | da fare |  |
| campo · Dal giorno | O | da fare |  |
| campo · Al giorno | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Al giorno | C | da fare |  |
| campo · Al giorno | O | da fare |  |

### Pagina /documenti

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| bottone · Carica documento | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Documenti scaduti # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Documenti scaduti # | C | da fare |  |
| bottone · In scadenza entro # giorni # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · In scadenza entro # giorni # | C | da fare |  |
| bottone · Tutti i documenti # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Tutti i documenti # | C | da fare |  |
| bottone · Documenti aziendali # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ristrutturazione Villa Rossi # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ristrutturazione Villa Rossi # | C | da fare |  |
| bottone · Condominio Via Roma # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Capannone Industriale # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Capannone Industriale # | C | da fare |  |
| bottone · Appartamento Bianchi # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Appartamento Bianchi # | C | da fare |  |
| bottone · Palazzina Via Verdi # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca nome o file… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca nome o file… | C | da fare |  |
| campo · Categoria | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Categoria | C | da fare |  |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | C | da fare |  |
| campo · Scadenza | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Scadenza | C | da fare |  |
| bottone · Documento | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Documento | C | da fare |  |
| bottone · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Cantiere | C | da fare |  |
| bottone · Scadenza | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Scadenza | C | da fare |  |
| bottone · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Stato | C | da fare |  |
| bottone · menu azioni di riga | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |

### Pagina /scadenze

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| campo · Tipo di scadenza | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Tipo di scadenza | C | da fare |  |
| campo · Periodo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Periodo | C | da fare |  |
| link · Isolamento a cappotto facciata nord Attività · Avanzamento # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | C | da fare |  |
| link · Muratura nuove partizioni interne Attività · Avanzamento #%  | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Muratura nuove partizioni interne Attività · Avanzamento #%  | C | da fare |  |
| link · Rifacimento impianto idraulico bagni Attività · Avanzamento  | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Rifacimento impianto idraulico bagni Attività · Avanzamento  | C | da fare |  |
| link · Coordinamento subappalto impianto elettrico Attività · Avanz | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Coordinamento subappalto impianto elettrico Attività · Avanz | C | da fare |  |
| link · Ripristino frontalini balconi Attività · Avanzamento #% · Co | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Predisposizione impianto elettrico area uffici Attività · Av | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Predisposizione impianto elettrico area uffici Attività · Av | C | da fare |  |
| link · Tinteggiatura vano scala Attività · Avanzamento #% · Condomi | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Intonaci interni piano primo Attività · Avanzamento #% · Ris | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Intonaci interni piano primo Attività · Avanzamento #% · Ris | C | da fare |  |
| link · Montaggio strutture prefabbricate Attività · Avanzamento #%  | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Montaggio strutture prefabbricate Attività · Avanzamento #%  | C | da fare |  |

### Pagina /report

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| campo · Periodo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Esporta | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |

### Pagina /costi

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| bottone · Esporta | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova spesa | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Periodo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Budget | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Totale costi | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · % budget | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Impegni | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Margine previsto | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Margine proiettato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca descrizione o documento… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Categoria | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Natura | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Data | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Descrizione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Categoria | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Natura | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Importo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · menu azioni di riga | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Pagina precedente | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Pagina successiva | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Correzione: Barre di avanzamento/budget senza nome accessibile (a0b4d77) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /assistente

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| bottone · Cosa devo gestire oggi? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Quali attività sono in ritardo? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Quali attività sono in ritardo? | C | da fare |  |
| bottone · Quali sono le prossime scadenze? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Quali sono le prossime scadenze? | C | da fare |  |
| bottone · Quali cantieri richiedono attenzione? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Quali cantieri richiedono attenzione? | C | da fare |  |
| bottone · Quanti cantieri sono attivi? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Quanti cantieri sono attivi? | C | da fare |  |
| bottone · Quali richieste di materiale sono in attesa? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Quali richieste di materiale sono in attesa? | C | da fare |  |
| bottone · Quali prodotti sono sotto la scorta minima? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Qual è la situazione del magazzino? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Qual è la situazione del magazzino? | C | da fare |  |
| bottone · Quali rapportini devono essere verificati? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Quali rapportini devono essere verificati? | C | da fare |  |
| bottone · Quali lavori degli operai sono ancora da verificare? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Quali lavori degli operai sono ancora da verificare? | C | da fare |  |
| campo · La tua domanda | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · La tua domanda | C | da fare |  |
| campo · La tua domanda | O | da fare |  |
| bottone · Invia la domanda | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Invia la domanda | C | da fare |  |
| bottone · Quali attività devo svolgere oggi? | C | da fare |  |
| bottone · Quali attività devo svolgere oggi? | O | da fare |  |
| bottone · Quali mie attività sono in ritardo? | O | da fare |  |
| bottone · Come sono i miei lavori registrati? | O | da fare |  |
| bottone · Quali sono le mie prossime scadenze? | O | da fare |  |
| bottone · Invia | O | da fare |  |

### Pagina /notifiche

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| bottone · Segna tutte come lette | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Segna tutte come lette | C | da fare |  |
| bottone · Segna tutte come lette | O | da fare |  |
| bottone · Tutte | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Tutte | C | da fare |  |
| bottone · Tutte | O | da fare |  |
| bottone · Da leggere (#) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Da leggere (#) | C | da fare |  |
| campo · Tipo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Tipo | C | da fare |  |
| campo · Tipo | O | da fare |  |
| bottone · Segna come letta | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Segna come letta | C | da fare |  |
| bottone · Apri | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Apri | C | da fare |  |
| bottone · Da leggere | O | da fare |  |

### Pagina /profilo

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Impostazioni e cambio profilo demo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Impostazioni e cambio profilo demo | C | da fare |  |
| link · Impostazioni e cambio profilo demo | O | da fare |  |
| link · +# # # # | C | da fare |  |
| link · +# # # # | O | da fare |  |
| link · apri dettaglio (righe elenco) | C | da fare |  |
| link · apri dettaglio (righe elenco) | O | da fare |  |

### Pagina /impostazioni

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| bottone · In uso | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · In uso | C | da fare |  |
| bottone · In uso | O | da fare |  |
| bottone · Usa questo profilo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Usa questo profilo | C | da fare |  |
| bottone · Usa questo profilo | O | da fare |  |
| link · Apri le impostazioni del magazzino | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Apri l'integrazione ERP | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Scarica copia di backup (JSON) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Scarica copia di backup (JSON) | C | da fare |  |
| bottone · Scarica copia di backup (JSON) | O | da fare |  |
| bottone · Ripristina dati demo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ripristina dati demo | C | da fare |  |
| bottone · Ripristina dati demo | O | da fare |  |
| bottone · Scarica esportazione di sicurezza | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |

### Pagina /impostazioni/utenti

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| bottone · Collega account | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ruolo e accesso | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |

### Pagina /impostazioni/magazzino

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Impostazioni | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuovo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Rinomina | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Chiudi | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Furgoni e squadre | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Magazzino Centrale · Magazzino principale | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Apri tutto | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Chiudi tutto | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Apri «Area esterna B» | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · menu azioni di riga | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Livello sotto | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Apri «Scaffale A» | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova ubicazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Apri «ATTREZZATURA» | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Sottocategoria | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Disattiva | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Apri «COMPONENTI» | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Apri «DISPOSITIVI» | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Apri «DPI-VESTIARIO» | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova categoria | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |

### Pagina /impostazioni/erp

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| link · Impostazioni | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |

### Pagina /invii-in-attesa

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |
| Accesso da URL diretto → visibile | O | ok | giro automatico 53 rotte × 3 ruoli × 4 larghezze: blocco/visibilità coerenti con i permessi |

### Dialog e finestre di conferma

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Approva richiesta (quantità approvate) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Rifiuta richiesta (motivo) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Registra consegna al cantiere | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Ordine al fornitore da richiesta | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Annullare la richiesta? | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Annullare la richiesta? | C | da fare |  |
| Ricevimento merce (DDT fornitore, quantità, allegato) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Annullare l'ordine? / Conferma del fornitore / Segna come inviato | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Nuova / modifica attività | T | corretto | 268d45a doppio clic; d286516/118ee61 avvisi |
| Nuova / modifica attività | C | da fare |  |
| Eliminare l'attività? | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Eliminare l'attività? | C | da fare |  |
| Aggiorna attività (avanzamento, ore) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Aggiorna attività (avanzamento, ore) | C | da fare |  |
| Aggiorna attività (avanzamento, ore) | O | da fare |  |
| Nuovo mezzo / modifica mezzo | T | corretto | f597309 doppio clic; 118ee61 avviso NaN |
| Nuova assegnazione mezzo | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Nuova assegnazione mezzo | C | da fare |  |
| Annulla assegnazione | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Annulla assegnazione | C | da fare |  |
| Azione rapida mezzo (rientro / consegna) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Azione rapida mezzo (rientro / consegna) | C | da fare |  |
| Segna segnalazione come risolta | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Segna segnalazione come risolta | C | da fare |  |
| Aggiorna stato cantiere | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Aggiorna stato cantiere | C | da fare |  |
| Nuova spesa | T | corretto | 9f23128 doppio clic; 118ee61 avviso NaN |
| Allega DDT del fornitore | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| DDT: dati di consegna / emissione / annullamento | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Emettere il DDT? | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| DDT del cliente (operazione) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Restituisci al fornitore (reso) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Articoli della commessa (DDT) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Carica / modifica documento | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Eliminare il documento? | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Nuovo fornitore / modifica fornitore | T | corretto | 9b49eda doppio clic |
| Nuovo dipendente / modifica dipendente | T | corretto | ada9030 doppio clic; 118ee61 avviso NaN |
| Assegna / trasferisci dipendente | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Account utente: collega / modifica / disattiva | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Dati dell'azienda | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Nuovo magazzino fisso / modifica magazzino | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Nuova ubicazione / rinomina / sposta / riattiva | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Eliminare l'ubicazione? (3 passi) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Nome (rinomina) generico | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Ripristinare i dati dimostrativi? | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Eliminare i dati senza scaricarli? (dati remoti) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Eliminare i dati senza scaricarli? (dati remoti) | C | da fare |  |
| Eliminare i dati senza scaricarli? (dati remoti) | O | da fare |  |
| Ci sono operazioni non ancora inviate (uscita) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Ci sono operazioni non ancora inviate (uscita) | C | da fare |  |
| Ci sono operazioni non ancora inviate (uscita) | O | da fare |  |
| Richiedi una correzione (lavoro operaio) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Richiedi una correzione (lavoro operaio) | C | da fare |  |
| Respingi rapportino | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Regolarizza reso (rapportino) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Inviare il rapportino? | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Inviare il rapportino? | C | da fare |  |
| Eliminare la bozza? | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Eliminare la bozza? | C | da fare |  |
| Registra operazione di magazzino (controlla, conferma, DDT) | T | corretto | 8695d21 Select; doppio clic ok |
| Registra operazione di magazzino (controlla, conferma, DDT) | C | da fare |  |
| Movimento manuale (avvisi ordine/richiesta aperti) | T | corretto | 8695d21 Select; 118ee61 NaN |
| Nuovo / modifica prodotto (categorie, ubicazioni) | T | corretto | 118ee61 avviso NaN |
| Affida e consuma | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Affida e consuma | C | da fare |  |
| Conta furgone/squadra | T | corretto | 00f190c plurali e motivo; doppio clic ok (una sola conta) |
| Conta furgone/squadra | C | da fare |  |
| Cambia responsabile / chiudi magazzino temporaneo | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Nuovo magazzino temporaneo | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Rabbocca furgone/squadra | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Rabbocca furgone/squadra | C | da fare |  |
| Annullare questa operazione? (invii in attesa) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Annullare questa operazione? (invii in attesa) | C | da fare |  |
| Annullare questa operazione? (invii in attesa) | O | da fare |  |
| Registra consumo di materiale | T | corretto | c00be98 avviso NaN; 8695d21 Select |
| Registra consumo di materiale | C | da fare |  |
| Segnala un problema (con foto) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Segnala un problema (con foto) | C | da fare |  |
| Segnala un problema (con foto) | O | da fare |  |
| Aggiungi fotografie al cantiere | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Aggiungi fotografie al cantiere | C | da fare |  |
| Aggiungi fotografie al cantiere | O | da fare |  |
| Chiudi residuo (richiesta/ordine) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Visualizzatore foto (galleria) | T | corretto | 9b39747: chiudere l'anteprima mandava la pagina in errore; 720cac7 fuoco |
| Visualizzatore foto (galleria) | C | da fare |  |
| Visualizzatore foto (galleria) | O | da fare |  |
| Filtri su telefono (pannello) | T | corretto | 720cac7: il fuoco torna al pulsante Filtri |
| Filtri su telefono (pannello) | C | da fare |  |
| Filtri su telefono (pannello) | O | da fare |  |
| Percorso demo (7 passi) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Percorso demo (7 passi) | C | da fare |  |
| Percorso demo (7 passi) | O | da fare |  |
| Ricerca globale (Ctrl K) | T | corretto | 10b6b7f fuoco alla chiusura |
| Ricerca globale (Ctrl K) | C | da fare |  |
| Ricerca globale (Ctrl K) | O | da fare |  |

### Pagine senza dati nel seed (stampe, lavori degli operai)

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Stampa foglio di assegnazione (/attrezzature/assegnazioni/:id/stampa) | T | corretto | b8deed2 percorso con link inesistenti; 3acb579 titolo «non trovato» |
| Stampa foglio di assegnazione (/attrezzature/assegnazioni/:id/stampa) | C | da fare |  |
| Stampa foglio di assegnazione (/attrezzature/assegnazioni/:id/stampa) | O | da fare |  |
| Stampa foglio di affidamento (/magazzino/operazioni/:id/stampa) | T | corretto | b8deed2 percorso con link inesistenti; 3acb579 titolo «non trovato» |
| Stampa foglio di affidamento (/magazzino/operazioni/:id/stampa) | C | da fare |  |
| Stampa foglio di affidamento (/magazzino/operazioni/:id/stampa) | O | da fare |  |
| Scheda lavoro dell'operaio (/lavori-operai/:id): conferma, correzione, foto | T | corretto | 9b39747 anteprima foto in errore; 720cac7 fuoco |
| Scheda lavoro dell'operaio (/lavori-operai/:id): conferma, correzione, foto | C | da fare |  |
| Scheda lavoro dell'operaio (/lavori-operai/:id): conferma, correzione, foto | O | da fare |  |
| Ciclo completo: operaio invia → capocantiere chiede correzione → operaio corregge → conferma → rapportino | T | ok | provato a 375 px nello stesso browser cambiando ruolo; doppio clic su ogni invio: un solo evento |
| Ciclo completo: operaio invia → capocantiere chiede correzione → operaio corregge → conferma → rapportino | C | ok | provato a 375 px nello stesso browser cambiando ruolo; doppio clic su ogni invio: un solo evento |
| Ciclo completo: operaio invia → capocantiere chiede correzione → operaio corregge → conferma → rapportino | O | ok | provato a 375 px nello stesso browser cambiando ruolo; doppio clic su ogni invio: un solo evento |

### Larghezza 375 px

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| /dashboard | T | da fare |  |
| /dashboard | C | da fare |  |
| /dashboard | O | da fare |  |
| /cantieri | T | da fare |  |
| /cantieri | C | da fare |  |
| /cantieri | O | da fare |  |
| /cantieri/nuovo | T | da fare |  |
| /cantieri/nuovo | C | da fare |  |
| /cantieri/nuovo | O | da fare |  |
| /cantieri/:site | T | da fare |  |
| /cantieri/:site | C | da fare |  |
| /cantieri/:site | O | da fare |  |
| /cantieri/:site/modifica | T | da fare |  |
| /cantieri/:site/modifica | C | da fare |  |
| /cantieri/:site/modifica | O | da fare |  |
| /attivita | T | da fare |  |
| /attivita | C | da fare |  |
| /attivita | O | da fare |  |
| /rapportini | T | da fare |  |
| /rapportini | C | da fare |  |
| /rapportini | O | da fare |  |
| /rapportini/nuovo | T | da fare |  |
| /rapportini/nuovo | C | da fare |  |
| /rapportini/nuovo | O | da fare |  |
| /rapportini/:report | T | da fare |  |
| /rapportini/:report | C | da fare |  |
| /rapportini/:report | O | da fare |  |
| /rapportini/:report/modifica | T | da fare |  |
| /rapportini/:report/modifica | C | da fare |  |
| /rapportini/:report/modifica | O | da fare |  |
| /lavori-operai | T | da fare |  |
| /lavori-operai | C | da fare |  |
| /lavori-operai | O | da fare |  |
| /lavoro | T | da fare |  |
| /lavoro | C | da fare |  |
| /lavoro | O | da fare |  |
| /segnalazioni | T | da fare |  |
| /segnalazioni | C | da fare |  |
| /segnalazioni | O | da fare |  |
| /richieste | T | da fare |  |
| /richieste | C | da fare |  |
| /richieste | O | da fare |  |
| /richieste/nuova | T | da fare |  |
| /richieste/nuova | C | da fare |  |
| /richieste/nuova | O | da fare |  |
| /richieste/:request | T | da fare |  |
| /richieste/:request | C | da fare |  |
| /richieste/:request | O | da fare |  |
| /richieste/:request/modifica | T | da fare |  |
| /richieste/:request/modifica | C | da fare |  |
| /richieste/:request/modifica | O | da fare |  |
| /magazzino | T | da fare |  |
| /magazzino | C | da fare |  |
| /magazzino | O | da fare |  |
| /magazzino/:product | T | da fare |  |
| /magazzino/:product | C | da fare |  |
| /magazzino/:product | O | da fare |  |
| /magazzino/furgoni | T | da fare |  |
| /magazzino/furgoni | C | da fare |  |
| /magazzino/furgoni | O | da fare |  |
| /magazzino/furgoni/:van | T | da fare |  |
| /magazzino/furgoni/:van | C | da fare |  |
| /magazzino/furgoni/:van | O | da fare |  |
| /magazzino/inventario-iniziale | T | da fare |  |
| /magazzino/inventario-iniziale | C | da fare |  |
| /magazzino/inventario-iniziale | O | da fare |  |
| /acquisti | T | da fare |  |
| /acquisti | C | da fare |  |
| /acquisti | O | da fare |  |
| /acquisti/nuovo | T | da fare |  |
| /acquisti/nuovo | C | da fare |  |
| /acquisti/nuovo | O | da fare |  |
| /acquisti/:order | T | da fare |  |
| /acquisti/:order | C | da fare |  |
| /acquisti/:order | O | da fare |  |
| /acquisti/:order/modifica | T | da fare |  |
| /acquisti/:order/modifica | C | da fare |  |
| /acquisti/:order/modifica | O | da fare |  |
| /fornitori | T | da fare |  |
| /fornitori | C | da fare |  |
| /fornitori | O | da fare |  |
| /fornitori/:supplier | T | da fare |  |
| /fornitori/:supplier | C | da fare |  |
| /fornitori/:supplier | O | da fare |  |
| /ddt | T | da fare |  |
| /ddt | C | da fare |  |
| /ddt | O | da fare |  |
| /ddt/nuovo | T | da fare |  |
| /ddt/nuovo | C | da fare |  |
| /ddt/nuovo | O | da fare |  |
| /personale | T | da fare |  |
| /personale | C | da fare |  |
| /personale | O | da fare |  |
| /personale/:employee | T | da fare |  |
| /personale/:employee | C | da fare |  |
| /personale/:employee | O | da fare |  |
| /attrezzature | T | da fare |  |
| /attrezzature | C | da fare |  |
| /attrezzature | O | da fare |  |
| /attrezzature/:equipment | T | da fare |  |
| /attrezzature/:equipment | C | da fare |  |
| /attrezzature/:equipment | O | da fare |  |
| /attrezzature/assegnazioni | T | da fare |  |
| /attrezzature/assegnazioni | C | da fare |  |
| /attrezzature/assegnazioni | O | da fare |  |
| /documenti | T | da fare |  |
| /documenti | C | da fare |  |
| /documenti | O | da fare |  |
| /scadenze | T | da fare |  |
| /scadenze | C | da fare |  |
| /scadenze | O | da fare |  |
| /report | T | da fare |  |
| /report | C | da fare |  |
| /report | O | da fare |  |
| /costi | T | da fare |  |
| /costi | C | da fare |  |
| /costi | O | da fare |  |
| /assistente | T | da fare |  |
| /assistente | C | da fare |  |
| /assistente | O | da fare |  |
| /notifiche | T | da fare |  |
| /notifiche | C | da fare |  |
| /notifiche | O | da fare |  |
| /profilo | T | da fare |  |
| /profilo | C | da fare |  |
| /profilo | O | da fare |  |
| /impostazioni | T | da fare |  |
| /impostazioni | C | da fare |  |
| /impostazioni | O | da fare |  |
| /impostazioni/utenti | T | da fare |  |
| /impostazioni/utenti | C | da fare |  |
| /impostazioni/utenti | O | da fare |  |
| /impostazioni/magazzino | T | da fare |  |
| /impostazioni/magazzino | C | da fare |  |
| /impostazioni/magazzino | O | da fare |  |
| /impostazioni/erp | T | da fare |  |
| /impostazioni/erp | C | da fare |  |
| /impostazioni/erp | O | da fare |  |
| /invii-in-attesa | T | da fare |  |
| /invii-in-attesa | C | da fare |  |
| /invii-in-attesa | O | da fare |  |

### Larghezza 768 px

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| /dashboard | T | da fare |  |
| /dashboard | C | da fare |  |
| /dashboard | O | da fare |  |
| /cantieri | T | da fare |  |
| /cantieri | C | da fare |  |
| /cantieri | O | da fare |  |
| /cantieri/nuovo | T | da fare |  |
| /cantieri/nuovo | C | da fare |  |
| /cantieri/nuovo | O | da fare |  |
| /cantieri/:site | T | da fare |  |
| /cantieri/:site | C | da fare |  |
| /cantieri/:site | O | da fare |  |
| /cantieri/:site/modifica | T | da fare |  |
| /cantieri/:site/modifica | C | da fare |  |
| /cantieri/:site/modifica | O | da fare |  |
| /attivita | T | da fare |  |
| /attivita | C | da fare |  |
| /attivita | O | da fare |  |
| /rapportini | T | da fare |  |
| /rapportini | C | da fare |  |
| /rapportini | O | da fare |  |
| /rapportini/nuovo | T | da fare |  |
| /rapportini/nuovo | C | da fare |  |
| /rapportini/nuovo | O | da fare |  |
| /rapportini/:report | T | da fare |  |
| /rapportini/:report | C | da fare |  |
| /rapportini/:report | O | da fare |  |
| /rapportini/:report/modifica | T | da fare |  |
| /rapportini/:report/modifica | C | da fare |  |
| /rapportini/:report/modifica | O | da fare |  |
| /lavori-operai | T | da fare |  |
| /lavori-operai | C | da fare |  |
| /lavori-operai | O | da fare |  |
| /lavoro | T | da fare |  |
| /lavoro | C | da fare |  |
| /lavoro | O | da fare |  |
| /segnalazioni | T | da fare |  |
| /segnalazioni | C | da fare |  |
| /segnalazioni | O | da fare |  |
| /richieste | T | da fare |  |
| /richieste | C | da fare |  |
| /richieste | O | da fare |  |
| /richieste/nuova | T | da fare |  |
| /richieste/nuova | C | da fare |  |
| /richieste/nuova | O | da fare |  |
| /richieste/:request | T | da fare |  |
| /richieste/:request | C | da fare |  |
| /richieste/:request | O | da fare |  |
| /richieste/:request/modifica | T | da fare |  |
| /richieste/:request/modifica | C | da fare |  |
| /richieste/:request/modifica | O | da fare |  |
| /magazzino | T | da fare |  |
| /magazzino | C | da fare |  |
| /magazzino | O | da fare |  |
| /magazzino/:product | T | da fare |  |
| /magazzino/:product | C | da fare |  |
| /magazzino/:product | O | da fare |  |
| /magazzino/furgoni | T | da fare |  |
| /magazzino/furgoni | C | da fare |  |
| /magazzino/furgoni | O | da fare |  |
| /magazzino/furgoni/:van | T | da fare |  |
| /magazzino/furgoni/:van | C | da fare |  |
| /magazzino/furgoni/:van | O | da fare |  |
| /magazzino/inventario-iniziale | T | da fare |  |
| /magazzino/inventario-iniziale | C | da fare |  |
| /magazzino/inventario-iniziale | O | da fare |  |
| /acquisti | T | da fare |  |
| /acquisti | C | da fare |  |
| /acquisti | O | da fare |  |
| /acquisti/nuovo | T | da fare |  |
| /acquisti/nuovo | C | da fare |  |
| /acquisti/nuovo | O | da fare |  |
| /acquisti/:order | T | da fare |  |
| /acquisti/:order | C | da fare |  |
| /acquisti/:order | O | da fare |  |
| /acquisti/:order/modifica | T | da fare |  |
| /acquisti/:order/modifica | C | da fare |  |
| /acquisti/:order/modifica | O | da fare |  |
| /fornitori | T | da fare |  |
| /fornitori | C | da fare |  |
| /fornitori | O | da fare |  |
| /fornitori/:supplier | T | da fare |  |
| /fornitori/:supplier | C | da fare |  |
| /fornitori/:supplier | O | da fare |  |
| /ddt | T | da fare |  |
| /ddt | C | da fare |  |
| /ddt | O | da fare |  |
| /ddt/nuovo | T | da fare |  |
| /ddt/nuovo | C | da fare |  |
| /ddt/nuovo | O | da fare |  |
| /personale | T | da fare |  |
| /personale | C | da fare |  |
| /personale | O | da fare |  |
| /personale/:employee | T | da fare |  |
| /personale/:employee | C | da fare |  |
| /personale/:employee | O | da fare |  |
| /attrezzature | T | da fare |  |
| /attrezzature | C | da fare |  |
| /attrezzature | O | da fare |  |
| /attrezzature/:equipment | T | da fare |  |
| /attrezzature/:equipment | C | da fare |  |
| /attrezzature/:equipment | O | da fare |  |
| /attrezzature/assegnazioni | T | da fare |  |
| /attrezzature/assegnazioni | C | da fare |  |
| /attrezzature/assegnazioni | O | da fare |  |
| /documenti | T | da fare |  |
| /documenti | C | da fare |  |
| /documenti | O | da fare |  |
| /scadenze | T | da fare |  |
| /scadenze | C | da fare |  |
| /scadenze | O | da fare |  |
| /report | T | da fare |  |
| /report | C | da fare |  |
| /report | O | da fare |  |
| /costi | T | da fare |  |
| /costi | C | da fare |  |
| /costi | O | da fare |  |
| /assistente | T | da fare |  |
| /assistente | C | da fare |  |
| /assistente | O | da fare |  |
| /notifiche | T | da fare |  |
| /notifiche | C | da fare |  |
| /notifiche | O | da fare |  |
| /profilo | T | da fare |  |
| /profilo | C | da fare |  |
| /profilo | O | da fare |  |
| /impostazioni | T | da fare |  |
| /impostazioni | C | da fare |  |
| /impostazioni | O | da fare |  |
| /impostazioni/utenti | T | da fare |  |
| /impostazioni/utenti | C | da fare |  |
| /impostazioni/utenti | O | da fare |  |
| /impostazioni/magazzino | T | da fare |  |
| /impostazioni/magazzino | C | da fare |  |
| /impostazioni/magazzino | O | da fare |  |
| /impostazioni/erp | T | da fare |  |
| /impostazioni/erp | C | da fare |  |
| /impostazioni/erp | O | da fare |  |
| /invii-in-attesa | T | da fare |  |
| /invii-in-attesa | C | da fare |  |
| /invii-in-attesa | O | da fare |  |

### Larghezza 1024 px

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| /dashboard | T | da fare |  |
| /dashboard | C | da fare |  |
| /dashboard | O | da fare |  |
| /cantieri | T | da fare |  |
| /cantieri | C | da fare |  |
| /cantieri | O | da fare |  |
| /cantieri/nuovo | T | da fare |  |
| /cantieri/nuovo | C | da fare |  |
| /cantieri/nuovo | O | da fare |  |
| /cantieri/:site | T | da fare |  |
| /cantieri/:site | C | da fare |  |
| /cantieri/:site | O | da fare |  |
| /cantieri/:site/modifica | T | da fare |  |
| /cantieri/:site/modifica | C | da fare |  |
| /cantieri/:site/modifica | O | da fare |  |
| /attivita | T | da fare |  |
| /attivita | C | da fare |  |
| /attivita | O | da fare |  |
| /rapportini | T | da fare |  |
| /rapportini | C | da fare |  |
| /rapportini | O | da fare |  |
| /rapportini/nuovo | T | da fare |  |
| /rapportini/nuovo | C | da fare |  |
| /rapportini/nuovo | O | da fare |  |
| /rapportini/:report | T | da fare |  |
| /rapportini/:report | C | da fare |  |
| /rapportini/:report | O | da fare |  |
| /rapportini/:report/modifica | T | da fare |  |
| /rapportini/:report/modifica | C | da fare |  |
| /rapportini/:report/modifica | O | da fare |  |
| /lavori-operai | T | da fare |  |
| /lavori-operai | C | da fare |  |
| /lavori-operai | O | da fare |  |
| /lavoro | T | da fare |  |
| /lavoro | C | da fare |  |
| /lavoro | O | da fare |  |
| /segnalazioni | T | da fare |  |
| /segnalazioni | C | da fare |  |
| /segnalazioni | O | da fare |  |
| /richieste | T | da fare |  |
| /richieste | C | da fare |  |
| /richieste | O | da fare |  |
| /richieste/nuova | T | da fare |  |
| /richieste/nuova | C | da fare |  |
| /richieste/nuova | O | da fare |  |
| /richieste/:request | T | da fare |  |
| /richieste/:request | C | da fare |  |
| /richieste/:request | O | da fare |  |
| /richieste/:request/modifica | T | da fare |  |
| /richieste/:request/modifica | C | da fare |  |
| /richieste/:request/modifica | O | da fare |  |
| /magazzino | T | da fare |  |
| /magazzino | C | da fare |  |
| /magazzino | O | da fare |  |
| /magazzino/:product | T | da fare |  |
| /magazzino/:product | C | da fare |  |
| /magazzino/:product | O | da fare |  |
| /magazzino/furgoni | T | da fare |  |
| /magazzino/furgoni | C | da fare |  |
| /magazzino/furgoni | O | da fare |  |
| /magazzino/furgoni/:van | T | da fare |  |
| /magazzino/furgoni/:van | C | da fare |  |
| /magazzino/furgoni/:van | O | da fare |  |
| /magazzino/inventario-iniziale | T | da fare |  |
| /magazzino/inventario-iniziale | C | da fare |  |
| /magazzino/inventario-iniziale | O | da fare |  |
| /acquisti | T | da fare |  |
| /acquisti | C | da fare |  |
| /acquisti | O | da fare |  |
| /acquisti/nuovo | T | da fare |  |
| /acquisti/nuovo | C | da fare |  |
| /acquisti/nuovo | O | da fare |  |
| /acquisti/:order | T | da fare |  |
| /acquisti/:order | C | da fare |  |
| /acquisti/:order | O | da fare |  |
| /acquisti/:order/modifica | T | da fare |  |
| /acquisti/:order/modifica | C | da fare |  |
| /acquisti/:order/modifica | O | da fare |  |
| /fornitori | T | da fare |  |
| /fornitori | C | da fare |  |
| /fornitori | O | da fare |  |
| /fornitori/:supplier | T | da fare |  |
| /fornitori/:supplier | C | da fare |  |
| /fornitori/:supplier | O | da fare |  |
| /ddt | T | da fare |  |
| /ddt | C | da fare |  |
| /ddt | O | da fare |  |
| /ddt/nuovo | T | da fare |  |
| /ddt/nuovo | C | da fare |  |
| /ddt/nuovo | O | da fare |  |
| /personale | T | da fare |  |
| /personale | C | da fare |  |
| /personale | O | da fare |  |
| /personale/:employee | T | da fare |  |
| /personale/:employee | C | da fare |  |
| /personale/:employee | O | da fare |  |
| /attrezzature | T | da fare |  |
| /attrezzature | C | da fare |  |
| /attrezzature | O | da fare |  |
| /attrezzature/:equipment | T | da fare |  |
| /attrezzature/:equipment | C | da fare |  |
| /attrezzature/:equipment | O | da fare |  |
| /attrezzature/assegnazioni | T | da fare |  |
| /attrezzature/assegnazioni | C | da fare |  |
| /attrezzature/assegnazioni | O | da fare |  |
| /documenti | T | da fare |  |
| /documenti | C | da fare |  |
| /documenti | O | da fare |  |
| /scadenze | T | da fare |  |
| /scadenze | C | da fare |  |
| /scadenze | O | da fare |  |
| /report | T | da fare |  |
| /report | C | da fare |  |
| /report | O | da fare |  |
| /costi | T | da fare |  |
| /costi | C | da fare |  |
| /costi | O | da fare |  |
| /assistente | T | da fare |  |
| /assistente | C | da fare |  |
| /assistente | O | da fare |  |
| /notifiche | T | da fare |  |
| /notifiche | C | da fare |  |
| /notifiche | O | da fare |  |
| /profilo | T | da fare |  |
| /profilo | C | da fare |  |
| /profilo | O | da fare |  |
| /impostazioni | T | da fare |  |
| /impostazioni | C | da fare |  |
| /impostazioni | O | da fare |  |
| /impostazioni/utenti | T | da fare |  |
| /impostazioni/utenti | C | da fare |  |
| /impostazioni/utenti | O | da fare |  |
| /impostazioni/magazzino | T | da fare |  |
| /impostazioni/magazzino | C | da fare |  |
| /impostazioni/magazzino | O | da fare |  |
| /impostazioni/erp | T | da fare |  |
| /impostazioni/erp | C | da fare |  |
| /impostazioni/erp | O | da fare |  |
| /invii-in-attesa | T | da fare |  |
| /invii-in-attesa | C | da fare |  |
| /invii-in-attesa | O | da fare |  |

### Larghezza 1280 px

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| /dashboard | T | da fare |  |
| /dashboard | C | da fare |  |
| /dashboard | O | da fare |  |
| /cantieri | T | da fare |  |
| /cantieri | C | da fare |  |
| /cantieri | O | da fare |  |
| /cantieri/nuovo | T | da fare |  |
| /cantieri/nuovo | C | da fare |  |
| /cantieri/nuovo | O | da fare |  |
| /cantieri/:site | T | da fare |  |
| /cantieri/:site | C | da fare |  |
| /cantieri/:site | O | da fare |  |
| /cantieri/:site/modifica | T | da fare |  |
| /cantieri/:site/modifica | C | da fare |  |
| /cantieri/:site/modifica | O | da fare |  |
| /attivita | T | da fare |  |
| /attivita | C | da fare |  |
| /attivita | O | da fare |  |
| /rapportini | T | da fare |  |
| /rapportini | C | da fare |  |
| /rapportini | O | da fare |  |
| /rapportini/nuovo | T | da fare |  |
| /rapportini/nuovo | C | da fare |  |
| /rapportini/nuovo | O | da fare |  |
| /rapportini/:report | T | da fare |  |
| /rapportini/:report | C | da fare |  |
| /rapportini/:report | O | da fare |  |
| /rapportini/:report/modifica | T | da fare |  |
| /rapportini/:report/modifica | C | da fare |  |
| /rapportini/:report/modifica | O | da fare |  |
| /lavori-operai | T | da fare |  |
| /lavori-operai | C | da fare |  |
| /lavori-operai | O | da fare |  |
| /lavoro | T | da fare |  |
| /lavoro | C | da fare |  |
| /lavoro | O | da fare |  |
| /segnalazioni | T | da fare |  |
| /segnalazioni | C | da fare |  |
| /segnalazioni | O | da fare |  |
| /richieste | T | da fare |  |
| /richieste | C | da fare |  |
| /richieste | O | da fare |  |
| /richieste/nuova | T | da fare |  |
| /richieste/nuova | C | da fare |  |
| /richieste/nuova | O | da fare |  |
| /richieste/:request | T | da fare |  |
| /richieste/:request | C | da fare |  |
| /richieste/:request | O | da fare |  |
| /richieste/:request/modifica | T | da fare |  |
| /richieste/:request/modifica | C | da fare |  |
| /richieste/:request/modifica | O | da fare |  |
| /magazzino | T | da fare |  |
| /magazzino | C | da fare |  |
| /magazzino | O | da fare |  |
| /magazzino/:product | T | da fare |  |
| /magazzino/:product | C | da fare |  |
| /magazzino/:product | O | da fare |  |
| /magazzino/furgoni | T | da fare |  |
| /magazzino/furgoni | C | da fare |  |
| /magazzino/furgoni | O | da fare |  |
| /magazzino/furgoni/:van | T | da fare |  |
| /magazzino/furgoni/:van | C | da fare |  |
| /magazzino/furgoni/:van | O | da fare |  |
| /magazzino/inventario-iniziale | T | da fare |  |
| /magazzino/inventario-iniziale | C | da fare |  |
| /magazzino/inventario-iniziale | O | da fare |  |
| /acquisti | T | da fare |  |
| /acquisti | C | da fare |  |
| /acquisti | O | da fare |  |
| /acquisti/nuovo | T | da fare |  |
| /acquisti/nuovo | C | da fare |  |
| /acquisti/nuovo | O | da fare |  |
| /acquisti/:order | T | da fare |  |
| /acquisti/:order | C | da fare |  |
| /acquisti/:order | O | da fare |  |
| /acquisti/:order/modifica | T | da fare |  |
| /acquisti/:order/modifica | C | da fare |  |
| /acquisti/:order/modifica | O | da fare |  |
| /fornitori | T | da fare |  |
| /fornitori | C | da fare |  |
| /fornitori | O | da fare |  |
| /fornitori/:supplier | T | da fare |  |
| /fornitori/:supplier | C | da fare |  |
| /fornitori/:supplier | O | da fare |  |
| /ddt | T | da fare |  |
| /ddt | C | da fare |  |
| /ddt | O | da fare |  |
| /ddt/nuovo | T | da fare |  |
| /ddt/nuovo | C | da fare |  |
| /ddt/nuovo | O | da fare |  |
| /personale | T | da fare |  |
| /personale | C | da fare |  |
| /personale | O | da fare |  |
| /personale/:employee | T | da fare |  |
| /personale/:employee | C | da fare |  |
| /personale/:employee | O | da fare |  |
| /attrezzature | T | da fare |  |
| /attrezzature | C | da fare |  |
| /attrezzature | O | da fare |  |
| /attrezzature/:equipment | T | da fare |  |
| /attrezzature/:equipment | C | da fare |  |
| /attrezzature/:equipment | O | da fare |  |
| /attrezzature/assegnazioni | T | da fare |  |
| /attrezzature/assegnazioni | C | da fare |  |
| /attrezzature/assegnazioni | O | da fare |  |
| /documenti | T | da fare |  |
| /documenti | C | da fare |  |
| /documenti | O | da fare |  |
| /scadenze | T | da fare |  |
| /scadenze | C | da fare |  |
| /scadenze | O | da fare |  |
| /report | T | da fare |  |
| /report | C | da fare |  |
| /report | O | da fare |  |
| /costi | T | da fare |  |
| /costi | C | da fare |  |
| /costi | O | da fare |  |
| /assistente | T | da fare |  |
| /assistente | C | da fare |  |
| /assistente | O | da fare |  |
| /notifiche | T | da fare |  |
| /notifiche | C | da fare |  |
| /notifiche | O | da fare |  |
| /profilo | T | da fare |  |
| /profilo | C | da fare |  |
| /profilo | O | da fare |  |
| /impostazioni | T | da fare |  |
| /impostazioni | C | da fare |  |
| /impostazioni | O | da fare |  |
| /impostazioni/utenti | T | da fare |  |
| /impostazioni/utenti | C | da fare |  |
| /impostazioni/utenti | O | da fare |  |
| /impostazioni/magazzino | T | da fare |  |
| /impostazioni/magazzino | C | da fare |  |
| /impostazioni/magazzino | O | da fare |  |
| /impostazioni/erp | T | da fare |  |
| /impostazioni/erp | C | da fare |  |
| /impostazioni/erp | O | da fare |  |
| /invii-in-attesa | T | da fare |  |
| /invii-in-attesa | C | da fare |  |
| /invii-in-attesa | O | da fare |  |

### Rilettura del codice di dominio

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| src/features/activities/service.ts | — | corretto | 57002fa: eliminare un'attività con lavori registrati lasciava lavori orfani (il server lo vieta) |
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
| src/features/employees/service.ts | — | ok | letto: logica coerente con il server (SQL) e con i test |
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
| src/features/procurement/orders.ts | — | ok | letto: logica coerente con il server (SQL) e con i test |
| src/features/procurement/requests.ts | — | da fare |  |
| src/features/reports/direct-unload-check.ts | — | da fare |  |
| src/features/reports/service.ts | — | da fare |  |
| src/features/reports/work-entry-import.ts | — | da fare |  |
| src/features/sites/service.ts | — | ok | letto: logica coerente con il server (SQL) e con i test |
| src/features/sites/timeline.ts | — | da fare |  |
| src/features/worker/service.ts | — | da fare |  |
| src/lib/domain/allowed-sources.ts | — | da fare |  |
| src/lib/domain/core.ts | — | da fare |  |
| src/lib/domain/integrity.ts | — | ok | letto: logica coerente con il server (SQL) e con i test |
| src/lib/domain/inventory.ts | — | da fare |  |
| src/lib/domain/key-conflict.ts | — | da fare |  |
| src/lib/domain/metrics.ts | — | da fare |  |
| src/lib/domain/parse.ts | — | da fare |  |
| src/lib/domain/people.ts | — | da fare |  |
| src/lib/domain/quantity.ts | — | da fare |  |
| src/lib/domain/work-history.ts | — | da fare |  |
| src/lib/permissions/index.ts | — | da fare |  |
| src/lib/utils/csv.ts | — | da fare |  |
| src/lib/utils/dates.ts | — | ok | letto: logica coerente con il server (SQL) e con i test |
| src/lib/utils/format.ts | — | corretto | da3321d: «1 sacco» al singolare |
| src/lib/utils/id.ts | — | da fare |  |
| src/lib/utils/image.ts | — | da fare |  |
| src/lib/utils/submit-guard.ts | — | ok | letto: logica coerente con il server (SQL) e con i test |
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
| 6 | blocco flusso | Percorso in alto (breadcrumb) | Tappe intermedie collegate a pagine inesistenti (Dettaglio, Operazioni) o negate all'operaio; etichette grezze (assegnazioni, furgoni, erp) | corretto | b8deed2 |
| 7 | errore visibile | Nuovo cantiere | Doppio clic su «Crea cantiere»: cantiere creato ma messaggio d'errore «codice già usato» | corretto | f7586e8 |
| 8 | errore visibile | Nuovo rapportino | Doppio clic su «Invia rapportino»: inviato ma messaggio d'errore «già inviato» | corretto | b27c966 |
| 9 | errore visibile | Fornitori → Nuovo fornitore | Doppio clic: fornitore creato ma messaggio «esiste già» | corretto | 9b49eda |
| 10 | errore visibile | Mezzi → Nuovo mezzo | Doppio clic: mezzo creato ma messaggio «codice già utilizzato» | corretto | f597309 |
| 11 | errore visibile | Modifica ordine / rapportino / richiesta | Documento non più modificabile mostrato come «Sezione non disponibile per questo ruolo», anche al titolare | corretto | c7bee5c |
| 12 | errore visibile | Form con menu a tendina (9 campi) | Avviso React «uncontrolled → controlled» nei Select con valore iniziale vuoto | corretto | d286516 |
| 13 | errore visibile | Dialog con importi/ore/costi (8 campi) | Avviso React per NaN come valore iniziale dei campi numerici | corretto | 118ee61 |
| 14 | errore visibile | Accessibilità: 22 menu a tendina | Etichetta del campo non collegata al menu (lettori di schermo, clic sull'etichetta) | corretto | cf6cb13 |
| 15 | errore visibile | Accessibilità: campi di ricerca articolo (Combobox) | Campo senza nome accessibile | corretto | 6ee24ca |
| 16 | errore visibile | Accessibilità: Cantieri, Costi | Barre di avanzamento/budget senza nome accessibile | corretto | a0b4d77 |
| 17 | errore visibile | Accessibilità: menu utente, «Altro», «Assegna», logo, notifiche | Il nome letto dai lettori di schermo non contiene il testo visibile (WCAG 2.5.3) | corretto | 7a567e3 |
| 18 | errore visibile | Accessibilità: riga indicatori (Magazzino, Acquisti, …) | <dl> non valido: link che contiene <dt>/<dd> | corretto | 2935661 |
| 19 | errore visibile | DDT › da completare | Link all'ordine riconoscibile solo dal colore | corretto | 6be9ab8 |
| 20 | errore visibile | Scheda furgone/squadra (768–1280 px) | Pulsanti dell'intestazione fuori dallo schermo e titolo schiacciato in una colonna | corretto | 97e444a |
| 21 | errore visibile | Quantità in sacchi (tutta l'app) | «1 sacchi» invece di «1 sacco» | corretto | da3321d |
| 22 | errore visibile | Conta di fine giornata | «1 articoli contati», «1 differenze rettificate»; avviso React sul motivo | corretto | 00f190c |
| 23 | errore visibile | Magazzino, operazioni, consumi, rapportino (7 Select) | Avviso React «uncontrolled → controlled» | corretto | 8695d21 |
| 24 | errore visibile | Coda invii (Supabase): conta | Riepilogo «1 articoli» | corretto | 088c6c0 |
| 25 | errore visibile | Rapportino, inventario iniziale | «1 persone», «1 ore», «1 articoli nuovi», «1 righe caricate» | corretto | 8fdef37 |
| 26 | estetica | Dettaglio ordine › consegne | Link agli articoli ricevuti alti 16 px, area di tocco sotto 24 px | corretto | 375f890 |
| 27 | estetica | Pagine «non trovato» (magazzino, operazione, assegnazione) | Titolo con l'iniziale minuscola («magazzino non trovato») | corretto | 3acb579 |

## Da decidere

| # | Tema | Cosa ho visto | Perché non l'ho cambiato | Proposta |
|---|---|---|---|---|
| D1 | Uscita da un form compilato a metà | Ricaricando o cambiando pagina si perde quanto scritto, senza avviso. | È una scelta di comportamento (esiste `use-leave-guard` solo su `feat/command-layer-on-main`, non in `main`). | Portare l'avviso di uscita quando quel ramo viene unito. |
| D2 | DDT in bozza vuota | «Salva bozza» accetta un DDT senza righe e resta su /ddt/nuovo. | Regola di prodotto: le bozze possono essere incomplete. | Decidere se una bozza deve avere almeno il destinatario. |
| D3 | Testo della pagina negata in /lavoro per il titolare | Il titolare legge «Chiedi al capocantiere». | Testo pensato per l'operaio; cambia la regola di chi registra il lavoro. | Testo neutro per titolare/capocantiere. |
| D4 | «DDT» nel percorso vs «Documenti di trasporto» nel menu | Due nomi per la stessa sezione. | Scelta di glossario. | Uniformare (il glossario usa entrambi). |
| D5 | Plurali nei messaggi del server | «ha 1 ordini aperti», «ci sono 1 articoli collegati», registro «1 articoli contati, 1 differenze», «1 articoli, 0 nuovi in anagrafica», «con 1 sotto-ubicazioni». | Gli stessi testi sono nelle funzioni SQL (migrazioni 0015, 0016, 0023, 0024, 0033) e nella demo per parità: correggerli richiede una migrazione che riscrive le funzioni intere. | Migrazione 0034 solo testi (non scritta: il rischio di riscrivere funzioni grandi supera il beneficio). Se approvata, la preparo con rollback e controprova. |
| D6 | **Numeri con la virgola (priorità alta)** | Nel Chromium di prova con lingua it-IT, scrivere «12,5» in un campo `type="number"` (importo spesa) scarta la virgola: il valore diventa **125**, senza errore. Stesso tipo di campo in ~37 punti (quantità, importi, ore, costi). | Il comportamento dipende dal browser/dispositivo reale (Chrome, Safari iOS, Firefox trattano la virgola in modo diverso) e la correzione cambia tutti i campi numerici: è una scelta di interfaccia, non un errore isolato. | Provare a mano sui dispositivi veri (vedi «Non verificabile»). Se il problema si conferma: campi `type="text" inputMode="decimal"` con lettura che accetta virgola e punto (esiste già `parseDecimal` per l'import CSV). |


## Cosa non è verificabile qui

| Cosa | Perché qui no | Come provarlo a mano |
|---|---|---|
| Supabase reale (RLS, funzioni SQL sul progetto vero, coda invii verso il server) | Regola del lavoro: database non toccati; la modalità reale si legge solo nel codice e con `db:verify` su PGlite. | Su un progetto Supabase di prova: accedere con i tre ruoli, ripetere i flussi di «Ciclo completo» e del furgone, controllare che le scritture compaiano una sola volta anche con doppio clic e rete lenta (DevTools → Slow 3G). |
| Variabili e deploy Vercel | Non toccati per regola. | Dopo il merge, aprire l'anteprima Vercel della PR e ripetere il giro dei tre ruoli. |
| Telefoni e tablet veri | Uso l'emulazione di Chromium (dimensioni, tocco, user agent). | iPhone (Safari) e Android (Chrome), verticale e orizzontale: Registra lavoro, barra in basso, menu, filtri, dialog con tastiera aperta. |
| **Numeri con la virgola** (vedi D6) | Il comportamento dei campi numerici dipende da browser e impostazioni di lingua del dispositivo. | In Nuova spesa scrivere «12,5»: deve risultare 12,50 €, non 125 €. Ripetere su Chrome desktop, Safari iOS, Chrome Android, Firefox. |
| Fotocamera e galleria del telefono | Nel browser automatico il file si inietta via script. | «Scatta foto» in Registra lavoro e Segnala problema su telefono vero; foto grandi (> 5 MB), rotazione verticale. |
| Stampa / Salva come PDF | La finestra di stampa del sistema non si apre in automatico. | Fogli di assegnazione, affidamento e DDT: anteprima di stampa A4, nessun taglio. |
| Lettori di schermo reali | axe-core controlla le regole, non l'esperienza d'uso. | NVDA (Windows) o VoiceOver (iPhone): menu, dialog, Registra lavoro. |
| Modalità offline reale | La coda invii si prova solo con dati demo. | Telefono in modalità aereo durante «Invia il lavoro», poi riconnessione: un solo invio. |

