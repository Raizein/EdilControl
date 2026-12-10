---
name: accessibility-and-mobile-ux
description: Accessibilità (obiettivo WCAG 2.2 AA) e UX mobile/standalone di EDILCONTROL. Usala quando si modificano colori, testi, pulsanti, form, dialog, layout responsive, barre fisse o qualsiasi interazione touch e da tastiera.
---

# Accessibilità e mobile

## Obiettivo
Utilizzabile da tastiera, con lettori di schermo, in pieno sole sul telefono e come app installata (PWA → Capacitor).

## Regole operative
1. **Contrasto**: testo normale ≥ 4.5:1, testo grande e icone informative ≥ 3:1. `muted-foreground` (#64748B) solo su bianco o #F5F6F8 per testo ≥ 12px. Testo su ambra: sempre `text-navy`.
2. **Dimensioni testo**: informazioni mai sotto 12px (`text-xs`); 11px solo per etichette maiuscole di gruppo.
3. **Aree tocco**: ≥ 24×24 obbligatorio (2.5.8), ≥ 44×44 per i comandi principali su mobile.
4. **Focus**: `focus-visible:ring-[3px] ring-ring/50` sempre visibile; ordine logico; nessun `outline-none` senza alternativa.
5. **Form**: etichetta visibile collegata (`htmlFor`/`id`), errore collegato con `aria-describedby` e `aria-invalid`, riepilogo errori con `role="alert"` all'invio. Nessun errore prematuro.
6. **Stato** sempre con testo o icona, non solo colore.
7. **Feedback**: toast in live region (sonner), ma l'esito importante va anche nella pagina.
8. **Movimento**: rispetta `prefers-reduced-motion` (`motion-reduce:transition-none`).
9. **Mobile/standalone**: `min-h-dvh`; barre fisse con `env(safe-area-inset-bottom)` e header con `env(safe-area-inset-top)`; `viewport-fit=cover`; niente hover come unico modo per scoprire azioni; orientamento verticale come riferimento.
10. **Landmark**: skip link a `#contenuto`, `<nav aria-label>`, un solo `<h1>` per pagina, `aria-current="page"` sulla voce attiva.

## Checklist
- [ ] Tab attraverso header, menu e contenuto: focus visibile ovunque.
- [ ] Dialog: focus intrappolato, ESC chiude, titolo annunciato.
- [ ] 360/390/768/1024/1366/1920 px: nessun overflow orizzontale (`scrollWidth === clientWidth`).
- [ ] Pulsanti della bottom nav ≥ 48px di altezza.
- [ ] Errori dei form annunciati e collegati al campo.

## Esempi
```tsx
<nav aria-label="Navigazione rapida" className="fixed inset-x-0 bottom-0 pb-[env(safe-area-inset-bottom)]">
```

## Criteri di qualità
Nessuna violazione di contrasto nei testi informativi; tutti i flussi principali completabili solo da tastiera.

## Errori da evitare
- `text-[0.65rem]` per informazioni utili.
- Icone-pulsante senza `aria-label`.
- Colore come unico indicatore di ritardo o errore.
- Barre fisse che coprono l'ultimo pulsante del form.
