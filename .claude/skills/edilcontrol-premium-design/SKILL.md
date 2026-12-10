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
- Griglia a passi di 4px; gap tra card `gap-4`, padding card `p-4` (mobile) / `p-5` (desktop); blocchi di pagina `space-y-4 md:space-y-6`.
- Superfici: card bianche con `border` 1px, `rounded-lg` (8px, `--radius: 0.5rem`) e `shadow-xs` (ombra tenue definita in `@theme`). Niente gradienti, niente glow.
- Una sola gerarchia di elevazione: sfondo grigio → card bianca (`shadow-xs`) → pannelli sovrapposti (`shadow-md`/`shadow-lg`).
- Shell: sidebar `w-60` (navy `--sidebar` #142130, etichette `text-sidebar-muted`, voci 32px da desktop e 44px nel drawer); testata, striscia demo e contenuto condividono `max-w-content` (1600px) e i margini `px-3 md:px-6 lg:px-8`. Le pagine non aggiungono wrapper di larghezza.

## Componenti
- **PageHeader** (`shared/page-header.tsx`): titolo, descrizione di una riga, `eyebrow`/`back`/`meta` per i dettagli. Azioni come figli diretti (Fragment): al massimo 1 primaria + 1 secondaria visibili, il resto in **MoreActions** (`shared/more-actions.tsx`, menu ⋯; dialog aperti da `DropdownMenuItem` con `onSelect={(e) => e.preventDefault()}`: alla chiusura del dialog il menu si chiude da solo e il fuoco torna su ⋯; azioni distruttive in fondo, con testo).
- **KpiStrip / KpiStripItem** (`shared/kpi-strip.tsx`): riga di indicatori in un'unica superficie divisa da filetti (2 colonne su smartphone). Usala per i riepiloghi di pagina al posto di riquadri separati. Toni solo se il valore richiede attenzione; `emphasis` (filetto ambra) al massimo uno. La nota (`hint`) va a capo su due righe al massimo.
- **KpiCard**: indicatore singolo con link (home); **StatTile**: filtro rapido cliccabile (`pressed`).
- **FilterBar** (`shared/filters.tsx`): `search` + `activeCount` + `onReset` + `summary` + `resultCount` + `actions`. Su smartphone ricerca + "Filtri (n)" che apre un pannello dal basso con "Mostra N risultati"; da tablet tutto in riga con il riepilogo a destra. Sì/no con **FilterToggle** (`aria-pressed`).
- **SectionCard**: titolo + azione "Vedi tutto" a destra; contenuto con righe cliccabili (`ListGroup`/`ListRow`).
- **Tabelle** (`DataTable`): intestazioni `text-xs font-semibold` in maiuscolo/minuscolo normale, righe `h-12`, hover `bg-surface-subtle`, numeri a destra, prima colonna titolo + sottotitolo, piè con il conteggio. `mobileCard` obbligatorio: su smartphone elenco raggruppato con "Mostra altri" (il conteggio compare solo se l'elenco è parziale). Dentro una `SectionCard` con `contentClassName="p-0"` usa `embedded` (niente doppio bordo). Da 1280 a 1535px la tabella non deve scorrere di lato: prima colonna `max-w-72 2xl:max-w-md`, colonne di dettaglio `hidden 2xl:table-cell` (`className` + `headerClassName`), oppure sezione a tutta larghezza (`2xl:grid-cols-3`).
- **Tabs**: a linea, a tutta larghezza, scorrevoli su smartphone con la scheda attiva sempre in vista.
- **Badge** (`StatusBadge`): pallino + testo, colore semantico tenue.
- **Empty state**: icona sobria, frase che spiega cosa fare, un'azione.
- **Grafici**: `chart-kit.tsx` (HTML, leggero) e `column-chart.tsx` (recharts, solo con `next/dynamic` + `ChartSkeleton`). Palette `SERIES` validata per daltonismo, colore legato all'entità (materiali blu, manodopera verde acqua, spese oro), legenda in alto a sinistra, griglia orizzontale tratteggiata, assi 12px.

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
