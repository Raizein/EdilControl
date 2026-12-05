"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Camera, ChevronRight, ClipboardPen, Clock, HardHat, PencilLine, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ProgressBar } from "@/components/shared/misc";
import { InlineNote } from "@/components/shared/inline-note";
import { IssueDialog } from "@/components/quick-actions/issue-dialog";
import { SitePhotosDialog } from "@/components/quick-actions/site-photos-dialog";
import { ActivityProgressDialog } from "@/components/attivita/activity-progress-dialog";
import { useCurrentUser, useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { ACTIVITY_STATUS, WORKER_ENTRY_STATE } from "@/config/labels";
import { formatDate, formatDateLong, formatRelative } from "@/lib/utils/format";
import { isPastDate, todayISO } from "@/lib/utils/dates";
import { workLog, workerEntryState } from "@/features/worker/service";
import { cn } from "@/lib/utils";

/** Pulsante principale della home operaio: grande, leggibile al sole, utilizzabile con i guanti. */
function BigAction({ icon: Icon, label, hint, primary }: { icon: typeof Camera; label: string; hint: string; primary?: boolean }) {
  if (primary) {
    // Azione principale: a tutta larghezza, la prima cosa che si vede e si tocca.
    return (
      <span className="flex min-h-20 items-center gap-4 rounded-lg bg-navy px-4 py-4 text-left text-white shadow-sm transition-colors active:bg-navy-2 sm:min-h-24 sm:px-5">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-md bg-amber text-navy">
          <Icon className="size-6" aria-hidden strokeWidth={2} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-lg leading-tight font-semibold">{label}</span>
          <span className="mt-0.5 block text-sm text-white/80">{hint}</span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-white/70" aria-hidden />
      </span>
    );
  }
  return (
    <span className="flex h-full min-h-24 flex-col justify-between gap-3 rounded-lg border bg-card shadow-xs p-4 text-left text-navy transition-colors hover:border-navy/30 active:bg-muted/60">
      <Icon className="size-6 text-navy" aria-hidden strokeWidth={1.75} />
      <span>
        <span className="block text-[0.9375rem] leading-tight font-semibold">{label}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>
      </span>
    </span>
  );
}

const tile = "block h-full w-full rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

/**
 * Home dell'operaio, pensata per lo smartphone (e l'app installata):
 * chi sono, dove lavoro, cosa devo fare oggi e quattro azioni grandi.
 */
export function WorkerHome() {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const siteIds = useVisibleSiteIds();
  const now = useMemo(() => new Date(), []);
  const today = todayISO(now);
  const greeting = now.getHours() < 13 ? "Buongiorno" : now.getHours() < 18 ? "Buon pomeriggio" : "Buonasera";

  const site = db.sites.find((s) => siteIds?.has(s.id) && !s.deletedAt) ?? null;
  const mine = db.activities
    .filter((a) => a.assigneeId === user.employeeId && siteIds?.has(a.siteId))
    .sort((a, b) => Number(a.status === "completata") - Number(b.status === "completata") || a.dueDate.localeCompare(b.dueDate));
  const open = mine.filter((a) => a.status !== "completata");
  const main = open.find((a) => a.status === "in_corso") ?? open[0] ?? null;
  const log = workLog(db, user.id);
  const todayHours = log.filter((w) => w.at.slice(0, 10) === today).reduce((s, w) => s + w.hours, 0);
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const weekHours = log.filter((w) => w.at >= weekAgo).reduce((s, w) => s + w.hours, 0);
  const entries = db.workEntries
    .filter((w) => w.authorId === user.id)
    .sort((a, b) => Number(b.status === "da_correggere") - Number(a.status === "da_correggere") || b.createdAt.localeCompare(a.createdAt));
  const toFix = entries.filter((w) => w.status === "da_correggere").length;
  const recent = db.auditLogs.filter((a) => a.userId === user.id).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5);

  return (
    <div className="mx-auto max-w-3xl">
      {/* Chi, dove, quando, cosa */}
      <section aria-labelledby="saluto" className="mb-4">
        <h1 id="saluto" className="text-[1.375rem] leading-7 font-semibold text-navy">
          {greeting}, {user.fullName.split(" ")[0]}
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground first-letter:uppercase">{formatDateLong(now)}</p>
        <div className="mt-3 rounded-lg border bg-card shadow-xs p-4">
          {site ? (
            <Link href={`/cantieri/${site.id}`} className="flex items-center gap-3 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-md bg-muted text-navy">
                <HardHat className="size-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="eyebrow block text-muted-foreground-strong">Il tuo cantiere</span>
                <span className="block truncate font-semibold text-navy">{site.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {site.address}, {site.city}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          ) : (
            <p className="text-sm text-muted-foreground">Non hai ancora un cantiere assegnato. Chiedi al capocantiere.</p>
          )}
          {main && (
            <div className="mt-3 border-t pt-3">
              <p className="eyebrow text-muted-foreground-strong">Attività principale</p>
              <div className="mt-1 flex items-center justify-between gap-2">
                <p className="min-w-0 truncate font-medium">{main.title}</p>
                <span className="tabular shrink-0 text-sm font-semibold text-navy">{main.progress}%</span>
              </div>
              <ProgressBar value={main.progress} className="mt-1.5" tone={main.status === "bloccata" ? "danger" : "navy"} label={`Avanzamento ${main.title}`} />
            </div>
          )}
        </div>
      </section>

      {toFix > 0 && (
        <InlineNote
          tone="danger"
          icon={PencilLine}
          className="mb-4"
          title={toFix === 1 ? "Un lavoro da correggere" : `${toFix} lavori da correggere`}
          action={
            <Button asChild size="sm" variant="outline" className="bg-card">
              <Link href="/lavori-operai?stato=da_correggere">Vedi cosa correggere</Link>
            </Button>
          }
        >
          Il capocantiere ti ha chiesto di sistemare qualcosa prima di confermarlo.
        </InlineNote>
      )}

      {/* Azioni: registrare il lavoro è la principale */}
      <h2 className="sr-only">Cosa vuoi fare</h2>
      <Link href={main ? `/lavoro?attivita=${main.id}` : "/lavoro"} className={tile}>
        <BigAction icon={ClipboardPen} label="Registra lavoro" hint={main ? `Ore, materiali e foto · ${main.title}` : "Ore, materiali e foto di oggi"} primary />
      </Link>
      {/* I materiali si dichiarano solo dentro "Registra lavoro": nessuno scarico diretto dall'operaio */}
      <div className="mt-3 grid grid-cols-2 gap-3">
        {can("photos.upload") && (
          <SitePhotosDialog
            defaultSiteId={site?.id}
            trigger={
              <button type="button" className={tile}>
                <BigAction icon={Camera} label="Aggiungi foto" hint="Foto dei lavori in corso" />
              </button>
            }
          />
        )}
        {can("issues.create") && (
          <IssueDialog
            defaultSiteId={site?.id}
            trigger={
              <button type="button" className={tile}>
                <BigAction icon={TriangleAlert} label="Segnala un problema" hint="Danni, blocchi, sicurezza" />
              </button>
            }
          />
        )}
      </div>

      {/* Lavori assegnati */}
      <SectionCard
        className="mt-4"
        title="Le tue attività"
        description={open.length ? `${open.length} da completare` : "Niente da completare"}
        viewAll={{ href: "/attivita", label: "Tutte" }}
        contentClassName="p-0"
      >
        {mine.length === 0 ? (
          <EmptyState compact title="Nessuna attività assegnata" description="Quando il capocantiere ti assegna un'attività, la trovi qui." />
        ) : (
          <ul className="divide-y">
            {mine.slice(0, 4).map((a) => {
              const overdue = a.status !== "completata" && isPastDate(a.dueDate, now);
              return (
                <li key={a.id} className="px-4 py-3 md:px-5">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{a.title}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <StatusBadge def={ACTIVITY_STATUS[a.status]} />
                        <span className={cn("text-xs", overdue ? "font-medium text-danger" : "text-muted-foreground")}>
                          {a.status === "completata" ? "Completata" : `${overdue ? "In ritardo: doveva finire il" : "Da finire entro il"} ${formatDate(a.dueDate)}`}
                        </span>
                      </div>
                    </div>
                    <span className="tabular shrink-0 text-sm font-semibold text-navy">{a.progress}%</span>
                  </div>
                  <ProgressBar value={a.progress} className="mt-2" tone={a.status === "bloccata" ? "danger" : a.status === "completata" ? "success" : "navy"} label={`Avanzamento ${a.title}`} />
                  {a.status !== "completata" && (
                    <div className="mt-2.5 grid grid-cols-2 gap-2">
                      <Button asChild variant="outline">
                        <Link href={`/lavoro?attivita=${a.id}`}>Registra lavoro</Link>
                      </Button>
                      {can("activities.update") && <ActivityProgressDialog activity={a} trigger={<Button variant="ghost">Aggiorna avanzamento</Button>} />}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>

      {/* Registrazioni inviate e loro stato */}
      <SectionCard
        className="mt-4"
        title="I miei lavori registrati"
        description={
          entries.length === 0 ? "Ancora nessuno" : toFix ? `${toFix === 1 ? "1 da correggere" : `${toFix} da correggere`}` : "Stato della verifica del capocantiere"
        }
        viewAll={entries.length > 0 ? { href: "/lavori-operai", label: "Tutti" } : undefined}
        contentClassName="p-0"
      >
        {entries.length === 0 ? (
          <EmptyState compact title="Nessun lavoro inviato" description="Dopo «Registra lavoro» qui vedi se il capocantiere l'ha controllato." />
        ) : (
          <ul className="divide-y">
            {entries.slice(0, 4).map((w) => {
              const a = db.activities.find((x) => x.id === w.activityId);
              const state = workerEntryState(w);
              return (
                <li key={w.id} className="px-4 py-3 md:px-5">
                  <div className="flex items-start gap-3">
                    <Link href={`/lavori-operai/${w.id}`} className="min-w-0 flex-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <span className="block truncate text-sm font-medium">{a?.title ?? "Lavoro"}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {formatRelative(w.createdAt, now)} · {w.hours.toLocaleString("it-IT")} h · {w.description}
                      </span>
                    </Link>
                    <StatusBadge def={WORKER_ENTRY_STATE[state]} className="shrink-0" />
                  </div>
                  {state === "da_correggere" && (
                    <div role="alert" className="mt-2 rounded-md bg-danger-soft px-3 py-2 text-sm">
                      <p className="text-danger">{w.correctionReason}</p>
                      <Button asChild size="sm" className="mt-2">
                        <Link href={`/lavoro?modifica=${w.id}`}>Correggi</Link>
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>

      {/* Ore dichiarate */}
      <section aria-label="Ore dichiarate" className="mt-4 grid grid-cols-2 divide-x rounded-lg border bg-card shadow-xs">
        <div className="p-4">
          <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground-strong">
            <Clock className="size-3.5" aria-hidden /> Ore oggi
          </p>
          <p className="text-kpi mt-1 text-navy">{todayHours.toLocaleString("it-IT")}</p>
        </div>
        <div className="p-4">
          <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground-strong">
            <Clock className="size-3.5" aria-hidden /> Ore negli ultimi 7 giorni
          </p>
          <p className="text-kpi mt-1 text-navy">{weekHours.toLocaleString("it-IT")}</p>
        </div>
      </section>

      {/* Ultime operazioni */}
      <SectionCard className="mt-4" title="Le tue ultime operazioni" contentClassName="p-0">
        {recent.length === 0 ? (
          <EmptyState compact title="Nessuna operazione registrata" description="Qui trovi i lavori e le foto che salvi." />
        ) : (
          <ul className="divide-y">
            {recent.map((a) => (
              <li key={a.id} className="flex items-start gap-3 px-4 py-3 md:px-5">
                <p className="min-w-0 flex-1 text-sm">{a.summary.replace(/ \[lavoro:[^\]]*\]$/, "")}</p>
                <time className="shrink-0 text-xs text-muted-foreground" dateTime={a.at}>
                  {formatRelative(a.at, now)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
