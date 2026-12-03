"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Building2, ClipboardList, FileText, ListChecks, Package, PackagePlus, Receipt } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/empty-state";
import type { TimelineEvent, TimelineKind } from "@/features/sites/timeline";
import { formatDateTime } from "@/lib/utils/format";
import { cn } from "@/lib/utils";

const KIND: Record<TimelineKind, { label: string; icon: typeof Building2; className: string }> = {
  cantiere: { label: "Cantiere", icon: Building2, className: "bg-navy text-white" },
  rapportino: { label: "Rapportini", icon: ClipboardList, className: "bg-info-soft text-info" },
  attivita: { label: "Attività", icon: ListChecks, className: "bg-success-soft text-success" },
  materiale: { label: "Materiali", icon: Package, className: "bg-amber-soft text-[#8a5a12]" },
  segnalazione: { label: "Segnalazioni", icon: AlertTriangle, className: "bg-danger-soft text-danger" },
  richiesta: { label: "Richieste", icon: PackagePlus, className: "bg-muted text-foreground" },
  documento: { label: "Documenti", icon: FileText, className: "bg-muted text-foreground" },
  spesa: { label: "Spese", icon: Receipt, className: "bg-muted text-foreground" },
};

/** Cronologia verticale filtrabile per tipo di evento. */
export function SiteTimeline({ events, initial = 12 }: { events: TimelineEvent[]; initial?: number }) {
  const [filter, setFilter] = useState<TimelineKind | "tutti">("tutti");
  const [limit, setLimit] = useState(initial);
  const kinds = useMemo(() => [...new Set(events.map((e) => e.kind))], [events]);
  const shown = events.filter((e) => filter === "tutti" || e.kind === filter);

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Filtra cronologia">
        <Button size="sm" variant={filter === "tutti" ? "default" : "outline"} onClick={() => setFilter("tutti")}>Tutti</Button>
        {kinds.map((k) => (
          <Button key={k} size="sm" variant={filter === k ? "default" : "outline"} onClick={() => setFilter(k)}>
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
                <p className="text-sm font-medium leading-snug">{e.title}</p>
                <p className="text-xs text-muted-foreground">
                  {formatDateTime(e.at)}
                  {e.detail ? ` · ${e.detail}` : ""}
                </p>
              </>
            );
            return (
              <li key={e.id} className="relative pb-4 pl-6 last:pb-0">
                <span className={cn("absolute -left-[0.8rem] top-0 flex size-6 items-center justify-center rounded-full ring-4 ring-card", k.className)}>
                  <k.icon className="size-3.5" aria-hidden />
                </span>
                {e.href ? (
                  <Link href={e.href} className="block rounded-sm hover:underline hover:decoration-border">{body}</Link>
                ) : (
                  body
                )}
              </li>
            );
          })}
        </ol>
      )}
      {shown.length > limit && (
        <Button variant="ghost" size="sm" className="mt-2" onClick={() => setLimit((l) => l + 20)}>
          Mostra altri ({shown.length - limit})
        </Button>
      )}
    </div>
  );
}
