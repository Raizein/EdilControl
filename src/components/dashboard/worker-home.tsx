"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Camera, ChevronRight, ClipboardPen, HardHat, PencilLine, TriangleAlert, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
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
import { todayISO } from "@/lib/utils/dates";
import { workLog, workerEntryState } from "@/features/worker/service";
import { residualLines } from "@/features/inventory/temporary";
import { stockIndexOf } from "@/lib/domain/inventory";
import { WAREHOUSE_KIND } from "@/config/labels";
import { cn } from "@/lib/utils";
import type { Activity } from "@/types/domain";
import {
  Code,
  GroupHeading,
  HomeCard,
  HomeRow,
  PreviewMore,
  SECONDARY,
  activityTiming,
  firstName,
  greeting,
  plural,
  previewRowClass,
  type ActivityTiming,
} from "./home-parts";

const tile = "block h-full w-full rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
/** Righe per gruppo da tablet in su; su telefono {@link previewRowClass} ne lascia 2. */
const WIDE = 3;

/** Azione secondaria: riga compatta, comoda con il pollice. */
function SmallAction({ icon: Icon, label }: { icon: typeof Camera; label: string }) {
  return (
    <span className="flex min-h-14 items-center gap-2.5 rounded-lg border bg-card px-3 py-2 text-left text-navy shadow-xs transition-colors hover:border-navy/30 active:bg-muted/60">
      <Icon className="size-5 shrink-0" aria-hidden strokeWidth={1.75} />
      <span className="text-sm leading-tight font-semibold">{label}</span>
    </span>
  );
}

const hours = (n: number) => `${n.toLocaleString("it-IT")} h`;

/**
 * Home dell'operaio, pensata per lo smartphone (e l'app installata):
 * cosa correggere, il pulsante per registrare il lavoro, le proprie attività
 * divise tra «In ritardo», «Oggi» e «In programma», lo stato dei lavori inviati.
 * Solo dati propri: nessun dato economico, nessuna attività dei colleghi.
 */
