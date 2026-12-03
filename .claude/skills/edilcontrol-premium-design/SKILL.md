---
name: edilcontrol-premium-design
description: Design system e linee guida visive di EDILCONTROL (SaaS B2B per imprese edili). Usala prima di creare o modificare pagine, dashboard, tabelle, card, KPI, badge, dialog o qualsiasi stile in src/components o src/app/globals.css.
---

# EDILCONTROL — Premium design

## Obiettivo
Un gestionale enterprise sobrio, editoriale e industriale: si deve capire in pochi secondi cosa richiede attenzione. Nessun aspetto "template generato".

## Token (fonte unica: `src/app/globals.css`)
| Ruolo | Token Tailwind | Valore |
|---|---|---|
| Navy (brand, testo forte, sidebar) | `navy` | #172638 |
| Navy secondario (hover sidebar, grafici) | `navy-2` | #24384D |
| Ambra (accento, stato attivo, attenzione) | `amber` | #D99A36 |
| Sfondo app | `background` | #F5F6F8 |
| Superfici | `card` / `white` | #FFFFFF |
| Testo | `foreground` | #1F2937 |
| Testo secondario | `muted-foreground` | #64748B |
| Semantici | `success`, `warning`, `danger`, `info` + varianti `-soft` | vedi globals.css |

Regole:
- Mai colori esadecimali sparsi nei componenti: usa i token (eccezione: `accent-[#172638]` su `input[type=range]`).
- L'ambra è un accento: indicatore di voce attiva, singolo dettaglio, bordo di enfasi. Mai come sfondo di grandi superfici; il testo sopra l'ambra è sempre `text-navy`.
- Stato = colore **più** testo o icona (mai solo colore).

## Tipografia
| Elemento | Classi |
|---|---|
| Titolo pagina | `text-xl font-semibold tracking-tight text-navy md:text-2xl` |
| Titolo sezione / card | `text-sm font-semibold text-navy` |
| Etichetta di gruppo (sidebar, sezioni) | `text-[0.6875rem] font-semibold uppercase tracking-[0.08em]` |
| Numero KPI | `text-2xl font-semibold tabular-nums tracking-tight text-navy` |
| Corpo | `text-sm` |
| Didascalie | `text-xs text-muted-foreground` (mai sotto 12px per testo informativo) |
| Numeri in tabella | `tabular-nums text-right` |

## Spaziatura e superfici
- Griglia a passi di 4px; gap tra card `gap-4`, padding card `p-4` (mobile) / `p-5` (desktop).
- Superfici: card bianche con `border` 1px e `rounded-lg`; ombra al massimo `shadow-xs`. Niente gradienti, niente glow.
- Una sola gerarchia di elevazione: sfondo grigio → card bianca → elemento evidenziato (`bg-muted/50`).

## Componenti
- **PageHeader** (`src/components/shared/page-header.tsx`): titolo, descrizione di una riga, azione primaria a destra; azioni secondarie in menu.
- **KpiCard**: etichetta, numero, una riga di contesto, link alla lista filtrata. Toni solo se il valore richiede attenzione.
- **SectionCard**: titolo + azione "Vedi tutto" a destra; contenuto con righe cliccabili.
- **Tabelle** (`DataTable`): header `text-xs font-medium text-muted-foreground`, righe `h-12`, hover `bg-muted/40`, numeri allineati a destra, prima colonna con titolo + sottotitolo.
- **Badge** (`StatusBadge`): pallino + testo, colore semantico tenue.
- **Empty state**: icona sobria, frase che spiega cosa fare, un'azione.

## Checklist prima di consegnare
- [ ] Ogni card ha uno scopo e una destinazione (link o azione).
- [ ] Al massimo una azione primaria per vista.
- [ ] Le situazioni critiche (ritardi, scorte basse, richieste da approvare) stanno sopra i grafici.
- [ ] Nessun testo informativo sotto 12px; contrasto ≥ 4.5:1.
- [ ] Niente overflow orizzontale a 360px.
- [ ] Nessun colore hardcoded nuovo.

## Esempi
Buono: `<KpiCard label="Richieste in attesa" value={2} hint="Da approvare" href="/richieste?stato=in_attesa" tone="warning" />`
Da evitare: card con sfondo ambra pieno, icone colorate in cerchi sfumati su ogni card, tre pulsanti primari affiancati.

## Criteri di qualità
Il titolare trova in 5 secondi: cantieri in ritardo, richieste da approvare, scorte basse. Le pagine sono coerenti tra loro (stessi header, stessi spazi, stessi badge).

## Errori da evitare
- Riempire ogni spazio con grafici decorativi.
- Testi grigio chiaro su grigio.
- Emoji, gradienti, ombre pesanti, angoli molto arrotondati (> `rounded-xl`).
- Mostrare un messaggio di successo senza aver verificato `res.ok`.
