"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ArrowRight, Camera, ClipboardPlus, ListChecks, MapPin, PackageMinus, PackagePlus, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ProgressBar } from "@/components/shared/misc";
import { ConsumptionDialog } from "@/components/quick-actions/consumption-dialog";
import { IssueDialog } from "@/components/quick-actions/issue-dialog";
import { ActivityProgressDialog } from "@/components/attivita/activity-progress-dialog";
import { useCurrentUser, useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { ACTIVITY_STATUS, ISSUE_SEVERITY, MOVEMENT_TYPE, PRIORITY, REPORT_STATUS, REQUEST_STATUS, ROLE_LABELS, SITE_STATUS } from "@/config/labels";
import { formatDate, formatDateLong, formatQty, formatRelative } from "@/lib/utils/format";
import { isPastDate } from "@/lib/utils/dates";
import { employeeName } from "@/lib/domain/core";
import { cn } from "@/lib/utils";
import { isAuthEnabled } from "@/config/env";

function QuickAction({ icon: Icon, label, description }: { icon: typeof Camera; label: string; description: string }) {
  return (
    <span className="flex h-full items-center gap-3 rounded-lg border bg-card p-3 text-left transition-colors hover:border-navy/30 active:bg-muted/50">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-md bg-navy text-white">
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-navy">{label}</span>
        <span className="block text-xs text-muted-foreground">{description}</span>
      </span>
    </span>
  );
}

/** Dashboard operativa per capocantiere e operaio (pensata per smartphone). */
export function FieldDashboard() {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const siteIds = useVisibleSiteIds();
  const now = useMemo(() => new Date(), []);
  const hour = now.getHours();
  const greeting = hour < 13 ? "Buongiorno" : hour < 18 ? "Buon pomeriggio" : "Buonasera";

  const mySites = db.sites.filter((s) => !s.deletedAt && siteIds?.has(s.id));
  const operational = mySites.filter((s) => ["attivo", "in_ritardo", "sospeso"].includes(s.status));
  const defaultSite = operational[0]?.id ?? null;
  const isForeman = user.role === "capocantiere";

  const myActivities = db.activities
    .filter((a) => siteIds?.has(a.siteId) && a.status !== "completata")
    .filter((a) => (isForeman ? true : a.assigneeId === user.employeeId))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const myReports = db.dailyReports.filter((r) => r.authorId === user.id).sort((a, b) => b.date.localeCompare(a.date));
  const toFix = myReports.filter((r) => r.status === "bozza" || r.status === "respinto");
  const myRequests = db.materialRequests.filter((r) => siteIds?.has(r.siteId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5);
  const openIssues = db.issues.filter((i) => siteIds?.has(i.siteId) && i.status === "aperta");
  const recentSiteMovements = db.movements
    .filter((m) => m.siteId && siteIds?.has(m.siteId))
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .slice(0, 5);

  return (
    <>
      <PageHeader
        title={`${greeting}, ${user.fullName.split(" ")[0]}`}
        description={`${formatDateLong(now)} · ${ROLE_LABELS[user.role]}${isAuthEnabled ? "" : " (simulato)"}`}
      />

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {can("reports.create") && (
          <Link href={`/rapportini/nuovo${defaultSite ? `?cantiere=${defaultSite}` : ""}`} className="block">
            <QuickAction icon={ClipboardPlus} label="Nuovo rapportino" description="Presenze, lavorazioni, materiali e foto" />
          </Link>
        )}
        {can("requests.create") && (
          <Link href={`/richieste/nuova${defaultSite ? `?cantiere=${defaultSite}` : ""}`} className="block">
            <QuickAction icon={PackagePlus} label="Richiedi materiali" description="Invia una richiesta al titolare" />
          </Link>
        )}
        <ConsumptionDialog
          defaultSiteId={defaultSite}
          trigger={<button type="button" className="block w-full"><QuickAction icon={PackageMinus} label="Registra materiale usato" description="Scarico dal magazzino al cantiere" /></button>}
        />
        <IssueDialog
          defaultSiteId={defaultSite}
          trigger={<button type="button" className="block w-full"><QuickAction icon={TriangleAlert} label="Invia segnalazione" description="Problemi o blocchi, con foto" /></button>}
        />
        {!isForeman && (
          <Link href="/attivita" className="block">
            <QuickAction icon={ListChecks} label="Le mie attività" description="Aggiorna avanzamento e ore" />
          </Link>
        )}
      </div>

      <h2 className="mt-6 mb-2 text-sm font-semibold text-navy">{isForeman ? "I miei cantieri" : "Il mio cantiere"}</h2>
      {mySites.length === 0 ? (
        <div className="rounded-lg border bg-card"><EmptyState title="Nessun cantiere assegnato" description="Contatta il titolare per l'assegnazione." /></div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {mySites.map((s) => {
            const late = s.status === "in_ritardo" || (s.status === "attivo" && isPastDate(s.expectedEndDate, now));
            const crew = db.employees.filter((e) => e.siteId === s.id).length;
            return (
              <Link key={s.id} href={`/cantieri/${s.id}`} className="rounded-lg border bg-card p-4 hover:border-navy/30">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-navy">{s.name}</p>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground"><MapPin className="size-3" />{s.address}, {s.city}</p>
                  </div>
                  <StatusBadge def={late && s.status === "attivo" ? SITE_STATUS.in_ritardo : SITE_STATUS[s.status]} />
                </div>
                <div className="mt-3 mb-1 flex justify-between text-xs"><span className="text-muted-foreground">Avanzamento</span><span className="font-medium tabular">{s.progress}%</span></div>
                <ProgressBar value={s.progress} tone={late ? "danger" : "navy"} />
                <p className="mt-2 text-xs text-muted-foreground">Fine prevista {formatDate(s.expectedEndDate)} · {crew} {crew === 1 ? "persona" : "persone"} in squadra · Resp. {employeeName(db, s.foremanId)}</p>
              </Link>
            );
          })}
        </div>
      )}

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard
          title={isForeman ? "Attività aperte nei miei cantieri" : "Le mie attività"}
          action={<Button asChild variant="ghost" size="sm"><Link href="/attivita">Tutte <ArrowRight /></Link></Button>}
          contentClassName="p-0"
        >
          {myActivities.length === 0 ? (
            <EmptyState compact title="Nessuna attività aperta" />
          ) : (
            <ul className="divide-y">
              {myActivities.slice(0, 6).map((a) => {
                const overdue = isPastDate(a.dueDate, now);
                const canUpdate = can("activities.update") && (isForeman || a.assigneeId === user.employeeId);
                return (
                  <li key={a.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-sm font-medium">{a.title}</p>
                        <StatusBadge def={ACTIVITY_STATUS[a.status]} />
                        {a.priority === "urgente" && <StatusBadge def={PRIORITY.urgente} dot={false} />}
                      </div>
                      <p className={cn("mt-0.5 text-xs", overdue ? "font-medium text-danger" : "text-muted-foreground")}>
                        {db.sites.find((s) => s.id === a.siteId)?.name} · scadenza {formatDate(a.dueDate)}{overdue ? " (scaduta)" : ""}
                      </p>
                      <ProgressBar value={a.progress} className="mt-1.5" tone={a.status === "bloccata" ? "danger" : "navy"} />
                    </div>
                    {canUpdate && (
                      <ActivityProgressDialog activity={a} trigger={<Button variant="outline" size="sm">Aggiorna</Button>} />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>

        {isForeman ? (
          <SectionCard
            title="I miei rapportini"
            description={toFix.length ? `${toFix.length} da completare o correggere` : "Ultimi rapportini inviati"}
            action={<Button asChild variant="ghost" size="sm"><Link href="/rapportini">Tutti <ArrowRight /></Link></Button>}
            contentClassName="p-0"
          >
            {myReports.length === 0 ? (
              <EmptyState compact title="Nessun rapportino" />
            ) : (
              <ul className="divide-y">
                {[...toFix, ...myReports.filter((r) => !toFix.includes(r))].slice(0, 6).map((r) => (
                  <li key={r.id}>
                    <Link href={`/rapportini/${r.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/40">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{r.number} · {db.sites.find((s) => s.id === r.siteId)?.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{formatDate(r.date)}{r.status === "respinto" && r.rejectionReason ? ` · ${r.rejectionReason}` : ""}</span>
                      </span>
                      <StatusBadge def={REPORT_STATUS[r.status]} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        ) : (
          <SectionCard title="Materiali movimentati nel mio cantiere" contentClassName="p-0">
            {recentSiteMovements.length === 0 ? (
              <EmptyState compact title="Nessun movimento recente" />
            ) : (
              <ul className="divide-y">
                {recentSiteMovements.map((m) => {
                  const p = db.products.find((x) => x.id === m.productId);
                  return (
                    <li key={m.id} className="flex items-center gap-3 px-4 py-2.5">
                      <StatusBadge def={MOVEMENT_TYPE[m.type]} label={MOVEMENT_TYPE[m.type].short} />
                      <span className="min-w-0 flex-1 truncate text-sm">{p?.name}</span>
                      <span className="shrink-0 whitespace-nowrap text-sm font-medium tabular">{p ? formatQty(m.quantity, p.unit) : ""}</span>
                      <span className="hidden w-24 text-right text-xs text-muted-foreground sm:block">{formatRelative(m.occurredAt, now)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>
        )}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {can("requests.view") && (
          <SectionCard
            title="Richieste materiali"
            action={<Button asChild variant="ghost" size="sm"><Link href="/richieste">Tutte <ArrowRight /></Link></Button>}
            contentClassName="p-0"
          >
            {myRequests.length === 0 ? (
              <EmptyState compact title="Nessuna richiesta" />
            ) : (
              <ul className="divide-y">
                {myRequests.map((r) => (
                  <li key={r.id}>
                    <Link href={`/richieste/${r.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/40">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{r.number} · {db.sites.find((s) => s.id === r.siteId)?.name}</span>
                        <span className="block text-xs text-muted-foreground">Necessaria entro {formatDate(r.neededBy)}</span>
                      </span>
                      <StatusBadge def={REQUEST_STATUS[r.status]} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        )}
        <SectionCard title="Segnalazioni aperte" contentClassName="p-0">
          {openIssues.length === 0 ? (
            <EmptyState compact title="Nessuna segnalazione aperta" />
          ) : (
            <ul className="divide-y">
              {openIssues.map((i) => (
                <li key={i.id}>
                  <Link href={`/cantieri/${i.siteId}?tab=panoramica`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/40">
                    <TriangleAlert className={cn("size-4 shrink-0", i.severity === "alta" ? "text-danger" : "text-warning")} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{i.title}</span>
                      <span className="block text-xs text-muted-foreground">{db.sites.find((s) => s.id === i.siteId)?.name} · {formatRelative(i.createdAt, now)}</span>
                    </span>
                    <StatusBadge def={ISSUE_SEVERITY[i.severity]} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </>
  );
}
