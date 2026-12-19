import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Tone } from "@/config/labels";
import { TONE_TEXT } from "./status-badge";

const COLS: Record<number, string> = {
  2: "lg:grid-cols-2",
  3: "lg:grid-cols-3",
  4: "lg:grid-cols-4",
  5: "lg:grid-cols-5",
  6: "lg:grid-cols-6",
};

/**
 * Riga di indicatori di pagina: un'unica superficie divisa da filetti (2 colonne su smartphone,
 * tutte in riga da desktop). Sostituisce le griglie di riquadri separati.
 * Figli: `KpiStripItem`. Su smartphone un ultimo elemento dispari occupa tutta la riga.
 */
export function KpiStrip({ children, cols = 4, className, label }: { children: React.ReactNode; cols?: 2 | 3 | 4 | 5 | 6; className?: string; label?: string }) {
  return (
    <dl
      aria-label={label}
      className={cn(
        "mb-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border shadow-xs md:mb-6",
        "[&>*:last-child:nth-child(odd)]:col-span-2 lg:[&>*:last-child:nth-child(odd)]:col-span-1",
        COLS[cols],
        className,
      )}
    >
      {children}
    </dl>
  );
}

/**
 * Indicatore della riga: etichetta → valore → nota. Il tono colora il valore solo se richiede
 * attenzione (e lo annuncia a parole). Con `href` la cella porta all'elenco filtrato.
 */
export function KpiStripItem({
  label,
  value,
  hint,
  tone,
  href,
  emphasis,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: Tone;
  href?: string;
  /** Il dato su cui agire (filetto ambra in alto): al massimo uno per riga. */
  emphasis?: boolean;
}) {
  const attention = tone === "warning" || tone === "danger";
  // Con `href` il collegamento sta nell'etichetta (<dt>) e copre tutta la cella con ::after:
  // dentro <dl> sono ammessi solo <div>, <dt> e <dd>, non un <a> che li contenga.
  return (
    <div
      className={cn(
        "relative min-w-0 bg-card px-4 py-3.5 md:px-5 md:py-4",
        emphasis && "before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-amber",
        href &&
          "group transition-colors hover:bg-surface-subtle has-[a:focus-visible]:z-10 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring has-[a:focus-visible]:ring-inset motion-reduce:transition-none",
      )}
    >
      <dt className="flex items-center gap-1 text-xs font-medium text-muted-foreground-strong md:text-[0.8125rem]">
        {href ? (
          <Link href={href} className="min-w-0 flex-1 truncate outline-none after:absolute after:inset-0">
            {label}
          </Link>
        ) : (
          <span className="min-w-0 flex-1 truncate">{label}</span>
        )}
        {href && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground opacity-60 group-hover:opacity-100" aria-hidden />}
      </dt>
      <dd className={cn("mt-1 text-[1.375rem] leading-7 font-semibold tracking-[-0.015em] text-navy tabular md:text-kpi", tone && TONE_TEXT[tone])}>
        {attention && <span className="sr-only">Attenzione: </span>}
        {value}
      </dd>
      {hint && <dd className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{hint}</dd>}
    </div>
  );
}
