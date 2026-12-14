# Inventario iniziale da CSV

Solo il titolare. Pagina: Magazzino → «Importa inventario iniziale». Si importa **un magazzino fisso alla volta**; **una sola volta per magazzino**: dopo, le correzioni si fanno con le rettifiche (il registro dei movimenti non si modifica).

I modelli sono scaricabili dalla pagina («Scarica modello») e sono qui in `docs/modelli/modello-articoli.csv` e `docs/modelli/modello-inventario.csv`. I dati dei modelli sono inventati (`ESE-…`).

## Due file

1. **Articoli** (anagrafica, facoltativo se gli articoli esistono già): una riga per articolo.
2. **Inventario** (quantità): una riga per articolo con la quantità presente **in quel magazzino**.

Si possono caricare insieme (gli articoli nuovi vengono creati nella stessa operazione) o solo l'inventario.

### File articoli — colonne (ordine libero, maiuscole indifferenti)

| Colonna (alternative accettate) | Obbligatoria | Regola |
|---|---|---|
| `codice` (codice articolo) | sì | Solo **lettere MAIUSCOLE, cifre e trattino**, max 30. Non viene modificato. Univoco nel file. Un articolo già in anagrafica non si modifica. |
| `descrizione` (nome prodotto, nome) | sì | Max 160 caratteri. |
| `categoria` | no | Max 80. Se non esiste viene creata. |
| `sottocategoria` | no | Richiede la categoria. Max 80. |
| `unità` (UM) | sì | Vedi tabella sotto. |
| `scorta minima` | no | Numero ≥ 0, con la precisione dell'unità. |
| `costo` (costo unitario) | no | ≥ 0, al massimo due decimali. Dato riservato: lo vede solo il titolare. |
| `codice fornitore` (fornitore) | no | Nome o partita IVA di un fornitore **già in anagrafica**. |
| `magazzino` | no | Se scritto deve essere il magazzino scelto (codice o nome); vuoto = va bene. |
| `livello 1` … `livello 6` (`ubicazione` = livello 1, `sotto-ubicazione` = livello 2) | no | Un livello per colonna, dal più alto (es. `Scaffale 1`, `Piano 2`, `Posizione C`). Senza buchi: il livello 3 richiede il 2 e l'1. Max 40 caratteri per livello, al massimo 6 livelli. I livelli che non esistono **vengono creati** (l'anteprima li elenca). |
| `percorso ubicazione` (percorso) | no | In alternativa alle colonne dei livelli: tutti i livelli in una cella, separati da `>` (es. `Scaffale 1 > Piano 2 > Posizione C`). Se la colonna c'è e la cella è piena, le colonne dei livelli si ignorano. Il carattere `>` non può far parte di un nome. |

### File inventario — colonne

| Colonna | Obbligatoria | Regola |
|---|---|---|
| `codice` | sì | Deve esistere in anagrafica o nel file articoli senza errori. |
| `magazzino` | no | Come sopra: vuoto o uguale al magazzino scelto. |
| `quantità` (qta, giacenza) | sì | ≥ 0, con la precisione dell'unità. Zero ammesso. |

## Unità di misura

| Scrivi | Unità | Decimali ammessi |
|---|---|---|
| PZ (pezzi, nr, n) | pezzi | nessuno (intero) |
| MT (m, ml, metri) | metri | 1 |
| KG | chilogrammi | 2 |
| T (ton) | tonnellate | 2 |
| LT (l, litri) | litri | 1 |
| MQ (m2, m²) | metri quadrati | 2 |
| MC (m3, m³) | metri cubi | 2 |
| SACCHI (sacco, sc) | sacchi | nessuno |
| CONF (cf, confezioni) | confezioni | nessuno |

## Formato del file

- CSV con separatore **punto e virgola** (è quello che produce Excel in italiano con «Salva con nome → CSV»; un file separato da virgole non viene letto) e codifica UTF-8 (anche Windows-1252: viene riconosciuta).
- **Virgola decimale** (`12,5`). Un valore come `1.234` è **ambiguo** (milleduecentotrentaquattro o uno virgola due?) e viene rifiutato: scrivi `1234` oppure `1,234`.
- Una cella che inizia con `=`, `+`, `-` o `@` viene considerata testo.
- **Al massimo 5000 righe per file**: oltre, il file viene rifiutato con il messaggio di dividerlo.

## Controlli prima dell'invio (messaggi in italiano, riga per riga)

Codice mancante, ripetuto o non valido · descrizione o unità mancante o sconosciuta · quantità negativa, non numerica, ambigua o con troppi decimali · magazzino diverso da quello scelto · sottocategoria senza categoria · livello dell'ubicazione mancante (es. livello 3 senza livello 2) o vuoto nel percorso · più di 6 livelli · codice dell'inventario che non esiste · articolo che ha già movimenti in quel magazzino · **ubicazioni quasi uguali** («Scaffale A» e «Scafale A») · più di 5000 righe.

Se c'è anche un solo errore **non si importa niente**. Il pulsante «Scarica errori» salva `errori-import.csv` (file, riga, codice, errore) per correggere in Excel.

## Ubicazioni nuove

Le ubicazioni che non esistono, a qualsiasi livello, **vengono create** dall'import. L'anteprima le elenca prima dell'invio con il percorso completo e il livello («3 ubicazioni nuove verranno create in …»: `Scaffale 1` (livello 1), `Scaffale 1 › Piano 2` (livello 2), `Scaffale 1 › Piano 2 › Posizione C` (livello 3), con il numero di articoli che finiscono lì o più in basso). I livelli già presenti nel magazzino non sono elencati.

Due modelli in `docs/modelli/` (scaricabili anche dalla pagina di import): `modello-articoli.csv` con le colonne `livello 1` … `livello 6`, `modello-articoli-percorso.csv` con la colonna `percorso ubicazione`. I file vecchi con `ubicazione` e `sotto-ubicazione` restano validi. Se un nome è sbagliato correggi il file prima di importare: una volta creata, un'ubicazione si rinomina in Impostazioni › Magazzino, ma i movimenti restano.

## L'invio

- Tutto o niente: una sola operazione, tutte le righe o nessuna.
- Inviare **due volte lo stesso file** non raddoppia le quantità (stessa chiave: la seconda volta compare «Inventario iniziale già registrato … nulla di nuovo»). Un file con quantità diverse sullo stesso magazzino viene rifiutato.
- Prima dei dati veri: **prova generale su un progetto di prova** con i file finti (`tests/fixtures/inventario-finto-*.csv`) — vedi `docs/primo-giorno.md`. Sul progetto vero non c'è modo di annullare.
