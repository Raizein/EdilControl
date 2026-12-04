import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { CheckCircle2, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Tone } from "@/config/labels";
import { TONE_CLASSES } from "./status-badge";

export interface AttentionItem {
  key: string;
  /** Quante cose richiedono attenzione: con 0 la voce non compare. */
  count: number;
  /** Frase breve al plurale/singolare già pronta ("richieste da approvare"). */
  label: string;
  /** Contesto di una riga (cosa fare, entro quando). */
  hint?: string;
  href: string;
  icon: LucideIcon;
  /** danger = blocchi e ritardi; warning = da fare oggi; info = da controllare. */
  tone: Extract<Tone, "danger" | "warning" | "info" | "amber">;
}

const ORDER: Record<AttentionItem["tone"], number> = { danger: 0, amber: 1, warning: 2, info: 3 };

/**
 * Coda "Da gestire": le cose su cui decidere oggi, ordinate per gravità, ognuna con il numero
 * e il collegamento all'elenco già filtrato. Se non c'è nulla lo dice in una riga.
 */
export function AttentionList({
  items,
  emptyTitle = "Niente da gestire in questo momento",
  emptyHint,
  className,
  columns = 1,
}: {
  items: AttentionItem[];
  emptyTitle?: string;
  emptyHint?: string;
  className?: string;
  /** Colonne da desktop (xl). */
  columns?: 1 | 2;
}) {
  const visible = items.filter((i) => i.count > 0).sort((a, b) => ORDER[a.tone] - ORDER[b.tone]);
  if (visible.length === 0) {
    return (
      <div className={cn("flex items-center gap-3 rounded-lg border bg-card shadow-xs px-4 py-4 md:px-5", className)}>
        <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-navy">{emptyTitle}</p>
          {emptyHint && <p className="text-xs text-muted-foreground">{emptyHint}</p>}
        </div>
      </div>
    );
  }
  return (
    <ul
      className={cn(
        "grid grid-cols-1 overflow-hidden rounded-lg border bg-card shadow-xs",
        columns === 2 && "xl:grid-cols-2",
        className,
      )}
    >
      {visible.map((i) => {
        const Icon = i.icon;
        return (
          <li
            key={i.key}
            className={cn("border-b last:border-b-0", columns === 2 && "xl:odd:border-r xl:[&:nth-last-child(2):nth-child(odd)]:border-b-0")}
          >
            <Link
              href={i.href}
              className="group flex min-h-16 items-center gap-3 px-4 py-3 outline-none hover:bg-muted/40 focus-visible:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring active:bg-muted/60 md:px-5"
            >
              <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-md ring-1 ring-inset", TONE_CLASSES[i.tone])}>
                <Icon className="size-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm leading-snug text-foreground">
                  <span className="text-base font-semibold text-navy tabular">{i.count}</span> <span className="font-medium">{i.label}</span>
                </span>
                {i.hint && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{i.hint}</span>}
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground/70 group-hover:text-navy" aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
