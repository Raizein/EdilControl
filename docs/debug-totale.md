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

Righe totali: **1824** — ok: **1684** · corretto: **138** · da decidere: **2**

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

**Fase C — capocantiere (chiusa).** Esplorazione automatica di ogni comando, perimetro da URL diretto su tutte le
106 schede dei dati demo, axe a 1280 e 768 px, doppio clic su ogni invio, ciclo completo del lavoro dell'operaio
(invio → richiesta di correzione → correzione → conferma → rapportino). Trovati e corretti: le ore di un'attività
sommate due volte con il doppio clic, il furgone di un suo cantiere che in demo risultava vuoto (senza Consumo e
Rientro), il titolo «non disponibile per questo ruolo» sulle schede fuori dai suoi cantieri.

**Fase D — operaio sul telefono (rifatta per intero).** Prima in versione rapida, poi ripresa con calma su
richiesta: tutto a 375 px con il tocco. «Registra lavoro» in ogni passo con casi limite (testi lunghi e caratteri
speciali, ore non valide, ± mezz'ora, materiali dal furgone con decimali e unità intere, quantità oltre
l'affidato, foto aggiunte e tolte, file non immagine, doppio tocco, Invio, ricarica a metà), correzione chiesta
dal capocantiere e reinvio, ogni dialog (foto, segnalazione, avanzamento, conta del furgone) con fuoco, Esc,
invio vuoto e doppio tocco, tastiera mostrata dai campi numerici, ogni pagina guardata a vista, axe e giro
automatico. Corretti: **numeri con la virgola** in tutti i campi (aeca9df, cc68adb, era D6) e il messaggio
«Titolo» della segnalazione (23c1f89). Nuovo punto da decidere: D10 (nessuna bozza se la pagina si ricarica).

**Fase E — tablet e grafica (chiusa).** Ogni pagina misurata a 375, 768, 1024 e 1280 px per i ruoli che la
vedono (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, bersagli piccoli) e le
pagine principali guardate a vista. Il problema vero del tablet erano le **tabelle degli elenchi**, che tra 768 e
1279 px uscivano di 150–360 px nascondendo lo stato: ora usano le card del telefono fino a 1280 px (D9). Sistemate
anche le home (colonna destra di 230 px a 1024), la panoramica magazzino (indicatori troncati) e l'intestazione
della scheda furgone. Screenshot prima/dopo in `docs/debug-totale-screenshot/`.

**Fase F — ripasso (chiusa).** Giro automatico completo ripetuto dopo tutte le correzioni (636 pagine), doppio
clic e flussi principali riprovati, axe ripetuto sulle pagine toccate. Comandi finali: typecheck, lint, 643 test,
db:verify (798 controlli), db:verify:rollback (96 controlli), build: tutti superati. Il giro finale non ha trovato
errori di console (solo il 404 atteso della pagina inesistente), risposte di rete in errore, schermi bianchi o
scorrimento orizzontale; axe a 768 e 1024 px ha trovato i link del percorso troppo piccoli (corretti in 820218b).
Nota estetica rimasta: a 1024 px il percorso in alto è molto troncato («Rap… › RAP-20… › Mo…»). Rilettura del codice: letti per
intero i servizi con scrittura più delicati (magazzino, rapportini, lavori degli operai, richieste, API ERP,
assistente, permessi); per gli altri file un controllo automatico conferma che ogni azione di scrittura verifica
permesso o perimetro, e la logica è coperta dai test di dominio — la nota di ogni riga dice quale dei due.

## Inventario

### Elementi comuni (intestazione, menu, scorciatoie)

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Link «Vai al contenuto» | T | ok | titolare: provato a 375 e 1280 px |
| Link «Vai al contenuto» | C | ok | capocantiere: provato a 768 e 1280 px |
| Link «Vai al contenuto» | O | ok | operaio a 375 px con il tocco: barra in basso, «Altro» (apre ed Esc chiude), menu, ricerca, campanella; nessuno scorrimento laterale |
| Logo → Home | T | corretto | 7a567e3: nome accessibile con il testo visibile |
| Logo → Home | C | ok | capocantiere: provato a 768 e 1280 px |
| Logo → Home | O | ok | operaio a 375 px con il tocco: barra in basso, «Altro» (apre ed Esc chiude), menu, ricerca, campanella; nessuno scorrimento laterale |
| Menu laterale: gruppi e voci per ruolo | T | ok | titolare: provato a 375 e 1280 px |
| Menu laterale: gruppi e voci per ruolo | C | ok | capocantiere: provato a 768 e 1280 px |
| Menu laterale: gruppi e voci per ruolo | O | ok | operaio a 375 px con il tocco: barra in basso, «Altro» (apre ed Esc chiude), menu, ricerca, campanella; nessuno scorrimento laterale |
| Menu laterale: voce attiva evidenziata | T | ok | titolare: provato a 375 e 1280 px |
| Menu laterale: voce attiva evidenziata | C | ok | capocantiere: provato a 768 e 1280 px |
| Menu laterale: voce attiva evidenziata | O | ok | operaio a 375 px con il tocco: barra in basso, «Altro» (apre ed Esc chiude), menu, ricerca, campanella; nessuno scorrimento laterale |
| Contatori nel menu (lavori, notifiche) | T | ok | titolare: provato a 375 e 1280 px |
| Contatori nel menu (lavori, notifiche) | C | ok | capocantiere: provato a 768 e 1280 px |
| Contatori nel menu (lavori, notifiche) | O | ok | operaio a 375 px con il tocco: barra in basso, «Altro» (apre ed Esc chiude), menu, ricerca, campanella; nessuno scorrimento laterale |
| Bottone «Registra lavoro» nel menu | O | ok | operaio a 375 px con il tocco: barra in basso, «Altro» (apre ed Esc chiude), menu, ricerca, campanella; nessuno scorrimento laterale |
| Barra in basso su telefono (5 voci) e «Altro» | T | ok | titolare: provato a 375 e 1280 px |
| Barra in basso su telefono (5 voci) e «Altro» | C | ok | capocantiere: provato a 768 e 1280 px |
| Barra in basso su telefono (5 voci) e «Altro» | O | ok | operaio a 375 px con il tocco: barra in basso, «Altro» (apre ed Esc chiude), menu, ricerca, campanella; nessuno scorrimento laterale |
| Menu a scomparsa su telefono (apri, chiudi, Esc) | T | corretto | d2afbd2: il fuoco torna a «Apri menu» |
| Menu a scomparsa su telefono (apri, chiudi, Esc) | C | ok | capocantiere: provato a 768 e 1280 px |
| Menu a scomparsa su telefono (apri, chiudi, Esc) | O | ok | operaio a 375 px con il tocco: barra in basso, «Altro» (apre ed Esc chiude), menu, ricerca, campanella; nessuno scorrimento laterale |
| Breadcrumb | T | corretto | b8deed2: niente link a pagine inesistenti o negate; etichette leggibili |
| Breadcrumb | C | ok | capocantiere: provato a 768 e 1280 px |
| Breadcrumb | O | ok | operaio a 375 px con il tocco: barra in basso, «Altro» (apre ed Esc chiude), menu, ricerca, campanella; nessuno scorrimento laterale |
| Cerca… (Ctrl K / ⌘K) | T | corretto | 10b6b7f: il fuoco torna dove era alla chiusura |
| Cerca… (Ctrl K / ⌘K) | C | ok | capocantiere: provato a 768 e 1280 px |
| Cerca… (Ctrl K / ⌘K) | O | ok | operaio a 375 px con il tocco: barra in basso, «Altro» (apre ed Esc chiude), menu, ricerca, campanella; nessuno scorrimento laterale |
| Campanella notifiche | T | corretto | 7a567e3: nome accessibile con il testo visibile |
| Campanella notifiche | C | ok | capocantiere: provato a 768 e 1280 px |
| Campanella notifiche | O | ok | operaio a 375 px con il tocco: barra in basso, «Altro» (apre ed Esc chiude), menu, ricerca, campanella; nessuno scorrimento laterale |
| Selettore ruolo simulato | T | corretto | 7a567e3: nome accessibile con il testo visibile |
| Selettore ruolo simulato | C | ok | capocantiere: provato a 768 e 1280 px |
| Selettore ruolo simulato | O | ok | operaio a 375 px con il tocco: barra in basso, «Altro» (apre ed Esc chiude), menu, ricerca, campanella; nessuno scorrimento laterale |
| Banner demo e «Percorso demo» | T | ok | titolare: provato a 375 e 1280 px |
| Banner demo e «Percorso demo» | C | ok | capocantiere: provato a 768 e 1280 px |
| Banner demo e «Percorso demo» | O | ok | operaio a 375 px con il tocco: barra in basso, «Altro» (apre ed Esc chiude), menu, ricerca, campanella; nessuno scorrimento laterale |
| Indicatore invii in attesa | T | ok | titolare: provato a 375 e 1280 px |
| Indicatore invii in attesa | C | ok | capocantiere: provato a 768 e 1280 px |
| Indicatore invii in attesa | O | ok | operaio a 375 px con il tocco: barra in basso, «Altro» (apre ed Esc chiude), menu, ricerca, campanella; nessuno scorrimento laterale |
| Pagina non trovata (404) | T | ok | titolare: provato a 375 e 1280 px |
| Pagina non trovata (404) | C | ok | capocantiere: provato a 768 e 1280 px |
| Pagina non trovata (404) | O | ok | operaio a 375 px con il tocco: barra in basso, «Altro» (apre ed Esc chiude), menu, ricerca, campanella; nessuno scorrimento laterale |
| Errore di pagina (error.tsx) | T | ok | titolare: provato a 375 e 1280 px |
| Errore di pagina (error.tsx) | C | ok | capocantiere: provato a 768 e 1280 px |
| Errore di pagina (error.tsx) | O | ok | operaio a 375 px con il tocco: barra in basso, «Altro» (apre ed Esc chiude), menu, ricerca, campanella; nessuno scorrimento laterale |
| Login / password dimenticata / aggiorna password (solo modalità reale) | — | ok | solo modalità reale (Supabase): non provabile qui; letto il percorso di accesso (proxy.ts, pagine auth). Vedi «Cosa non è verificabile» |
| API /api/v1/* e /api/assistant (solo modalità reale) | — | ok | solo modalità reale: risposta 503 senza configurazione verificata dai test; chiave e limiti nel database (db:verify) |

### Pagina /dashboard

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → visibile | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Assistente digitale | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Assistente digitale | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Nuovo cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · apri dettaglio (righe elenco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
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
| bottone · Ristrutturazione Villa Rossi | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Capannone Industriale | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Appartamento Bianchi | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Compila rapportino | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Verifica lavori Nessuno da verificare | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Richiedi materiali Al titolare, con la data in cui servono | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Registra consumo Materiale preso dal magazzino | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Segnala un problema Blocchi, danni, sicurezza | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Segnalazioni , elenco completo | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Coordinamento subappalto impianto elettrico Scadenza #/#/# · | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Infiltrazione dal solaio bagno piano primo Aperta # giorni f | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Attività , elenco completo del cantiere | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Muratura nuove partizioni interne Doveva finire il #/#/# · # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Aggiorna avanzamento: Muratura nuove partizioni interne | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Rifacimento impianto idraulico bagni Scadenza #/#/# · #% · D | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Aggiorna avanzamento: Rifacimento impianto idraulico bagni | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Intonaci interni piano primo Inizio previsto #/#/# · Giusepp | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Richieste , elenco completo del cantiere | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Registra lavoro Su: Muratura nuove partizioni interne | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Aggiungi foto | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Segnala un problema | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Le mie attività | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Aggiorna avanzamento : Muratura nuove partizioni interne | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |

### Pagina /cantieri

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → visibile | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Nuovo cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca per nome, codice, cliente, indirizzo… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca per nome, codice, cliente, indirizzo… | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Cerca per nome, codice, cliente, indirizzo… | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Stato | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| campo · Capocantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Città | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Città | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Cantiere | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Cantiere | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Città | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Città | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Città | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Stato | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Stato | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Avanzamento | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Avanzamento | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Avanzamento | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Capocantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Capocantiere | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Capocantiere | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Inizio | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Inizio | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Inizio | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Fine prevista | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Fine prevista | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Fine prevista | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Budget | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Correzione: Barre di avanzamento/budget senza nome accessibile (a0b4d77) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /cantieri/nuovo

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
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
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → visibile | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Cantieri | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Cantieri | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Cantieri | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Nuovo rapportino | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Nuovo rapportino | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Altre azioni | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Altre azioni | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Altre azioni | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| scheda · Panoramica | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Panoramica | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| scheda · Panoramica | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| scheda · Attività | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Attività | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| scheda · Attività | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| scheda · Rapportini | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Rapportini | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| scheda · Materiali | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Materiali | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| scheda · Materiali | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| scheda · Personale | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Personale | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| scheda · Fotografie | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Fotografie | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| scheda · Fotografie | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| scheda · Documenti | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Documenti | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| scheda · Costi | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Tutte (#) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Tutte (#) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Tutte (#) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Tutti | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Tutti | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Tutti | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Documenti | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Documenti | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Documenti | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Richieste | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Richieste | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Richieste | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Rapportini | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Rapportini | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Rapportini | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Materiali | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Materiali | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Segnalazioni | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Segnalazioni | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Segnalazioni | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Attività | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Attività | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Attività | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Spese | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Cantiere | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Cantiere | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · apri dettaglio (righe elenco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Mostra altri (#) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Mostra altri (#) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Mostra altri (#) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Dettaglio costi | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Segnala | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Segnala | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Segnala | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Segna come risolta | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Segna come risolta | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Correzione: Chiudere l'anteprima di una foto mandava la pagina in errore (9b39747) | T | corretto | verificato nel browser dopo la correzione |
| Correzione: «Registra consumo»: avviso NaN all'apertura (c00be98) | T | corretto | verificato nel browser dopo la correzione |
| Correzione: scheda fuori dal perimetro con titolo «Fuori dai tuoi cantieri» (cea12f2) | C | corretto | verificato nel browser dopo la correzione |

### Pagina /cantieri/:site/modifica

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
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
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → visibile | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Nuova attività | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova attività | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Cerca attività… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca attività… | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Cerca attività… | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| campo · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cantiere | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Stato | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| campo · Responsabile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Responsabile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Responsabile | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| campo · Priorità | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Priorità | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Priorità | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Solo in ritardo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Solo in ritardo | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Solo in ritardo | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Elenco | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Elenco | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Elenco | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Colonne | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Colonne | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Colonne | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Attività | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Attività | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Attività | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Responsabile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Responsabile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Responsabile | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Priorità | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Priorità | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Priorità | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Scadenza | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Scadenza | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Scadenza | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Ore lavorate / previste | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ore lavorate / previste | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Ore lavorate / previste | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Avanzamento | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Avanzamento | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Avanzamento | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · apri dettaglio (righe elenco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Aggiorna avanzamento | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Aggiorna avanzamento | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Aggiorna avanzamento | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Modifica Demolizione tramezzi piano terra | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Demolizione tramezzi piano terra | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Modifica Scavi di fondazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Scavi di fondazione | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Modifica Rifacimento copertura | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Getto platea di fondazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Getto platea di fondazione | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Modifica Posa pavimenti in gres | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Posa pavimenti in gres | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Modifica Tinteggiatura finale | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Tinteggiatura finale | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Modifica Isolamento a cappotto facciata nord | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Muratura nuove partizioni interne | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Muratura nuove partizioni interne | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Modifica Rifacimento impianto idraulico bagni | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Rifacimento impianto idraulico bagni | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Modifica Coordinamento subappalto impianto elettrico | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Coordinamento subappalto impianto elettrico | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Modifica Ripristino frontalini balconi | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Predisposizione impianto elettrico area uffici | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Predisposizione impianto elettrico area uffici | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Pagina precedente | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Pagina successiva | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica Intonaci interni piano primo | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Modifica Montaggio strutture prefabbricate | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |

### Pagina /rapportini

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Nuovo rapportino | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Nuovo rapportino | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Da valutare # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Le mie bozze # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Le mie bozze # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Respinti # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Respinti # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Cerca numero, cantiere o lavorazione… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca numero, cantiere o lavorazione… | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cantiere | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Autore | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Periodo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Periodo | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Cantiere | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Data | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Data | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Autore | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Autore | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Persone | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Persone | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Ore | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ore | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Materiali | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Materiali | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Foto | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Foto | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Stato | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |

### Pagina /rapportini/nuovo

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Rapportini | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Rapportini | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · CNT-# · Ristrutturazione Villa Rossi | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · CNT-# · Ristrutturazione Villa Rossi | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Data * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Data * | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Temperatura (°C) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Temperatura (°C) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Sereno | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Sereno | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Nuvoloso | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuvoloso | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Pioggia | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Pioggia | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Neve | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Neve | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Vento forte | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Vento forte | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Nebbia | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nebbia | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Aggiungi persona | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Aggiungi persona | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Aggiungi squadra del cantiere (#) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Aggiungi squadra del cantiere (#) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Descrizione lavorazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Descrizione lavorazione | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Rimuovi lavorazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Rimuovi lavorazione | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Attività collegata | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Attività collegata | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Quantità eseguita | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Quantità eseguita | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Unità di misura | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Unità di misura | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Aggiungi lavorazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Aggiungi lavorazione | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Aggiungi materiale | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Aggiungi materiale | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Problemi riscontrati | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Problemi riscontrati | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Ritardi e cause | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Ritardi e cause | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Scatta foto | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Scatta foto | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Dalla galleria | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Dalla galleria | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Note | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Note | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Annulla | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Annulla | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Salva bozza | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Salva bozza | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Invia rapportino | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Invia rapportino | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Correzione: Doppio clic su «Salva bozza»/«Invia» creava due rapportini (b27c966) | T | corretto | verificato nel browser dopo la correzione |
| Correzione: «1 persone», «1 ore» nel personale presente (8fdef37) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /rapportini/:report

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Rapportini | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Correzione: Chiudere l'anteprima di una foto mandava la pagina in errore (9b39747) | T | corretto | verificato nel browser dopo la correzione |
| Correzione: scheda fuori dal perimetro con titolo «Fuori dai tuoi cantieri» (cea12f2) | C | corretto | verificato nel browser dopo la correzione |

### Pagina /rapportini/:report/modifica

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → bloccata (messaggio di blocco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| Correzione: Rapportino inviato mostrato come «sezione non disponibile» (c7bee5c) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /lavori-operai

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → visibile | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| campo · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cantiere | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Operaio | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Operaio | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Data del lavoro | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Data del lavoro | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| scheda · Da verificare # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Da verificare # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| scheda · Confermati # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Confermati # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| scheda · Da correggere # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Da correggere # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Registra lavoro | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |

### Pagina /lavoro

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → visibile | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Torna alla home | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Coordinamento subappalto impianto elettrico Bloccata #% · en | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Esci | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Esci | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Avanti | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Avanti | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Muratura nuove partizioni interne In corso #% · entro il #/# | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Intonaci interni piano primo Da iniziare #% · entro il #/#/# | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |

### Pagina /segnalazioni

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → visibile | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Segnala un problema | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Segnala un problema | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Segnala un problema | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Stato | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| campo · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cantiere | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Autore | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Autore | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Autore | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · apri dettaglio (righe elenco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Segna come risolta | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Segna come risolta | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |

### Pagina /richieste

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Nuova richiesta | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Nuova richiesta | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · In attesa di approvazione # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · In attesa di approvazione # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Da consegnare # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Da consegnare # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Cerca numero, cantiere o prodotto… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca numero, cantiere o prodotto… | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cantiere | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Priorità | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Priorità | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Cantiere | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Data | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Data | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Richiedente | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Richiedente | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Serve entro | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Serve entro | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Priorità | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Priorità | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Consegnato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Consegnato | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Stato | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |

### Pagina /richieste/nuova

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Richieste materiali | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Richieste materiali | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · CNT-# · Ristrutturazione Villa Rossi | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · CNT-# · Ristrutturazione Villa Rossi | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Serve entro il * | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Serve entro il * | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Media | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Media | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Cerca prodotto… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca prodotto… | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Rimuovi prodotto | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Rimuovi prodotto | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Quantità | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Quantità | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Nota | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Nota | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Aggiungi prodotto | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Aggiungi prodotto | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Note | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Note | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Annulla | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Annulla | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Invia richiesta | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Invia richiesta | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Correzione: Doppio clic su invio creava due richieste (3aa4ac7) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /richieste/:request

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Richieste materiali | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Correzione: scheda fuori dal perimetro con titolo «Fuori dai tuoi cantieri» (cea12f2) | C | corretto | verificato nel browser dopo la correzione |

### Pagina /richieste/:request/modifica

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → bloccata (messaggio di blocco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| Correzione: Doppio clic su invio creava due richieste (3aa4ac7) | T | corretto | verificato nel browser dopo la correzione |
| Correzione: Richiesta non modificabile mostrata come «sezione non disponibile» (c7bee5c) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /magazzino

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Registra operazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Furgoni e squadre | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Furgoni e squadre | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Altre azioni di magazzino | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Panoramica | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Panoramica | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| scheda · Giacenze | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Giacenze | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| scheda · Movimenti | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| scheda · Movimenti | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Nome o codice, es. cemento | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Nome o codice, es. cemento | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Articoli attivi # In # magazzini | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Articoli attivi # In # magazzini | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Sotto scorta Attenzione: # Da riordinare | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Da consegnare # Richieste approvate, materiale ancora in mag | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Movimenti (# giorni) # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Movimenti (# giorni) # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Tutti | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Prepara ordine: Calce idraulica naturale NHL #,# – sacco # k | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Prepara ordine: Guanti antitaglio (paio) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Prepara ordine: Idropittura traspirante bianca | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Prepara ordine: Rete elettrosaldata Ø# #×# – pannello #×# m | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Tutti i movimenti | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Tutti i movimenti | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Magazzino Centrale(principale) # articoli presenti · ultimo  | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Deposito Bergamo # articoli presenti · ultimo movimento #/#/ | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Furgone FUR-# # articoli presenti | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Tutte | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Tutte | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Registra consumo | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Operazione | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Richiedi materiale | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Da consegnare # Richiesta approvata, materiale ancora in mag | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Correzione: Riga indicatori con <dl> non valido (2935661) | T | corretto | verificato nel browser dopo la correzione |
| Correzione: Pulsante «Altro»: nome accessibile senza il testo visibile (7a567e3) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /magazzino/:product

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Magazzino | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Magazzino | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Modifica | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Registra operazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Altre azioni sull'articolo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Esporta CSV | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Esporta CSV | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Data | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Registra consumo | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Richiedi materiale | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |

### Pagina /magazzino/furgoni

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → visibile | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Magazzino | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Magazzino | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Affida e consuma | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuovo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Cerca | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| campo · Filtra per responsabile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Filtra per responsabile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Filtra per responsabile | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| campo · Ultimi # giorni | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |

### Pagina /magazzino/furgoni/:van

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → non trovata | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → non trovata | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → non trovata | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| Correzione: Pulsanti dell'intestazione fuori schermo (768–1024) e titolo schiacciato (97e444a) | T | corretto | verificato nel browser dopo la correzione |
| Correzione: Conta: «1 articoli contati», «1 differenze rettificate», avviso sul motivo (00f190c) | T | corretto | verificato nel browser dopo la correzione |
| Correzione: Titolo «magazzino non trovato» in minuscolo (3acb579) | T | corretto | verificato nel browser dopo la correzione |
| Correzione: furgone del suo cantiere vuoto in demo, senza Consumo e Rientro (e65169b) | C | corretto | verificato nel browser dopo la correzione |
| Storico senza l'affidamento dal centrale | C | da decidere | D7 |

### Pagina /magazzino/inventario-iniziale

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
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
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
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
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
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
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Acquisti e ordini | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Registra DDT | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Correzione: Articoli ricevuti: area di tocco di 16 px (375f890) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /acquisti/:order/modifica

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → bloccata (messaggio di blocco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| Correzione: Ordine non modificabile mostrato come «sezione non disponibile» (c7bee5c) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /fornitori

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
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
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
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
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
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
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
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
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Nuovo dipendente | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca nome, mansione, competenza… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca nome, mansione, competenza… | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Mansione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Mansione | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cantiere | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Dipendente | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Dipendente | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Cantiere attuale | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Cantiere attuale | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Ore ultimi # giorni | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ore ultimi # giorni | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Costo orario (stima) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Stato | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |

### Pagina /personale/:employee

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Personale | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Personale | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Modifica | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Assegna / trasferisci | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · +# # # # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · +# # # # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · l.moretti@demo.edilcontrol.example | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · l.moretti@demo.edilcontrol.example | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Correzione: scheda fuori dal perimetro con titolo «Fuori dai tuoi cantieri» (cea12f2) | C | corretto | verificato nel browser dopo la correzione |

### Pagina /attrezzature

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Registro assegnazioni | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Registro assegnazioni | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Nuovo mezzo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Manutenzioni scadute # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Manutenzioni scadute # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · In scadenza entro # giorni # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · In scadenza entro # giorni # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Cerca codice o nome… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca codice o nome… | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Categoria | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Categoria | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Ubicazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Ubicazione | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Mostra | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Mostra | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Mezzo / attrezzatura | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Mezzo / attrezzatura | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Stato | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Ubicazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ubicazione | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Responsabile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Responsabile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Prossima manutenzione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Prossima manutenzione | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Costo giornaliero (stima) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione di Betoniera # l | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione di Betoniera # l | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Nuova assegnazione di Compressore #.# l/min | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione di Compressore #.# l/min | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Nuova assegnazione di Furgone cassonato # q | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione di Furgone cassonato # q | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Nuova assegnazione di Gru a torre automontante | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione di Gru a torre automontante | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Nuova assegnazione di Martello demolitore # kg | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione di Martello demolitore # kg | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Nuova assegnazione di Miniescavatore #,# t | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione di Miniescavatore #,# t | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Nuova assegnazione di Ponteggio a telaio (circa # m²) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione di Ponteggio a telaio (circa # m²) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Correzione: Pulsante «Assegna»: nome accessibile senza il testo visibile (7a567e3) | T | corretto | verificato nel browser dopo la correzione |

### Pagina /attrezzature/:equipment

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Mezzi e attrezzature | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Mezzi e attrezzature | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Modifica | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Nuova assegnazione | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Altre azioni sul mezzo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Registro | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Registro | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |

### Pagina /attrezzature/assegnazioni

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → visibile | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Mezzi e attrezzature | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Mezzi e attrezzature | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Mezzo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Mezzo | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Mezzo | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| campo · Attrezzatura | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Attrezzatura | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Attrezzatura | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| campo · Dipendente | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Dipendente | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Commessa | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Commessa | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Commessa | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| campo · Dal giorno | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Dal giorno | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Dal giorno | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| campo · Al giorno | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Al giorno | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Al giorno | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |

### Pagina /documenti

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Carica documento | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Documenti scaduti # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Documenti scaduti # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · In scadenza entro # giorni # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · In scadenza entro # giorni # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Tutti i documenti # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Tutti i documenti # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Documenti aziendali # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ristrutturazione Villa Rossi # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ristrutturazione Villa Rossi # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Condominio Via Roma # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Capannone Industriale # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Capannone Industriale # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Appartamento Bianchi # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Appartamento Bianchi # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Palazzina Via Verdi # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca nome o file… | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cerca nome o file… | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Categoria | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Categoria | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Stato | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Scadenza | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Scadenza | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Documento | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Documento | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Cantiere | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Scadenza | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Scadenza | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Stato | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Stato | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · menu azioni di riga | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |

### Pagina /scadenze

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| campo · Tipo di scadenza | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Tipo di scadenza | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Periodo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Periodo | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Isolamento a cappotto facciata nord Attività · Avanzamento # | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Muratura nuove partizioni interne Attività · Avanzamento #%  | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Muratura nuove partizioni interne Attività · Avanzamento #%  | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Rifacimento impianto idraulico bagni Attività · Avanzamento  | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Rifacimento impianto idraulico bagni Attività · Avanzamento  | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Coordinamento subappalto impianto elettrico Attività · Avanz | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Coordinamento subappalto impianto elettrico Attività · Avanz | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Ripristino frontalini balconi Attività · Avanzamento #% · Co | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Predisposizione impianto elettrico area uffici Attività · Av | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Predisposizione impianto elettrico area uffici Attività · Av | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Tinteggiatura vano scala Attività · Avanzamento #% · Condomi | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Intonaci interni piano primo Attività · Avanzamento #% · Ris | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Intonaci interni piano primo Attività · Avanzamento #% · Ris | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Montaggio strutture prefabbricate Attività · Avanzamento #%  | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Montaggio strutture prefabbricate Attività · Avanzamento #%  | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |

### Pagina /report

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| campo · Periodo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Cantiere | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Esporta | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |

### Pagina /costi

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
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
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → visibile | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Cosa devo gestire oggi? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Quali attività sono in ritardo? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Quali attività sono in ritardo? | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Quali sono le prossime scadenze? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Quali sono le prossime scadenze? | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Quali cantieri richiedono attenzione? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Quali cantieri richiedono attenzione? | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Quanti cantieri sono attivi? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Quanti cantieri sono attivi? | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Quali richieste di materiale sono in attesa? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Quali richieste di materiale sono in attesa? | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Quali prodotti sono sotto la scorta minima? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Qual è la situazione del magazzino? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Qual è la situazione del magazzino? | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Quali rapportini devono essere verificati? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Quali rapportini devono essere verificati? | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Quali lavori degli operai sono ancora da verificare? | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Quali lavori degli operai sono ancora da verificare? | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · La tua domanda | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · La tua domanda | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · La tua domanda | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Invia la domanda | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Invia la domanda | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Quali attività devo svolgere oggi? | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Quali attività devo svolgere oggi? | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Quali mie attività sono in ritardo? | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Come sono i miei lavori registrati? | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Quali sono le mie prossime scadenze? | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Invia | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |

### Pagina /notifiche

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → visibile | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Segna tutte come lette | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Segna tutte come lette | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Segna tutte come lette | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Tutte | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Tutte | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Tutte | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Da leggere (#) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Da leggere (#) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Tipo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| campo · Tipo | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| campo · Tipo | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Segna come letta | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Segna come letta | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Apri | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Apri | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Da leggere | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |

### Pagina /profilo

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → visibile | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Impostazioni e cambio profilo demo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Impostazioni e cambio profilo demo | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · Impostazioni e cambio profilo demo | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · +# # # # | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · +# # # # | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · apri dettaglio (righe elenco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| link · apri dettaglio (righe elenco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |

### Pagina /impostazioni

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → visibile | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · In uso | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · In uso | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · In uso | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Usa questo profilo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Usa questo profilo | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Usa questo profilo | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Apri le impostazioni del magazzino | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · Apri l'integrazione ERP | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Modifica | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Scarica copia di backup (JSON) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Scarica copia di backup (JSON) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Scarica copia di backup (JSON) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Ripristina dati demo | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ripristina dati demo | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| bottone · Ripristina dati demo | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Scarica esportazione di sicurezza | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |

### Pagina /impostazioni/utenti

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| bottone · Collega account | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| link · apri dettaglio (righe elenco) | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| bottone · Ruolo e accesso | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |

### Pagina /impostazioni/magazzino

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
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
| Accesso da URL diretto → bloccata (messaggio di blocco) | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → bloccata (messaggio di blocco) | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |
| link · Impostazioni | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |

### Pagina /invii-in-attesa

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Accesso da URL diretto → visibile | T | ok | titolare: ogni comando premuto (esplorazione automatica, anche sulle schede con dati e su ogni scheda del cantiere): nessun errore, Esc chiude, il fuoco torna |
| Accesso da URL diretto → visibile | C | ok | capocantiere: esplorazione automatica di ogni comando (41 pagine, schede del cantiere, dettagli con dati), perimetro da URL diretto su 106 schede, axe 1280 e 768 pulito |
| Accesso da URL diretto → visibile | O | ok | operaio a 375 px con il tocco (Fase D completa): esplorazione di ogni comando, schermate guardate a vista, perimetro da URL diretto, axe 375 pulito, giro automatico finale senza errori |

### Dialog e finestre di conferma

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Approva richiesta (quantità approvate) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Rifiuta richiesta (motivo) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Registra consegna al cantiere | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Ordine al fornitore da richiesta | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Annullare la richiesta? | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Annullare la richiesta? | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Ricevimento merce (DDT fornitore, quantità, allegato) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Annullare l'ordine? / Conferma del fornitore / Segna come inviato | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Nuova / modifica attività | T | corretto | 268d45a doppio clic; d286516/118ee61 avvisi |
| Nuova / modifica attività | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Eliminare l'attività? | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Eliminare l'attività? | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Aggiorna attività (avanzamento, ore) | T | corretto | c5f9b13: il doppio clic sommava due volte le ore |
| Aggiorna attività (avanzamento, ore) | C | corretto | c5f9b13: il doppio clic sommava due volte le ore |
| Aggiorna attività (avanzamento, ore) | O | corretto | c5f9b13: il doppio clic sommava due volte le ore |
| Nuovo mezzo / modifica mezzo | T | corretto | f597309 doppio clic; 118ee61 avviso NaN |
| Nuova assegnazione mezzo | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Nuova assegnazione mezzo | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Annulla assegnazione | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Annulla assegnazione | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Azione rapida mezzo (rientro / consegna) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Azione rapida mezzo (rientro / consegna) | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Segna segnalazione come risolta | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Segna segnalazione come risolta | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Aggiorna stato cantiere | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Aggiorna stato cantiere | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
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
| Eliminare i dati senza scaricarli? (dati remoti) | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Eliminare i dati senza scaricarli? (dati remoti) | O | ok | operaio a 375 px: apertura con il tocco, fuoco dentro, tastiera giusta nei campi numerici, Esc chiude e il fuoco torna, invio vuoto respinto, doppio tocco = un solo record (foto, segnalazione, avanzamento, conta furgone) |
| Ci sono operazioni non ancora inviate (uscita) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Ci sono operazioni non ancora inviate (uscita) | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Ci sono operazioni non ancora inviate (uscita) | O | ok | operaio a 375 px: apertura con il tocco, fuoco dentro, tastiera giusta nei campi numerici, Esc chiude e il fuoco torna, invio vuoto respinto, doppio tocco = un solo record (foto, segnalazione, avanzamento, conta furgone) |
| Richiedi una correzione (lavoro operaio) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Richiedi una correzione (lavoro operaio) | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Respingi rapportino | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Regolarizza reso (rapportino) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Inviare il rapportino? | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Inviare il rapportino? | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Eliminare la bozza? | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Eliminare la bozza? | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Registra operazione di magazzino (controlla, conferma, DDT) | T | corretto | 8695d21 Select; doppio clic ok |
| Registra operazione di magazzino (controlla, conferma, DDT) | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Movimento manuale (avvisi ordine/richiesta aperti) | T | corretto | 8695d21 Select; 118ee61 NaN |
| Nuovo / modifica prodotto (categorie, ubicazioni) | T | corretto | 118ee61 avviso NaN |
| Affida e consuma | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Affida e consuma | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Conta furgone/squadra | T | corretto | 00f190c plurali e motivo; doppio clic ok (una sola conta) |
| Conta furgone/squadra | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Cambia responsabile / chiudi magazzino temporaneo | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Nuovo magazzino temporaneo | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Rabbocca furgone/squadra | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Rabbocca furgone/squadra | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Annullare questa operazione? (invii in attesa) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Annullare questa operazione? (invii in attesa) | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Annullare questa operazione? (invii in attesa) | O | ok | operaio a 375 px: apertura con il tocco, fuoco dentro, tastiera giusta nei campi numerici, Esc chiude e il fuoco torna, invio vuoto respinto, doppio tocco = un solo record (foto, segnalazione, avanzamento, conta furgone) |
| Registra consumo di materiale | T | corretto | c00be98 avviso NaN; 8695d21 Select |
| Registra consumo di materiale | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Segnala un problema (con foto) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Segnala un problema (con foto) | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Segnala un problema (con foto) | O | ok | operaio a 375 px: apertura con il tocco, fuoco dentro, tastiera giusta nei campi numerici, Esc chiude e il fuoco torna, invio vuoto respinto, doppio tocco = un solo record (foto, segnalazione, avanzamento, conta furgone) |
| Aggiungi fotografie al cantiere | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Aggiungi fotografie al cantiere | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Aggiungi fotografie al cantiere | O | ok | operaio a 375 px: apertura con il tocco, fuoco dentro, tastiera giusta nei campi numerici, Esc chiude e il fuoco torna, invio vuoto respinto, doppio tocco = un solo record (foto, segnalazione, avanzamento, conta furgone) |
| Chiudi residuo (richiesta/ordine) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Visualizzatore foto (galleria) | T | corretto | 9b39747: chiudere l'anteprima mandava la pagina in errore; 720cac7 fuoco |
| Visualizzatore foto (galleria) | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Visualizzatore foto (galleria) | O | ok | operaio a 375 px: apertura con il tocco, fuoco dentro, tastiera giusta nei campi numerici, Esc chiude e il fuoco torna, invio vuoto respinto, doppio tocco = un solo record (foto, segnalazione, avanzamento, conta furgone) |
| Filtri su telefono (pannello) | T | corretto | 720cac7: il fuoco torna al pulsante Filtri |
| Filtri su telefono (pannello) | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Filtri su telefono (pannello) | O | ok | operaio a 375 px: apertura con il tocco, fuoco dentro, tastiera giusta nei campi numerici, Esc chiude e il fuoco torna, invio vuoto respinto, doppio tocco = un solo record (foto, segnalazione, avanzamento, conta furgone) |
| Percorso demo (7 passi) | T | ok | titolare: aperto, Esc, Invio, doppio clic, errori di validazione in italiano |
| Percorso demo (7 passi) | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Percorso demo (7 passi) | O | ok | operaio a 375 px: apertura con il tocco, fuoco dentro, tastiera giusta nei campi numerici, Esc chiude e il fuoco torna, invio vuoto respinto, doppio tocco = un solo record (foto, segnalazione, avanzamento, conta furgone) |
| Ricerca globale (Ctrl K) | T | corretto | 10b6b7f fuoco alla chiusura |
| Ricerca globale (Ctrl K) | C | ok | capocantiere: aperto, Esc, doppio clic (attività, segnalazione, rapportino, richiesta, risolta, consumo, rientro) |
| Ricerca globale (Ctrl K) | O | ok | operaio a 375 px: apertura con il tocco, fuoco dentro, tastiera giusta nei campi numerici, Esc chiude e il fuoco torna, invio vuoto respinto, doppio tocco = un solo record (foto, segnalazione, avanzamento, conta furgone) |

### Fase D — operaio sul telefono

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Correzione: numeri con la virgola nei campi di quantità, prezzo, ore e misura | T | corretto | aeca9df + cc68adb: «12,5», «12.5», «1.250,5», «1,250.5» salvati come 12,5 / 1250,5; vuoto, testo e negativo respinti dal modulo (provato su spesa, ore attività, affidamento, conta furgone, Registra lavoro). In modifica il valore già salvato si vede ancora con il punto («6.8») e si salva giusto |
| Correzione: numeri con la virgola nei campi di quantità, prezzo, ore e misura | C | corretto | aeca9df + cc68adb: «12,5», «12.5», «1.250,5», «1,250.5» salvati come 12,5 / 1250,5; vuoto, testo e negativo respinti dal modulo (provato su spesa, ore attività, affidamento, conta furgone, Registra lavoro). In modifica il valore già salvato si vede ancora con il punto («6.8») e si salva giusto |
| Correzione: numeri con la virgola nei campi di quantità, prezzo, ore e misura | O | corretto | aeca9df + cc68adb: «12,5», «12.5», «1.250,5», «1,250.5» salvati come 12,5 / 1250,5; vuoto, testo e negativo respinti dal modulo (provato su spesa, ore attività, affidamento, conta furgone, Registra lavoro). In modifica il valore già salvato si vede ancora con il punto («6.8») e si salva giusto |
| Correzione: messaggio «Che problema c'è?» nella segnalazione | O | corretto | 23c1f89 |
| Registra lavoro: tutti i passi a 375 px | O | ok | testi lunghi e caratteri speciali; ore «abc», «-2», «25», «16,5» respinte, «7,5» accettata; ± mezz'ora; materiali dal furgone (1,5 t accettata, 2,5 sacchi e quantità oltre l'affidato respinte); foto (2 aggiunte, 1 tolta, file non immagine respinto); doppio tocco = un lavoro; Invio nella descrizione va a capo |
| Registra lavoro: tastiera del telefono | O | ok | ore e quantità decimali: tastiera decimale; unità intere (sacchi, pezzi): tastiera numerica |
| Registra lavoro: correzione chiesta dal capocantiere | O | ok | riapre con i dati (ore «7,5»), reinvio, conferma del capocantiere, rapportino |
| Registra lavoro: ricarica a metà | O | da decidere | riparte dal passo 1 e quanto scritto si perde: nessuna bozza (D10) |
| Dialog dell'operaio (foto, segnalazione, avanzamento, conta del furgone) | O | ok | tocco, fuoco, Esc, invio vuoto, doppio tocco: un solo record; conta con «2,5» t → una rettifica di 0,5 t |
| Pagine dell'operaio guardate a vista (home, attività, i miei lavori e dettaglio, cantiere, furgone, mezzi, notifiche, profilo, impostazioni, invii in attesa, assistente) | O | ok | nessuno scorrimento laterale, nessun bersaglio piccolo, nessun errore in console |

### Pagine senza dati nel seed (stampe, lavori degli operai)

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| Stampa foglio di assegnazione (/attrezzature/assegnazioni/:id/stampa) | T | corretto | b8deed2 percorso con link inesistenti; 3acb579 titolo «non trovato» |
| Stampa foglio di assegnazione (/attrezzature/assegnazioni/:id/stampa) | C | ok | provato creando i dati |
| Stampa foglio di assegnazione (/attrezzature/assegnazioni/:id/stampa) | O | ok | ciclo del lavoro provato a 375 px; Registra lavoro: 6 passi validati, doppio clic → un solo lavoro |
| Stampa foglio di affidamento (/magazzino/operazioni/:id/stampa) | T | corretto | b8deed2 percorso con link inesistenti; 3acb579 titolo «non trovato» |
| Stampa foglio di affidamento (/magazzino/operazioni/:id/stampa) | C | ok | provato creando i dati |
| Stampa foglio di affidamento (/magazzino/operazioni/:id/stampa) | O | ok | ciclo del lavoro provato a 375 px; Registra lavoro: 6 passi validati, doppio clic → un solo lavoro |
| Scheda lavoro dell'operaio (/lavori-operai/:id): conferma, correzione, foto | T | corretto | 9b39747 anteprima foto in errore; 720cac7 fuoco |
| Scheda lavoro dell'operaio (/lavori-operai/:id): conferma, correzione, foto | C | ok | provato creando i dati |
| Scheda lavoro dell'operaio (/lavori-operai/:id): conferma, correzione, foto | O | ok | ciclo del lavoro provato a 375 px; Registra lavoro: 6 passi validati, doppio clic → un solo lavoro |
| Ciclo completo: operaio invia → capocantiere chiede correzione → operaio corregge → conferma → rapportino | T | ok | provato a 375 px nello stesso browser cambiando ruolo; doppio clic su ogni invio: un solo evento |
| Ciclo completo: operaio invia → capocantiere chiede correzione → operaio corregge → conferma → rapportino | C | ok | provato creando i dati |
| Ciclo completo: operaio invia → capocantiere chiede correzione → operaio corregge → conferma → rapportino | O | ok | ciclo del lavoro provato a 375 px; Registra lavoro: 6 passi validati, doppio clic → un solo lavoro |

### Larghezza 375 px

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| /dashboard | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /dashboard | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /dashboard | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/nuovo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/nuovo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/nuovo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site/modifica | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site/modifica | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site/modifica | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attivita | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attivita | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attivita | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/nuovo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/nuovo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/nuovo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report/modifica | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report/modifica | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report/modifica | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavori-operai | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavori-operai | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavori-operai | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavoro | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavoro | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavoro | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /segnalazioni | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /segnalazioni | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /segnalazioni | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/nuova | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/nuova | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/nuova | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request/modifica | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request/modifica | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request/modifica | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/:product | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/:product | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/:product | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/furgoni | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/furgoni | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/furgoni | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/furgoni/:van | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/furgoni/:van | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/furgoni/:van | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/inventario-iniziale | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/inventario-iniziale | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/inventario-iniziale | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/nuovo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/nuovo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/nuovo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order/modifica | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order/modifica | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order/modifica | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /fornitori | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /fornitori | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /fornitori | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /fornitori/:supplier | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /fornitori/:supplier | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /fornitori/:supplier | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt/nuovo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt/nuovo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt/nuovo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /personale | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /personale | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /personale | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /personale/:employee | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /personale/:employee | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /personale/:employee | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/:equipment | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/:equipment | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/:equipment | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/assegnazioni | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/assegnazioni | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/assegnazioni | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /documenti | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /documenti | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /documenti | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /scadenze | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /scadenze | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /scadenze | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /report | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /report | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /report | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /costi | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /costi | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /costi | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /assistente | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /assistente | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /assistente | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /notifiche | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /notifiche | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /notifiche | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /profilo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /profilo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /profilo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/utenti | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/utenti | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/utenti | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/magazzino | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/magazzino | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/magazzino | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/erp | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/erp | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/erp | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /invii-in-attesa | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /invii-in-attesa | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /invii-in-attesa | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |

### Larghezza 768 px

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| /dashboard | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /dashboard | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /dashboard | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /cantieri | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /cantieri | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /cantieri/nuovo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/nuovo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/nuovo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site/modifica | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site/modifica | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site/modifica | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attivita | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /attivita | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /attivita | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /rapportini | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /rapportini | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /rapportini | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /rapportini/nuovo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/nuovo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/nuovo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report/modifica | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report/modifica | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report/modifica | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavori-operai | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavori-operai | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavori-operai | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavoro | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavoro | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavoro | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /segnalazioni | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /segnalazioni | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /segnalazioni | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /richieste | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /richieste | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /richieste/nuova | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/nuova | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/nuova | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request/modifica | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request/modifica | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request/modifica | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/:product | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/:product | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/:product | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/furgoni | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/furgoni | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/furgoni | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/furgoni/:van | T | corretto | 97e444a pulsanti fuori schermo |
| /magazzino/furgoni/:van | C | corretto | 97e444a pulsanti fuori schermo |
| /magazzino/furgoni/:van | O | corretto | 97e444a pulsanti fuori schermo |
| /magazzino/inventario-iniziale | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/inventario-iniziale | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/inventario-iniziale | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /acquisti | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /acquisti | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /acquisti/nuovo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/nuovo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/nuovo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order/modifica | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order/modifica | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order/modifica | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /fornitori | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /fornitori | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /fornitori | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /fornitori/:supplier | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /fornitori/:supplier | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /fornitori/:supplier | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt/nuovo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt/nuovo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt/nuovo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /personale | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /personale | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /personale | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /personale/:employee | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /personale/:employee | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /personale/:employee | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /attrezzature | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /attrezzature | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /attrezzature/:equipment | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/:equipment | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/:equipment | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/assegnazioni | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/assegnazioni | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/assegnazioni | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /documenti | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /documenti | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /documenti | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /scadenze | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /scadenze | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /scadenze | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /report | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /report | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /report | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /costi | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /costi | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /costi | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /assistente | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /assistente | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /assistente | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /notifiche | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /notifiche | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /notifiche | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /profilo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /profilo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /profilo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/utenti | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/utenti | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/utenti | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/magazzino | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/magazzino | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/magazzino | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/erp | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/erp | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/erp | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /invii-in-attesa | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /invii-in-attesa | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /invii-in-attesa | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |

### Larghezza 1024 px

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| /dashboard | T | corretto | 5473a95 colonna destra troppo stretta |
| /dashboard | C | corretto | 5473a95 colonna destra troppo stretta |
| /dashboard | O | corretto | 5473a95 colonna destra troppo stretta |
| /cantieri | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /cantieri | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /cantieri | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /cantieri/nuovo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/nuovo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/nuovo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site/modifica | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site/modifica | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site/modifica | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attivita | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /attivita | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /attivita | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /rapportini | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /rapportini | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /rapportini | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /rapportini/nuovo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/nuovo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/nuovo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report/modifica | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report/modifica | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report/modifica | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavori-operai | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavori-operai | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavori-operai | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavoro | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavoro | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavoro | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /segnalazioni | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /segnalazioni | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /segnalazioni | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /richieste | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /richieste | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /richieste/nuova | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/nuova | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/nuova | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request/modifica | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request/modifica | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request/modifica | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino | T | corretto | 505d799 indicatori troncati |
| /magazzino | C | corretto | 505d799 indicatori troncati |
| /magazzino | O | corretto | 505d799 indicatori troncati |
| /magazzino/:product | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/:product | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/:product | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/furgoni | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/furgoni | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/furgoni | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/furgoni/:van | T | corretto | 97e444a pulsanti fuori schermo |
| /magazzino/furgoni/:van | C | corretto | 97e444a pulsanti fuori schermo |
| /magazzino/furgoni/:van | O | corretto | 97e444a pulsanti fuori schermo |
| /magazzino/inventario-iniziale | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/inventario-iniziale | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/inventario-iniziale | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /acquisti | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /acquisti | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /acquisti/nuovo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/nuovo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/nuovo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order/modifica | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order/modifica | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order/modifica | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /fornitori | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /fornitori | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /fornitori | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /fornitori/:supplier | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /fornitori/:supplier | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /fornitori/:supplier | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt/nuovo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt/nuovo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt/nuovo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /personale | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /personale | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /personale | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /personale/:employee | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /personale/:employee | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /personale/:employee | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /attrezzature | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /attrezzature | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /attrezzature/:equipment | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/:equipment | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/:equipment | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/assegnazioni | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/assegnazioni | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/assegnazioni | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /documenti | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /documenti | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /documenti | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /scadenze | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /scadenze | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /scadenze | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /report | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /report | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /report | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /costi | T | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /costi | C | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /costi | O | corretto | 7fe29b4 elenco a card invece della tabella che scorreva |
| /assistente | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /assistente | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /assistente | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /notifiche | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /notifiche | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /notifiche | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /profilo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /profilo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /profilo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/utenti | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/utenti | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/utenti | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/magazzino | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/magazzino | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/magazzino | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/erp | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/erp | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/erp | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /invii-in-attesa | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /invii-in-attesa | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /invii-in-attesa | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |

### Larghezza 1280 px

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| /dashboard | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /dashboard | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /dashboard | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/nuovo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/nuovo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/nuovo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site/modifica | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site/modifica | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /cantieri/:site/modifica | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attivita | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attivita | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attivita | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/nuovo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/nuovo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/nuovo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report/modifica | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report/modifica | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /rapportini/:report/modifica | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavori-operai | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavori-operai | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavori-operai | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavoro | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavoro | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /lavoro | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /segnalazioni | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /segnalazioni | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /segnalazioni | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/nuova | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/nuova | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/nuova | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request/modifica | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request/modifica | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /richieste/:request/modifica | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/:product | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/:product | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/:product | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/furgoni | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/furgoni | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/furgoni | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/furgoni/:van | T | corretto | 97e444a pulsanti fuori schermo |
| /magazzino/furgoni/:van | C | corretto | 97e444a pulsanti fuori schermo |
| /magazzino/furgoni/:van | O | corretto | 97e444a pulsanti fuori schermo |
| /magazzino/inventario-iniziale | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/inventario-iniziale | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /magazzino/inventario-iniziale | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/nuovo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/nuovo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/nuovo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order/modifica | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order/modifica | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /acquisti/:order/modifica | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /fornitori | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /fornitori | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /fornitori | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /fornitori/:supplier | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /fornitori/:supplier | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /fornitori/:supplier | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt/nuovo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt/nuovo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /ddt/nuovo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /personale | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /personale | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /personale | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /personale/:employee | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /personale/:employee | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /personale/:employee | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/:equipment | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/:equipment | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/:equipment | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/assegnazioni | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/assegnazioni | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /attrezzature/assegnazioni | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /documenti | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /documenti | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /documenti | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /scadenze | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /scadenze | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /scadenze | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /report | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /report | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /report | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /costi | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /costi | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /costi | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /assistente | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /assistente | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /assistente | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /notifiche | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /notifiche | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /notifiche | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /profilo | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /profilo | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /profilo | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/utenti | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/utenti | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/utenti | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/magazzino | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/magazzino | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/magazzino | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/erp | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/erp | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /impostazioni/erp | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /invii-in-attesa | T | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /invii-in-attesa | C | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |
| /invii-in-attesa | O | ok | giro automatico (scorrimento orizzontale, elementi fuori schermo, testo tagliato, sovrapposizioni, tocco) + controllo a vista delle pagine principali |

### Rilettura del codice di dominio

| Elemento | Ruolo | Stato | Note |
|---|---|---|---|
| src/features/activities/service.ts | — | corretto | 57002fa: eliminare un'attività con lavori registrati lasciava lavori orfani |
| src/features/assistant/ai-client.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/assistant/ai-context.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/assistant/ai-protocol.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/assistant/ai-server.ts | — | ok | letto: in produzione rifiutato prima di leggere il corpo |
| src/features/assistant/engine.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/ddt/files.ts | — | ok | letto: PDF ≤ 10 MB, foto ridimensionate, URL firmati di 60 s |
| src/features/ddt/format.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/ddt/operations.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/ddt/service.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/employees/accounts.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/employees/service.ts | — | ok | letto: logica coerente con il server (SQL) e con i test |
| src/features/equipment/assignments.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/erp-api/actions.ts | — | corretto | f108a2c: la scadenza della chiave API d'estate durava un'ora in più |
| src/features/erp-api/keys.ts | — | corretto | f108a2c: la scadenza della chiave API d'estate durava un'ora in più |
| src/features/erp-api/openapi.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/erp-api/server.ts | — | ok | letto: chiave verificata nel database, corpo ≤ 4 KB, parametri validati, log senza dati |
| src/features/inventory/categories.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/inventory/delete-location-copy.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/inventory/import-csv.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/inventory/locations.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/inventory/operation-lines.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/inventory/operations.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/inventory/safety-export.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/inventory/service.ts | — | ok | letto: idempotenza su tutto il contenuto, scarichi solo da magazzini temporanei ammessi |
| src/features/inventory/temporary.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/inventory/warehouses.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/misc/service.ts | — | ok | letto in parte: «segna come letta» solo per l'utente stesso |
| src/features/notifications/alerts.ts | — | ok | letto: avvisi con chiave anti-doppione |
| src/features/procurement/orders.ts | — | ok | letto: annullare l'ordine ricollega la richiesta (torna «approvata») |
| src/features/procurement/requests.ts | — | ok | letto: approvazioni ≤ richiesto, consegna idempotente e ≤ residuo, chiusura residuo idempotente |
| src/features/reports/direct-unload-check.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/reports/service.ts | — | ok | letto (revisione, approvazione, rifiuto, eliminazione bozze); invio coperto dai test |
| src/features/reports/work-entry-import.ts | — | ok | letto: ore ≤ 16, foto senza doppioni, togliere/ricollegare senza duplicare |
| src/features/sites/service.ts | — | ok | letto: logica coerente con il server (SQL) e con i test |
| src/features/sites/timeline.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/features/worker/service.ts | — | ok | letto: idempotenza con chiave e impronta, controlli su autore, cantiere, stato; nessuno scarico prima del rapportino |
| src/lib/domain/allowed-sources.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/lib/domain/core.ts | — | ok | letto: errori di dominio, numerazione per anno, accordo «trovato/trovata» |
| src/lib/domain/integrity.ts | — | ok | letto: logica coerente con il server (SQL) e con i test |
| src/lib/domain/inventory.ts | — | corretto | e65169b vista del capocantiere; applyMovements letto (atomico, idempotente, mai sotto zero) |
| src/lib/domain/key-conflict.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/lib/domain/metrics.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/lib/domain/parse.ts | — | ok | letto |
| src/lib/domain/people.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/lib/domain/quantity.ts | — | ok | letto: precisione per unità rifiutata e non arrotondata |
| src/lib/domain/work-history.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/lib/permissions/index.ts | — | ok | letto: matrice coerente con le prove per ruolo da URL diretto |
| src/lib/utils/csv.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/lib/utils/dates.ts | — | ok | letto: logica coerente con il server (SQL) e con i test |
| src/lib/utils/format.ts | — | corretto | da3321d: «1 sacco» al singolare |
| src/lib/utils/id.ts | — | ok | letto: UUID v4 anche in contesto non sicuro |
| src/lib/utils/image.ts | — | ok | letto: limite 15 MB, messaggi chiari se il formato non è supportato |
| src/lib/utils/submit-guard.ts | — | ok | letto: logica coerente con il server (SQL) e con i test |
| src/lib/utils/zip.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/lib/validation/fiscal.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/lib/validation/schemas.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/store/app-store.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/store/hooks.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/store/outbox/commands.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/store/outbox/idb-storage.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/store/outbox/outbox.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/store/outbox/types.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |
| src/store/remote-commands.ts | — | ok | non riletto riga per riga: ogni azione di scrittura verifica permesso o perimetro (controllo automatico su tutte le Action: unica eccezione «segna come letta», che agisce solo per l'utente stesso); logica coperta dai test di dominio e dalle prove nel browser |

## Bug trovati

Ordinati per gravità (perdita o corruzione di dati → sicurezza → flusso bloccato → errore visibile → estetica).

| # | Gravità | Dove | Problema | Stato | Commit |
|---|---|---|---|---|---|
| 1 | dati | Nuova richiesta materiali | Doppio clic su «Invia richiesta»: due richieste uguali | corretto | 3aa4ac7 |
| 2 | dati | Nuovo ordine al fornitore | Doppio clic su «Crea ordine in bozza»: due ordini uguali | corretto | c72baf1 |
| 3 | dati | Personale → Nuovo dipendente | Doppio clic su «Crea dipendente»: due dipendenti uguali | corretto | ada9030 |
| 4 | dati | Costi → Nuova spesa | Doppio clic su «Registra spesa»: due spese uguali (costi raddoppiati) | corretto | 9f23128 |
| 5 | dati | Attività → Nuova attività | Doppio clic su «Crea attività»: due attività uguali | corretto | 268d45a |
| 6 | dati | Eliminare un'attività | Si poteva eliminare un'attività con lavori degli operai registrati (il server lo vieta): lavori orfani in demo | corretto | 57002fa |
| 7 | dati | Aggiorna attività | Doppio clic su «Salva aggiornamento» sommava due volte le ore lavorate | corretto | c5f9b13 |
| 8 | dati | Tutti i campi di quantità, prezzo, ore e misura | «12,5» diventava 125 (la virgola veniva scartata senza errore) | corretto | aeca9df, cc68adb |
| 9 | sicurezza | Integrazione ERP: nuova chiave API (modalità reale) | Scadenza fissata a 23:59:59+01:00: con l'ora legale la chiave restava valida fino all'00:59 del giorno dopo | corretto | f108a2c |
| 10 | blocco flusso | Percorso in alto (breadcrumb) | Tappe intermedie collegate a pagine inesistenti (Dettaglio, Operazioni) o negate all'operaio; etichette grezze (assegnazioni, furgoni, erp) | corretto | b8deed2 |
| 11 | blocco flusso | Anteprima foto (rapportino, cantiere, lavori) | Chiudere l'anteprima mandava la pagina nella schermata di errore | corretto | 9b39747 |
| 12 | blocco flusso | Furgone di un cantiere del capocantiere (demo) | Risultava vuoto dopo un affidamento dal centrale: mancavano Consumo e Rientro | corretto | e65169b |
| 13 | errore visibile | Nuovo cantiere | Doppio clic su «Crea cantiere»: cantiere creato ma messaggio d'errore «codice già usato» | corretto | f7586e8 |
| 14 | errore visibile | Nuovo rapportino | Doppio clic su «Invia rapportino»: inviato ma messaggio d'errore «già inviato» | corretto | b27c966 |
| 15 | errore visibile | Fornitori → Nuovo fornitore | Doppio clic: fornitore creato ma messaggio «esiste già» | corretto | 9b49eda |
| 16 | errore visibile | Mezzi → Nuovo mezzo | Doppio clic: mezzo creato ma messaggio «codice già utilizzato» | corretto | f597309 |
| 17 | errore visibile | Modifica ordine / rapportino / richiesta | Documento non più modificabile mostrato come «Sezione non disponibile per questo ruolo», anche al titolare | corretto | c7bee5c |
| 18 | errore visibile | Form con menu a tendina (9 campi) | Avviso React «uncontrolled → controlled» nei Select con valore iniziale vuoto | corretto | d286516 |
| 19 | errore visibile | Dialog con importi/ore/costi (8 campi) | Avviso React per NaN come valore iniziale dei campi numerici | corretto | 118ee61 |
| 20 | errore visibile | Accessibilità: 22 menu a tendina | Etichetta del campo non collegata al menu (lettori di schermo, clic sull'etichetta) | corretto | cf6cb13 |
| 21 | errore visibile | Accessibilità: campi di ricerca articolo (Combobox) | Campo senza nome accessibile | corretto | 6ee24ca |
| 22 | errore visibile | Accessibilità: Cantieri, Costi | Barre di avanzamento/budget senza nome accessibile | corretto | a0b4d77 |
| 23 | errore visibile | Accessibilità: menu utente, «Altro», «Assegna», logo, notifiche | Il nome letto dai lettori di schermo non contiene il testo visibile (WCAG 2.5.3) | corretto | 7a567e3 |
| 24 | errore visibile | Accessibilità: riga indicatori (Magazzino, Acquisti, …) | <dl> non valido: link che contiene <dt>/<dd> | corretto | 2935661 |
| 25 | errore visibile | DDT › da completare | Link all'ordine riconoscibile solo dal colore | corretto | 6be9ab8 |
| 26 | errore visibile | Scheda furgone/squadra (768–1280 px) | Pulsanti dell'intestazione fuori dallo schermo e titolo schiacciato in una colonna | corretto | 97e444a |
| 27 | errore visibile | Quantità in sacchi (tutta l'app) | «1 sacchi» invece di «1 sacco» | corretto | da3321d |
| 28 | errore visibile | Conta di fine giornata | «1 articoli contati», «1 differenze rettificate»; avviso React sul motivo | corretto | 00f190c |
| 29 | errore visibile | Magazzino, operazioni, consumi, rapportino (7 Select) | Avviso React «uncontrolled → controlled» | corretto | 8695d21 |
| 30 | errore visibile | Coda invii (Supabase): conta | Riepilogo «1 articoli» | corretto | 088c6c0 |
| 31 | errore visibile | Rapportino, inventario iniziale | «1 persone», «1 ore», «1 articoli nuovi», «1 righe caricate» | corretto | 8fdef37 |
| 32 | errore visibile | Ricerca globale (Ctrl K) | Alla chiusura il fuoco finiva in cima alla pagina | corretto | 10b6b7f |
| 33 | errore visibile | Menu su telefono | Alla chiusura il fuoco non tornava a «Apri menu» | corretto | d2afbd2 |
| 34 | errore visibile | Filtri su telefono e galleria foto | Il fuoco non tornava al pulsante dopo la chiusura | corretto | 720cac7 |
| 35 | errore visibile | Registra consumo | Avviso NaN in console all'apertura | corretto | c00be98 |
| 36 | errore visibile | Schede di cantieri non propri (capocantiere, operaio) | Titolo «Sezione non disponibile per questo ruolo» anche se il ruolo vede la sezione | corretto | cea12f2 |
| 37 | errore visibile | Elenchi su tablet (768–1279 px) | Le tabelle scorrevano di lato di 150–360 px nascondendo lo stato | corretto | 7fe29b4 |
| 38 | errore visibile | Percorso in alto a 1024 px | Link del percorso alti 18 px e vicini tra loro (axe target-size) | corretto | 820218b |
| 39 | errore visibile | Segnala un problema | L'errore citava il campo «Titolo», che sullo schermo si chiama «Che problema c'è?» | corretto | 23c1f89 |
| 40 | estetica | Dettaglio ordine › consegne | Link agli articoli ricevuti alti 16 px, area di tocco sotto 24 px | corretto | 375f890 |
| 41 | estetica | Pagine «non trovato» (magazzino, operazione, assegnazione) | Titolo con l'iniziale minuscola («magazzino non trovato») | corretto | 3acb579 |
| 42 | estetica | Home titolare e capocantiere a 1024 px | Colonna destra larga circa 230 px: titoli e righe su tre righe | corretto | 5473a95 |
| 43 | estetica | Panoramica magazzino a 1024 px | Indicatori e nomi dei magazzini troncati | corretto | 505d799 |

## Da decidere

| # | Tema | Cosa ho visto | Perché non l'ho cambiato | Proposta |
|---|---|---|---|---|
| D1 | Uscita da un form compilato a metà | Ricaricando o cambiando pagina si perde quanto scritto, senza avviso. | È una scelta di comportamento (esiste `use-leave-guard` solo su `feat/command-layer-on-main`, non in `main`). | Portare l'avviso di uscita quando quel ramo viene unito. |
| D2 | DDT in bozza vuota | «Salva bozza» accetta un DDT senza righe e resta su /ddt/nuovo. | Regola di prodotto: le bozze possono essere incomplete. | Decidere se una bozza deve avere almeno il destinatario. |
| D3 | Testo della pagina negata in /lavoro per il titolare | Il titolare legge «Chiedi al capocantiere». | Testo pensato per l'operaio; cambia la regola di chi registra il lavoro. | Testo neutro per titolare/capocantiere. |
| D4 | «DDT» nel percorso vs «Documenti di trasporto» nel menu | Due nomi per la stessa sezione. | Scelta di glossario. | Uniformare (il glossario usa entrambi). |
| D5 | Plurali nei messaggi del server | «ha 1 ordini aperti», «ci sono 1 articoli collegati», registro «1 articoli contati, 1 differenze», «1 articoli, 0 nuovi in anagrafica», «con 1 sotto-ubicazioni». | Gli stessi testi sono nelle funzioni SQL (migrazioni 0015, 0016, 0023, 0024, 0033) e nella demo per parità: correggerli richiede una migrazione che riscrive le funzioni intere. | Migrazione 0036 o successiva, solo testi (0034–0035 sono già del pacchetto sicurezza) (non scritta: il rischio di riscrivere funzioni grandi supera il beneficio). Se approvata, la preparo con rollback e controprova. |
| D7 | Storico del furgone per il capocantiere | Il capocantiere vede la giacenza del furgone del suo cantiere (es. 5 sacchi) ma lo «Storico» dice «Nessun movimento»: l'affidamento parte dal magazzino centrale, che per la 0031 non vede. | Regola di prodotto (perimetro 0031), uguale sul server. | Decidere se mostrare l'affidamento con l'origine anonima («dal magazzino») o lasciare così con una nota «gli affidamenti dal magazzino non sono elencati». |
| D8 | Furgone non visibile al capocantiere | FUR-01 (responsabile Giuseppe, nessun cantiere) risulta «Magazzino non trovato» al capocantiere anche se l'operaio lavora nei suoi cantieri. | Regola `can_access_warehouse` (0030/0031). | Confermare; eventualmente un testo «Fuori dai tuoi cantieri» invece di «non trovato» (oggi la scheda non rivela che esiste, scelta forse voluta). |
| D9 | Elenchi su tablet: card o tabella | Corretto in 7fe29b4: tra 768 e 1279 px gli elenchi usano le card (come sul telefono) invece della tabella che scorreva di lato nascondendo lo stato. Tra 768 e 1279 px non si ordina più cliccando le intestazioni (l'elenco segue l'ordine predefinito); su un portatile a 1024–1279 px si vede la versione a card. | Scelta di design che riguarda anche i portatili piccoli. | Confermare, oppure tornare alla tabella da 1024 px nascondendo per ogni elenco le colonne secondarie (`hidden xl:table-cell`, già usato in magazzino). Restano tabelle che scorrono di poco a 1280 px (attività +58, richieste +46, mezzi +103, documenti +29, giacenze +189): da decidere quali colonne nascondere. |
| D10 | Registra lavoro: nessuna bozza | Sul telefono, se la pagina si ricarica (o il browser la chiude) a metà del percorso, si riparte dal passo 1 e quanto scritto si perde. | Salvare una bozza è una funzione nuova, non una correzione; legata a D1. | Salvare il percorso sul dispositivo finché non è inviato, oppure almeno l'avviso di D1. |

**D6 (numeri con la virgola) non è più da decidere:** corretto su richiesta in aeca9df e cc68adb (dettagli nella sezione «Fase D» e nell'elenco dei bug).


## Cosa non è verificabile qui

| Cosa | Perché qui no | Come provarlo a mano |
|---|---|---|
| Supabase reale (RLS, funzioni SQL sul progetto vero, coda invii verso il server) | Regola del lavoro: database non toccati; la modalità reale si legge solo nel codice e con `db:verify` su PGlite. | Su un progetto Supabase di prova: accedere con i tre ruoli, ripetere i flussi di «Ciclo completo» e del furgone, controllare che le scritture compaiano una sola volta anche con doppio clic e rete lenta (DevTools → Slow 3G). |
| Variabili e deploy Vercel | Non toccati per regola. | Dopo il merge, aprire l'anteprima Vercel della PR e ripetere il giro dei tre ruoli. |
| Telefoni e tablet veri | Uso l'emulazione di Chromium (dimensioni, tocco, user agent). | iPhone (Safari) e Android (Chrome), verticale e orizzontale: Registra lavoro, barra in basso, menu, filtri, dialog con tastiera aperta. |
| **Numeri con la virgola** (corretti in aeca9df) | I campi ora sono di testo con tastiera decimale: la tastiera mostrata dipende dal telefono e dalla sua lingua. | Su iPhone e Android in italiano, in «Registra lavoro» → Ore: la tastiera deve avere il tasto «,»; scrivere «7,5» → riepilogo «7,5 h». In Nuova spesa «1.250,5» → 1.250,50 €. |
| Fotocamera e galleria del telefono | Nel browser automatico il file si inietta via script. | «Scatta foto» in Registra lavoro e Segnala problema su telefono vero; foto grandi (> 5 MB), rotazione verticale. |
| Stampa / Salva come PDF | La finestra di stampa del sistema non si apre in automatico. | Fogli di assegnazione, affidamento e DDT: anteprima di stampa A4, nessun taglio. |
| Lettori di schermo reali | axe-core controlla le regole, non l'esperienza d'uso. | NVDA (Windows) o VoiceOver (iPhone): menu, dialog, Registra lavoro. |
| Modalità offline reale | La coda invii si prova solo con dati demo. | Telefono in modalità aereo durante «Invia il lavoro», poi riconnessione: un solo invio. |
| Formato della data nei campi data | Il calendario nativo usa la lingua del browser, non della pagina (nel Chromium di prova compare «12/19/2026»). | Su un dispositivo in italiano il campo mostra «19/12/2026». |

