"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ClipboardPlus, FileText, Pencil, Plus, TriangleAlert, PackageMinus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionCard, InfoItem } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { DataTable, type Column } from "@/components/shared/data-table";
import { Mono, ProgressBar } from "@/components/shared/misc";
import { PhotoGallery } from "@/components/shared/photos";
import { SegmentedBreakdown } from "@/components/charts/chart-kit";
import { ActivityProgressDialog } from "@/components/attivita/activity-progress-dialog";
import { ActivityFormDialog } from "@/components/attivita/activity-form-dialog";
import { ConsumptionDialog } from "@/components/quick-actions/consumption-dialog";
import { IssueDialog } from "@/components/quick-actions/issue-dialog";
import { IssueResolveDialog } from "./issue-resolve-dialog";
import { SiteTimeline } from "./site-timeline";
import { useCurrentUser, useDb, usePermission } from "@/store/hooks";
import {
  ACTIVITY_STATUS,
  DOCUMENT_CATEGORY,
  DOCUMENT_STATUS,
  EXPENSE_CATEGORY,
  EXPENSE_NATURE,
  ISSUE_SEVERITY,
  MOVEMENT_TYPE,
  PRIORITY,
  REPORT_STATUS,
  SITE_STATUS,
} from "@/config/labels";
import { COUNTED_REPORT_STATUSES, isSiteLate, reportHours, siteCosts } from "@/lib/domain/metrics";
import { siteMaterialSummary } from "@/lib/domain/inventory";
import { buildSiteTimeline } from "@/features/sites/timeline";
import { employeeName, userName } from "@/lib/domain/core";
import { daysBetween, daysUntil, isPastDate } from "@/lib/utils/dates";
import { formatCurrency, formatDate, formatNumber, formatQty, formatRelative } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { Activity, DailyReport, DocumentRecord, Site } from "@/types/domain";

// ---------------------------------------------------------------------------
// A. Panoramica
// ---------------------------------------------------------------------------

