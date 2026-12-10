"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Plus, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, SearchInput } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { AccessDenied } from "@/components/shared/misc";
import { EmployeeFormDialog } from "./employee-form-dialog";
import { useEmployeeScope } from "./use-employee-scope";
import { useDb, usePermission } from "@/store/hooks";
import { COUNTED_REPORT_STATUSES } from "@/lib/domain/metrics";
import { EMPLOYEE_AVAILABILITY, EMPLOYEE_STATUS } from "@/config/labels";
import { inPeriod } from "@/lib/utils/dates";
import { formatCurrency, formatNumber } from "@/lib/utils/format";
import type { Employee, EmployeeAvailability, EmployeeStatus } from "@/types/domain";
import { availabilityOf, employeeStatusDef, matchesEmployeeStatus } from "@/lib/domain/people";

const UNASSIGNED = "__unassigned__";

export function EmployeesList() {
  const db = useDb();
  const can = usePermission();
  const inScope = useEmployeeScope();
  const params = useSearchParams();
  const now = useMemo(() => new Date(), []);

  const [q, setQ] = useState("");
  const [status, setStatus] = useState(params.get("stato") ?? ALL);
  const [title, setTitle] = useState(ALL);
  const [site, setSite] = useState(params.get("cantiere") ?? ALL);

  const employees = db.employees.filter(inScope);
  const showCost = can("costs.view");

  // Ore dichiarate nei rapportini (ultimi 30 giorni) per dipendente
  const hours30 = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of db.dailyReports) {
      if (!COUNTED_REPORT_STATUSES.includes(r.status) || !inPeriod(r.date, "30g", now)) continue;
      for (const w of r.workers) map.set(w.employeeId, (map.get(w.employeeId) ?? 0) + w.hours);
    }
    return map;
  }, [db.dailyReports, now]);

  if (!can("employees.view")) return <AccessDenied />;

  const siteName = (id: string | null) => (id ? db.sites.find((s) => s.id === id)?.name ?? "—" : "Non assegnato");
  const titles = [...new Set(employees.map((e) => e.jobTitle))].sort().map((t) => ({ value: t, label: t }));
  const siteOptions = [
    { value: UNASSIGNED, label: "Non assegnati" },
    ...[...new Set(employees.map((e) => e.siteId).filter(Boolean) as string[])].map((id) => ({ value: id, label: siteName(id) })),
  ];

  // Chi non è titolare (modalità Supabase) non legge lo stato: filtra per disponibilità.
  const statusReadable = employees.length === 0 || employees.some((e) => e.status !== null);
  const statusOptions = statusReadable
    ? (Object.keys(EMPLOYEE_STATUS) as EmployeeStatus[]).map((s) => ({ value: s, label: EMPLOYEE_STATUS[s].label }))
    : (Object.keys(EMPLOYEE_AVAILABILITY) as EmployeeAvailability[]).map((s) => ({ value: s, label: EMPLOYEE_AVAILABILITY[s].label }));

  const rows = employees.filter((e) => {
    if (status !== ALL && !(statusReadable ? matchesEmployeeStatus(e, status as EmployeeStatus) : availabilityOf(e) === status)) return false;
    if (title !== ALL && e.jobTitle !== title) return false;
    if (site === UNASSIGNED && e.siteId) return false;
    if (site !== ALL && site !== UNASSIGNED && e.siteId !== site) return false;
    if (q) {
      const hay = `${e.firstName} ${e.lastName} ${e.jobTitle} ${e.skills.join(" ")} ${e.phone} ${e.email}`.toLowerCase();
      if (!hay.includes(q.toLowerCase())) return false;
    }
    return true;
  });

  const active = employees.filter((e) => availabilityOf(e) === "attivo").length;
  const assigned = employees.filter((e) => e.siteId && availabilityOf(e) !== "non_attivo").length;

  const filters = [status, title, site].filter((v) => v !== ALL).length;
  const count = (n: number) => `${n} ${n === 1 ? "dipendente" : "dipendenti"}`;

  const columns: Column<Employee>[] = [
    {
      key: "name",
      header: "Dipendente",
      sortValue: (e) => `${e.lastName} ${e.firstName}`,
      cell: (e) => (
        <div className="flex min-w-48 items-center gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-navy-soft text-xs font-semibold text-navy" aria-hidden>
            {e.firstName[0]}
            {e.lastName[0]}
          </span>
          <div className="min-w-0">
            <p className="font-medium text-foreground">
              {e.firstName} {e.lastName}
            </p>
            <p className="text-xs text-muted-foreground">{e.jobTitle}</p>
          </div>
        </div>
      ),
    },
    { key: "site", header: "Cantiere attuale", sortValue: (e) => siteName(e.siteId), cell: (e) => <span className={e.siteId ? undefined : "text-muted-foreground"}>{siteName(e.siteId)}</span> },
    { key: "phone", header: "Telefono", cell: (e) => <span className="whitespace-nowrap tabular">{e.phone || "—"}</span> },
    { key: "hours", header: "Ore ultimi 30 giorni", align: "right", sortValue: (e) => hours30.get(e.id) ?? 0, cell: (e) => <span className="tabular">{formatNumber(hours30.get(e.id) ?? 0, 1)}</span> },
    ...(showCost
      ? [{ key: "cost", header: "Costo orario (stima)", align: "right" as const, sortValue: (e: Employee) => e.hourlyCost, cell: (e: Employee) => <span className="tabular">{formatCurrency(e.hourlyCost)}</span> }]
      : []),
    { key: "status", header: "Stato", sortValue: (e) => e.status ?? availabilityOf(e), cell: (e) => <StatusBadge def={employeeStatusDef(e)} /> },
  ];

  return (
    <>
      <PageHeader
        title="Personale"
        description={`${active} attivi su ${employees.length} · ${assigned} assegnati a un cantiere`}
        actions={
          can("employees.manage") && (
            <EmployeeFormDialog
              trigger={
                <Button>
                  <Plus /> Nuovo dipendente
                </Button>
              }
            />
          )
        }
      />
      <FilterBar
        search={<SearchInput value={q} onChange={setQ} placeholder="Cerca nome, mansione, competenza…" />}
        activeCount={filters}
        onReset={() => {
          setStatus(ALL);
          setTitle(ALL);
          setSite(ALL);
        }}
        summary={rows.length === employees.length ? count(employees.length) : `${rows.length} di ${count(employees.length)}`}
        resultCount={rows.length}
      >
        <FilterSelect label="Stato" value={status} onChange={setStatus} options={statusOptions} allLabel="Tutti gli stati" />
        {titles.length > 1 && <FilterSelect label="Mansione" value={title} onChange={setTitle} options={titles} allLabel="Tutte le mansioni" />}
        <FilterSelect label="Cantiere" value={site} onChange={setSite} options={siteOptions} allLabel="Tutti i cantieri" />
      </FilterBar>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(e) => e.id}
        rowHref={(e) => `/personale/${e.id}`}
        initialSort={{ key: "name", dir: "asc" }}
        empty={<EmptyState icon={UserRound} title="Nessun dipendente" description="Modifica i filtri di ricerca." />}
        mobileCard={(e) => (
          <div className="space-y-1">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 truncate text-sm font-semibold text-navy">
                {e.firstName} {e.lastName}
              </p>
              <StatusBadge def={employeeStatusDef(e)} />
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {e.jobTitle} · {siteName(e.siteId)}
            </p>
            <p className="truncate text-xs text-muted-foreground tabular">
              {formatNumber(hours30.get(e.id) ?? 0, 1)} h negli ultimi 30 giorni
              {e.phone ? ` · ${e.phone}` : ""}
            </p>
          </div>
        )}
      />
      <p className="mt-4 text-xs text-muted-foreground">
        Le ore indicate provengono dai rapportini inviati: non sono una rilevazione presenze certificata. La demo non gestisce paghe.
      </p>
    </>
  );
}
