"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Bot, CalendarX2, ClipboardCheck, ClipboardPlus, FilePen, MapPin, PackageMinus, PackagePlus, TriangleAlert, Users } from "lucide-react";
import { AttentionList, type AttentionItem } from "@/components/shared/attention-list";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { visibleWorkEntries } from "@/features/worker/service";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ProgressBar } from "@/components/shared/misc";
import { ConsumptionDialog } from "@/components/quick-actions/consumption-dialog";
import { IssueDialog } from "@/components/quick-actions/issue-dialog";
import { ActivityProgressDialog } from "@/components/attivita/activity-progress-dialog";
import { useCurrentUser, useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { ACTIVITY_STATUS, EMPLOYEE_STATUS, ISSUE_SEVERITY, PRIORITY, REPORT_STATUS, REQUEST_STATUS, SITE_STATUS } from "@/config/labels";
import { formatDate, formatDateLong, formatQty, formatRelative } from "@/lib/utils/format";
import { isPastDate, todayISO } from "@/lib/utils/dates";
import { employeeName } from "@/lib/domain/core";
import { cn } from "@/lib/utils";
import { ActivityCalendar } from "./activity-calendar";

/** Riquadro azione rapida: grande, con descrizione, utilizzabile con i guanti. */
export function ActionTile({ icon: Icon, label, description, primary }: { icon: typeof MapPin; label: string; description: string; primary?: boolean }) {
  return (
    <span
      className={cn(
        "flex h-full min-h-24 flex-col items-start gap-2 rounded-lg border p-3 text-left shadow-xs transition-colors sm:min-h-16 sm:flex-row sm:items-center sm:gap-3",
        primary ? "border-navy bg-navy text-white hover:bg-navy-2" : "bg-card hover:border-navy/30 active:bg-muted/50",
      )}
    >
      <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-md sm:size-11", primary ? "bg-white/10 text-amber" : "bg-navy-soft text-navy")}>
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className={cn("block text-sm leading-snug font-semibold", primary ? "text-white" : "text-navy")}>{label}</span>
        <span className={cn("block text-xs", primary ? "text-white/80" : "text-muted-foreground")}>{description}</span>
      </span>
    </span>
  );
}

const tileButton = "block w-full rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

/** Home del capocantiere: il cantiere di oggi, la squadra, i lavori e ciò che manca. */
export function ForemanHome() {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const siteIds = useVisibleSiteIds();
  const now = useMemo(() => new Date(), []);
  const today = todayISO(now);
  const workPending = visibleWorkEntries(db, user, siteIds).filter((w) => w.status === "da_verificare").length;
  const greeting = now.getHours() < 13 ? "Buongiorno" : now.getHours() < 18 ? "Buon pomeriggio" : "Buonasera";

  const mySites = db.sites.filter((s) => !s.deletedAt && s.status !== "archiviato" && siteIds?.has(s.id));
  const operational = mySites.filter((s) => ["attivo", "in_ritardo", "sospeso"].includes(s.status));
  const [selected, setSelected] = useState<string | null>(null);
  const site = mySites.find((s) => s.id === selected) ?? operational[0] ?? mySites[0] ?? null;

  if (!site) {
    return (
      <>
        <PageHeader eyebrow="Capocantiere" title={`${greeting}, ${user.fullName.split(" ")[0]}`} description={formatDateLong(now)} />
        <div className="rounded-lg border bg-card shadow-xs">
          <EmptyState title="Nessun cantiere assegnato" description="Chiedi al titolare di assegnarti un cantiere." />
        </div>
      </>
    );
  }

  const late = site.status === "in_ritardo" || (site.status === "attivo" && isPastDate(site.expectedEndDate, now));
  const siteActivities = db.activities.filter((a) => a.siteId === site.id && a.status !== "completata").sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const todayWork = siteActivities.filter((a) => a.status === "in_corso" || (a.startDate <= today && a.dueDate >= today));
  const crew = db.employees.filter((e) => e.siteId === site.id);
  const reports = db.dailyReports.filter((r) => r.siteId === site.id).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const todayReport = reports.find((r) => r.date === today) ?? null;
  const presentToday = new Set(todayReport?.workers.map((w) => w.employeeId) ?? []);
  const toFix = reports.filter((r) => r.authorId === user.id && (r.status === "bozza" || r.status === "respinto"));
  const siteRequests = db.materialRequests.filter((r) => r.siteId === site.id);
  const waiting = siteRequests.filter((r) => r.status === "in_attesa");
  const needed = siteRequests
    .filter((r) => ["approvata", "in_ordine", "parzialmente_consegnata"].includes(r.status))
    .flatMap((r) =>
      r.items
        .map((it) => ({ request: r, item: it, missing: (it.quantityApproved ?? it.quantityRequested) - it.quantityDelivered }))
        .filter((x) => x.missing > 0),
    );
  const openIssues = db.issues.filter((i) => i.siteId === site.id && i.status === "aperta");
  const productOf = (id: string) => db.products.find((p) => p.id === id);
  const overdueActivities = siteActivities.filter((a) => isPastDate(a.dueDate, now)).length;
  const highIssues = openIssues.filter((i) => i.severity === "alta").length;
  const attention: AttentionItem[] = [
    {
      key: "lavori",
      count: workPending,
      label: workPending === 1 ? "lavoro degli operai da verificare" : "lavori degli operai da verificare",
      hint: "Conferma ore e materiali oppure chiedi una correzione",
      href: "/lavori-operai",
      icon: ClipboardCheck,
      tone: "amber",
    },
    {
      key: "rapportini",
      count: toFix.length,
      label: toFix.length === 1 ? "rapportino da completare o correggere" : "rapportini da completare o correggere",
      hint: "Bozze e rapportini respinti",
      href: "/rapportini",
      icon: FilePen,
      tone: "warning",
    },
    {
      key: "problemi",
      count: openIssues.length,
      label: openIssues.length === 1 ? "segnalazione aperta" : "segnalazioni aperte",
      hint: highIssues ? `${highIssues} di gravità alta` : "Dal cantiere",
      href: "/segnalazioni",
      icon: TriangleAlert,
      tone: highIssues ? "danger" : "warning",
    },
    {
      key: "scadute",
      count: overdueActivities,
      label: "attività in ritardo",
      hint: "Scadenza superata",
      href: `/attivita?cantiere=${site.id}&scadute=1`,
      icon: CalendarX2,
      tone: "danger",
    },
  ];
  const q = `?cantiere=${site.id}`;

  return (
    <>
      <PageHeader
        eyebrow="Capocantiere"
        title={`${greeting}, ${user.fullName.split(" ")[0]}`}
        description={<span className="first-letter:uppercase">{formatDateLong(now)}</span>}
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/assistente"><Bot /> Assistente digitale</Link>
          </Button>
        }
      />

      {mySites.length > 1 && (
        <div className="scrollbar-none -mx-1 mb-4 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Cantiere visualizzato">
          {mySites.map((s) => (
            <Button key={s.id} variant={s.id === site.id ? "default" : "outline"} aria-pressed={s.id === site.id} onClick={() => setSelected(s.id)} className="shrink-0">
              {s.name}
            </Button>
          ))}
        </div>
      )}

      <section aria-labelledby="da-gestire" className="mb-4">
        <h2 id="da-gestire" className="eyebrow mb-2 text-muted-foreground-strong">Da gestire</h2>
        <AttentionList items={attention} columns={2} emptyTitle="Tutto in ordine" emptyHint="Nessun lavoro da verificare, rapportino da correggere, segnalazione aperta o attività in ritardo." />
      </section>

      {/* Il mio cantiere + rapportino di oggi */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Link href={`/cantieri/${site.id}`} className="block rounded-lg border bg-card shadow-xs p-4 outline-none hover:border-navy/30 focus-visible:ring-2 focus-visible:ring-ring lg:col-span-2">
          <p className="eyebrow text-muted-foreground-strong">Il mio cantiere</p>
          <div className="mt-1 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-lg font-semibold text-navy">{site.name}</p>
              <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                <MapPin className="size-3.5" aria-hidden />
                {site.address}, {site.city} · {site.code}
              </p>
            </div>
            <StatusBadge def={late && site.status === "attivo" ? SITE_STATUS.in_ritardo : SITE_STATUS[site.status]} />
          </div>
          <div className="mt-3 mb-1 flex justify-between text-xs">
            <span className="text-muted-foreground">Avanzamento</span>
            <span className="tabular font-medium">{site.progress}%</span>
          </div>
          <ProgressBar value={site.progress} tone={late ? "danger" : "navy"} label={`Avanzamento ${site.name}`} />
          <p className="mt-2 text-xs text-muted-foreground">
            Fine prevista {formatDate(site.expectedEndDate)} · {crew.length} {crew.length === 1 ? "persona" : "persone"} in squadra · {openIssues.length}{" "}
            {openIssues.length === 1 ? "segnalazione aperta" : "segnalazioni aperte"}
          </p>
        </Link>

        <div className={cn("rounded-lg border bg-card shadow-xs p-4", !todayReport && "border-l-[3px] border-l-amber")}>
          <p className="eyebrow text-muted-foreground-strong">Rapportino di oggi</p>
          {todayReport ? (
            <>
              <div className="mt-1 flex items-center gap-2">
                <ClipboardCheck className="size-5 text-success" aria-hidden />
                <p className="font-semibold text-navy">{todayReport.number}</p>
                <StatusBadge def={REPORT_STATUS[todayReport.status]} />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {todayReport.workers.length} {todayReport.workers.length === 1 ? "presente" : "presenti"} · {todayReport.works.length} {todayReport.works.length === 1 ? "lavorazione" : "lavorazioni"} · {todayReport.materials.length} {todayReport.materials.length === 1 ? "materiale" : "materiali"}
              </p>
              <Button asChild variant="outline" className="mt-3 w-full">
                <Link href={`/rapportini/${todayReport.id}`}>Apri rapportino</Link>
              </Button>
            </>
          ) : (
            <>
              <p className="mt-1 text-sm text-foreground">Non ancora compilato.</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Presenze, lavori, materiali e foto della giornata.</p>
              {can("reports.create") && (
                <Button asChild className="mt-3 w-full">
                  <Link href={`/rapportini/nuovo${q}`}>
                    <ClipboardPlus /> Compila rapportino
                  </Link>
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Azioni rapide */}
      <h2 className="sr-only">Azioni rapide</h2>
      <div className="mt-4 grid grid-cols-2 gap-2 xl:grid-cols-4">
        {can("reports.create") && (
          <Link href="/lavori-operai" className={tileButton}>
            <ActionTile
              icon={ClipboardCheck}
              label="Lavori degli operai"
              description={workPending === 0 ? "Nessuno da verificare" : workPending === 1 ? "1 da verificare" : `${workPending} da verificare`}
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
                <ActionTile icon={PackageMinus} label="Registra consumo" description="Materiale preso dal magazzino per il cantiere" />
              </button>
            }
          />
        )}
        {can("issues.create") && (
          <IssueDialog
            defaultSiteId={site.id}
            trigger={
              <button type="button" className={tileButton}>
                <ActionTile icon={TriangleAlert} label="Segnala un problema" description="Blocchi, danni, sicurezza, con foto" />
              </button>
            }
          />
        )}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard
          title="Attività di oggi"
          description={todayWork.length ? `${todayWork.length} attività in corso o previste per oggi` : undefined}
          viewAll={{ href: `/attivita${q}`, label: "Attività" }}
          contentClassName="p-0"
        >
          {todayWork.length === 0 ? (
            <EmptyState compact title="Nessuna attività prevista per oggi" />
          ) : (
            <ul className="divide-y">
              {todayWork.slice(0, 6).map((a) => (
                <li key={a.id} className="flex items-center gap-3 px-4 py-3 md:px-5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{a.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {employeeName(db, a.assigneeId)} · {a.category}
                    </span>
                  </span>
                  <StatusBadge def={ACTIVITY_STATUS[a.status]} />
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title={<span className="flex items-center gap-2"><Users className="size-4" aria-hidden /> Squadra</span>}
          description={todayReport ? `${presentToday.size} ${presentToday.size === 1 ? "presente" : "presenti"} secondo il rapportino di oggi` : "Presenze da confermare nel rapportino di oggi"}
          contentClassName="p-0"
        >
          {crew.length === 0 ? (
            <EmptyState compact title="Nessuna persona assegnata" />
          ) : (
            <ul className="divide-y">
              {crew.map((e) => {
                const present = presentToday.has(e.id);
                return (
                  <li key={e.id} className="flex items-center gap-3 px-4 py-2.5 md:px-5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">
                        {e.firstName} {e.lastName}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">{e.jobTitle}</span>
                    </span>
                    {e.status !== "attivo" ? (
                      <StatusBadge def={EMPLOYEE_STATUS[e.status]} />
                    ) : todayReport ? (
                      <StatusBadge label={present ? "Presente" : "Non registrato"} tone={present ? "success" : "neutral"} />
                    ) : (
                      <StatusBadge label="In servizio" tone="neutral" />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title="Avanzamento attività"
          viewAll={{ href: `/attivita${q}`, label: "Tutte" }}
          contentClassName="p-0"
        >
          {siteActivities.length === 0 ? (
            <EmptyState compact title="Nessuna attività aperta" />
          ) : (
            <ul className="divide-y">
              {siteActivities.slice(0, 6).map((a) => {
                const overdue = isPastDate(a.dueDate, now);
                return (
                  <li key={a.id} className="flex items-center gap-3 px-4 py-3 md:px-5">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-sm font-medium">{a.title}</p>
                        {a.priority === "urgente" && <StatusBadge def={PRIORITY.urgente} dot={false} />}
                      </div>
                      <p className={cn("mt-0.5 text-xs", overdue ? "font-medium text-danger" : "text-muted-foreground")}>
                        {a.progress}% · scadenza {formatDate(a.dueDate)}
                        {overdue ? " (in ritardo)" : ""}
                      </p>
                      <ProgressBar value={a.progress} className="mt-1.5" tone={a.status === "bloccata" ? "danger" : "navy"} label={`Avanzamento ${a.title}`} />
                    </div>
                    {can("activities.update") && <ActivityProgressDialog activity={a} trigger={<Button variant="outline">Aggiorna</Button>} />}
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title="Materiali necessari"
          description="Richiesti e approvati, non ancora arrivati in cantiere"
          viewAll={{ href: "/richieste", label: "Richieste" }}
          contentClassName="p-0"
        >
          {needed.length === 0 && waiting.length === 0 ? (
            <EmptyState compact title="Nessun materiale in arrivo" />
          ) : (
            <ul className="divide-y">
              {waiting.map((r) => (
                <li key={r.id}>
                  <Link href={`/richieste/${r.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 outline-none hover:bg-muted/40 focus-visible:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring md:px-5">
                    <PackagePlus className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{r.number} · in attesa di approvazione</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {r.items.length} {r.items.length === 1 ? "prodotto" : "prodotti"} · serve entro {formatDate(r.neededBy)}
                      </span>
                    </span>
                    <StatusBadge def={REQUEST_STATUS[r.status]} />
                  </Link>
                </li>
              ))}
              {needed.slice(0, 6).map(({ request: r, item, missing }) => {
                const p = productOf(item.productId);
                return (
                  <li key={item.id}>
                    <Link href={`/richieste/${r.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 outline-none hover:bg-muted/40 focus-visible:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring md:px-5">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">{p?.name ?? "Prodotto"}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {r.number} · serve entro {formatDate(r.neededBy)}
                        </span>
                      </span>
                      <span className="tabular shrink-0 text-sm font-semibold">{p ? formatQty(missing, p.unit) : missing}</span>
                      <StatusBadge def={REQUEST_STATUS[r.status]} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>

        {can("reports.create") && (
          <SectionCard
            title="Rapportini"
            description={toFix.length ? `${toFix.length} da completare o correggere` : "Ultimi rapportini del cantiere"}
            viewAll={{ href: "/rapportini", label: "Tutti" }}
            contentClassName="p-0"
          >
            {reports.length === 0 ? (
              <EmptyState compact title="Nessun rapportino" />
            ) : (
              <ul className="divide-y">
                {[...toFix, ...reports.filter((r) => !toFix.includes(r))].slice(0, 5).map((r) => (
                  <li key={r.id}>
                    <Link href={`/rapportini/${r.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 outline-none hover:bg-muted/40 focus-visible:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring md:px-5">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">
                          {r.number} · {formatDate(r.date)}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {r.workers.length} {r.workers.length === 1 ? "presente" : "presenti"}
                          {r.status === "respinto" && r.rejectionReason ? ` · ${r.rejectionReason}` : ""}
                        </span>
                      </span>
                      <StatusBadge def={REPORT_STATUS[r.status]} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        )}

        <SectionCard
          title="Segnalazioni aperte"
          viewAll={{ href: "/segnalazioni", label: "Segnalazioni" }}
          contentClassName="p-0"
        >
          {openIssues.length === 0 ? (
            <EmptyState compact title="Nessuna segnalazione aperta" />
          ) : (
            <ul className="divide-y">
              {openIssues.map((i) => (
                <li key={i.id}>
                  <Link href="/segnalazioni" className="flex min-h-14 items-center gap-3 px-4 py-2.5 outline-none hover:bg-muted/40 focus-visible:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring md:px-5">
                    <TriangleAlert className={cn("size-4 shrink-0", i.severity === "alta" ? "text-danger" : "text-warning")} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{i.title}</span>
                      <span className="block text-xs text-muted-foreground">{formatRelative(i.createdAt, now)}</span>
                    </span>
                    <StatusBadge def={ISSUE_SEVERITY[i.severity]} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>

      <div className="mt-4">
        <ActivityCalendar db={db} now={now} siteIds={new Set([site.id])} />
      </div>
    </>
  );
}
