# DDT: ricevimento, reso al fornitore, emissione (migrazione 0025)

> **Riferimenti normativi da far validare al commercialista**: DPR 472/1996 art. 1 (documento di trasporto,
> contenuto minimo, numerazione progressiva) e DPR 441/1997 (presunzioni di cessione e acquisto, resi). Il modulo
> stampa «Documento di Trasporto (D.P.R. 14 Agosto 1996, n. 472)» come nel modello aziendale: è un'ipotesi da
> confermare, non un parere.

## Cosa fa
- **DDT in entrata** (numero e data del fornitore): si registra insieme al ricevimento merce dall'ordine
  (`receive_purchase_order_ddt`) oppure dopo, per i ricevimenti elencati come **«DDT non registrato»**
  (`register_incoming_ddt`). Allegato facoltativo (PDF o foto ridimensionata) nel bucket privato `documents`,
  percorso `{organizzazione}/ddt/{anno}/{uuid}.{pdf|jpg}`, letto con URL firmati di 60 secondi.
  Unico per (fornitore, numero, anno): «1234/A» e «1234 / a» sono lo stesso numero.
- **Reso al fornitore** (`return_to_supplier`, solo online): dal DDT in entrata o dal ricevimento. In una sola
  transazione scarica la giacenza (operazione `reso_fornitore` con `register_stock_operation`, quindi
  `_post_movement`) ed emette il DDT in uscita numerato, collegato al DDT di arrivo. Per riga si restituisce al
  massimo «ricevuto − già reso». Nasce la nota di credito «in attesa».
- **DDT generico** (`save_ddt_draft` → `issue_ddt`): bozza modificabile, poi emissione. **Non modifica il
  magazzino**: l'app lo dice e chiede una conferma esplicita, registrata nell'audit.
- **Annullamento** (`cancel_ddt`): un DDT emesso non si modifica e non si cancella. Si annulla con un motivo e
  tiene il suo numero. Per un reso l'annullamento significa «la merce non è partita»: si registra una **rettifica
  in aumento** nello stesso magazzino (movimento compensativo, il registro resta immutabile) e la nota di credito
  passa a «non dovuta». Con nota di credito già ricevuta l'annullamento è rifiutato.
- Mittente e destinatario sono testo libero nel modulo (ragione sociale, indirizzo, P.IVA / C.F. e luogo facoltativi),
  precompilati dall'azienda (Impostazioni › Azienda) e, per il reso, dal fornitore dell'ordine.
- Il campo «P.IVA / C.F.» accetta la partita IVA oppure il codice fiscale: al massimo 20 caratteri, solo lettere
  maiuscole e cifre, nessun controllo della cifra di controllo. Il modulo converte in maiuscolo e toglie spazi e
  simboli mentre si scrive. Dalle anagrafiche (azienda, fornitore) si copia senza spazi, punti, trattini e barre,
  ignorando il testo tra parentesi; se il valore non è valido il campo resta vuoto da compilare. Il mittente proposto
  usa la P.IVA dell'azienda, altrimenti il codice fiscale. In stampa compare come «P.IVA / C.F.:» solo se compilato.
- All'emissione mittente e destinatario si copiano nel DDT e non cambiano più. Suggerimenti (compilano tutto il
  riquadro, P.IVA / C.F. compresa): valori già usati nei DDT dell'organizzazione, dal più recente, senza doppioni
  (maiuscole e spazi non contano), massimo 10; per il mittente prima l'azienda.
- Tutto è **solo del titolare**: capocantiere e operaio non vedono DDT, suggerimenti né allegati.

## Numerazione
- DDT in uscita: intero 1, 2, 3… per serie e anno; si riparte da 1 a ogni anno. L'anno è quello della data del
  documento a Roma (Europe/Rome): un DDT emesso il 1° gennaio alle 00:10 è del nuovo anno anche se in UTC è
  ancora il 31 dicembre.
- Il numero si assegna all'emissione, nella stessa transazione, con il contatore `document_counters`
  (chiave `ddt:U`, una riga per organizzazione e anno) e il lock consultivo `ddt:<organizzazione>`. Se
  l'emissione fallisce dopo aver preso il numero, la transazione annulla anche l'incremento: nessun buco, nessun
  doppione. Un DDT annullato tiene il numero.
- Data del documento = data di emissione, presa dal server dopo il lock (non modificabile, nessuna retrodatazione).
- Visualizzazione: «N del gg/mm/aaaa»; nei riferimenti «N/AAAA».
- **Serie**: oggi una sola, `U`. Per aggiungerne altre in futuro: una riga in `ddt_series` e la serie nel
  modulo. Il contatore è già per serie (`ddt:<serie>`) e l'unicità del numero include la serie: i numeri
  esistenti e i vincoli non cambiano.

