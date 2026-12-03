---
name: frontend-regression-testing
description: Procedura di verifica delle regressioni di EDILCONTROL (test di dominio vitest, controlli npm, verifica nel browser per ruolo e larghezza). Usala dopo ogni modifica a componenti, navigazione, store o servizi, e prima di proporre un commit.
---

# Test di regressione frontend

## Obiettivo
Nessuna modifica grafica o di navigazione deve rompere i flussi di business. Non dichiarare test non eseguiti; il semplice rendering non è una verifica funzionale.

## Comandi
```
npm run typecheck
npm run lint
npm test          # vitest: tests/*.test.ts
npm run db:verify # verifica SQL su PGlite (non tocca Supabase)
npm run build
```

## Invarianti da proteggere (coperti in `tests/flows.test.ts`)
- Giacenza mai negativa; consumo oltre giacenza rifiutato.
- Scarico da rapportino idempotente (`report:{id}:line:{lineId}`); rettifica = solo movimento differenziale.
- Approvazione richiesta senza movimenti; consegna con un movimento per riga, idempotente.
- Attività: 100% → 80% con stato "In corso" salvato; combinazione incoerente rifiutata.
- Persistenza (LocalStorageRepository) e reset demo.
- Permessi: l'operaio non crea cantieri né aggiorna attività non sue.

## Verifica nel browser (dev server già attivo su :3000)
1. Ruoli: cambia ruolo con "Simulazione ruolo" (Titolare Marco, Capocantiere Luca, Operaio Giuseppe).
2. Larghezze: 360, 390, 768, 1024, 1366, 1920. Controllo overflow:
   `document.documentElement.scrollWidth === document.documentElement.clientWidth`.
3. Per ogni ruolo: home, voci del menu, bottom nav, ricerca (Ctrl+K, frecce, Invio, ESC).
4. Flussi: rapportino con 5 sacchi CEM-001 (giacenza −5, un movimento), rettifica 5→3, richiesta approva (nessun movimento) e consegna (doppio clic = una consegna), attività 100→80 + refresh.
5. Leggi lo stato reale da `localStorage["edilcontrol:db"]`, non solo il testo a schermo.
6. Messaggi: un toast di successo solo se l'operazione è riuscita (controlla anche il caso di errore).
7. Alla fine: "Percorso demo" → "Ripristina dati demo".

## Checklist
- [ ] 5 comandi npm verdi.
- [ ] Nessun errore nuovo in console.
- [ ] Tre ruoli × sei larghezze senza overflow.
- [ ] Invarianti di magazzino confermati dai dati salvati.

## Esempi
Dato atteso dopo il rapportino demo: `movements.length` 68 → 69, giacenza CEM-001 magazzino centrale 125 → 120.

## Criteri di qualità
Ogni risultato riportato all'utente corrisponde a un comando o a una lettura reale.

## Errori da evitare
- Considerare un toast come prova del salvataggio.
- Testare solo come titolare.
- Lasciare i dati demo modificati dopo i test.
