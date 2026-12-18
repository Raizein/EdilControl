"use client";

import Link from "next/link";
import { CalendarClock, CalendarDays, CalendarPlus, TriangleAlert } from "lucide-react";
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
 * Come si presenta un evento: bordo colorato, simbolo e parola insieme, così lo stato
 * si capisce anche senza distinguere i colori. La soglia dell'80% è quella già usata dal calendario.
 */
function eventLook(a: Activity, kind: CalendarEvent["kind"]) {
  if (kind === "inizio") return { border: "border-l-info", icon: CalendarPlus, iconClass: "text-info", label: "Inizio" };
  return a.progress < 80
    ? { border: "border-l-danger", icon: TriangleAlert, iconClass: "text-danger", label: `Scadenza a rischio · ${a.progress}%` }
    : { border: "border-l-warning", icon: CalendarClock, iconClass: "text-warning", label: `Scadenza · ${a.progress}%` };
}

/**
 * Calendario attività dei prossimi 7 giorni: inizi e scadenze delle lavorazioni non completate.
 * Su smartphone diventa un elenco per giorno; da tablet in su una settimana in colonne.
 */
export function ActivityCalendar({ db, now, siteIds, days = 7, layout = "week" }: { db: DemoDatabase; now: Date; siteIds: Set<ID> | null; days?: number; /** `list`: solo i giorni con eventi, in colonna stretta. */ layout?: "week" | "list" }) {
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

  if (layout === "list") {
    return (
      <SectionCard
        title="Calendario attività"
        description={total ? `${total} tra inizi e scadenze nei prossimi ${days} giorni` : `Nessun inizio o scadenza nei prossimi ${days} giorni`}
        contentClassName="p-0"
      >
        <ol className="divide-y">
          {byDay.filter((d) => d.events.length > 0).map(({ date, iso, events }) => (
            <li key={iso} className="flex gap-3 px-4 py-3 md:px-5">
              <p className="w-9 shrink-0 text-center text-muted-foreground-strong">
                <span className="block text-xs capitalize">{formatDate(date, "EEE")}</span>
                <span className="tabular block text-xl leading-6 font-semibold text-navy">{formatDate(date, "d")}</span>
              </p>
              <ul className="min-w-0 flex-1 space-y-2">
                {events.map(({ activity: a, kind }) => {
                  const look = eventLook(a, kind);
                  return (
                    <li key={`${a.id}-${kind}`}>
                      <Link href={`/attivita?cantiere=${a.siteId}`} className={cn("block rounded-sm border-l-[3px] pl-3 text-sm outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring", look.border)}>
                        <span className="block font-medium break-words text-foreground">{a.title}</span>
                        <span className="block text-xs break-words text-muted-foreground">
                          <span className={cn("font-medium", look.iconClass)}>{look.label}</span> · {siteName(a.siteId)}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ol>
        <Link href="/scadenze" className="flex min-h-11 items-center border-t px-4 text-[0.8125rem] font-medium text-navy outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring md:px-5">
          Scadenze documenti →
        </Link>
      </SectionCard>
    );
  }

  return (
    <SectionCard
      title="Calendario attività"
      description={total ? `${total} tra inizi e scadenze nei prossimi ${days} giorni` : `Nessun inizio o scadenza nei prossimi ${days} giorni`}
      action={
        <Link
          href="/scadenze"
          className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-[0.8125rem] font-medium text-muted-foreground-strong outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:min-h-8"
        >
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
                {events.map(({ activity: a, kind }) => {
                  const look = eventLook(a, kind);
                  const Icon = look.icon;
                  return (
                    <li key={`${a.id}-${kind}`}>
                      <Link
                        href={`/attivita?cantiere=${a.siteId}`}
                        className={cn(
                          "block rounded-md border-l-[3px] bg-muted/40 px-2 py-1.5 text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
                          look.border,
                        )}
                      >
                        <span className="block font-medium break-words text-foreground">{a.title}</span>
                        <span className={cn("mt-0.5 flex items-center gap-1 font-medium", look.iconClass)}>
                          <Icon className="size-3.5 shrink-0" aria-hidden />
                          {look.label}
                        </span>
                        <span className="block break-words text-muted-foreground">{siteName(a.siteId)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        ))}
        {total === 0 && <li className="px-4 py-6 text-center text-sm text-muted-foreground xl:hidden">{`Nessun inizio o scadenza nei prossimi ${days} giorni.`}</li>}
      </ol>
    </SectionCard>
  );
}