### Partenza da un numero già usato (solo se lo chiede il commercialista)
Di norma si parte da 1 anche nel 2026. Se il commercialista chiede di **continuare** una numerazione già usata
nell'anno (per esempio l'ultimo DDT emesso a mano è il n. 57), il contatore si imposta **una volta, prima del
primo DDT emesso con l'app**, dall'SQL Editor di Supabase. Sostituire i tre valori in cima: la query si rifiuta
se esistono già DDT emessi in quell'anno o se il contatore esiste già (non sovrascrive nulla). Il primo DDT
emesso dopo avrà il numero successivo (57 → 58). Non esiste un campo nell'app, di proposito.

<!-- sql:contatore-iniziale -->
```sql
do $$
declare
  v_org  uuid    := '00000000-0000-0000-0000-000000000000';  -- id dell'organizzazione (tabella organizations)
  v_year integer := 2026;                                    -- anno
  v_last integer := 57;                                      -- ultimo numero già emesso a mano
begin
  perform pg_advisory_xact_lock(hashtext('ddt:' || v_org::text));
  if not exists (select 1 from public.organizations where id = v_org) then
    raise exception 'Organizzazione % inesistente: nulla è stato modificato', v_org;
  end if;
  if v_last < 1 then
    raise exception 'Ultimo numero non valido: nulla è stato modificato';
  end if;
  if exists (select 1 from public.ddt_documents
              where organization_id = v_org and direction = 'uscita' and series = 'U' and year = v_year and number is not null) then
    raise exception 'Ci sono già DDT emessi nel %: contatore non modificato', v_year;
  end if;
  if exists (select 1 from public.document_counters where organization_id = v_org and key = 'ddt:U' and year = v_year) then
    raise exception 'Il contatore DDT del % esiste già: contatore non modificato', v_year;
  end if;
  insert into public.document_counters (organization_id, key, year, value) values (v_org, 'ddt:U', v_year, v_last);
end $$;
```

`npm run db:verify` esegue questa stessa query (letta da questo file) su un'organizzazione di prova: ultimo = 57
→ primo DDT 58; seconda esecuzione rifiutata; con un DDT già emesso rifiutata.

## Stampa
`/ddt/[id]/stampa`: A4, «Stampa / Salva come PDF» del browser, nessuna libreria. Riproduce il modello aziendale
(Arial, blu `#2B6CB0`, margini 10 mm). Logo e dati dell'azienda vengono da Impostazioni › Azienda (il logo
compare solo se caricato). Peso e luogo di destinazione restano nei dati ma non si stampano. Oltre le righe che
stanno nella pagina, il DDT continua su altre pagine con intestazione e testata della tabella ripetute
(«Pag. 2 di 3»); trasporto e firme solo sull'ultima.

## Rafforzamento da fare dopo il rilascio
- **Togliere ai client l'esecuzione della vecchia `receive_purchase_order`** (`revoke execute … from
  authenticated`), quando nessun browser usa più la versione precedente dell'app: oggi resta eseguibile per
  compatibilità e può registrare ricevimenti senza DDT, che l'app elenca come «DDT non registrato».
  `receive_purchase_order_ddt` la chiama come proprietario e continuerà a funzionare.
- File caricati ma non collegati (caricamento riuscito, registrazione fallita): restano nel bucket. Il titolare
  può cancellarli (non sono collegati); una pulizia periodica è un intervento a parte.
- Valutare se una nota di credito ricevuta debba avere un allegato obbligatorio.

## Rollback
`docs/rollback/0025_ddt.sql`: si rifiuta se esiste almeno un DDT, una nota di credito, una serie, un contatore
`ddt:%`, un logo o dati dell'azienda nelle colonne nuove. Altrimenti torna alla 0023/0024 senza perdite.

## Collaudo su Supabase reale (non verificabile in PGlite/PostgreSQL 16 locale)
1. Applicare la 0025 dopo la 0024 (`20261217000025_ddt.sql`); `npm run db:types` è già allineato.
2. Titolare: Impostazioni › Azienda › Modifica, caricare un logo PNG: il file compare in Storage in
   `documents/{org}/azienda/`; la stampa del DDT lo mostra (URL firmato, 60 s).
3. Ricevimento di un ordine con numero, data e foto del DDT: file in `documents/{org}/ddt/{anno}/`, foto ridotta
   (lato lungo 1600 px). «Vedi allegato» apre un URL firmato che scade dopo 60 secondi.
4. Con un capocantiere: nessuna voce «Documenti di trasporto», nessun DDT letto, `select` su
   `storage.objects` della cartella `ddt/` vuota; con il titolare di un'altra azienda: nessun allegato visibile.
5. Reso da un DDT in entrata: operazione `reso_fornitore` in Magazzino, DDT 1 dell'anno, stampa A4 da Chrome,
   Safari e Firefox con «Salva come PDF» (margini nessuno, scala 100 %), poi su carta.
6. Annullamento del reso: rettifica in aumento visibile nei movimenti, nota di credito «non dovuta».
