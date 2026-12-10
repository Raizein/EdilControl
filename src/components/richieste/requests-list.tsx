"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PackagePlus, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, SearchInput } from "@/components/shared/filters";
import { StatusBadge, TONE_TEXT } from "@/components/shared/status-badge";
import { StatTile } from "@/components/shared/stat-tile";
import { EmptyState } from "@/components/shared/empty-state";
import { AccessDenied, ProgressBar } from "@/components/shared/misc";
import { useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { PRIORITY, REQUEST_STATUS } from "@/config/labels";
import { userName } from "@/lib/domain/core";
import { isPastDate } from "@/lib/utils/dates";
import { formatDate } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { MaterialRequest, Priority, RequestStatus } from "@/types/domain";

const OPEN: RequestStatus[] = ["in_attesa", "approvata", "in_ordine", "parzialmente_consegnata"];
const TO_DELIVER: RequestStatus[] = ["approvata", "in_ordine", "parzialmente_consegnata"];
const STATUS_OPTIONS = [
  { value: "aperte", label: "Aperte (da gestire o consegnare)" },
  { value: "da_consegnare", label: "Da consegnare (approvate, in ordine, parziali)" },
  ...(Object.keys(REQUEST_STATUS) as RequestStatus[]).map((s) => ({ value: s, label: REQUEST_STATUS[s].label })),
];
const PRIORITY_ORDER: Priority[] = ["urgente", "alta", "media", "bassa"];

/** Percentuale consegnata rispetto all'approvato (o al richiesto se non ancora approvata). */
export function deliveryProgress(r: MaterialRequest): number {
  const target = r.items.reduce((s, it) => s + (it.quantityApproved ?? it.quantityRequested), 0);
  const delivered = r.items.reduce((s, it) => s + it.quantityDelivered, 0);
  return target > 0 ? Math.min(100, (delivered / target) * 100) : 0;
}

export function RequestsList() {
  const db = useDb();
  const can = usePermission();
  const visible = useVisibleSiteIds();
  const params = useSearchParams();
  const now = useMemo(() => new Date(), []);

  const initialStatus = params.get("stato");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState(initialStatus && STATUS_OPTIONS.some((o) => o.value === initialStatus) ? initialStatus : ALL);
  const [site, setSite] = useState(params.get("cantiere") ?? ALL);
  const [priority, setPriority] = useState(ALL);

  if (!can("requests.view")) return <AccessDenied />;

  const all = db.materialRequests.filter((r) => !visible || visible.has(r.siteId));
  const siteName = (id: string) => db.sites.find((s) => s.id === id)?.name ?? "—";
  const productName = (id: string) => db.products.find((p) => p.id === id)?.name ?? "";
  const sites = [...new Set(all.map((r) => r.siteId))].map((id) => ({ value: id, label: siteName(id) }));

  const rows = all.filter((r) => {
    if (status === "aperte" && !OPEN.includes(r.status)) return false;
    if (status === "da_consegnare" && !TO_DELIVER.includes(r.status)) return false;
    if (status !== ALL && status !== "aperte" && status !== "da_consegnare" && r.status !== status) return false;
    if (site !== ALL && r.siteId !== site) return false;
    if (priority !== ALL && r.priority !== priority) return false;
    if (q) {
      const hay = `${r.number} ${siteName(r.siteId)} ${r.items.map((it) => productName(it.productId)).join(" ")}`.toLowerCase();
      if (!hay.includes(q.toLowerCase())) return false;
    }
    return true;
  });

  const pending = all.filter((r) => r.status === "in_attesa").length;
  const toDeliver = all.filter((r) => TO_DELIVER.includes(r.status)).length;
  const late = (r: MaterialRequest) => OPEN.includes(r.status) && isPastDate(r.neededBy, now);
  const products = (r: MaterialRequest) => r.items.map((it) => productName(it.productId)).filter(Boolean).join(", ");
  /** Priorità da segnalare anche nell'elenco su smartphone (alta e urgente). */
  const pressing = (r: MaterialRequest) => r.priority === "urgente" || r.priority === "alta";

  const activeCount = [status !== ALL, site !== ALL, priority !== ALL].filter(Boolean).length;
  const resetFilters = () => {
    setStatus(ALL);
    setSite(ALL);
    setPriority(ALL);
  };
  const noun = (n: number) => (n === 1 ? "richiesta" : "richieste");
  const summary = rows.length === all.length ? `${all.length} ${noun(all.length)}` : `${rows.length} di ${all.length} ${noun(all.length)}`;
  const filtered = activeCount > 0 || q !== "";

  const columns: Column<MaterialRequest>[] = [
    {
      key: "site",
      header: "Cantiere",
      sortValue: (r) => siteName(r.siteId),
      cell: (r) => (
        <div className="max-w-72 min-w-0 2xl:max-w-md">
          <p className="truncate font-medium text-navy">{siteName(r.siteId)}</p>
          <p className="truncate text-xs text-muted-foreground">
            {r.number} · {products(r)}
          </p>
        </div>
      ),
    },
    { key: "date", header: "Data", sortValue: (r) => r.createdAt, cell: (r) => <span className="whitespace-nowrap tabular">{formatDate(r.requestDate)}</span> },
    { key: "requester", header: "Richiedente", sortValue: (r) => userName(db, r.requesterId), cell: (r) => <span className="whitespace-nowrap">{userName(db, r.requesterId)}</span> },
    {
      key: "needed",
      header: "Serve entro",
      sortValue: (r) => r.neededBy,
      cell: (r) =>
        late(r) ? (
          <span className="inline-flex items-center gap-1 font-medium whitespace-nowrap text-danger tabular">
            <TriangleAlert className="size-3.5" aria-hidden />
            {formatDate(r.neededBy)}
            <span className="sr-only"> (in ritardo)</span>
          </span>
        ) : (
          <span className="whitespace-nowrap tabular">{formatDate(r.neededBy)}</span>
        ),
    },
    { key: "priority", header: "Priorità", sortValue: (r) => PRIORITY_ORDER.indexOf(r.priority), cell: (r) => <StatusBadge def={PRIORITY[r.priority]} dot={false} /> },
    {
      key: "progress",
      header: "Consegnato",
      sortValue: (r) => deliveryProgress(r),
      className: "w-32",
      cell: (r) => (
        <div className="flex items-center gap-2">
          <ProgressBar value={deliveryProgress(r)} tone={r.status === "consegnata" ? "success" : "navy"} className="w-14" label="Consegnato" />
          <span className="text-xs tabular">{Math.round(deliveryProgress(r))}%</span>
        </div>
      ),
    },
    { key: "status", header: "Stato", sortValue: (r) => OPEN.indexOf(r.status), cell: (r) => <StatusBadge def={REQUEST_STATUS[r.status]} /> },
  ];

  const quick = [
    { label: "In attesa di approvazione", value: pending, filter: "in_attesa", tone: pending ? ("warning" as const) : undefined },
    { label: "Da consegnare", value: toDeliver, filter: "da_consegnare", tone: toDeliver ? ("info" as const) : undefined },
  ];

  return (
    <>
      <PageHeader
        title="Richieste materiali"
        description="L'approvazione non sposta materiale: la giacenza cambia solo quando si registra la consegna in cantiere."
        actions={
          can("requests.create") && (
            <Button asChild>
              <Link href="/richieste/nuova">
                <PackagePlus /> Nuova richiesta
              </Link>
            </Button>
          )
        }
      />

      <div role="group" aria-label="Filtri rapidi per stato" className="mb-4 grid grid-cols-2 gap-3 sm:flex sm:flex-wrap md:gap-4">
        {quick.map((t) => (
          <StatTile
            key={t.filter}
            label={t.label}
            value={t.value}
            tone={t.tone}
            pressed={status === t.filter}
            onClick={() => setStatus(status === t.filter ? ALL : t.filter)}
            className="sm:min-w-48"
          />
        ))}
      </div>

      <FilterBar
        search={<SearchInput value={q} onChange={setQ} placeholder="Cerca numero, cantiere o prodotto…" />}
        activeCount={activeCount}
        onReset={resetFilters}
        summary={summary}
        resultCount={rows.length}
      >
        <FilterSelect label="Stato" value={status} onChange={setStatus} options={STATUS_OPTIONS} allLabel="Tutti gli stati" />
        {(sites.length > 1 || site !== ALL) && <FilterSelect label="Cantiere" value={site} onChange={setSite} options={sites} allLabel="Tutti i cantieri" />}
        <FilterSelect label="Priorità" value={priority} onChange={setPriority} options={PRIORITY_ORDER.map((p) => ({ value: p, label: PRIORITY[p].label }))} allLabel="Tutte le priorità" />
      </FilterBar>

      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/richieste/${r.id}`}
        initialSort={{ key: "date", dir: "desc" }}
        empty={
          filtered ? (
            <EmptyState
              title="Nessuna richiesta con questi filtri"
              description="Cambia la ricerca o azzera i filtri per vedere tutte le richieste."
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
              title="Ancora nessuna richiesta"
              description={can("requests.create") ? "Quando serve materiale in cantiere, usa «Nuova richiesta»." : "Le richieste di materiale dei cantieri compariranno qui."}
            />
          )
        }
        mobileCard={(r) => (
          <div className="space-y-1">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 truncate text-sm font-semibold text-navy">{siteName(r.siteId)}</p>
              <StatusBadge def={REQUEST_STATUS[r.status]} />
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {products(r) || "Nessun prodotto"} · {userName(db, r.requesterId)} · {r.number}
            </p>
            <div className="flex items-center gap-2 text-xs">
              <ProgressBar value={deliveryProgress(r)} tone={r.status === "consegnata" ? "success" : "navy"} className="w-14 shrink-0" label="Consegnato" />
              <span className="text-muted-foreground tabular">{Math.round(deliveryProgress(r))}%</span>
              <span className="ml-auto flex min-w-0 items-center gap-1">
                {pressing(r) && <span className={cn("shrink-0 font-medium", TONE_TEXT[PRIORITY[r.priority].tone])}>{PRIORITY[r.priority].label} ·</span>}
                <span className={cn("truncate tabular", late(r) ? "font-medium text-danger" : "text-muted-foreground")}>
                  {late(r) ? `In ritardo · serviva entro il ${formatDate(r.neededBy)}` : `Entro ${formatDate(r.neededBy)}`}
                </span>
              </span>
            </div>
          </div>
        )}
      />
    </>
  );
}
