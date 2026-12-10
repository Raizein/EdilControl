---
name: role-based-navigation
description: Architettura informativa e navigazione per ruolo di EDILCONTROL (titolare, capocantiere, operaio). Usala quando si aggiungono pagine, voci di menu, bottom navigation, breadcrumb o si cambia la home di un ruolo.
---

# Navigazione per ruolo

## Obiettivo
Ogni ruolo vede solo ciò che gli serve, raggruppato in modo stabile: direzione separata dall'operatività.

## Fonte di verità
- Gruppi e voci: `src/config/navigation.ts` (`NAV_GROUPS`, `MOBILE_NAV`, `SEGMENT_LABELS`).
- Visibilità: campo `permission` (vedi `src/lib/permissions/index.ts`) e, se serve, `roles`.
- Rendering: `src/components/layout/sidebar-nav.tsx` (desktop e drawer), bottom nav in `src/components/layout/app-shell.tsx`.
- Home per ruolo: `src/components/dashboard/dashboard-switch.tsx`.

## Struttura dei gruppi
Menu raggruppato per flusso di lavoro (titolare e capocantiere vedono le voci consentite dai permessi):

| Gruppo | Voci |
|---|---|
| Operatività | Panoramica (capocantiere: Home), Cantieri (capocantiere: I miei cantieri), Attività, Rapportini, Lavori degli operai (contatore da verificare), Segnalazioni |
| Materiali | Richieste materiali, Magazzino, Acquisti e ordini, Fornitori |
| Risorse | Personale, Mezzi e attrezzature, Archivio documentale, Scadenze |
| Direzione (capocantiere: Strumenti) | Report e statistiche, Costi e contabilità, Assistente digitale |
| Azienda (capocantiere: Account) | Notifiche (contatore non lette), Profilo (solo capocantiere), Impostazioni, Gestione utenti |
| Il mio lavoro (operaio) | Home, Le mie attività, I miei lavori (contatore da correggere), Il mio cantiere, Segnalazioni, Assistente digitale |
| Account (operaio) | Notifiche, Profilo |

L'operaio ha anche il pulsante "Registra lavoro" in cima al menu.

Bottom nav mobile (max 5, sempre con etichetta, scelte per frequenza d'uso):
- Titolare: Home, Cantieri, Richieste, Lavori (contatore), Altro (apre il menu completo).
- Capocantiere: Home, Attività, Lavori (contatore), Rapportini, Altro.
- Operaio: Home, Attività, Registra (al centro, in evidenza), I miei lavori (contatore), Altro.

Breadcrumb: `SEGMENT_LABELS` più `SEGMENT_LABELS_BY_ROLE` (le stesse parole del menu di quel ruolo).

## Regole operative
1. Un gruppo senza voci visibili non si mostra.
2. Una voce visibile deve portare a una pagina che il ruolo può usare (niente "Accesso negato" dal menu).
3. Etichette brevi, sostantivi, in italiano; titolo del gruppo in maiuscoletto.
4. La voce attiva è indicata con colore + barra ambra + `aria-current="page"`.
5. Nuove pagine: aggiungi l'etichetta in `SEGMENT_LABELS` (e in `SEGMENT_LABELS_BY_ROLE` se il menu del ruolo usa parole diverse).
6. Le home iniziano con la coda "Da gestire" (`AttentionList`): ogni voce porta all'elenco già filtrato.

## Checklist
- [ ] Per ciascun ruolo demo (Simulazione ruolo) ogni voce apre una pagina utilizzabile.
- [ ] Bottom nav ≤ 5 voci, area tocco ≥ 48px, safe area rispettata.
- [ ] Breadcrumb corretto su pagine di dettaglio e modifica.

## Esempi
`{ href: "/scadenze", label: "Scadenze", icon: CalendarClock, permission: "documents.view" }`

## Criteri di qualità
Il menu del titolare ha ≤ 5 gruppi; quello dell'operaio ≤ 6 voci in totale.

## Errori da evitare
- Nascondere una voce solo graficamente lasciando la pagina raggiungibile senza controlli.
- Duplicare la stessa destinazione in due gruppi.
- Rimuovere moduli esistenti per "semplificare": si raggruppano, non si cancellano.
