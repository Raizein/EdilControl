# Proposta — Giacenza presso il cantiere e doppi scarichi

Stato: **proposta da approvare**. Niente di questo documento è implementato nello schema
Supabase; nel branch `feat/edilcontrol-warehouse-management` ci sono solo gli avvisi descritti
al punto 2.

## 1. Perché oggi il doppio scarico non si può escludere

Il registro ha un solo tipo di uscita verso un cantiere, `scarico_cantiere`, che significa due
cose diverse secondo l'origine:

| Origine (`sourceType`) | Significato reale |
|---|---|
| `richiesta` (consegna di una richiesta) | materiale **portato** in cantiere, non ancora usato |
| `manuale` («Scarico per cantiere») | di solito portato in cantiere; a volte usato subito |
| `consumo` («Registra consumo») | preso dal magazzino e **usato** |
| `rapportino` (riga «Dal magazzino») | preso dal magazzino e **usato** |

L'uso del materiale già consegnato si dichiara solo con le righe di rapportino «Già presente
in cantiere», che non creano movimenti. Non esiste quindi una giacenza del cantiere: se 40
sacchi vengono consegnati con una richiesta e poi il rapportino li indica «Dal magazzino», il
magazzino scende di 80 e nessun dato permette di dire con certezza che erano gli stessi 40.

## 2. Cosa c'è oggi nel branch

### Protezioni effettive (bloccano)

- Chiave di idempotenza su ogni movimento: doppio clic o reinvio non creano un secondo movimento.
- Consegna di una richiesta entro il residuo (approvato − consegnato − chiuso).
- Reinvio del rapportino: si registra solo la differenza rispetto a quanto già scaricato.
- Un lavoro registrato dall'operaio entra in un solo rapportino; la sua conferma non scarica nulla.
- Reso dal cantiere non oltre quanto uscito verso quel cantiere.
- Righe duplicate nella stessa consegna o nello stesso ricevimento rifiutate.

### Avvisi (non bloccano, `src/features/reports/direct-unload-check.ts`)

| Dove | Cosa segnala |
|---|---|
| Rapportino, riga «Dal magazzino» | «Registra consumo» dello stesso articolo, cantiere e giorno; materiale consegnato al cantiere (richieste e scarichi manuali, meno resi) non ancora indicato come usato con «Già presente in cantiere» |
| Registra consumo | stesso saldo «consegnato e non dichiarato usato»; rapportini di oggi che indicano già l'articolo «Dal magazzino» |
| Scarico manuale per cantiere | richiesta approvata dello stesso articolo ancora da consegnare a quel cantiere |
| Consegna di una richiesta | scarichi manuali o «Registra consumo» dello stesso articolo verso il cantiere dalla data della richiesta |

Limiti: il saldo «consegnato e non dichiarato usato» è una stima. Non conosce sfridi, materiale
spostato tra cantieri, usi non dichiarati nel rapportino; può restare positivo a lungo e
generare avvisi su materiale in realtà finito. Per questo resta un avviso.

## 3. Modello proposto: il cantiere come ubicazione del registro

Nessuna seconda fonte della verità: la giacenza del cantiere è derivata dagli stessi movimenti,
come quella dei magazzini.

1. **Ubicazione.** Ogni movimento ha origine e destinazione tra magazzini **o cantieri**
   (`from_site_id`, `to_site_id` accanto a `from_warehouse_id`, `to_warehouse_id`).
2. **Tipi di movimento.**
   - `consegna_cantiere`: magazzino → cantiere (consegna di richiesta, scarico manuale).
   - `consumo_cantiere`: cantiere → consumato (righe di rapportino, «Registra consumo»).
   - `reso_cantiere`: cantiere → magazzino.
   - `trasferimento_cantieri`: cantiere → cantiere.
   - `rettifica_cantiere`: differenza da conta fisica in cantiere (con causale obbligatoria).
3. **Regola.** Si consuma solo dalla giacenza del cantiere. Una riga di rapportino o un «Registra
   consumo» con giacenza di cantiere insufficiente propone, nella stessa operazione atomica,
   «consegna dal magazzino + consumo» (due movimenti con chiavi derivate dalla stessa
   `operationKey`). Il materiale consegnato e poi usato non tocca più il magazzino due volte:
   il secondo passaggio scala la giacenza del cantiere, non quella del magazzino.
4. **Controllo reale.** Un consumo non può superare la giacenza del cantiere (come oggi per i
   magazzini). Il doppio scarico diventa visibile come eccedenza di giacenza in cantiere, da
   chiudere con un reso o una rettifica dopo la conta.
5. **Viste.** Scheda cantiere «Materiale in cantiere» (quantità per articolo, senza costi per
   chi non ha `costs.view`); nel rapportino la provenienza predefinita è «Dal cantiere» quando
   c'è giacenza; chiusura del cantiere con resi o rettifiche fino a giacenza zero.
6. **Permessi.** Titolare: tutti i cantieri. Capocantiere: i cantieri che segue. Operaio:
   il proprio cantiere, solo quantità.

### Migrazione dei dati esistenti

- `scarico_cantiere` da `richiesta` o `manuale` → `consegna_cantiere`.
- `scarico_cantiere` da `consumo` o `rapportino` → coppia `consegna_cantiere` + `consumo_cantiere`
  con la stessa data.
- Righe di rapportino «Già presente in cantiere» già inviate → `consumo_cantiere`. Dove la
  giacenza ricostruita andrebbe sotto zero serve una rettifica di apertura, da rivedere a mano.

### Cosa richiede (non fatto in questo branch)

Migrazioni SQL, aggiornamento delle funzioni `SECURITY DEFINER` e delle policy RLS, nuovi tipi di
movimento nei vincoli `check`, test PGlite (`npm run db:verify`). Decisioni da prendere:

1. Lo «Scarico per cantiere» manuale va sempre trattato come consegna?
2. «Registra consumo» resta un'azione separata o diventa una riga del rapportino del giorno?
3. Serve la conta fisica periodica in cantiere, e chi la può registrare?

## 4. Chiusura dei residui: allineamento dello schema SQL

La chiusura esplicita dei residui di richieste e ordini consegnati in parte esiste **solo nel
modello demo locale** (campi facoltativi, nessuna migrazione dello schema demo):

- `MaterialRequestItem.quantityClosed`, `PurchaseOrderItem.quantityClosed`;
- `MaterialRequest.closures`, `PurchaseOrder.closures` (data, autore, motivo, righe);
- stati `chiusa` (richiesta) e `chiuso` (ordine).

Lo schema Supabase non li conosce: i vincoli `check` sugli stati li rifiuterebbero. Prima di
collegare richieste e ordini a Supabase servono: colonne `quantity_closed`, tabella delle
chiusure, nuovi valori di stato e le stesse regole nelle funzioni (residuo = approvato −
consegnato − chiuso; ordinato − ricevuto − chiuso).
