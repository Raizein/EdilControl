import { cn } from "@/lib/utils";
import type { Tone } from "@/config/labels";
import { TONE_TEXT } from "./status-badge";

/**
 * Mini-statistica (riepiloghi di pagina e di scheda): etichetta e numero.
 * Con `onClick` diventa un filtro attivabile (`aria-pressed`).
 */
export function StatTile({
  label,
  value,
  hint,
  tone,
  pressed,
  onClick,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  /** Colora il numero solo quando il valore richiede attenzione. */
  tone?: Tone;
  pressed?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const content = (
    <>
      <span className="block text-xs font-medium text-muted-foreground-strong">{label}</span>
      <span className={cn("mt-0.5 block text-xl leading-7 font-semibold tracking-tight text-navy tabular", tone && TONE_TEXT[tone])}>{value}</span>
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </>
  );
  const base = "block min-w-0 rounded-lg border bg-card px-3.5 py-2.5 text-left shadow-xs";
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={pressed}
        className={cn(
          base,
          "min-h-11 outline-none hover:border-navy/30 focus-visible:ring-2 focus-visible:ring-ring",
          pressed && "border-navy bg-navy-soft/40 ring-1 ring-navy",
          className,
        )}
      >
        {content}
      </button>
    );
  }
  return <div className={cn(base, className)}>{content}</div>;
}
