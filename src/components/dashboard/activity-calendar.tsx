"use client";

import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { SectionCard } from "@/components/shared/section-card";
import type { Activity, DemoDatabase, ID } from "@/types/domain";
import { toISODate } from "@/lib/utils/dates";
import { formatDate } from "@/lib/utils/format";
import { cn } from "@/lib/utils";

interface CalendarEvent {
  activity: Activity;
  kind: "inizio" | "scadenza";
}

/**
 * Calendario attività dei prossimi 7 giorni: inizi e scadenze delle lavorazioni non completate.
 * Su smartphone diventa un elenco per giorno; da tablet in su una settimana in colonne.
 */
export function ActivityCalendar({ db, now, siteIds, days = 7 }: { db: DemoDatabase; now: Date; siteIds: Set<ID> | null; days?: number }) {
  const dates = Array.from({ length: days }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    return { date: d, iso: toISODate(d) };
  });
  const live = db.activities.filter((a) => a.status !== "completata" && (siteIds === null || siteIds.has(a.siteId)));
  const byDay = dates.map(({ date, iso }) => {
    const events: CalendarEvent[] = [
      ...live.filter((a) => a.dueDate === iso).map((activity) => ({ activity, kind: "scadenza" as const })),
      ...live.filter((a) => a.startDate === iso && a.status === "da_iniziare").map((activity) => ({ activity, kind: "inizio" as const })),
    ];
    return { date, iso, events };
  });
  const total = byDay.reduce((s, d) => s + d.events.length, 0);
  const siteName = (id: ID) => db.sites.find((s) => s.id === id)?.name ?? "";

  return (
    <SectionCard
      title="Calendario attività"
      description={total ? `${total} tra inizi e scadenze nei prossimi ${days} giorni` : `Nessun inizio o scadenza nei prossimi ${days} giorni`}
      action={
        <Link href="/scadenze" className="inline-flex min-h-8 items-center gap-1 rounded px-1 text-[0.8125rem] font-medium text-muted-foreground-strong hover:text-foreground">
          <CalendarDays className="size-4" aria-hidden /> Scadenze documenti
        </Link>
      }
      contentClassName="p-0"
    >
      <ol className="grid grid-cols-1 divide-y xl:grid-cols-7 xl:divide-x xl:divide-y-0">
        {byDay.map(({ date, iso, events }, i) => (
          <li key={iso} className={cn("min-w-0 px-3 py-3", events.length === 0 && "hidden xl:block")}>
            <p className={cn("text-xs font-semibold", i === 0 ? "text-navy" : "text-muted-foreground-strong")}>
              <span className="capitalize">{i === 0 ? "Oggi" : i === 1 ? "Domani" : formatDate(date, "EEE")}</span>{" "}
              <span className="tabular font-normal text-muted-foreground">{formatDate(date, "d MMM")}</span>
            </p>
            {events.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">—</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {events.map(({ activity: a, kind }) => (
                  <li key={`${a.id}-${kind}`}>
                    <Link
                      href={`/attivita?cantiere=${a.siteId}`}
                      className={cn(
                        "block rounded-md border-l-[3px] bg-muted/40 px-2 py-1.5 text-xs hover:bg-muted",
                        kind === "scadenza" ? (a.progress < 80 ? "border-l-danger" : "border-l-warning") : "border-l-info",
                      )}
                    >
                      <span className="block font-medium text-foreground xl:line-clamp-2">{a.title}</span>
                      <span className="block truncate text-muted-foreground">
                        {kind === "scadenza" ? `Scadenza · ${a.progress}%` : "Inizio"} · {siteName(a.siteId)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
        {total === 0 && <li className="px-4 py-6 text-center text-sm text-muted-foreground xl:hidden">{`Nessun inizio o scadenza nei prossimi ${days} giorni.`}</li>}
      </ol>
    </SectionCard>
  );
}
