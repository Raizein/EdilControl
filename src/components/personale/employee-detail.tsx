"use client";

import { brand } from "@/config/brand";
import { useMemo } from "react";
import Link from "next/link";
import { AlertCircle, ArrowRightLeft, Mail, Pencil, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard, InfoItem } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ListGroup, ListRow } from "@/components/shared/list-row";
import { AccessDenied, NotFoundState, ProgressBar } from "@/components/shared/misc";
import { EmployeeFormDialog } from "./employee-form-dialog";
import { EmployeeAssignDialog } from "./employee-assign-dialog";
import { useEmployeeScope } from "./use-employee-scope";
import { ErpCodeCard } from "@/components/impostazioni/erp-code-card";
import { useDb, usePermission } from "@/store/hooks";
import { COUNTED_REPORT_STATUSES } from "@/lib/domain/metrics";
import { userName } from "@/lib/domain/core";
import { ACTIVITY_STATUS, ROLE_LABELS } from "@/config/labels";
import { isPastDate } from "@/lib/utils/dates";
import { formatCurrency, formatDate, formatNumber } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import { employeeStatusDef } from "@/lib/domain/people";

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
  if (!can("employees.view")) return <AccessDenied />;
  if (!inScope(employee)) return <AccessDenied title="Fuori dai tuoi cantieri" message="Questo dipendente non fa parte del personale dei tuoi cantieri." />;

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

  const siteLabel = (sid: string) => db.sites.find((s) => s.id === sid)?.name ?? "—";
  const linkClass = "text-navy underline-offset-4 hover:underline";

  return (
    <>
      <PageHeader
        back={{ href: "/personale", label: "Personale" }}
        title={`${employee.firstName} ${employee.lastName}`}
        meta={
          <>
            <StatusBadge def={employeeStatusDef(employee)} />
            <span className="text-muted-foreground">{employee.jobTitle}</span>
            {linkedUser && <span className="text-muted-foreground">· profilo demo: {ROLE_LABELS[linkedUser.role]}</span>}
          </>
        }
        actions={
          can("employees.manage") && (
            <>
              <EmployeeFormDialog
                employee={employee}
                trigger={
                  <Button variant="outline">
                    <Pencil /> Modifica
                  </Button>
                }
              />
              <EmployeeAssignDialog
                employee={employee}
                trigger={
                  <Button>
                    <ArrowRightLeft />
                    <span className="sm:hidden">Assegna</span>
                    <span className="hidden sm:inline">Assegna / trasferisci</span>
                  </Button>
                }
              />
            </>
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="grid min-w-0 grid-cols-1 content-start gap-4 xl:col-span-2">
          <ErpCodeCard kind="employee" id={employee.id} />
          <SectionCard title="Anagrafica operativa">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-3">
              <InfoItem label="Mansione">{employee.jobTitle}</InfoItem>
              <InfoItem label="In azienda dal">
                <span className="tabular">{formatDate(employee.hireDate)}</span>
              </InfoItem>
              <InfoItem label="Cantiere attuale" className="col-span-2 md:col-span-1">
                {site ? (
                  <Link href={`/cantieri/${site.id}`} className={linkClass}>
                    {site.name}
                  </Link>
                ) : (
                  "Non assegnato"
                )}
              </InfoItem>
              <InfoItem label="Telefono">
                {employee.phone ? (
                  <a href={`tel:${employee.phone.replace(/\s/g, "")}`} className={cn("inline-flex items-center gap-1.5 tabular", linkClass)}>
                    <Phone className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                    {employee.phone}
                  </a>
                ) : (
                  "—"
                )}
              </InfoItem>
              {can("costs.view") && (
                <InfoItem label="Costo orario indicativo">
                  <span className="tabular">{formatCurrency(employee.hourlyCost)}</span>
                  <span className="block text-xs font-normal text-muted-foreground">Stima interna per i costi di cantiere, non un dato retributivo</span>
                </InfoItem>
              )}
              <InfoItem label="Email" className="col-span-2 md:col-span-1">
                {employee.email ? (
                  <a href={`mailto:${employee.email}`} className={cn("inline-flex max-w-full items-center gap-1.5 break-all", linkClass)}>
                    <Mail className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                    {employee.email}
                  </a>
                ) : (
                  "—"
                )}
              </InfoItem>
              {employee.skills.length > 0 && (
                <div className="col-span-2 md:col-span-3">
                  <dt className="text-xs text-muted-foreground">Competenze</dt>
                  <dd className="mt-1.5">
                    <ul className="flex flex-wrap gap-1.5">
                      {employee.skills.map((s) => (
                        <li key={s} className="rounded-md bg-neutral-soft px-2 py-0.5 text-xs font-medium text-neutral-ink">
                          {s}
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
              )}
              {ledSites.length > 0 && (
                <InfoItem label="Capocantiere responsabile di" className="col-span-2 md:col-span-3">
                  {ledSites.map((s, i) => (
                    <span key={s.id}>
                      {i > 0 && ", "}
                      <Link href={`/cantieri/${s.id}`} className={linkClass}>
                        {s.name}
                      </Link>
                    </span>
                  ))}
                </InfoItem>
              )}
              {employee.notes && (
                <InfoItem label="Note" className="col-span-2 md:col-span-3">
                  <span className="font-normal">{employee.notes}</span>
                </InfoItem>
              )}
            </dl>
          </SectionCard>

          <SectionCard
            title="Ore dichiarate nei rapportini"
            description="Non è una rilevazione presenze certificata."
            action={<span className="text-sm font-semibold text-navy tabular">{formatNumber(declared.total, 1)} h totali</span>}
          >
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <div className="min-w-0">
                <h3 className="mb-2.5 text-xs font-semibold text-muted-foreground-strong">Per mese (ultimi 6)</h3>
                <ul className="grid grid-cols-1 gap-2">
                  {months.map((m) => (
                    <li key={m.key} className="grid grid-cols-[3.5rem_1fr_3.5rem] items-center gap-2 text-xs">
                      <span className="text-muted-foreground">{m.label}</span>
                      <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                        <span className="block h-full rounded-full bg-navy-2" style={{ width: `${(m.hours / maxMonth) * 100}%` }} />
                      </span>
                      <span className="text-right font-medium text-foreground tabular">{formatNumber(m.hours, 1)} h</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="min-w-0">
                <h3 className="mb-2.5 text-xs font-semibold text-muted-foreground-strong">Per cantiere</h3>
                {declared.bySite.size === 0 ? (
                  <p className="text-sm text-muted-foreground">Nessuna ora dichiarata.</p>
                ) : (
                  <ul className="divide-y rounded-md border">
                    {[...declared.bySite.entries()]
                      .sort((a, b) => b[1].hours - a[1].hours)
                      .map(([sid, v]) => (
                        <li key={sid} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                          <span className="min-w-0 truncate">{siteLabel(sid)}</span>
                          <span className="shrink-0 text-xs text-muted-foreground tabular">
                            {v.reports} rapp. · <span className="font-medium text-foreground">{formatNumber(v.hours, 1)} h</span>
                          </span>
                        </li>
                      ))}
                  </ul>
                )}
              </div>
            </div>
            {declared.recent.length > 0 && (can("reports.create") || can("reports.review")) && (
              <div className="mt-5 border-t pt-4">
                <h3 className="mb-1.5 text-xs font-semibold text-muted-foreground-strong">Ultimi rapportini</h3>
                <ul className="grid grid-cols-1">
                  {declared.recent.map((r) => (
                    <li key={r.reportId}>
                      <Link
                        href={`/rapportini/${r.reportId}`}
                        className="-mx-2 flex min-h-10 items-center justify-between gap-3 rounded-md px-2 text-sm outline-none hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-ring md:min-h-8"
                      >
                        <span className="min-w-0 truncate">
                          <span className="tabular">{formatDate(r.date)}</span> · {siteLabel(r.siteId)}
                        </span>
                        <span className="shrink-0 font-medium tabular">{formatNumber(r.hours, 1)} h</span>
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
              <ListGroup>
                {activities.map((a) => {
                  const overdue = a.status !== "completata" && isPastDate(a.dueDate, now);
                  return (
                    <ListRow
                      key={a.id}
                      href={`/cantieri/${a.siteId}?tab=attivita`}
                      title={a.title}
                      meta={
                        <>
                          {overdue && <AlertCircle className="mr-1 inline size-3.5 align-[-0.125rem]" aria-hidden />}
                          {siteLabel(a.siteId)} · scadenza {formatDate(a.dueDate)}
                          {overdue ? " (in ritardo)" : ""}
                        </>
                      }
                      metaClassName={overdue ? "font-medium text-danger" : undefined}
                      trailing={<StatusBadge def={ACTIVITY_STATUS[a.status]} />}
                    >
                      <ProgressBar
                        value={a.progress}
                        className="mt-1.5"
                        label={`Avanzamento ${a.progress}%`}
                        tone={a.status === "bloccata" ? "danger" : a.status === "completata" ? "success" : "navy"}
                      />
                    </ListRow>
                  );
                })}
              </ListGroup>
            )}
          </SectionCard>
        </div>

        <div className="grid min-w-0 grid-cols-1 content-start gap-4">
          <SectionCard title="Storico assegnazioni" contentClassName="p-0">
            {history.length === 0 ? (
              <EmptyState compact title="Nessuna assegnazione registrata" />
            ) : (
              <ol className="divide-y">
                {history.map((h) => {
                  const s = h.siteId ? db.sites.find((x) => x.id === h.siteId) : null;
                  return (
                    <li key={h.id} className="px-4 py-3 md:px-5">
                      <div className="flex items-start justify-between gap-3">
                        <span className="min-w-0 truncate text-sm font-medium text-foreground">{s?.name ?? "Nessun cantiere"}</span>
                        {h.endDate === null && <StatusBadge label="In corso" tone="success" />}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground tabular">
                        {formatDate(h.startDate)} → {h.endDate ? formatDate(h.endDate) : "oggi"}
                      </p>
                      {(h.note || h.createdBy) && (
                        <p className="text-xs text-muted-foreground">
                          {h.note ? `${h.note} · ` : ""}
                          {userName(db, h.createdBy)}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </SectionCard>
          <p className="rounded-lg border border-dashed bg-card px-4 py-3.5 text-xs text-muted-foreground">
            Questa scheda serve all&apos;organizzazione dei cantieri. {brand.name} demo non gestisce buste paga, contratti di lavoro
            né timbrature: per questi adempimenti restano necessari gli strumenti e i consulenti abituali dell&apos;impresa.
          </p>
        </div>
      </div>
    </>
  );
}
