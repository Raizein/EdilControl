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
| Gruppo | Voci |
|---|---|
| Direzione | Panoramica, Cantieri, Report e statistiche, Costi e contabilità |
| Operatività | Rapportini, Attività, Richieste materiali |
| Risorse | Magazzino, Acquisti e ordini, Fornitori, Personale, Mezzi e attrezzature |
| Documenti | Archivio documentale, Scadenze |
| Azienda | Notifiche, Impostazioni, Gestione utenti, Assistente (pianificato) |

Bottom nav mobile (max 5, con etichetta):
- Titolare: Home, Cantieri, Richieste, Magazzino, Altro (apre il menu).
- Capocantiere: Home, Cantiere, Rapportini, Richieste, Altro.
- Operaio: Home, Cantiere, Attività, Segnalazioni, Profilo.

## Regole operative
1. Un gruppo senza voci visibili non si mostra.
2. Una voce visibile deve portare a una pagina che il ruolo può usare (niente "Accesso negato" dal menu).
3. Etichette brevi, sostantivi, in italiano; titolo del gruppo in maiuscoletto.
4. La voce attiva è indicata con colore + barra ambra + `aria-current="page"`.
5. Nuove pagine: aggiungi l'etichetta in `SEGMENT_LABELS` per il breadcrumb.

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