export function WorkerHome() {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const siteIds = useVisibleSiteIds();
  const now = useMemo(() => new Date(), []);
  const today = todayISO(now);

  const site = db.sites.find((s) => siteIds?.has(s.id) && !s.deletedAt) ?? null;
  const mine = db.activities.filter((a) => a.assigneeId === user.employeeId && siteIds?.has(a.siteId));
  const open = mine.filter((a) => a.status !== "completata").sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const completed = mine.length - open.length;
  const byTiming: Record<ActivityTiming, Activity[]> = { in_ritardo: [], oggi: [], in_programma: [] };
  for (const a of open) byTiming[activityTiming(a, today, now)].push(a);
  byTiming.in_programma.sort((a, b) => a.startDate.localeCompare(b.startDate));

  // Attività su cui registrare il lavoro: quella in corso, altrimenti la prima di oggi o in ritardo.
  const workable = [...byTiming.in_ritardo, ...byTiming.oggi].filter((a) => a.status !== "bloccata");
  const main = workable.find((a) => a.status === "in_corso") ?? byTiming.oggi.find((a) => a.status !== "bloccata") ?? workable[0] ?? null;

  const log = workLog(db, user.id);
  const todayHours = log.filter((w) => w.at.slice(0, 10) === today).reduce((s, w) => s + w.hours, 0);
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const weekHours = log.filter((w) => w.at >= weekAgo).reduce((s, w) => s + w.hours, 0);
  const entries = db.workEntries
    .filter((w) => w.authorId === user.id)
    .sort((a, b) => Number(b.status === "da_correggere") - Number(a.status === "da_correggere") || b.createdAt.localeCompare(a.createdAt));
  const toFix = entries.filter((w) => w.status === "da_correggere");
  const titleOf = (id: string) => db.activities.find((x) => x.id === id)?.title ?? "Lavoro";
  // Materiale affidato a lui: furgoni, squadre o magazzini di cantiere di cui è responsabile o membro (0030).
  const stockIndex = useMemo(() => stockIndexOf({ movements: db.movements, stockLevels: db.stockLevels }), [db.movements, db.stockLevels]);
  const myStores = user.employeeId
    ? db.warehouses
        .filter((w) => w.active && w.kind !== "principale" && w.kind !== "deposito" && (w.responsibleEmployeeId === user.employeeId || (w.memberEmployeeIds ?? []).includes(user.employeeId!)))
        .map((w) => ({ w, articles: residualLines(db, stockIndex, w.id).length }))
    : [];

  const activityRow = (a: Activity, timing: ActivityTiming, i: number, phone = 2) => {
    const isBlocked = a.status === "bloccata";
    const isMain = a.id === main?.id;
    const showRegister = !isBlocked && timing !== "in_programma" && !isMain;
    const showUpdate = !isBlocked && timing !== "in_programma" && can("activities.update");
    return (
      <li key={a.id} className={cn("px-4 py-3 md:px-5", previewRowClass(i, phone))}>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm leading-5 font-medium break-words">{a.title}</p>
            <p className={cn("mt-0.5", SECONDARY)}>
              {timing === "in_ritardo" ? (
                <span className="font-medium text-danger">Doveva finire il <Code>{formatDate(a.dueDate)}</Code></span>
              ) : timing === "oggi" ? (
                <>Da finire entro il <Code>{formatDate(a.dueDate)}</Code></>
              ) : (
                <>Inizio previsto il <Code>{formatDate(a.startDate)}</Code></>
              )}
              {isMain && <span className="font-normal text-muted-foreground-strong"> · con «Registra lavoro» qui sopra</span>}
            </p>
          </div>
          {isBlocked ? (
            <StatusBadge def={ACTIVITY_STATUS.bloccata} className="shrink-0" />
          ) : (
            timing !== "in_programma" && <span className="tabular shrink-0 text-sm font-semibold text-navy">{a.progress}%</span>
          )}
        </div>
        {timing !== "in_programma" && (
          <ProgressBar value={a.progress} className="mt-2" tone={isBlocked || timing === "in_ritardo" ? "danger" : "navy"} label={`Avanzamento ${a.title}`} />
        )}
        {isBlocked ? (
          <p className={cn("mt-2", SECONDARY)}>Attività ferma: senti il capocantiere prima di continuare.</p>
        ) : (
          (showRegister || showUpdate) && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {showRegister && (
                <Button asChild variant="outline" className="min-h-11">
                  <Link href={`/lavoro?attivita=${a.id}`}>Registra lavoro<span className="sr-only">: {a.title}</span></Link>
                </Button>
              )}
              {showUpdate && (
                <ActivityProgressDialog
                  activity={a}
                  trigger={
                    <Button variant={showRegister ? "ghost" : "outline"} className="min-h-11 text-navy">
                      Aggiorna avanzamento<span className="sr-only">: {a.title}</span>
                    </Button>
                  }
                />
              )}
            </div>
          )
        )}
      </li>
    );
  };

  return (
    <div className="max-w-3xl lg:max-w-none">
      <PageHeader title={`${greeting(now)}, ${firstName(user.fullName)}`} description={<span className="inline-block first-letter:uppercase max-sm:sr-only">{formatDateLong(now)}</span>} />

      {/* Da desktop due colonne: a sinistra cantiere e azioni, a destra attività e lavori. Su telefono una colonna nello stesso ordine. */}
      <div className="lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start lg:gap-6">
        <div className="min-w-0">
          {site ? (
            <Link
              href={`/cantieri/${site.id}`}
              className="-mt-2 mb-4 flex min-h-14 items-center gap-3 rounded-lg border bg-card px-3 py-2 shadow-xs outline-none hover:border-navy/30 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted text-navy">
                <HardHat className="size-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block", SECONDARY)}>Il tuo cantiere</span>
                <span className="block text-sm leading-5 font-semibold break-words text-navy">{site.name}</span>
                <span className={cn("block", SECONDARY)}>{site.address}, {site.city}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          ) : (
            <p className="-mt-2 mb-4 rounded-lg border bg-card px-4 py-3 text-sm text-muted-foreground-strong shadow-xs">Non hai ancora un cantiere assegnato. Chiedi al capocantiere.</p>
          )}

          {myStores.map(({ w, articles }) => (
            <Link
              key={w.id}
              href={`/magazzino/furgoni/${w.id}`}
              className="mb-4 flex min-h-14 items-center gap-3 rounded-lg border bg-card px-3 py-2 shadow-xs outline-none hover:border-navy/30 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted text-navy">
                <Truck className="size-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block", SECONDARY)}>Materiale affidato a te · {WAREHOUSE_KIND[w.kind].label}</span>
                <span className="block text-sm leading-5 font-semibold break-words text-navy">{w.name}{w.plate ? ` · ${w.plate}` : ""}</span>
                <span className={cn("block", SECONDARY)}>{articles === 0 ? "Vuoto" : `${articles} ${articles === 1 ? "articolo" : "articoli"}`} · conta di fine giornata</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          ))}

          {/* 1. Correzioni chieste dal capocantiere: vengono prima di tutto. */}
          {toFix.length > 0 && (
            <InlineNote
              tone="danger"
              icon={PencilLine}
              className="mb-4"
              title={toFix.length === 1 ? `Da correggere: ${titleOf(toFix[0].activityId)}` : `${toFix.length} lavori da correggere`}
              action={
                toFix.length === 1 ? (
                  <Button asChild className="min-h-11">
                    <Link href={`/lavoro?modifica=${toFix[0].id}`}>Correggi</Link>
                  </Button>
                ) : (
                  <Button asChild variant="outline" className="min-h-11 bg-card">
                    <Link href="/lavori-operai?stato=da_correggere">Vedi cosa correggere</Link>
                  </Button>
                )
              }
            >
              {toFix.length === 1 && toFix[0].correctionReason ? toFix[0].correctionReason : "Il capocantiere ti ha chiesto di sistemare qualcosa prima di confermarlo."}
            </InlineNote>
          )}

          {/* 2. L'azione principale. */}
          <h2 className="sr-only">Cosa vuoi fare</h2>
          <Link href={main ? `/lavoro?attivita=${main.id}` : "/lavoro"} className={tile}>
            <span className="flex min-h-20 items-center gap-4 rounded-lg bg-navy px-4 py-4 text-left text-white shadow-sm transition-colors active:bg-navy-2 sm:px-5">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-md bg-amber text-navy">
                <ClipboardPen className="size-6" aria-hidden strokeWidth={2} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-lg leading-tight font-semibold">Registra lavoro</span>
                <span className="mt-0.5 block text-sm break-words text-white/85">{main ? `Su: ${main.title}` : "Ore, materiali e foto di oggi"}</span>
              </span>
              <ChevronRight className="size-5 shrink-0 text-white/70" aria-hidden />
            </span>
          </Link>
          {(can("photos.upload") || can("issues.create")) && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              {can("photos.upload") && (
                <SitePhotosDialog defaultSiteId={site?.id} trigger={<button type="button" className={tile}><SmallAction icon={Camera} label="Aggiungi foto" /></button>} />
              )}
              {can("issues.create") && (
                <IssueDialog defaultSiteId={site?.id} trigger={<button type="button" className={tile}><SmallAction icon={TriangleAlert} label="Segnala un problema" /></button>} />
              )}
            </div>
          )}
        </div>

        <div className="mt-4 min-w-0 space-y-4 lg:mt-0">
          {/* 3. Le proprie attività, con il tempo sempre esplicito. */}
          <HomeCard
            title="Le tue attività"
            description={open.length ? `${open.length} da completare${completed ? `, ${plural(completed, "completata", "completate")}` : ""}` : "Niente da completare"}
            viewAll={{ href: "/attivita", label: "Le mie attività" }}
          >
            {open.length === 0 ? (
              <EmptyState compact title="Nessuna attività da fare" description="Quando il capocantiere ti assegna un'attività, la trovi qui." />
            ) : (
              <>
                {byTiming.in_ritardo.length > 0 && (
                  <div>
                    <GroupHeading id="mie-ritardo" tone="danger" count={byTiming.in_ritardo.length}>In ritardo</GroupHeading>
                    <ul className="divide-y">{byTiming.in_ritardo.slice(0, WIDE).map((a, i) => activityRow(a, "in_ritardo", i))}</ul>
                    <PreviewMore href="/attivita?scadute=1" label="Tutte le attività in ritardo" count={byTiming.in_ritardo.length} />
                  </div>
                )}
                <div>
                  <GroupHeading id="mie-oggi" tone="info" count={byTiming.oggi.length}>Oggi</GroupHeading>
                  {byTiming.oggi.length === 0 ? (
                    <p className={cn("px-4 py-3 md:px-5", SECONDARY)}>Nessuna attività da fare oggi.</p>
                  ) : (
                    <>
                      <ul className="divide-y">{byTiming.oggi.slice(0, WIDE).map((a, i) => activityRow(a, "oggi", i))}</ul>
                      <PreviewMore href="/attivita" label="Tutte le attività di oggi" count={byTiming.oggi.length} />
                    </>
                  )}
                </div>
                {byTiming.in_programma.length > 0 && (
                  <div>
                    <GroupHeading id="mie-programma" count={byTiming.in_programma.length}>In programma</GroupHeading>
                    <ul className="divide-y">{byTiming.in_programma.slice(0, 2).map((a, i) => activityRow(a, "in_programma", i, 1))}</ul>
                    <PreviewMore href="/attivita" label="Tutte le attività in programma" count={byTiming.in_programma.length} phone={1} wide={2} />
                  </div>
                )}
              </>
            )}
          </HomeCard>

          {/* 4. Lavori inviati: stato della verifica e ore dichiarate. */}
          <HomeCard
            title="I tuoi lavori registrati"
            description={`Ore registrate: ${hours(todayHours)} oggi, ${hours(weekHours)} negli ultimi 7 giorni`}
            viewAll={entries.length > 0 ? { href: "/lavori-operai", label: "I miei lavori" } : undefined}
          >
            {entries.length === 0 ? (
              <EmptyState compact title="Nessun lavoro inviato" description="Dopo «Registra lavoro» qui vedi se il capocantiere l'ha controllato." />
            ) : (
              <>
                <ul className="divide-y">
                  {entries.slice(0, WIDE).map((w, i) => (
                    <HomeRow
                      key={w.id}
                      className={previewRowClass(i)}
                      href={`/lavori-operai/${w.id}`}
                      title={titleOf(w.activityId)}
                      meta={<>{formatRelative(w.createdAt, now)} · {hours(w.hours)}</>}
                      trailing={<StatusBadge def={WORKER_ENTRY_STATE[workerEntryState(w)]} />}
                    >
                      {/* La descrizione libera è l'unico testo accorciato: per intero nel dettaglio del lavoro. */}
                      <span className={cn("mt-0.5 line-clamp-1", SECONDARY)}>{w.description}</span>
                    </HomeRow>
                  ))}
                </ul>
                <PreviewMore href="/lavori-operai" label="Tutti i tuoi lavori" count={entries.length} />
              </>
            )}
          </HomeCard>
        </div>
      </div>
    </div>
  );
}
