"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Ban, Bot, ClipboardCheck, ClipboardPlus, MapPin, PackageMinus, PackagePlus, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/shared/page-header";
import { visibleWorkEntries } from "@/features/worker/service";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ProgressBar } from "@/components/shared/misc";
import { ConsumptionDialog } from "@/components/quick-actions/consumption-dialog";
import { IssueDialog } from "@/components/quick-actions/issue-dialog";
import { ActivityProgressDialog } from "@/components/attivita/activity-progress-dialog";
import { useCurrentUser, useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { ISSUE_SEVERITY, PRIORITY, REPORT_STATUS, REQUEST_STATUS, SITE_STATUS } from "@/config/labels";
import { formatDate, formatDateLong, formatQty, formatRelative } from "@/lib/utils/format";
import { isPastDate, todayISO } from "@/lib/utils/dates";
import { REQUEST_AWAITING_DELIVERY, lowStockProducts, requestItemResidual, stockIndexOf } from "@/lib/domain/inventory";
import { employeeName } from "@/lib/domain/core";
import { cn } from "@/lib/utils";
import type { Activity } from "@/types/domain";
import {
  AllClear,
  Code,
  GroupHeading,
  HomeCard,
  HomeRow,
  PreviewMore,
  SECONDARY,
  SrPrefix,
  activityTiming,
  firstName,
  greeting,
  plural,
  previewRowClass,
  type ActivityTiming,
} from "./home-parts";
import { availabilityOf, employeeStatusDef } from "@/lib/domain/people";

/** Riquadro azione rapida: grande, con descrizione, utilizzabile con i guanti. */
export function ActionTile({ icon: Icon, label, description, primary }: { icon: typeof MapPin; label: string; description: string; primary?: boolean }) {
  return (
    <span
      className={cn(
        "flex h-full min-h-16 items-center gap-3 rounded-lg border p-3 text-left shadow-xs transition-colors",
        primary ? "border-navy bg-navy text-white hover:bg-navy-2" : "bg-card hover:border-navy/30 active:bg-muted/50",
      )}
    >
      <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-md", primary ? "bg-white/10 text-amber" : "bg-navy-soft text-navy")}>
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className={cn("block text-sm leading-snug font-semibold", primary ? "text-white" : "text-navy")}>{label}</span>
        <span className={cn("block text-xs leading-4 max-sm:hidden", primary ? "text-white/80" : "text-muted-foreground")}>{description}</span>
      </span>
    </span>
  );
}

const tileButton = "block w-full rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
/** Righe per gruppo da tablet in su; su telefono {@link previewRowClass} ne lascia 2. */
const WIDE = 3;

/**
 * Home del capocantiere, sempre riferita a UN cantiere tra quelli assegnati:
 * il rapportino di oggi e le azioni frequenti in cima, poi problemi, attività divise
 * in «In ritardo / Oggi / In programma», verifiche, materiali e squadra.
 */
export function ForemanHome() {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const siteIds = useVisibleSiteIds();
  const now = useMemo(() => new Date(), []);
  const today = todayISO(now);
  const hello = `${greeting(now)}, ${firstName(user.fullName)}`;

  const mySites = db.sites.filter((s) => !s.deletedAt && s.status !== "archiviato" && siteIds?.has(s.id));
  const operational = mySites.filter((s) => ["attivo", "in_ritardo", "sospeso"].includes(s.status));
  const [selected, setSelected] = useState<string | null>(null);
  const site = mySites.find((s) => s.id === selected) ?? operational[0] ?? mySites[0] ?? null;
  const index = useMemo(() => stockIndexOf({ movements: db.movements, stockLevels: db.stockLevels }), [db.movements, db.stockLevels]);

  if (!site) {
    return (
      <>
        <PageHeader title={hello} description={<span className="inline-block first-letter:uppercase max-sm:sr-only">{formatDateLong(now)}</span>} />
        <div className="rounded-lg border bg-card shadow-xs">
          <EmptyState title="Nessun cantiere assegnato" description="Quando il titolare ti assegna un cantiere, qui trovi attività, rapportini e materiali di ogni giorno." />
        </div>
      </>
    );
  }

  const q = `?cantiere=${site.id}`;
  const siteLate = site.status === "in_ritardo" || (site.status === "attivo" && isPastDate(site.expectedEndDate, now));

  // Attività: le bloccate stanno in «Problemi», le altre per collocazione nel tempo.
  const open = db.activities.filter((a) => a.siteId === site.id && a.status !== "completata").sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const blocked = open.filter((a) => a.status === "bloccata");
  const byTiming: Record<ActivityTiming, Activity[]> = { in_ritardo: [], oggi: [], in_programma: [] };
  for (const a of open) if (a.status !== "bloccata") byTiming[activityTiming(a, today, now)].push(a);
  byTiming.in_programma.sort((a, b) => a.startDate.localeCompare(b.startDate));

  const openIssues = db.issues
    .filter((i) => i.siteId === site.id && i.status === "aperta")
    .sort((a, b) => Number(b.severity === "alta") - Number(a.severity === "alta") || b.createdAt.localeCompare(a.createdAt));

  const workPending = visibleWorkEntries(db, user, siteIds).filter((w) => w.siteId === site.id && w.status === "da_verificare");
  const reports = db.dailyReports.filter((r) => r.siteId === site.id).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const todayReport = reports.find((r) => r.date === today) ?? null;
  const toFix = reports.filter((r) => r.authorId === user.id && (r.status === "bozza" || r.status === "respinto") && r.id !== todayReport?.id);

  const crew = db.employees.filter((e) => e.siteId === site.id);
  const presentToday = new Set(todayReport?.workers.map((w) => w.employeeId) ?? []);

  const siteRequests = db.materialRequests.filter((r) => r.siteId === site.id);
  const waiting = siteRequests.filter((r) => r.status === "in_attesa").sort((a, b) => a.neededBy.localeCompare(b.neededBy));
  const incoming = siteRequests
    .filter((r) => REQUEST_AWAITING_DELIVERY.includes(r.status))
    .flatMap((r) =>
      r.items
        // Stessa regola del residuo della consegna: approvato − consegnato − chiuso.
        .map((it) => ({ request: r, item: it, missing: requestItemResidual(it) }))
        .filter((x) => x.missing > 0),
    );
  // «Sotto scorta» solo per i prodotti già usati o richiesti da questo cantiere.
  const siteProducts = new Set<string>([
    ...db.movements.filter((m) => m.siteId === site.id).map((m) => m.productId),
    ...siteRequests.filter((r) => r.status !== "annullata").flatMap((r) => r.items.map((i) => i.productId)),
  ]);
  // 0031: i prodotti sotto scorta sono solo del titolare.
  const lowForSite = can("inventory.low_stock") ? lowStockProducts(db, index).filter((x) => siteProducts.has(x.product.id)) : [];
  const productOf = (id: string) => db.products.find((p) => p.id === id);
  const showMaterials = can("requests.view") || can("requests.create") || can("inventory.view");

  /** Riga attività: tutto il testo apre il dettaglio; «Aggiorna» resta un pulsante separato. */
  const activityRow = (a: Activity, timing: ActivityTiming, i: number, phone = 2) => (
    <li key={a.id} className={previewRowClass(i, phone)}>
      <div className="flex items-center gap-2 pr-2 md:pr-3">
        <Link
          href={`/attivita?attivita=${a.id}`}
          className="min-w-0 flex-1 py-3 pl-4 outline-none hover:bg-muted/40 focus-visible:bg-muted/60 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring md:pl-5"
        >
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span className="text-sm leading-5 font-medium break-words">{a.title}</span>
            {a.priority === "urgente" && <StatusBadge def={PRIORITY.urgente} dot={false} />}
          </span>
          <span className={cn("mt-0.5 block", SECONDARY)}>
            {timing === "in_ritardo" ? <span className="font-medium text-danger">Doveva finire il <Code>{formatDate(a.dueDate)}</Code></span> : timing === "oggi" ? <>Scadenza <Code>{formatDate(a.dueDate)}</Code></> : <>Inizio previsto <Code>{formatDate(a.startDate)}</Code></>}
            {timing !== "in_programma" && <> · {a.progress}%</>} · {employeeName(db, a.assigneeId)}
          </span>
        </Link>
        {can("activities.update") && timing !== "in_programma" && (
          <ActivityProgressDialog
            activity={a}
            trigger={
              <Button variant="ghost" className="min-h-11 shrink-0 text-navy">
                Aggiorna<span className="sr-only"> avanzamento: {a.title}</span>
              </Button>
            }
          />
        )}
      </div>
      {timing !== "in_programma" && (
        <div className="px-4 pb-3 md:px-5">
          <ProgressBar value={a.progress} tone={timing === "in_ritardo" ? "danger" : "navy"} label={`Avanzamento ${a.title}`} />
        </div>
      )}
    </li>
  );

  return (
    <>
      <PageHeader
        title={hello}
        description={<span className="inline-block first-letter:uppercase max-sm:sr-only">{formatDateLong(now)}</span>}
        actions={
          <Button asChild variant="ghost" size="sm" className="max-sm:hidden">
            <Link href="/assistente"><Bot /> Assistente digitale</Link>
          </Button>
        }
      />

      {mySites.length > 1 && (
        <Select value={site.id} onValueChange={setSelected}>
          {/* Su telefono un solo campo a tutta larghezza (nome intero, va a capo se serve): i pulsanti occuperebbero tre righe. */}
          <SelectTrigger
            className="-mt-2 mb-4 min-h-11 w-full bg-card text-left whitespace-normal shadow-xs data-[size=default]:h-auto sm:hidden *:data-[slot=select-value]:line-clamp-none"
            aria-label="Cantiere visualizzato"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            {mySites.map((s) => (
              <SelectItem key={s.id} value={s.id} className="whitespace-normal">
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {mySites.length > 1 && (
        <div className="-mt-2 mb-4 hidden flex-wrap gap-2 sm:flex" role="group" aria-label="Cantiere visualizzato">
          {/* Il nome va a capo invece di essere tagliato: si legge e si sceglie per intero. */}
          {mySites.map((s) => (
            <Button
              key={s.id}
              variant="outline"
              aria-pressed={s.id === site.id}
              onClick={() => setSelected(s.id)}
              className="h-auto min-h-11 max-w-full justify-start py-2 text-left leading-snug whitespace-normal aria-pressed:border-navy aria-pressed:bg-navy-soft aria-pressed:font-semibold aria-pressed:text-navy sm:min-h-9 sm:py-1.5"
            >
              {s.name}
            </Button>
          ))}
        </div>
      )}

      {/* Oggi: prima il rapportino (l'azione del giorno), poi il cantiere. */}
      <div className="grid grid-cols-1 gap-3 sm:gap-4 lg:grid-cols-3">
        <div className={cn("rounded-lg border bg-card p-4 shadow-xs", !todayReport && "border-amber/70 bg-amber-soft/40")}>
          <h2 className="text-base leading-6 font-semibold text-navy sm:text-[0.9375rem]">Rapportino di oggi</h2>
          {todayReport ? (
            <>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <p className="font-semibold text-navy"><Code>{todayReport.number}</Code></p>
                <StatusBadge def={REPORT_STATUS[todayReport.status]} />
              </div>
              <p className={cn("mt-1", SECONDARY)}>
                {plural(todayReport.workers.length, "presente", "presenti")} · {plural(todayReport.works.length, "lavorazione", "lavorazioni")} · {plural(todayReport.materials.length, "materiale", "materiali")}
              </p>
              <Button asChild variant={todayReport.status === "bozza" ? "default" : "outline"} className="mt-3 min-h-11 w-full">
                <Link href={`/rapportini/${todayReport.id}`}>{todayReport.status === "bozza" ? "Completa e invia" : "Apri rapportino"}</Link>
              </Button>
            </>
          ) : (
            <>
              <p className="mt-0.5 text-sm text-foreground">
                <span className="font-medium">Non ancora compilato.</span> Presenze, lavorazioni, materiali e foto della giornata.
              </p>
              {can("reports.create") && (
                <Button asChild className="mt-3 min-h-11 w-full">
                  <Link href={`/rapportini/nuovo${q}`}>
                    <ClipboardPlus /> Compila rapportino
                  </Link>
                </Button>
              )}
            </>
          )}
        </div>

        <Link href={`/cantieri/${site.id}`} className="block rounded-lg border bg-card p-4 shadow-xs outline-none hover:border-navy/30 focus-visible:ring-2 focus-visible:ring-ring lg:col-span-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              {mySites.length === 1 && <p className="text-[0.8125rem] font-semibold text-muted-foreground-strong sm:text-xs">Il tuo cantiere</p>}
              <p className="text-base leading-6 font-semibold break-words text-navy sm:text-lg">{site.name}</p>
              <p className={cn("mt-0.5 flex items-start gap-1", SECONDARY)}>
                <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span><Code>{site.code}</Code> · {site.address}, {site.city}</span>
              </p>
            </div>
            <StatusBadge def={siteLate && site.status === "attivo" ? SITE_STATUS.in_ritardo : SITE_STATUS[site.status]} className="shrink-0" />
          </div>
          <div className="mt-3 mb-1 flex justify-between text-[0.8125rem] sm:text-xs">
            <span className="text-muted-foreground-strong">Avanzamento del cantiere</span>
            <span className="tabular font-medium">{site.progress}%</span>
          </div>
          <div aria-hidden><ProgressBar value={site.progress} tone={siteLate ? "danger" : "navy"} /></div>
          <p className={cn("mt-2", SECONDARY, siteLate && "font-medium text-danger sm:text-danger")}>
            {siteLate ? "Fine lavori prevista superata: " : "Fine prevista "}
            <Code>{formatDate(site.expectedEndDate)}</Code>
          </p>
        </Link>
      </div>

      {/* Azioni frequenti: su telefono solo icona e nome, per stare in due righe compatte. */}
      <h2 className="sr-only">Azioni rapide</h2>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:mt-4 xl:grid-cols-4">
        {can("reports.create") && (
          <Link href={`/lavori-operai${q}`} className={tileButton}>
            <ActionTile
              icon={ClipboardCheck}
              label={workPending.length ? `Verifica lavori (${workPending.length})` : "Verifica lavori"}
              description={workPending.length === 0 ? "Nessuno da verificare" : `${workPending.length} da verificare`}
            />
          </Link>
        )}
        {can("requests.create") && (
          <Link href={`/richieste/nuova${q}`} className={tileButton}>
            <ActionTile icon={PackagePlus} label="Richiedi materiali" description="Al titolare, con la data in cui servono" />
          </Link>
        )}
        {can("inventory.unload") && (
          <ConsumptionDialog
            defaultSiteId={site.id}
            trigger={
              <button type="button" className={tileButton}>
                <ActionTile icon={PackageMinus} label="Registra consumo" description="Materiale preso dal magazzino" />
              </button>
            }
          />
        )}
        {can("issues.create") && (
          <IssueDialog
            defaultSiteId={site.id}
            trigger={
              <button type="button" className={tileButton}>
                <ActionTile icon={TriangleAlert} label="Segnala un problema" description="Blocchi, danni, sicurezza" />
              </button>
            }
          />
        )}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3 xl:items-start">
        <div className="min-w-0 space-y-4 xl:col-span-2">
          <HomeCard
            title="Problemi da risolvere"
            description="Attività bloccate e segnalazioni aperte del cantiere"
            descriptionOnPhone={false}
            viewAll={{ href: "/segnalazioni", label: "Segnalazioni", srLabel: "elenco completo" }}
          >
            {blocked.length === 0 && openIssues.length === 0 ? (
              <AllClear title="Nessun blocco né segnalazione aperta" />
            ) : (
              <>
                {blocked.length > 0 && (
                  <div>
                    <GroupHeading id="pr-bloccate" tone="danger" count={blocked.length}>Attività bloccate</GroupHeading>
                    <ul className="divide-y">
                      {blocked.slice(0, WIDE).map((a, i) => (
                        <HomeRow
                          key={a.id}
                          className={previewRowClass(i)}
                          href={`/attivita?attivita=${a.id}`}
                          leading={<Ban className="size-4 text-danger" aria-hidden />}
                          title={a.title}
                          meta={<>{isPastDate(a.dueDate, now) ? <span className="font-medium text-danger">In ritardo dal <Code>{formatDate(a.dueDate)}</Code></span> : <>Scadenza <Code>{formatDate(a.dueDate)}</Code></>} · {a.progress}% · {employeeName(db, a.assigneeId)}</>}
                        />
                      ))}
                    </ul>
                    <PreviewMore href={`/attivita${q}&stato=bloccata`} label="Tutte le bloccate" count={blocked.length} />
                  </div>
                )}
                {openIssues.length > 0 && (
                  <div>
                    <GroupHeading id="pr-segnalazioni" tone={openIssues.some((i) => i.severity === "alta") ? "danger" : "warning"} count={openIssues.length}>Segnalazioni aperte</GroupHeading>
                    <ul className="divide-y">
                      {openIssues.slice(0, WIDE).map((issue, i) => (
                        <HomeRow
                          key={issue.id}
                          className={previewRowClass(i)}
                          href="/segnalazioni"
                          leading={<TriangleAlert className={cn("size-4", issue.severity === "alta" ? "text-danger" : "text-warning")} aria-hidden />}
                          title={issue.title}
                          meta={<>Aperta {formatRelative(issue.createdAt, now)}</>}
                          trailing={<><SrPrefix>Gravità</SrPrefix><StatusBadge def={ISSUE_SEVERITY[issue.severity]} /></>}
                        />
                      ))}
                    </ul>
                    <PreviewMore href="/segnalazioni" label="Tutte le segnalazioni aperte" count={openIssues.length} />
                  </div>
                )}
              </>
            )}
          </HomeCard>

          <HomeCard
            title="Attività del cantiere"
            description={blocked.length ? "Divise per scadenza. Le bloccate sono in «Problemi da risolvere»" : "Non completate, divise per scadenza"}
            viewAll={{ href: `/attivita${q}`, label: "Attività", srLabel: "elenco completo del cantiere" }}
          >
            {open.length === blocked.length ? (
              <AllClear title={open.length === 0 ? "Nessuna attività aperta" : "Nessun'altra attività aperta"} />
            ) : (
              <>
                {byTiming.in_ritardo.length > 0 && (
                  <div>
                    <GroupHeading id="att-ritardo" tone="danger" count={byTiming.in_ritardo.length}>In ritardo</GroupHeading>
                    <ul className="divide-y">{byTiming.in_ritardo.slice(0, WIDE).map((a, i) => activityRow(a, "in_ritardo", i))}</ul>
                    <PreviewMore href={`/attivita${q}&scadute=1`} label="Tutte le attività in ritardo" count={byTiming.in_ritardo.length} />
                  </div>
                )}
                <div>
                  <GroupHeading id="att-oggi" tone="info" count={byTiming.oggi.length}>Oggi</GroupHeading>
                  {byTiming.oggi.length === 0 ? (
                    <p className={cn("px-4 py-3 md:px-5", SECONDARY)}>Nessuna attività in corso o da iniziare oggi.</p>
                  ) : (
                    <>
                      <ul className="divide-y">{byTiming.oggi.slice(0, WIDE).map((a, i) => activityRow(a, "oggi", i))}</ul>
                      <PreviewMore href={`/attivita${q}`} label="Tutte le attività di oggi" count={byTiming.oggi.length} />
                    </>
                  )}
                </div>
                {byTiming.in_programma.length > 0 && (
                  <div>
                    <GroupHeading id="att-programma" count={byTiming.in_programma.length}>In programma</GroupHeading>
                    <ul className="divide-y">{byTiming.in_programma.slice(0, 2).map((a, i) => activityRow(a, "in_programma", i, 1))}</ul>
                    <PreviewMore href={`/attivita${q}`} label="Tutte le attività in programma" count={byTiming.in_programma.length} phone={1} wide={2} />
                  </div>
                )}
              </>
            )}
          </HomeCard>
        </div>

        <div className="min-w-0 space-y-4">
          {can("reports.create") && (
            <HomeCard title="Da verificare" description="Lavori degli operai e rapportini da sistemare">
              {workPending.length === 0 && toFix.length === 0 ? (
                <AllClear title="Niente da verificare" hint="Nessun lavoro degli operai in attesa e nessun rapportino da correggere." />
              ) : (
                <>
                  {workPending.length > 0 && (
                    <div>
                      <GroupHeading id="ver-lavori" count={workPending.length}>Lavori degli operai</GroupHeading>
                      <ul className="divide-y">
                        {workPending.slice(0, WIDE).map((w, i) => (
                          <HomeRow
                            key={w.id}
                            className={previewRowClass(i)}
                            href={`/lavori-operai/${w.id}`}
                            title={db.activities.find((a) => a.id === w.activityId)?.title ?? "Lavoro registrato"}
                            meta={<>{employeeName(db, w.employeeId)} · <Code>{formatDate(w.date)}</Code> · {w.hours.toLocaleString("it-IT")} h</>}
                          />
                        ))}
                      </ul>
                      <PreviewMore href={`/lavori-operai${q}`} label="Tutti i lavori da verificare" count={workPending.length} />
                    </div>
                  )}
                  {toFix.length > 0 && (
                    <div>
                      <GroupHeading id="ver-rapportini" tone="warning" count={toFix.length}>Rapportini da completare o correggere</GroupHeading>
                      <ul className="divide-y">
                        {toFix.slice(0, WIDE).map((r, i) => (
                          <HomeRow
                            key={r.id}
                            className={previewRowClass(i)}
                            href={`/rapportini/${r.id}`}
                            title={<><Code>{r.number}</Code> · <Code>{formatDate(r.date)}</Code></>}
                            meta={r.status === "respinto" && r.rejectionReason ? r.rejectionReason : "Bozza non ancora inviata"}
                            metaClassName={r.status === "respinto" ? "text-danger sm:text-danger" : undefined}
                            trailing={<StatusBadge def={REPORT_STATUS[r.status]} />}
                          />
                        ))}
                      </ul>
                      <PreviewMore href={`/rapportini${q}`} label="Tutti i rapportini" count={toFix.length} />
                    </div>
                  )}
                </>
              )}
            </HomeCard>
          )}

          {showMaterials && (
            <HomeCard
              title="Materiali del cantiere"
              description="Richieste, consegne e scorte dei prodotti usati o richiesti qui"
              descriptionOnPhone={false}
              viewAll={can("requests.view") ? { href: `/richieste${q}`, label: "Richieste", srLabel: "elenco completo del cantiere" } : undefined}
            >
              {waiting.length === 0 && incoming.length === 0 && lowForSite.length === 0 ? (
                <AllClear title="Nessun materiale in attesa" hint="Nessuna richiesta da approvare, consegna in arrivo o prodotto sotto scorta per questo cantiere." />
              ) : (
                <>
                  {waiting.length > 0 && (
                    <div>
                      <GroupHeading id="mat-attesa" count={waiting.length}>In attesa di approvazione</GroupHeading>
                      <ul className="divide-y">
                        {waiting.slice(0, WIDE).map((r, i) => {
                          const overdue = isPastDate(r.neededBy, now);
                          return (
                            <HomeRow
                              key={r.id}
                              className={previewRowClass(i)}
                              href={`/richieste/${r.id}`}
                              title={<Code>{r.number}</Code>}
                              meta={<>{overdue ? <span className="font-medium text-danger">In ritardo: serviva entro il <Code>{formatDate(r.neededBy)}</Code></span> : <>Serve entro il <Code>{formatDate(r.neededBy)}</Code></>} · {plural(r.items.length, "prodotto", "prodotti")}</>}
                              trailing={<><SrPrefix>Priorità</SrPrefix><StatusBadge def={PRIORITY[r.priority]} /></>}
                            />
                          );
                        })}
                      </ul>
                      <PreviewMore href={`/richieste${q}`} label="Tutte le richieste del cantiere" count={waiting.length} />
                    </div>
                  )}
                  {incoming.length > 0 && (
                    <div>
                      <GroupHeading id="mat-arrivo" count={incoming.length}>Da consegnare in cantiere</GroupHeading>
                      <ul className="divide-y">
                        {incoming.slice(0, WIDE).map(({ request: r, item, missing }, i) => {
                          const p = productOf(item.productId);
                          return (
                            <HomeRow
                              key={item.id}
                              className={previewRowClass(i)}
                              href={`/richieste/${r.id}`}
                              title={p?.name ?? "Prodotto"}
                              meta={<><Code>{r.number}</Code> · {REQUEST_STATUS[r.status].label} · serve entro il <Code>{formatDate(r.neededBy)}</Code></>}
                              trailing={<span className="tabular text-sm font-semibold whitespace-nowrap">{p ? formatQty(missing, p.unit) : missing}</span>}
                            />
                          );
                        })}
                      </ul>
                      <PreviewMore href={`/richieste${q}`} label="Tutti i materiali da consegnare" count={incoming.length} />
                    </div>
                  )}
                  {lowForSite.length > 0 && (
                    <div>
                      <GroupHeading id="mat-scorta" tone="warning" count={lowForSite.length}>Sotto scorta in magazzino</GroupHeading>
                      <ul className="divide-y">
                        {lowForSite.slice(0, WIDE).map(({ product, stock }, i) => (
                          <HomeRow
                            key={product.id}
                            className={previewRowClass(i)}
                            href={`/magazzino/${product.id}`}
                            title={product.name}
                            meta={<>Scorta minima <span className="whitespace-nowrap">{formatQty(product.minStock, product.unit)}</span></>}
                            trailing={<span className="tabular text-sm font-semibold whitespace-nowrap text-warning">{formatQty(stock, product.unit)}</span>}
                          />
                        ))}
                      </ul>
                      <PreviewMore href="/magazzino?scorta=bassa" label="Tutti i prodotti sotto scorta" count={lowForSite.length} />
                    </div>
                  )}
                </>
              )}
            </HomeCard>
          )}

          <HomeCard
            title="Squadra"
            description={todayReport ? `${plural(presentToday.size, "presente", "presenti")} secondo il rapportino di oggi` : "Le presenze si confermano nel rapportino di oggi"}
          >
            {crew.length === 0 ? (
              <EmptyState compact title="Nessuna persona assegnata" />
            ) : (
              <ul className="divide-y">
                {crew.map((e) => {
                  const present = presentToday.has(e.id);
                  return (
                    <li key={e.id} className="flex min-h-13 items-center gap-3 px-4 py-2.5 md:px-5">
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm leading-5 font-medium break-words">{e.firstName} {e.lastName}</span>
                        <span className={cn("block", SECONDARY)}>{e.jobTitle}</span>
                      </span>
                      {availabilityOf(e) !== "attivo" ? (
                        <StatusBadge def={employeeStatusDef(e)} />
                      ) : todayReport ? (
                        <StatusBadge label={present ? "Presente" : "Non registrato"} tone={present ? "success" : "neutral"} />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </HomeCard>
        </div>
      </div>
    </>
  );
}
