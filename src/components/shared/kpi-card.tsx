import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Tone } from "@/config/labels";
import { TONE_TEXT } from "./status-badge";

const VALUE_TONE: Partial<Record<Tone, string>> = {
  warning: "text-warning",
  danger: "text-danger",
};

/**
 * Indicatore numerico. Gerarchia: etichetta → valore → nota.
 * Il tono colora icona e valore solo quando il dato richiede attenzione (e lo dice anche a parole
 * per i lettori di schermo). `emphasis` = il dato su cui agire (bordo sinistro ambra, uno per vista).
 */
export function KpiCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "navy",
  href,
  emphasis,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon: LucideIcon;
  tone?: Tone;
  href?: string;
  emphasis?: boolean;
}) {
  const attention = tone === "warning" || tone === "danger";
  const body = (
    <div
      className={cn(
        "relative flex h-full flex-col justify-between gap-2.5 overflow-hidden rounded-lg border bg-card px-4 py-3.5 shadow-xs transition-colors motion-reduce:transition-none md:px-5 md:py-4",
        href && "group-hover:border-navy/25 group-hover:bg-surface-subtle",
        emphasis && "before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-amber",
      )}
    >
      <div className="flex items-center gap-2">
        <Icon className={cn("size-4 shrink-0", tone === "navy" ? "text-muted-foreground" : TONE_TEXT[tone])} aria-hidden />
        <p className="min-w-0 flex-1 text-[0.8125rem] leading-tight font-medium text-muted-foreground-strong">{label}</p>
        {href && (
          <ChevronRight
            className="size-4 shrink-0 text-muted-foreground opacity-60 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
            aria-hidden
          />
        )}
      </div>
      <div>
        <p className={cn("text-kpi text-navy", VALUE_TONE[tone])}>
          {attention && <span className="sr-only">Attenzione: </span>}
          {value}
        </p>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
  return href ? (
    <Link href={href} className="group block h-full rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
      {body}
    </Link>
  ) : (
    body
  );
}