export function OverviewPanel({ site, now }: { site: Site; now: Date }) {
  const db = useDb();
  const can = usePermission();
  const late = isSiteLate(site, now);
  const crew = db.employees.filter((e) => e.siteId === site.id);
  const costs = can("costs.view") ? siteCosts(db, site.id, "tutto", now) : null;
  const activities = db.activities
    .filter((a) => a.siteId === site.id)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 5);
  const materials = siteMaterialSummary(db, site.id)
    .filter((r) => r.net > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);
  const issues = db.issues.filter((i) => i.siteId === site.id && i.status === "aperta");
  const timeline = useMemo(() => buildSiteTimeline(db, site.id), [db, site.id]);
  const visibleTimeline = can("costs.view") ? timeline : timeline.filter((e) => e.kind !== "spesa");
  const remaining = daysUntil(site.expectedEndDate, now);
  const totalDays = Math.max(1, daysBetween(site.startDate, site.expectedEndDate));
  const elapsedPct = Math.min(100, Math.max(0, (daysBetween(site.startDate, now) / totalDays) * 100));

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <div className="grid grid-cols-1 min-w-0 content-start gap-4 xl:col-span-2">
        <SectionCard title="Informazioni principali">
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <InfoItem label="Cliente">{site.client}</InfoItem>
            <InfoItem label="Indirizzo">{site.address}, {site.city}</InfoItem>
            <InfoItem label="Responsabile">{site.foremanId ? employeeName(db, site.foremanId) : "Non assegnato"}</InfoItem>
            <InfoItem label="Data inizio">{formatDate(site.startDate)}</InfoItem>
            <InfoItem label="Fine prevista">
              <span className={late ? "font-medium text-danger" : undefined}>{formatDate(site.expectedEndDate)}</span>
            </InfoItem>
            <InfoItem label="Squadra">{crew.length} {crew.length === 1 ? "persona" : "persone"}</InfoItem>
          </dl>
          {site.description && <p className="mt-4 border-t pt-3 text-sm leading-relaxed text-foreground/90">{site.description}</p>}
          {site.notes && <p className="mt-2 text-xs text-muted-foreground">Note: {site.notes}</p>}
        </SectionCard>

        <SectionCard
          title="Ultime attività"
          action={<span className="text-xs text-muted-foreground">{db.activities.filter((a) => a.siteId === site.id).length} totali</span>}
          contentClassName="p-0"
        >
          {activities.length === 0 ? (
            <EmptyState compact title="Nessuna attività" />
          ) : (
            <ul className="divide-y">
              {activities.map((a) => (
                <li key={a.id} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{a.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {a.assigneeId ? employeeName(db, a.assigneeId) : "Non assegnata"} · scadenza {formatDate(a.dueDate)}
                    </p>
                  </div>
                  <span className="w-10 text-right text-xs font-medium tabular">{a.progress}%</span>
                  <StatusBadge def={ACTIVITY_STATUS[a.status]} />
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard title="Cronologia del cantiere" description="Eventi ricavati da rapportini, attività, materiali, segnalazioni e documenti.">
          <SiteTimeline events={visibleTimeline} />
        </SectionCard>
      </div>

      <div className="grid grid-cols-1 min-w-0 content-start gap-4 sm:grid-cols-2 xl:grid-cols-1">
        <SectionCard title="Avanzamento">
          <div className="flex items-end justify-between">
            <span className="text-3xl font-semibold text-navy tabular">{site.progress}%</span>
            <StatusBadge def={late && site.status === "attivo" ? SITE_STATUS.in_ritardo : SITE_STATUS[site.status]} />
          </div>
          <ProgressBar value={site.progress} tone={late ? "danger" : "navy"} className="mt-2 h-2.5" label="Avanzamento lavori" />
          <div className="mt-3 flex justify-between text-xs text-muted-foreground">
            <span>Tempo trascorso {Math.round(elapsedPct)}%</span>
            <span className={remaining < 0 ? "font-medium text-danger" : undefined}>
              {site.status === "completato" ? "Completato" : remaining >= 0 ? `${remaining} giorni alla fine` : `${-remaining} giorni di ritardo`}
            </span>
          </div>
        </SectionCard>

        {costs && (
          <SectionCard title="Budget" action={<Link href="?tab=costi" className="text-xs font-medium text-info hover:underline">Dettaglio costi</Link>}>
            <dl className="grid grid-cols-2 gap-3">
              <InfoItem label="Budget">{formatCurrency(costs.budget)}</InfoItem>
              <InfoItem label="Costi totali">{formatCurrency(costs.total)}</InfoItem>
            </dl>
            <ProgressBar value={Math.min(100, costs.budgetUsedPct)} tone={costs.budgetUsedPct >= 100 ? "danger" : costs.budgetUsedPct >= 85 ? "warning" : "navy"} className="mt-3" />
            <p className="mt-1.5 text-xs text-muted-foreground">
              {formatNumber(costs.budgetUsedPct)}% del budget utilizzato · include {formatCurrency(costs.estimated)} di costi stimati
            </p>
          </SectionCard>
        )}

        <SectionCard title="Materiali consumati" description="Netto scarichi meno resi" contentClassName="p-0">
          {materials.length === 0 ? (
            <EmptyState compact title="Nessun materiale scaricato" />
          ) : (
            <ul className="divide-y">
              {materials.map((m) => {
                const p = db.products.find((x) => x.id === m.productId);
                if (!p) return null;
                return (
                  <li key={m.productId} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
                    <span className="min-w-0 truncate">{p.name}</span>
                    <span className="shrink-0 font-medium tabular">{formatQty(m.net, p.unit)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title="Problemi aperti"
          action={
            can("issues.create") && (
              <IssueDialog defaultSiteId={site.id} trigger={<Button variant="ghost" size="sm"><Plus /> Segnala</Button>} />
            )
          }
          contentClassName="p-0"
        >
          {issues.length === 0 ? (
            <EmptyState compact title="Nessun problema aperto" />
          ) : (
            <ul className="divide-y">
              {issues.map((i) => (
                <li key={i.id} className="px-4 py-3">
                  <div className="flex items-start gap-2">
                    <TriangleAlert className={cn("mt-0.5 size-4 shrink-0", i.severity === "alta" ? "text-danger" : "text-warning")} aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{i.title}</p>
                      {i.description && <p className="mt-0.5 text-xs text-muted-foreground">{i.description}</p>}
                      <p className="mt-1 text-xs text-muted-foreground">{userName(db, i.reportedBy)} · {formatRelative(i.createdAt, now)}</p>
                    </div>
                    <StatusBadge def={ISSUE_SEVERITY[i.severity]} />
                  </div>
                  {can("issues.resolve") && (
                    <div className="mt-2 flex justify-end">
                      <IssueResolveDialog issue={i} trigger={<Button variant="outline" size="sm">Chiudi segnalazione</Button>} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// B. Attività (con cronoprogramma)
// ---------------------------------------------------------------------------

const BAR_BY_STATUS: Record<Activity["status"], string> = {
  da_iniziare: "bg-slate-300",
  in_corso: "bg-navy-2",
  bloccata: "bg-danger",
  completata: "bg-success",
};

function ActivityGantt({ activities, now }: { activities: Activity[]; now: Date }) {
  if (activities.length === 0) return null;
  const start = activities.reduce((m, a) => (a.startDate < m ? a.startDate : m), activities[0].startDate);
  const end = activities.reduce((m, a) => (a.dueDate > m ? a.dueDate : m), activities[0].dueDate);
  const span = Math.max(1, daysBetween(start, end) + 1);
  const todayPct = (daysBetween(start, now) / span) * 100;
  const pos = (from: string, to: string) => {
    const left = (daysBetween(start, from) / span) * 100;
    const width = Math.max(1.5, ((daysBetween(from, to) + 1) / span) * 100);
    return { left: `${left}%`, width: `${Math.min(width, 100 - left)}%` };
  };

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[640px]">
        <div className="mb-1 flex justify-between pl-[34%] text-[0.68rem] text-muted-foreground tabular">
          <span>{formatDate(start)}</span>
          <span>{formatDate(end)}</span>
        </div>
        <div className="relative">
          {todayPct >= 0 && todayPct <= 100 && (
            <div className="pointer-events-none absolute inset-y-0 left-[34%] right-0">
              <div className="absolute inset-y-0 w-px bg-amber" style={{ left: `${todayPct}%` }}>
                <span className="absolute -top-0.5 left-1 rounded-sm bg-amber px-1 text-[0.6rem] font-semibold text-white">Oggi</span>
              </div>
            </div>
          )}
          <ul className="space-y-1.5">
            {activities.map((a) => {
              const overdue = a.status !== "completata" && isPastDate(a.dueDate, now);
              return (
                <li key={a.id} className="flex items-center gap-2">
                  <div className="w-[34%] min-w-0 pr-2">
                    <p className="truncate text-xs font-medium">{a.title}</p>
                    <p className="truncate text-[0.68rem] text-muted-foreground">{formatDate(a.startDate, "dd/MM")} – {formatDate(a.dueDate, "dd/MM")}</p>
                  </div>
                  <div className="relative h-5 flex-1 rounded-sm bg-muted/60">
                    <div
                      className={cn("absolute inset-y-0 overflow-hidden rounded-sm", overdue && "ring-2 ring-danger ring-offset-1")}
                      style={pos(a.startDate, a.dueDate)}
                      title={`${a.title}: ${ACTIVITY_STATUS[a.status].label}, ${a.progress}%`}
                    >
                      <div className={cn("h-full opacity-35", BAR_BY_STATUS[a.status])} />
                      <div className={cn("absolute inset-y-0 left-0", BAR_BY_STATUS[a.status])} style={{ width: `${a.progress}%` }} />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="mt-3 flex flex-wrap gap-3 pl-[34%] text-[0.68rem] text-muted-foreground">
          {(Object.keys(BAR_BY_STATUS) as Activity["status"][]).map((s) => (
            <span key={s} className="flex items-center gap-1"><span className={cn("size-2.5 rounded-sm", BAR_BY_STATUS[s])} />{ACTIVITY_STATUS[s].label}</span>
          ))}
          <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm ring-2 ring-danger" />Scaduta</span>
          <span>Parte piena = completamento</span>
        </div>
      </div>
    </div>
  );
}

export function ActivityActions({ activity }: { activity: Activity }) {
  const user = useCurrentUser();
  const can = usePermission();
  const canProgress = can("activities.update") && (user.role !== "operaio" || activity.assigneeId === user.employeeId);
  return (
    <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
      {canProgress && <ActivityProgressDialog activity={activity} trigger={<Button variant="outline" size="sm">Aggiorna</Button>} />}
      {can("activities.manage") && (
        <ActivityFormDialog activity={activity} trigger={<Button variant="ghost" size="icon" aria-label={`Modifica ${activity.title}`}><Pencil /></Button>} />
      )}
    </div>
  );
}

export function ActivitiesPanel({ site, now }: { site: Site; now: Date }) {
  const db = useDb();
  const can = usePermission();
  const activities = db.activities.filter((a) => a.siteId === site.id).sort((a, b) => a.startDate.localeCompare(b.startDate));

  const columns: Column<Activity>[] = [
    {
      key: "title",
      header: "Attività",
      sortValue: (a) => a.title,
      cell: (a) => (
        <div>
          <p className="font-medium">{a.title}</p>
          <p className="text-xs text-muted-foreground">{a.category}</p>
        </div>
      ),
    },
    { key: "assignee", header: "Responsabile", sortValue: (a) => (a.assigneeId ? employeeName(db, a.assigneeId) : ""), cell: (a) => (a.assigneeId ? employeeName(db, a.assigneeId) : <span className="text-muted-foreground">—</span>) },
    { key: "priority", header: "Priorità", sortValue: (a) => ["bassa", "media", "alta", "urgente"].indexOf(a.priority), cell: (a) => <StatusBadge def={PRIORITY[a.priority]} dot={false} /> },
    {
      key: "due",
      header: "Scadenza",
      sortValue: (a) => a.dueDate,
      cell: (a) => <span className={cn("tabular", a.status !== "completata" && isPastDate(a.dueDate, now) && "font-medium text-danger")}>{formatDate(a.dueDate)}</span>,
    },
    { key: "hours", header: "Ore", align: "right", sortValue: (a) => a.actualHours, cell: (a) => <span className="tabular">{formatNumber(a.actualHours, 1)} / {formatNumber(a.plannedHours, 1)}</span> },
    {
      key: "progress",
      header: "Stato",
      sortValue: (a) => a.progress,
      cell: (a) => (
        <div className="flex items-center gap-2">
          <StatusBadge def={ACTIVITY_STATUS[a.status]} />
          <span className="text-xs tabular">{a.progress}%</span>
        </div>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      cell: (a) => <ActivityActions activity={a} />,
    },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <SectionCard
        title="Cronoprogramma"
        description="Durata pianificata di ogni attività rispetto a oggi."
        action={can("activities.manage") && <ActivityFormDialog defaultSiteId={site.id} trigger={<Button size="sm"><Plus /> Nuova attività</Button>} />}
      >
        {activities.length === 0 ? <EmptyState compact title="Nessuna attività pianificata" /> : <ActivityGantt activities={activities} now={now} />}
      </SectionCard>
      <DataTable
        rows={activities}
        columns={columns}
        rowKey={(a) => a.id}
        initialSort={{ key: "due", dir: "asc" }}
        empty={<EmptyState compact title="Nessuna attività" />}
        mobileCard={(a) => (
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium">{a.title}</p>
                <p className="text-xs text-muted-foreground">{a.assigneeId ? employeeName(db, a.assigneeId) : "Non assegnata"} · scad. {formatDate(a.dueDate)}</p>
              </div>
              <StatusBadge def={ACTIVITY_STATUS[a.status]} />
            </div>
            <ProgressBar value={a.progress} tone={a.status === "bloccata" ? "danger" : "navy"} />
            <ActivityActions activity={a} />
          </div>
        )}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// C. Rapportini
// ---------------------------------------------------------------------------

export function ReportsPanel({ site }: { site: Site }) {
  const db = useDb();
  const can = usePermission();
  const reports = db.dailyReports.filter((r) => r.siteId === site.id);
  const columns: Column<DailyReport>[] = [
    { key: "number", header: "Numero", sortValue: (r) => r.number, cell: (r) => <Mono>{r.number}</Mono> },
    { key: "date", header: "Data", sortValue: (r) => r.date, cell: (r) => <span className="tabular">{formatDate(r.date)}</span> },
    { key: "author", header: "Compilato da", sortValue: (r) => userName(db, r.authorId), cell: (r) => userName(db, r.authorId) },
    { key: "workers", header: "Persone", align: "right", sortValue: (r) => r.workers.length, cell: (r) => <span className="tabular">{r.workers.length}</span> },
    { key: "hours", header: "Ore", align: "right", sortValue: (r) => reportHours(r), cell: (r) => <span className="tabular">{formatNumber(reportHours(r), 1)}</span> },
    { key: "materials", header: "Materiali", align: "right", sortValue: (r) => r.materials.length, cell: (r) => <span className="tabular">{r.materials.length}</span> },
    { key: "status", header: "Stato", sortValue: (r) => r.status, cell: (r) => <StatusBadge def={REPORT_STATUS[r.status]} /> },
  ];
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {can("reports.create") && (
        <div className="flex justify-end">
          <Button asChild><Link href={`/rapportini/nuovo?cantiere=${site.id}`}><ClipboardPlus /> Nuovo rapportino</Link></Button>
        </div>
      )}
      <DataTable
        rows={reports}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/rapportini/${r.id}`}
        initialSort={{ key: "date", dir: "desc" }}
        empty={<EmptyState compact title="Nessun rapportino per questo cantiere" />}
        mobileCard={(r) => (
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="font-medium">{r.number} · {formatDate(r.date)}</p>
              <p className="text-xs text-muted-foreground">{userName(db, r.authorId)} · {r.workers.length} persone · {formatNumber(reportHours(r), 1)} h</p>
            </div>
            <StatusBadge def={REPORT_STATUS[r.status]} />
          </div>
        )}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// D. Materiali
// ---------------------------------------------------------------------------

export function MaterialsPanel({ site }: { site: Site }) {
  const db = useDb();
  const can = usePermission();
  const showMoney = can("costs.view");
  const summary = siteMaterialSummary(db, site.id).sort((a, b) => b.value - a.value);
  const movements = db.movements
    .filter((m) => m.siteId === site.id)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .slice(0, 15);
  const total = summary.reduce((s, r) => s + r.value, 0);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
      <SectionCard
        className="lg:col-span-3 min-w-0"
        title="Riepilogo materiali del cantiere"
        description={showMoney ? `Valore netto consumato: ${formatCurrency(total)}` : "Quantità scaricate dal magazzino e rese"}
        action={
          can("inventory.consume") && (
            <ConsumptionDialog defaultSiteId={site.id} trigger={<Button size="sm"><PackageMinus /> Registra consumo</Button>} />
          )
        }
        contentClassName="p-0"
      >
        {summary.length === 0 ? (
          <EmptyState compact title="Nessun materiale movimentato" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Prodotto</th>
                  <th className="px-3 py-2 text-right font-medium">Scaricato</th>
                  <th className="px-3 py-2 text-right font-medium">Reso</th>
                  <th className="px-3 py-2 text-right font-medium">Netto</th>
                  {showMoney && <th className="px-4 py-2 text-right font-medium">Valore</th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {summary.map((r) => {
                  const p = db.products.find((x) => x.id === r.productId);
                  if (!p) return null;
                  return (
                    <tr key={r.productId}>
                      <td className="px-4 py-2">
                        <Link href={can("inventory.view") ? `/magazzino/${p.id}` : "#"} className={can("inventory.view") ? "hover:underline" : "pointer-events-none"}>{p.name}</Link>
                        <p className="text-xs text-muted-foreground"><Mono>{p.sku}</Mono></p>
                      </td>
                      <td className="px-3 py-2 text-right tabular">{formatQty(r.issued, p.unit)}</td>
                      <td className="px-3 py-2 text-right tabular text-muted-foreground">{r.returned ? formatQty(r.returned, p.unit) : "—"}</td>
                      <td className="px-3 py-2 text-right font-medium tabular">{formatQty(r.net, p.unit)}</td>
                      {showMoney && <td className="px-4 py-2 text-right tabular">{formatCurrency(r.value)}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
      <SectionCard className="lg:col-span-2 min-w-0" title="Ultimi movimenti" contentClassName="p-0">
        {movements.length === 0 ? (
          <EmptyState compact title="Nessun movimento" />
        ) : (
          <ul className="divide-y">
            {movements.map((m) => {
              const p = db.products.find((x) => x.id === m.productId);
              return (
                <li key={m.id} className="px-4 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge def={MOVEMENT_TYPE[m.type]} label={MOVEMENT_TYPE[m.type].short} />
                    <span className="shrink-0 whitespace-nowrap text-sm font-medium tabular">{p ? formatQty(m.quantity, p.unit) : m.quantity}</span>
                  </div>
                  <p className="mt-1 truncate text-sm">{p?.name}</p>
                  <p className="text-xs text-muted-foreground">{formatDate(m.occurredAt)} · {userName(db, m.userId)}{m.reason ? ` · ${m.reason}` : ""}</p>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// E. Personale
// ---------------------------------------------------------------------------

export function PeoplePanel({ site }: { site: Site }) {
  const db = useDb();
  const can = usePermission();
  const crew = db.employees.filter((e) => e.siteId === site.id);
  const hours = new Map<string, number>();
  for (const r of db.dailyReports) {
    if (r.siteId !== site.id || !COUNTED_REPORT_STATUSES.includes(r.status)) continue;
    for (const w of r.workers) hours.set(w.employeeId, (hours.get(w.employeeId) ?? 0) + w.hours);
  }
  const history = db.siteAssignments
    .filter((a) => a.siteId === site.id)
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
  const contributors = [...hours.entries()].sort((a, b) => b[1] - a[1]);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <SectionCard
        title="Squadra attuale"
        description={site.foremanId ? `Responsabile: ${employeeName(db, site.foremanId)}` : "Nessun capocantiere assegnato"}
        action={can("sites.edit") && <Button asChild variant="ghost" size="sm"><Link href={`/cantieri/${site.id}/modifica`}>Modifica squadra</Link></Button>}
        contentClassName="p-0"
      >
        {crew.length === 0 ? (
          <EmptyState compact title="Nessuna persona assegnata" />
        ) : (
          <ul className="divide-y">
            {crew.map((e) => (
              <li key={e.id}>
                <Link href={can("employees.view") ? `/personale/${e.id}` : "#"} className={cn("flex items-center gap-3 px-4 py-2.5", can("employees.view") ? "hover:bg-muted/40" : "pointer-events-none")}>
                  <span className="flex size-9 items-center justify-center rounded-full bg-navy/10 text-xs font-semibold text-navy">{e.firstName[0]}{e.lastName[0]}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{e.firstName} {e.lastName}</span>
                    <span className="block text-xs text-muted-foreground">{e.jobTitle}{e.id === site.foremanId ? " · capocantiere" : ""}</span>
                  </span>
                  <span className="text-xs text-muted-foreground tabular">{formatNumber(hours.get(e.id) ?? 0, 1)} h</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
      <div className="grid grid-cols-1 min-w-0 content-start gap-4">
        <SectionCard title="Ore da rapportini" description="Somma delle ore indicate nei rapportini inviati o approvati. Non è una rilevazione presenze certificata." contentClassName="p-0">
          {contributors.length === 0 ? (
            <EmptyState compact title="Nessuna ora registrata" />
          ) : (
            <ul className="divide-y">
              {contributors.map(([id, h]) => (
                <li key={id} className="flex justify-between px-4 py-2 text-sm">
                  <span>{employeeName(db, id)}</span>
                  <span className="font-medium tabular">{formatNumber(h, 1)} h</span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
        <SectionCard title="Storico assegnazioni" contentClassName="p-0">
          {history.length === 0 ? (
            <EmptyState compact title="Nessuna assegnazione registrata" />
          ) : (
            <ul className="divide-y">
              {history.map((h) => (
                <li key={h.id} className="flex justify-between gap-2 px-4 py-2 text-sm">
                  <span>{employeeName(db, h.employeeId)}</span>
                  <span className="text-xs text-muted-foreground tabular">{formatDate(h.startDate)} → {h.endDate ? formatDate(h.endDate) : "in corso"}</span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// F. Fotografie
// ---------------------------------------------------------------------------

export function PhotosPanel({ site }: { site: Site }) {
  const db = useDb();
  const can = usePermission();
  const photos = db.photos.filter((p) => p.siteId === site.id).sort((a, b) => b.takenAt.localeCompare(a.takenAt));
  return (
    <SectionCard
      title={`Fotografie (${photos.length})`}
      description="Foto allegate ai rapportini e alle segnalazioni. Le foto dimostrative del seed sono segnaposto; quelle caricate sono salvate nel browser (IndexedDB)."
      action={
        <div className="flex gap-2">
          {can("issues.create") && <IssueDialog defaultSiteId={site.id} trigger={<Button variant="outline" size="sm"><TriangleAlert /> Segnalazione con foto</Button>} />}
          {can("reports.create") && <Button asChild size="sm"><Link href={`/rapportini/nuovo?cantiere=${site.id}`}><ClipboardPlus /> Rapportino</Link></Button>}
        </div>
      }
    >
      <PhotoGallery photos={photos} empty={<EmptyState compact title="Nessuna fotografia" description="Aggiungi foto da un rapportino o da una segnalazione." />} />
    </SectionCard>
  );
}

// ---------------------------------------------------------------------------
// G. Documenti
// ---------------------------------------------------------------------------

export function DocumentsPanel({ site, now }: { site: Site; now: Date }) {
  const db = useDb();
  const can = usePermission();
  const docs = db.documents.filter((d) => d.siteId === site.id && !d.deletedAt);
  const columns: Column<DocumentRecord>[] = [
    {
      key: "name",
      header: "Documento",
      sortValue: (d) => d.name,
      cell: (d) => (
        <div className="flex items-center gap-2">
          <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <div className="min-w-0">
            <p className="truncate font-medium">{d.name}</p>
            <p className="truncate text-xs text-muted-foreground">{d.fileName}</p>
          </div>
        </div>
      ),
    },
    { key: "category", header: "Categoria", sortValue: (d) => d.category, cell: (d) => DOCUMENT_CATEGORY[d.category] },
    { key: "date", header: "Data", sortValue: (d) => d.date, cell: (d) => <span className="tabular">{formatDate(d.date)}</span> },
    {
      key: "expiry",
      header: "Scadenza",
      sortValue: (d) => d.expiryDate ?? "9999",
      cell: (d) => {
        if (!d.expiryDate) return <span className="text-muted-foreground">—</span>;
        const days = daysUntil(d.expiryDate, now);
        return <span className={cn("tabular", days < 0 ? "font-medium text-danger" : days <= 30 ? "font-medium text-warning" : "")}>{formatDate(d.expiryDate)}</span>;
      },
    },
    { key: "status", header: "Stato", sortValue: (d) => d.status, cell: (d) => <StatusBadge def={DOCUMENT_STATUS[d.status]} /> },
  ];
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {can("documents.manage") && (
        <div className="flex justify-end">
          <Button asChild variant="outline"><Link href={`/documenti?cantiere=${site.id}`}>Gestisci documenti</Link></Button>
        </div>
      )}
      <DataTable
        rows={docs}
        columns={columns}
        rowKey={(d) => d.id}
        rowHref={(d) => `/documenti?cantiere=${site.id}&documento=${d.id}`}
        initialSort={{ key: "date", dir: "desc" }}
        empty={<EmptyState compact title="Nessun documento per questo cantiere" />}
        mobileCard={(d) => (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-medium">{d.name}</p>
              <p className="text-xs text-muted-foreground">{DOCUMENT_CATEGORY[d.category]} · {formatDate(d.date)}{d.expiryDate ? ` · scade ${formatDate(d.expiryDate)}` : ""}</p>
            </div>
            <StatusBadge def={DOCUMENT_STATUS[d.status]} />
          </div>
        )}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// H. Costi
// ---------------------------------------------------------------------------

export function CostsPanel({ site, now }: { site: Site; now: Date }) {
  const db = useDb();
  const c = siteCosts(db, site.id, "tutto", now);
  const expenses = db.expenses.filter((e) => e.siteId === site.id).sort((a, b) => b.date.localeCompare(a.date));
  const parts = [
    { key: "materiali", label: "Materiali consumati", value: c.materials, note: "da movimenti di magazzino" },
    { key: "manodopera", label: "Manodopera stimata", value: c.labor, note: `${formatNumber(c.laborHours, 1)} h × costo orario` },
    { key: "fornitori", label: "Fornitori / subappalti", value: c.suppliers, note: "spese registrate" },
    { key: "mezzi", label: "Mezzi e noleggi", value: c.equipment, note: "spese registrate" },
    { key: "altri", label: "Altri costi", value: c.others + c.estimatedExpenses, note: c.estimatedExpenses ? `di cui ${formatCurrency(c.estimatedExpenses)} stimati` : undefined },
  ];
  const tiles: { label: string; value: string; hint?: string; tone?: string }[] = [
    { label: "Budget preventivato", value: formatCurrency(c.budget) },
    { label: "Costi registrati", value: formatCurrency(c.registered), hint: "Materiali + spese con documento" },
    { label: "Costi stimati", value: formatCurrency(c.estimated), hint: "Manodopera e spese stimate" },
    { label: "Totale costi", value: formatCurrency(c.total), hint: `${formatNumber(c.budgetUsedPct)}% del budget`, tone: c.budgetUsedPct >= 100 ? "text-danger" : undefined },
    { label: "Impegni (ordini aperti)", value: formatCurrency(c.commitments), hint: "Non ancora consegnati: non sono costi" },
    {
      label: "Margine previsto",
      value: c.plannedMargin === null ? "n.d." : formatCurrency(c.plannedMargin),
      hint: c.contractValue === null ? "Importo contrattuale non indicato" : `Su importo contrattuale ${formatCurrency(c.contractValue)}`,
    },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-lg border bg-card p-3">
            <p className="text-xs text-muted-foreground">{t.label}</p>
            <p className={cn("mt-1 text-lg font-semibold text-navy tabular", t.tone)}>{t.value}</p>
            {t.hint && <p className="mt-0.5 text-[0.7rem] text-muted-foreground">{t.hint}</p>}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <SectionCard className="lg:col-span-2 min-w-0" title="Composizione dei costi">
          <SegmentedBreakdown parts={parts} />
          {c.projectedMargin !== null && (
            <p className="mt-3 border-t pt-3 text-xs text-muted-foreground">
              Proiezione lineare a fine lavori: costo {formatCurrency(c.projectedCostAtCompletion ?? 0)}, margine {formatCurrency(c.projectedMargin)}.
              È una stima basata sull&apos;avanzamento dichiarato, non un dato contabile.
            </p>
          )}
        </SectionCard>
        <SectionCard
          className="lg:col-span-3 min-w-0"
          title="Spese del cantiere"
          action={<Button asChild variant="ghost" size="sm"><Link href={`/costi?cantiere=${site.id}`}>Gestisci in Costi</Link></Button>}
          contentClassName="p-0"
        >
          {expenses.length === 0 ? (
            <EmptyState compact title="Nessuna spesa registrata" />
          ) : (
            <ul className="divide-y">
              {expenses.map((e) => (
                <li key={e.id} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{e.description}</p>
                    <p className="text-xs text-muted-foreground">{formatDate(e.date)} · {EXPENSE_CATEGORY[e.category]}{e.documentRef ? ` · ${e.documentRef}` : ""}</p>
                  </div>
                  <StatusBadge def={EXPENSE_NATURE[e.nature]} />
                  <span className="w-24 text-right text-sm font-medium tabular">{formatCurrency(e.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
      <p className="text-xs text-muted-foreground">
        Dati dimostrativi a fini gestionali: non sono dati contabili certificati. La manodopera è stimata da ore dei rapportini × costo orario indicativo.
      </p>
    </div>
  );
}
