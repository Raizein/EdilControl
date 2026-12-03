import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Tone } from "@/config/labels";

/** Colore dell'icona: neutro di default, semantico solo quando il dato richiede attenzione. */
const ICON_TONE: Record<Tone, string> = {
  neutral: "text-muted-foreground",
  info: "text-info",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
  amber: "text-[#94600f]",
  navy: "text-muted-foreground",
};

const VALUE_TONE: Partial<Record<Tone, string>> = {
  warning: "text-warning",
  danger: "text-danger",
};

/**
 * Indicatore numerico. Gerarchia: etichetta → valore (26px) → nota.
 * `emphasis` segnala il dato che richiede un'azione (bordo sinistro ambra, uno per vista).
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
  const body = (
    <div
      className={cn(
        "group relative flex h-full flex-col justify-between gap-2 rounded-lg border bg-card px-4 py-3.5 transition-colors",
        href && "hover:border-navy/30",
        emphasis && "border-l-[3px] border-l-amber",
      )}
    >
      <div className="flex items-center gap-2">
        <Icon className={cn("size-4 shrink-0", ICON_TONE[tone])} aria-hidden />
        <p className="min-w-0 flex-1 text-[0.8125rem] leading-tight font-medium text-muted-foreground-strong">{label}</p>
        {href && <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />}
      </div>
      <div>
        <p className={cn("tabular text-[1.625rem] leading-8 font-semibold tracking-tight text-navy", VALUE_TONE[tone])}>{value}</p>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
  return href ? (
    <Link href={href} className="block h-full rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
      {body}
    </Link>
  ) : (
    body
  );
}
