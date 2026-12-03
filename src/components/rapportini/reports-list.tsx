"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Camera, ClipboardPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, SearchInput } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { AccessDenied, Mono } from "@/components/shared/misc";
import { useCurrentUser, useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { REPORT_STATUS } from "@/config/labels";
import { reportHours } from "@/lib/domain/metrics";
import { userName } from "@/lib/domain/core";
import { PERIODS, inPeriod, type PeriodKey } from "@/lib/utils/dates";
import { formatDate, formatNumber } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { DailyReport, ReportStatus } from "@/types/domain";

const STATUS_OPTIONS = [
  { value: "da_valutare", label: "Da valutare (inviati e in revisione)" },
  ...(Object.keys(REPORT_STATUS) as ReportStatus[]).map((s) => ({ value: s, label: REPORT_STATUS[s].label })),
];

export function ReportsList() {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const visible = useVisibleSiteIds();
  const params = useSearchParams();

  const [q, setQ] = useState("");
  const [status, setStatus] = useState(params.get("stato") ?? ALL);
  const [site, setSite] = useState(params.get("cantiere") ?? ALL);
  const [author, setAuthor] = useState(ALL);
  const [period, setPeriod] = useState<string>("tutto");

  const all = useMemo(
    () =>
      db.dailyReports.filter((r) => {
        if (visible && !visible.has(r.siteId)) return false;
        // Le bozze sono personali: le vede solo l'autore (e il titolare)
        if (r.status === "bozza" && user.role !== "admin" && r.authorId !== user.id) return false;
        return true;
      }),
    [db.dailyReports, visible, user],
  );

  if (!(can("reports.create") || can("reports.review"))) return <AccessDenied />;

  const siteName = (id: string) => db.sites.find((s) => s.id === id)?.name ?? "—";
  const sites = [...new Set(all.map((r) => r.siteId))].map((id) => ({ value: id, label: siteName(id) }));
  const authors = [...new Set(all.map((r) => r.authorId))].map((id) => ({ value: id, label: userName(db, id) }));

  const rows = all.filter((r) => {
    if (status === "da_valutare" && r.status !== "inviato" && r.status !== "da_revisionare") return false;
    if (status !== ALL && status !== "da_valutare" && r.status !== status) return false;
    if (site !== ALL && r.siteId !== site) return false;
    if (author !== ALL && r.authorId !== author) return false;
    if (!inPeriod(r.date, period as PeriodKey)) return false;
    if (q) {
      const hay = `${r.number} ${siteName(r.siteId)} ${r.works.map((w) => w.description).join(" ")}`.toLowerCase();
      if (!hay.includes(q.toLowerCase())) return false;
    }
    return true;
  });

  const counts = {
    toReview: all.filter((r) => r.status === "inviato" || r.status === "da_revisionare").length,
    drafts: all.filter((r) => r.status === "bozza" && r.authorId === user.id).length,
    rejected: all.filter((r) => r.status === "respinto" && (user.role === "admin" || r.authorId === user.id)).length,
  };

  const columns: Column<DailyReport>[] = [
    { key: "number", header: "Numero", sortValue: (r) => r.number, cell: (r) => <Mono>{r.number}</Mono> },
    { key: "date", header: "Data", sortValue: (r) => r.date, cell: (r) => <span className="tabular">{formatDate(r.date)}</span> },
    { key: "site", header: "Cantiere", sortValue: (r) => siteName(r.siteId), cell: (r) => <span className="font-medium">{siteName(r.siteId)}</span> },
    { key: "author", header: "Autore", sortValue: (r) => userName(db, r.authorId), cell: (r) => userName(db, r.authorId) },
    { key: "workers", header: "Persone", align: "right", sortValue: (r) => r.workers.length, cell: (r) => <span className="tabular">{r.workers.length}</span> },
    { key: "hours", header: "Ore", align: "right", sortValue: (r) => reportHours(r), cell: (r) => <span className="tabular">{formatNumber(reportHours(r), 1)}</span> },
    { key: "materials", header: "Materiali", align: "right", sortValue: (r) => r.materials.length, cell: (r) => <span className="tabular">{r.materials.length}</span> },
    { key: "photos", header: "Foto", align: "right", sortValue: (r) => r.photoIds.length, cell: (r) => <span className="tabular">{r.photoIds.length}</span> },
    { key: "status", header: "Stato", sortValue: (r) => r.status, cell: (r) => <StatusBadge def={REPORT_STATUS[r.status]} /> },
  ];

  const chip = (label: string, value: number, filter: string, tone: string) => (
    <button
      type="button"
      onClick={() => setStatus(status === filter ? ALL : filter)}
      className={cn("flex items-center gap-2 rounded-md border bg-card px-3 py-2 text-left text-sm transition-colors hover:border-navy/30", status === filter && "border-navy ring-1 ring-navy")}
      aria-pressed={status === filter}
    >
      <span className={cn("text-lg font-semibold tabular", tone)}>{value}</span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </button>
  );

  return (
    <>
      <PageHeader
        title="Rapportini giornalieri"
        description={`${rows.length} di ${all.length} rapportini`}
        actions={
          can("reports.create") && (
            <Button asChild><Link href="/rapportini/nuovo"><ClipboardPlus /> Nuovo rapportino</Link></Button>
          )
        }
      />
      <div className="mb-3 flex flex-wrap gap-2">
        {can("reports.review") && chip("da valutare", counts.toReview, "da_valutare", counts.toReview ? "text-info" : "text-navy")}
        {can("reports.create") && chip("le mie bozze", counts.drafts, "bozza", "text-navy")}
        {chip("respinti", counts.rejected, "respinto", counts.rejected ? "text-danger" : "text-navy")}
      </div>
      <FilterBar>
        <SearchInput value={q} onChange={setQ} placeholder="Cerca numero, cantiere o lavorazione…" className="sm:w-72" />
        <FilterSelect label="Stato" value={status} onChange={setStatus} options={STATUS_OPTIONS} allLabel="Tutti gli stati" />
        {sites.length > 1 && <FilterSelect label="Cantiere" value={site} onChange={setSite} options={sites} allLabel="Tutti i cantieri" />}
        {authors.length > 1 && <FilterSelect label="Autore" value={author} onChange={setAuthor} options={authors} allLabel="Tutti gli autori" />}
        <FilterSelect label="Periodo" value={period} onChange={setPeriod} options={PERIODS.filter((p) => p.key !== "tutto").map((p) => ({ value: p.key, label: p.label }))} allLabel="Tutto il periodo" />
      </FilterBar>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/rapportini/${r.id}`}
        initialSort={{ key: "date", dir: "desc" }}
        empty={<EmptyState title="Nessun rapportino" description="Modifica i filtri o compila un nuovo rapportino." />}
        mobileCard={(r) => (
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-navy">{siteName(r.siteId)}</p>
                <p className="text-xs text-muted-foreground"><Mono>{r.number}</Mono> · {formatDate(r.date)} · {userName(db, r.authorId)}</p>
              </div>
              <StatusBadge def={REPORT_STATUS[r.status]} />
            </div>
            <p className="line-clamp-2 text-sm text-foreground/80">{r.works.map((w) => w.description).filter(Boolean).join(" · ") || "Nessuna lavorazione indicata"}</p>
            <p className="flex items-center gap-3 text-xs text-muted-foreground">
              <span>{r.workers.length} persone · {formatNumber(reportHours(r), 1)} h</span>
              <span>{r.materials.length} materiali</span>
              {r.photoIds.length > 0 && <span className="flex items-center gap-1"><Camera className="size-3" />{r.photoIds.length}</span>}
            </p>
            {r.status === "respinto" && r.rejectionReason && <p className="text-xs font-medium text-danger">{r.rejectionReason}</p>}
          </div>
        )}
      />
    </>
  );
}
