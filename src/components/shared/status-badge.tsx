import { cn } from "@/lib/utils";
import type { LabelDef, Tone } from "@/config/labels";

/** Superficie tenue + testo scuro per ogni tono: contrasto ≥ 4.5:1 su tutte le combinazioni. */
export const TONE_CLASSES: Record<Tone, string> = {
  neutral: "bg-neutral-soft text-neutral-ink ring-border",
  info: "bg-info-soft text-info ring-info/15",
  success: "bg-success-soft text-success ring-success/15",
  warning: "bg-warning-soft text-warning ring-warning/15",
  danger: "bg-danger-soft text-danger ring-danger/15",
  amber: "bg-amber-soft text-amber-ink ring-amber/25",
  navy: "bg-navy-soft text-navy ring-navy/10",
};

/** Colore pieno del tono (pallini, barre, indicatori). */
export const TONE_DOT: Record<Tone, string> = {
  neutral: "bg-muted-foreground/70",
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  amber: "bg-amber",
  navy: "bg-navy",
};

/** Colore del testo/icona del tono su superfici chiare. */
export const TONE_TEXT: Record<Tone, string> = {
  neutral: "text-muted-foreground",
  info: "text-info",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
  amber: "text-amber-ink",
  navy: "text-navy",
};

/**
 * Stato di un record: pallino + testo su fondo tenue. Il colore non è mai l'unico indicatore.
 * Unico linguaggio per gli stati in tutto il prodotto (cantieri, richieste, rapportini, lavori…).
 */
export function StatusBadge({
  def,
  label,
  tone,
  className,
  dot = true,
}: {
  def?: LabelDef;
  label?: string;
  tone?: Tone;
  className?: string;
  dot?: boolean;
}) {
  const t = tone ?? def?.tone ?? "neutral";
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium whitespace-nowrap ring-1 ring-inset",
        TONE_CLASSES[t],
        className,
      )}
    >
      {dot && <span className={cn("size-1.5 rounded-full", TONE_DOT[t])} aria-hidden />}
      {label ?? def?.label}
    </span>
  );
}

/** Contatore numerico (menu, schede, filtri). `strong` = richiede attenzione. */
export function CountBadge({ value, strong, className, label }: { value: number; strong?: boolean; className?: string; label?: string }) {
  return (
    <span
      className={cn(
        "tabular inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs leading-none font-semibold",
        strong ? "bg-amber text-navy" : "bg-neutral-soft text-neutral-ink",
        className,
      )}
    >
      {value}
      {label && <span className="sr-only"> {label}</span>}
    </span>
  );
}
