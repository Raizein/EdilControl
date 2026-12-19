"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, SearchInput } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { Mono, ProgressBar } from "@/components/shared/misc";
import { SITE_STATUS } from "@/config/labels";
import { useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { isSiteLate, siteCosts } from "@/lib/domain/metrics";
import { employeeName } from "@/lib/domain/core";
import { formatCurrency, formatDate } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { Site, SiteStatus } from "@/types/domain";

const STATUS_FILTERS = [
  { value: "operativi", label: "Operativi (attivi, in ritardo, sospesi)" },
  ...(Object.keys(SITE_STATUS) as SiteStatus[]).map((s) => ({ value: s, label: SITE_STATUS[s].label })),
];
const OPERATIONAL: SiteStatus[] = ["attivo", "in_ritardo", "sospeso"];

interface Row {
  site: Site;
  foreman: string;
  late: boolean;
  budgetPct: number;
  crew: number;
}

export function SitesList() {
  const db = useDb();
  const can = usePermission();
  const visible = useVisibleSiteIds();
  const params = useSearchParams();
  const now = useMemo(() => new Date(), []);

  const [q, setQ] = useState("");
  const [status, setStatus] = useState(params.get("stato") ?? ALL);
  const [foreman, setForeman] = useState(ALL);
  const [city, setCity] = useState(ALL);

  const showMoney = can("costs.view");

  const rows: Row[] = useMemo(
    () =>
      db.sites
        .filter((s) => !s.deletedAt && (!visible || visible.has(s.id)))
        .map((site) => {
          const costs = showMoney ? siteCosts(db, site.id, "tutto", now) : null;
          return {
            site,
            foreman: site.foremanId ? employeeName(db, site.foremanId) : "—",
            late: isSiteLate(site, now),
            budgetPct: costs?.budgetUsedPct ?? 0,
            crew: db.employees.filter((e) => e.siteId === site.id).length,
          };
        }),
    [db, visible, showMoney, now],
  );

  const cities = [...new Set(rows.map((r) => r.site.city))].sort().map((c) => ({ value: c, label: c }));
  const foremen = [...new Set(rows.map((r) => r.site.foremanId).filter(Boolean) as string[])].map((id) => ({ value: id, label: employeeName(db, id) }));

  const filtered = rows.filter(({ site, late }) => {
    if (status === "operativi" && !OPERATIONAL.includes(site.status)) return false;
    if (status === "in_ritardo" && !late) return false;
    if (status !== ALL && status !== "operativi" && status !== "in_ritardo" && site.status !== status) return false;
    if (foreman !== ALL && site.foremanId !== foreman) return false;
    if (city !== ALL && site.city !== city) return false;
    if (q) {
      const hay = `${site.name} ${site.code} ${site.client} ${site.address} ${site.city}`.toLowerCase();
      if (!hay.includes(q.toLowerCase())) return false;
    }
    return true;
  });

  const statusDef = (r: Row) => (r.late && r.site.status === "attivo" ? SITE_STATUS.in_ritardo : SITE_STATUS[r.site.status]);

  const columns: Column<Row>[] = [
    {
      key: "name",
      header: "Cantiere",
      sortValue: (r) => r.site.name,
      cell: (r) => (
        <div className="min-w-0">
          <p className="font-medium text-navy">{r.site.name}</p>
          <p className="text-xs text-muted-foreground">
            <Mono className="text-xs">{r.site.code}</Mono> · {r.site.client}
          </p>
        </div>
      ),
    },
    { key: "city", header: "Città", sortValue: (r) => r.site.city, cell: (r) => <span className="text-sm">{r.site.city}</span> },
    { key: "status", header: "Stato", sortValue: (r) => statusDef(r).label, cell: (r) => <StatusBadge def={statusDef(r)} /> },
    {
      key: "progress",
      header: "Avanzamento",
      sortValue: (r) => r.site.progress,
      className: "w-40",
      cell: (r) => (
        <div className="flex items-center gap-2">
          <ProgressBar value={r.site.progress} tone={r.late ? "danger" : "navy"} className="w-20" label={`Avanzamento ${r.site.name}`} />
          <span className="text-xs font-medium tabular">{r.site.progress}%</span>
        </div>
      ),
    },
    { key: "foreman", header: "Capocantiere", sortValue: (r) => r.foreman, cell: (r) => <span className="text-sm">{r.foreman}</span> },
    { key: "start", header: "Inizio", sortValue: (r) => r.site.startDate, cell: (r) => <span className="text-sm tabular">{formatDate(r.site.startDate)}</span> },
    {
      key: "end",
      header: "Fine prevista",
      sortValue: (r) => r.site.expectedEndDate,
      cell: (r) => <span className={r.late ? "text-sm font-medium text-danger tabular" : "text-sm tabular"}>{formatDate(r.site.expectedEndDate)}</span>,
    },
    ...(showMoney
      ? [
          {
            key: "budget",
            header: "Budget",
            align: "right" as const,
            sortValue: (r: Row) => r.site.budget,
            cell: (r: Row) => (
              <div className="text-right">
                <p className="text-sm tabular">{formatCurrency(r.site.budget)}</p>
                <p className={r.budgetPct >= 90 ? "text-xs font-medium text-danger tabular" : "text-xs text-muted-foreground tabular"}>{Math.round(r.budgetPct)}% utilizzato</p>
              </div>
            ),
          },
        ]
      : []),
  ];

  // Filtri attivi (ricerca esclusa): "Azzera" li riporta tutti a "Tutti".
  const activeCount = [status, foreman, city].filter((v) => v !== ALL).length;
  const resetFilters = () => {
    setStatus(ALL);
    setForeman(ALL);
    setCity(ALL);
  };
  const summary = filtered.length === rows.length ? `${rows.length} ${rows.length === 1 ? "cantiere" : "cantieri"}` : `${filtered.length} di ${rows.length} cantieri`;

  return (
    <>
      <PageHeader
        title="Cantieri"
        description="Stato, avanzamento e scadenze dei cantieri."
        actions={
          can("sites.create") && (
            <Button asChild>
              <Link href="/cantieri/nuovo">
                <Plus /> Nuovo cantiere
              </Link>
            </Button>
          )
        }
      />
      <FilterBar
        search={<SearchInput value={q} onChange={setQ} placeholder="Cerca per nome, codice, cliente, indirizzo…" className="sm:w-80" />}
        activeCount={activeCount}
        onReset={resetFilters}
        summary={summary}
        resultCount={filtered.length}
      >
        <FilterSelect label="Stato" value={status} onChange={setStatus} options={STATUS_FILTERS} allLabel="Tutti gli stati" />
        {foremen.length > 1 && <FilterSelect label="Capocantiere" value={foreman} onChange={setForeman} options={foremen} allLabel="Tutti i capicantiere" />}
        {cities.length > 1 && <FilterSelect label="Città" value={city} onChange={setCity} options={cities} allLabel="Tutte le città" />}
      </FilterBar>
      <DataTable
        rows={filtered}
        columns={columns}
        rowKey={(r) => r.site.id}
        rowHref={(r) => `/cantieri/${r.site.id}`}
        initialSort={{ key: "end", dir: "asc" }}
        empty={<EmptyState title="Nessun cantiere trovato" description="Modifica i filtri o la ricerca." />}
        mobileCard={(r) => (
          <div className="space-y-1">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 truncate text-sm font-semibold text-navy">{r.site.name}</p>
              <StatusBadge def={statusDef(r)} />
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {r.site.city} · {r.site.client}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <ProgressBar value={r.site.progress} tone={r.late ? "danger" : "navy"} className="flex-1" label={`Avanzamento ${r.site.name}`} />
              <span className="text-xs font-medium tabular">{r.site.progress}%</span>
              <span className={cn("shrink-0 text-xs tabular", r.late ? "font-medium text-danger" : "text-muted-foreground")}>
                Fine prevista {formatDate(r.site.expectedEndDate)}
              </span>
            </div>
          </div>
        )}
      />
    </>
  );
}
