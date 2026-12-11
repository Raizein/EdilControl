"use client";

import { PendingOperations } from "@/components/outbox/pending-operations";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ClipboardPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, SearchInput } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { StatTile } from "@/components/shared/stat-tile";
import { EmptyState } from "@/components/shared/empty-state";
import { AccessDenied } from "@/components/shared/misc";
import { useCurrentUser, useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { REPORT_STATUS, type Tone } from "@/config/labels";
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
const PERIOD_OPTIONS = PERIODS.filter((p) => p.key !== "tutto").map((p) => ({ value: p.key, label: p.label }));
const QUICK_COLS: Record<number, string> = { 1: "grid-cols-1", 2: "grid-cols-2", 3: "grid-cols-3" };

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
  const [period, setPeriod] = useState<string>(ALL);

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
    if (period !== ALL && !inPeriod(r.date, period as PeriodKey)) return false;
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

  const activeCount = [status !== ALL, site !== ALL, author !== ALL, period !== ALL].filter(Boolean).length;
  const resetFilters = () => {
    setStatus(ALL);
    setSite(ALL);
    setAuthor(ALL);
    setPeriod(ALL);
  };
  const noun = (n: number) => (n === 1 ? "rapportino" : "rapportini");
  const summary = rows.length === all.length ? `${all.length} ${noun(all.length)}` : `${rows.length} di ${all.length} ${noun(all.length)}`;

  /** Riga secondaria: per i respinti la motivazione (è ciò su cui agire), altrimenti le lavorazioni. */
  const detail = (r: DailyReport) =>
    r.status === "respinto" && r.rejectionReason ? (
      <span className="text-danger">Respinto: {r.rejectionReason}</span>
    ) : (
      r.works.map((w) => w.description).filter(Boolean).join(" · ") || "Nessuna lavorazione indicata"
    );

  const columns: Column<DailyReport>[] = [
    {
      key: "site",
      header: "Cantiere",
      sortValue: (r) => siteName(r.siteId),
      cell: (r) => (
        <div className="max-w-72 min-w-0 2xl:max-w-md">
          <p className="truncate font-medium text-navy">{siteName(r.siteId)}</p>
          <p className="truncate text-xs text-muted-foreground">
            {r.number} · {detail(r)}
          </p>
        </div>
      ),
    },
    { key: "date", header: "Data", sortValue: (r) => r.date, cell: (r) => <span className="whitespace-nowrap tabular">{formatDate(r.date)}</span> },
    { key: "author", header: "Autore", sortValue: (r) => userName(db, r.authorId), cell: (r) => <span className="whitespace-nowrap">{userName(db, r.authorId)}</span> },
    { key: "workers", header: "Persone", align: "right", sortValue: (r) => r.workers.length, cell: (r) => r.workers.length },
    { key: "hours", header: "Ore", align: "right", sortValue: (r) => reportHours(r), cell: (r) => formatNumber(reportHours(r), 1) },
    { key: "materials", header: "Materiali", align: "right", sortValue: (r) => r.materials.length, cell: (r) => r.materials.length },
    { key: "photos", header: "Foto", align: "right", sortValue: (r) => r.photoIds.length, cell: (r) => r.photoIds.length },
    { key: "status", header: "Stato", sortValue: (r) => r.status, cell: (r) => <StatusBadge def={REPORT_STATUS[r.status]} /> },
  ];

  const quick: { label: string; value: number; filter: string; tone?: Tone }[] = [
    ...(can("reports.review") ? [{ label: "Da valutare", value: counts.toReview, filter: "da_valutare", tone: counts.toReview ? ("info" as const) : undefined }] : []),
    ...(can("reports.create") ? [{ label: "Le mie bozze", value: counts.drafts, filter: "bozza" }] : []),
    { label: "Respinti", value: counts.rejected, filter: "respinto", tone: counts.rejected ? ("danger" as const) : undefined },
  ];

  const filtered = activeCount > 0 || q !== "";

  return (
    <>
      <PageHeader
        title="Rapportini giornalieri"
        description={
          can("reports.review")
            ? "Verifica i rapportini inviati dai cantieri e approvali o respingili con una motivazione."
            : "Compila il rapportino a fine giornata e invialo al titolare."
        }
        actions={
          can("reports.create") && (
            <Button asChild>
              <Link href="/rapportini/nuovo">
                <ClipboardPlus /> Nuovo rapportino
              </Link>
            </Button>
          )
        }
      />

      <PendingOperations area="rapportini" className="mb-4" />

      <div role="group" aria-label="Filtri rapidi per stato" className={cn("mb-4 grid gap-3 sm:flex sm:flex-wrap md:gap-4", QUICK_COLS[quick.length])}>
        {quick.map((t) => (
          <StatTile
            key={t.filter}
            label={t.label}
            value={t.value}
            tone={t.tone}
            pressed={status === t.filter}
            onClick={() => setStatus(status === t.filter ? ALL : t.filter)}
            className="sm:min-w-40"
          />
        ))}
      </div>

      <FilterBar
        search={<SearchInput value={q} onChange={setQ} placeholder="Cerca numero, cantiere o lavorazione…" />}
        activeCount={activeCount}
        onReset={resetFilters}
        summary={summary}
        resultCount={rows.length}
      >
        <FilterSelect label="Stato" value={status} onChange={setStatus} options={STATUS_OPTIONS} allLabel="Tutti gli stati" />
        {(sites.length > 1 || site !== ALL) && <FilterSelect label="Cantiere" value={site} onChange={setSite} options={sites} allLabel="Tutti i cantieri" />}
        {(authors.length > 1 || author !== ALL) && <FilterSelect label="Autore" value={author} onChange={setAuthor} options={authors} allLabel="Tutti gli autori" />}
        <FilterSelect label="Periodo" value={period} onChange={setPeriod} options={PERIOD_OPTIONS} allLabel="Tutto il periodo" />
      </FilterBar>

      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/rapportini/${r.id}`}
        initialSort={{ key: "date", dir: "desc" }}
        empty={
          filtered ? (
            <EmptyState
              title="Nessun rapportino con questi filtri"
              description="Cambia la ricerca o azzera i filtri per vedere tutti i rapportini."
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    resetFilters();
                    setQ("");
                  }}
                >
                  Azzera ricerca e filtri
                </Button>
              }
            />
          ) : (
            <EmptyState
              title="Ancora nessun rapportino"
              description={can("reports.create") ? "Compila il primo rapportino a fine giornata con «Nuovo rapportino»." : "I rapportini inviati dai cantieri compariranno qui."}
            />
          )
        }
        mobileCard={(r) => (
          <div className="space-y-1">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 truncate text-sm font-semibold text-navy">{siteName(r.siteId)}</p>
              <StatusBadge def={REPORT_STATUS[r.status]} />
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {formatDate(r.date)} · {userName(db, r.authorId)} · {r.number}
            </p>
            {r.status === "respinto" && r.rejectionReason ? (
              <p className="truncate text-xs font-medium text-danger">Respinto: {r.rejectionReason}</p>
            ) : (
              <p className="truncate text-xs text-muted-foreground tabular">
                {r.workers.length} {r.workers.length === 1 ? "persona" : "persone"} · {formatNumber(reportHours(r), 1)} h · {r.materials.length}{" "}
                {r.materials.length === 1 ? "materiale" : "materiali"}
                {r.photoIds.length > 0 && ` · ${r.photoIds.length} foto`}
              </p>
            )}
          </div>
        )}
      />
    </>
  );
}
