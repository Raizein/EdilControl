"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ArrowRightLeft, Mail, Pencil, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard, InfoItem } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { AccessDenied, NotFoundState, ProgressBar } from "@/components/shared/misc";
import { EmployeeFormDialog } from "./employee-form-dialog";
import { EmployeeAssignDialog } from "./employee-assign-dialog";
import { useEmployeeScope } from "./use-employee-scope";
import { useDb, usePermission } from "@/store/hooks";
import { COUNTED_REPORT_STATUSES } from "@/lib/domain/metrics";
import { userName } from "@/lib/domain/core";
import { ACTIVITY_STATUS, EMPLOYEE_STATUS, ROLE_LABELS } from "@/config/labels";
import { isPastDate } from "@/lib/utils/dates";
import { formatCurrency, formatDate, formatNumber } from "@/lib/utils/format";
import { cn } from "@/lib/utils";

const MONTHS = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];

export function EmployeeDetail({ id }: { id: string }) {
  const db = useDb();
  const can = usePermission();
  const inScope = useEmployeeScope();
  const now = useMemo(() => new Date(), []);

  const employee = db.employees.find((e) => e.id === id);

  const declared = useMemo(() => {
    const bySite = new Map<string, { hours: number; reports: number }>();
    const byMonth = new Map<string, number>();
    const recent: { reportId: string; number: string; date: string; siteId: string; hours: number }[] = [];
    let total = 0;
    for (const r of db.dailyReports) {
      if (!COUNTED_REPORT_STATUSES.includes(r.status)) continue;
      const w = r.workers.find((x) => x.employeeId === id);
      if (!w) continue;
      total += w.hours;
      const s = bySite.get(r.siteId) ?? { hours: 0, reports: 0 };
      bySite.set(r.siteId, { hours: s.hours + w.hours, reports: s.reports + 1 });
      const month = r.date.slice(0, 7);
      byMonth.set(month, (byMonth.get(month) ?? 0) + w.hours);
      recent.push({ reportId: r.id, number: r.number, date: r.date, siteId: r.siteId, hours: w.hours });
    }
    recent.sort((a, b) => b.date.localeCompare(a.date));
    return { bySite, byMonth, recent: recent.slice(0, 8), total };
  }, [db.dailyReports, id]);

  if (!employee) return <NotFoundState what="Dipendente" backHref="/personale" backLabel="Torna al personale" />;
  if (!can("employees.view") || !inScope(employee)) return <AccessDenied message="Questo dipendente non fa parte del personale dei tuoi cantieri." />;

  const site = employee.siteId ? db.sites.find((s) => s.id === employee.siteId) : null;
  const linkedUser = db.users.find((u) => u.employeeId === employee.id);
  const history = db.siteAssignments.filter((a) => a.employeeId === employee.id).sort((a, b) => b.startDate.localeCompare(a.startDate));
  const activities = db.activities
    .filter((a) => a.assigneeId === employee.id)
    .sort((a, b) => Number(a.status === "completata") - Number(b.status === "completata") || a.dueDate.localeCompare(b.dueDate));
  const ledSites = db.sites.filter((s) => s.foremanId === employee.id && !s.deletedAt);

  // Ultimi 6 mesi, anche quelli senza ore
  const months: { key: string; label: string; hours: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    months.push({ key, label: `${MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, hours: declared.byMonth.get(key) ?? 0 });
  }
  const maxMonth = Math.max(1, ...months.map((m) => m.hours));

  return (
    <>
      <PageHeader
        back={{ href: "/personale", label: "Personale" }}
        title={`${employee.firstName} ${employee.lastName}`}
        meta={
          <>
            <StatusBadge def={EMPLOYEE_STATUS[employee.status]} />
            <span className="text-xs text-muted-foreground">{employee.jobTitle}</span>
            {linkedUser && <span className="text-xs text-muted-foreground">· profilo demo: {ROLE_LABELS[linkedUser.role]}</span>}
          </>
        }
        actions={
          can("employees.manage") && (
            <div className="flex flex-wrap gap-2">
              <EmployeeAssignDialog employee={employee} trigger={<Button variant="outline"><ArrowRightLeft /> Assegna / trasferisci</Button>} />
              <EmployeeFormDialog employee={employee} trigger={<Button variant="outline"><Pencil /> Modifica</Button>} />
            </div>
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="grid grid-cols-1 min-w-0 content-start gap-4 xl:col-span-2">
          <SectionCard title="Anagrafica operativa">
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <InfoItem label="Mansione">{employee.jobTitle}</InfoItem>
              <InfoItem label="Cantiere attuale">
                {site ? <Link href={`/cantieri/${site.id}`} className="text-info hover:underline">{site.name}</Link> : "Non assegnato"}
              </InfoItem>
              <InfoItem label="In azienda dal">{formatDate(employee.hireDate)}</InfoItem>
              <InfoItem label="Telefono">
                {employee.phone ? <a href={`tel:${employee.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1 hover:underline"><Phone className="size-3.5" />{employee.phone}</a> : "—"}
              </InfoItem>
              <InfoItem label="Email">
                {employee.email ? <a href={`mailto:${employee.email}`} className="inline-flex items-center gap-1 break-all hover:underline"><Mail className="size-3.5 shrink-0" />{employee.email}</a> : "—"}
              </InfoItem>
              {can("costs.view") && (
                <InfoItem label="Costo orario indicativo">
                  {formatCurrency(employee.hourlyCost)}
                  <span className="block text-[0.7rem] font-normal text-muted-foreground">Stima interna per i costi di cantiere, non un dato retributivo</span>
                </InfoItem>
              )}
            </dl>
            {employee.skills.length > 0 && (
              <div className="mt-4 border-t pt-3">
                <p className="text-xs text-muted-foreground">Competenze</p>
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {employee.skills.map((s) => (
                    <li key={s} className="rounded border bg-muted/40 px-2 py-0.5 text-xs">{s}</li>
                  ))}
                </ul>
              </div>
            )}
            {employee.notes && <p className="mt-3 text-xs text-muted-foreground">Note: {employee.notes}</p>}
            {ledSites.length > 0 && (
              <p className="mt-3 text-xs text-muted-foreground">
                Capocantiere responsabile di: {ledSites.map((s, i) => (
                  <span key={s.id}>{i > 0 && ", "}<Link href={`/cantieri/${s.id}`} className="text-info hover:underline">{s.name}</Link></span>
                ))}
              </p>
            )}
          </SectionCard>

          <SectionCard
            title="Ore dichiarate nei rapportini"
            description="Ore dichiarate nei rapportini: non è una rilevazione presenze certificata."
            action={<span className="text-sm font-semibold text-navy tabular">{formatNumber(declared.total, 1)} h totali</span>}
          >
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <div className="min-w-0">
                <p className="mb-2 text-xs font-medium text-muted-foreground">Per mese (ultimi 6)</p>
                <ul className="grid grid-cols-1 gap-1.5">
                  {months.map((m) => (
                    <li key={m.key} className="grid grid-cols-[3.5rem_1fr_3.5rem] items-center gap-2 text-xs">
                      <span className="text-muted-foreground">{m.label}</span>
                      <span className="h-2.5 overflow-hidden rounded-sm bg-muted">
                        <span className="block h-full rounded-sm bg-navy-2" style={{ width: `${(m.hours / maxMonth) * 100}%` }} />
                      </span>
                      <span className="text-right font-medium tabular">{formatNumber(m.hours, 1)} h</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="min-w-0">
                <p className="mb-2 text-xs font-medium text-muted-foreground">Per cantiere</p>
                {declared.bySite.size === 0 ? (
                  <p className="text-sm text-muted-foreground">Nessuna ora dichiarata.</p>
                ) : (
                  <ul className="divide-y rounded-md border">
                    {[...declared.bySite.entries()].sort((a, b) => b[1].hours - a[1].hours).map(([sid, v]) => (
                      <li key={sid} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                        <span className="min-w-0 truncate">{db.sites.find((s) => s.id === sid)?.name ?? "—"}</span>
                        <span className="shrink-0 text-xs text-muted-foreground tabular">{v.reports} rapp. · <span className="font-medium text-foreground">{formatNumber(v.hours, 1)} h</span></span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            {declared.recent.length > 0 && (can("reports.create") || can("reports.review")) && (
              <div className="mt-4 border-t pt-3">
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">Ultimi rapportini</p>
                <ul className="grid grid-cols-1 gap-1">
                  {declared.recent.map((r) => (
                    <li key={r.reportId}>
                      <Link href={`/rapportini/${r.reportId}`} className="flex items-center justify-between gap-2 rounded px-1 py-1 text-sm hover:bg-muted/40">
                        <span className="min-w-0 truncate">{formatDate(r.date)} · {db.sites.find((s) => s.id === r.siteId)?.name}</span>
                        <span className="shrink-0 tabular">{formatNumber(r.hours, 1)} h</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </SectionCard>

          <SectionCard title="Attività assegnate" contentClassName="p-0">
            {activities.length === 0 ? (
              <EmptyState compact title="Nessuna attività assegnata" />
            ) : (
              <ul className="divide-y">
                {activities.map((a) => {
                  const overdue = a.status !== "completata" && isPastDate(a.dueDate, now);
                  return (
                    <li key={a.id}>
                      <Link href={`/cantieri/${a.siteId}?tab=attivita`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/40">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{a.title}</span>
                          <span className={cn("block text-xs", overdue ? "font-medium text-danger" : "text-muted-foreground")}>
                            {db.sites.find((s) => s.id === a.siteId)?.name} · scadenza {formatDate(a.dueDate)}{overdue ? " (scaduta)" : ""}
                          </span>
                          <ProgressBar value={a.progress} className="mt-1.5" tone={a.status === "bloccata" ? "danger" : a.status === "completata" ? "success" : "navy"} />
                        </span>
                        <StatusBadge def={ACTIVITY_STATUS[a.status]} />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>
        </div>

        <div className="grid grid-cols-1 min-w-0 content-start gap-4">
          <SectionCard title="Storico assegnazioni" contentClassName="p-0">
            {history.length === 0 ? (
              <EmptyState compact title="Nessuna assegnazione registrata" />
            ) : (
              <ol className="divide-y">
                {history.map((h) => {
                  const s = h.siteId ? db.sites.find((x) => x.id === h.siteId) : null;
                  return (
                    <li key={h.id} className="px-4 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-sm font-medium">{s?.name ?? "Nessun cantiere"}</span>
                        {h.endDate === null && <StatusBadge label="In corso" tone="success" />}
                      </div>
                      <p className="text-xs text-muted-foreground tabular">
                        {formatDate(h.startDate)} → {h.endDate ? formatDate(h.endDate) : "oggi"}
                      </p>
                      {(h.note || h.createdBy) && (
                        <p className="text-xs text-muted-foreground">{h.note ? `${h.note} · ` : ""}{userName(db, h.createdBy)}</p>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </SectionCard>
          <div className="rounded-lg border border-dashed bg-card p-4 text-xs text-muted-foreground">
            Questa scheda serve all&apos;organizzazione dei cantieri. EDILCONTROL demo non gestisce buste paga, contratti di lavoro
            né timbrature: per questi adempimenti restano necessari gli strumenti e i consulenti abituali dell&apos;impresa.
          </div>
        </div>
      </div>
    </>
  );
}
