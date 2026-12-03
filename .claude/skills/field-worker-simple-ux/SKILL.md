---
name: field-worker-simple-ux
description: Regole UX per l'operaio di cantiere in EDILCONTROL (ruolo "operaio", smartphone, poca dimestichezza con i gestionali). Usala quando si progetta o modifica la home operaio, il percorso "Registra lavoro", i materiali utilizzati, le foto, le segnalazioni o qualsiasi schermata che l'operaio vede.
---

# Operaio: interfaccia semplice

## Obiettivo
L'operaio deve registrare il lavoro del giorno in meno di due minuti, con il telefono in una mano, senza conoscere termini gestionali. EDILCONTROL diventerà PWA e poi app nativa (Capacitor): progetta già per modalità standalone, verticale, safe area e fotocamera.

## Regole operative
1. **Una cosa per schermata.** Percorsi a passi con barra "Passo 2 di 5" e pulsanti grandi "Avanti" / "Indietro" fissati in basso.
2. **Precompila tutto ciò che si sa**: data di oggi, cantiere assegnato (`employee.siteId`), l'operaio stesso con 8 ore, meteo "sereno", magazzino principale.
3. **Linguaggio semplice**: "Materiali utilizzati" (non "scarico"), "Invia il lavoro di oggi" (non "submit"), "Il lavoro è stato inviato" (non "operazione completata").
4. **Pulsanti ≥ 48px di altezza** (minimo 44×44), icona + etichetta, spaziatura ≥ 8px.
5. **Validazione al momento giusto**: mai errori prima che l'utente abbia toccato il campo o premuto "Avanti"/"Invia". Messaggio vicino al campo, in italiano semplice, che dice cosa fare.
6. **Conferma prima di inviare**: riepilogo leggibile; dopo l'invio schermata di esito chiara (successo o errore con cosa fare).
7. **Foto**: `<input type="file" accept="image/*" capture="environment">` per aprire la fotocamera, anteprima, pulsante "Rimuovi" grande, stato di caricamento.
8. **Permessi reali**: usa solo azioni di dominio già consentite all'operaio (`src/lib/permissions/index.ts`), mai scorciatoie che le aggirino.
9. **Safe area**: barre fisse con `pb-[env(safe-area-inset-bottom)]`, altezza schermo `min-h-dvh`, niente contenuti sotto la bottom nav.

## Checklist
- [ ] La home mostra: saluto e nome, cantiere, data, attività principale, 4 grandi pulsanti.
- [ ] Bottom nav ≤ 5 voci con etichetta.
- [ ] Nessuna tabella o grafico nella home operaio.
- [ ] Il percorso "Registra lavoro" non chiede campi inutili (temperatura, incidenti solo se serve).
- [ ] Ogni esito ha un messaggio comprensibile; nessun successo se `res.ok === false`.
- [ ] Funziona a 360px in verticale senza scroll orizzontale.

## Esempi
- Pulsante home: icona 28px + "Registra lavoro" + sottotitolo "Cosa hai fatto oggi".
- Errore: "Scrivi cosa hai fatto oggi" invece di "works.0.description: required".
- Esito: "Il lavoro di oggi è stato inviato a Luca Moretti" + pulsante "Torna alla home".

## Criteri di qualità
Un utente che usa poco il telefono completa: apri cantiere → capisci il lavoro → segna attività → materiali → foto → invia → capisci che è andato a buon fine, senza aiuto.

## Errori da evitare
- Mostrare la dashboard del titolare in versione ridotta.
- Menu a tendina minuscoli, icone senza testo, sigle (RAP, SKU) come informazione principale.
- Errori rossi appena si apre il modulo.
- Chiedere il magazzino di prelievo quando ne esiste uno solo ragionevole.
