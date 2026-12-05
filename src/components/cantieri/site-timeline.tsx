"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Building2, ClipboardList, FileText, ListChecks, Package, PackagePlus, Receipt } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/empty-state";
import type { TimelineEvent, TimelineKind } from "@/features/sites/timeline";
import { formatDateTime } from "@/lib/utils/format";
import { cn } from "@/lib/utils";

/** Tipo di evento: icona sobria su fondo neutro; colore solo per le segnalazioni (richiedono attenzione). */
const KIND: Record<TimelineKind, { label: string; icon: typeof Building2; className?: string }> = {
  cantiere: { label: "Cantiere", icon: Building2, className: "text-navy" },
  rapportino: { label: "Rapportini", icon: ClipboardList },
  attivita: { label: "Attività", icon: ListChecks },
  materiale: { label: "Materiali", icon: Package },
  segnalazione: { label: "Segnalazioni", icon: AlertTriangle, className: "border-danger/30 bg-danger-soft text-danger" },
  richiesta: { label: "Richieste", icon: PackagePlus },
  documento: { label: "Documenti", icon: FileText },
  spesa: { label: "Spese", icon: Receipt },
};

/** Filtro a pillola: stesso aspetto dei filtri attivi (navy tenue) quando è premuto. */
const CHIP = "shrink-0 rounded-full bg-card aria-pressed:border-navy/70 aria-pressed:bg-navy-soft/60 aria-pressed:font-semibold aria-pressed:text-navy";

/** Cronologia verticale filtrabile per tipo di evento. */
export function SiteTimeline({ events, initial = 12 }: { events: TimelineEvent[]; initial?: number }) {
  const [filter, setFilter] = useState<TimelineKind | "tutti">("tutti");
  const [limit, setLimit] = useState(initial);
  const kinds = useMemo(() => [...new Set(events.map((e) => e.kind))], [events]);
  const shown = events.filter((e) => filter === "tutti" || e.kind === filter);

  return (
    <div>
      {/* Su smartphone la riga di filtri scorre in orizzontale invece di andare su tre righe. */}
      <div
        className="scrollbar-none -mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
        role="group"
        aria-label="Filtra cronologia"
      >
        <Button size="sm" variant="outline" aria-pressed={filter === "tutti"} className={CHIP} onClick={() => setFilter("tutti")}>
          Tutti
        </Button>
        {kinds.map((k) => (
          <Button key={k} size="sm" variant="outline" aria-pressed={filter === k} className={CHIP} onClick={() => setFilter(k)}>
            {KIND[k].label}
          </Button>
        ))}
      </div>
      {shown.length === 0 ? (
        <EmptyState compact title="Nessun evento" />
      ) : (
        <ol className="relative ml-4 border-l border-border">
          {shown.slice(0, limit).map((e) => {
            const k = KIND[e.kind];
            const body = (
              <>
                <p className="text-sm leading-snug font-medium text-foreground">{e.title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {formatDateTime(e.at)}
                  {e.detail ? ` · ${e.detail}` : ""}
                </p>
              </>
            );
            return (
              <li key={e.id} className="relative pb-4 pl-6 last:pb-0">
                <span
                  className={cn(
                    "absolute top-0 -left-[0.8rem] flex size-6 items-center justify-center rounded-full border bg-surface-subtle text-muted-foreground-strong ring-4 ring-card",
                    k.className,
                  )}
                >
                  <k.icon className="size-3.5" aria-hidden />
                </span>
                {e.href ? (
                  <Link
                    href={e.href}
                    className="block rounded-sm outline-none hover:underline hover:decoration-border focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {body}
                  </Link>
                ) : (
                  body
                )}
              </li>
            );
          })}
        </ol>
      )}
      {shown.length > limit && (
        <Button variant="outline" size="sm" className="mt-4 w-full max-md:h-11 sm:w-auto" onClick={() => setLimit((l) => l + 20)}>
          Mostra altri ({shown.length - limit})
        </Button>
      )}
    </div>
  );
}
