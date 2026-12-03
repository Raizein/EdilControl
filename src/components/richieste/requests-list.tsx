"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PackagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, SearchInput } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { AccessDenied, Mono, ProgressBar } from "@/components/shared/misc";
import { useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { PRIORITY, REQUEST_STATUS } from "@/config/labels";
import { userName } from "@/lib/domain/core";
import { isPastDate } from "@/lib/utils/dates";
import { formatDate } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { MaterialRequest, Priority, RequestStatus } from "@/types/domain";

const OPEN: RequestStatus[] = ["in_attesa", "approvata", "in_ordine", "parzialmente_consegnata"];
const STATUS_OPTIONS = [
  { value: "aperte", label: "Aperte (da gestire o consegnare)" },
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

  const rows = all.filter((r) => {
    if (status === "aperte" && !OPEN.includes(r.status)) return false;
    if (status !== ALL && status !== "aperte" && r.status !== status) return false;
    if (site !== ALL && r.siteId !== site) return false;
    if (priority !== ALL && r.priority !== priority) return false;
    if (q) {
      const hay = `${r.number} ${siteName(r.siteId)} ${r.items.map((it) => productName(it.productId)).join(" ")}`.toLowerCase();
      if (!hay.includes(q.toLowerCase())) return false;
    }
    return true;
  });

  const pending = all.filter((r) => r.status === "in_attesa").length;
  const toDeliver = all.filter((r) => ["approvata", "in_ordine", "parzialmente_consegnata"].includes(r.status)).length;
  const late = (r: MaterialRequest) => OPEN.includes(r.status) && isPastDate(r.neededBy, now);

  const columns: Column<MaterialRequest>[] = [
    { key: "number", header: "Numero", sortValue: (r) => r.number, cell: (r) => <Mono>{r.number}</Mono> },
    { key: "date", header: "Data", sortValue: (r) => r.createdAt, cell: (r) => <span className="tabular">{formatDate(r.requestDate)}</span> },
    {
      key: "site",
      header: "Cantiere",
      sortValue: (r) => siteName(r.siteId),
      cell: (r) => (
        <div className="min-w-0">
          <p className="font-medium">{siteName(r.siteId)}</p>
          <p className="truncate text-xs text-muted-foreground">{r.items.map((it) => productName(it.productId)).join(", ")}</p>
        </div>
      ),
    },
    { key: "requester", header: "Richiedente", sortValue: (r) => userName(db, r.requesterId), cell: (r) => <span className="text-sm">{userName(db, r.requesterId)}</span> },
    { key: "needed", header: "Serve entro", sortValue: (r) => r.neededBy, cell: (r) => <span className={cn("tabular", late(r) && "font-medium text-danger")}>{formatDate(r.neededBy)}</span> },
    { key: "priority", header: "Priorità", sortValue: (r) => PRIORITY_ORDER.indexOf(r.priority), cell: (r) => <StatusBadge def={PRIORITY[r.priority]} dot={false} /> },
    {
      key: "progress",
      header: "Consegnato",
      sortValue: (r) => deliveryProgress(r),
      className: "w-32",
      cell: (r) => (
        <div className="flex items-center gap-2">
          <ProgressBar value={deliveryProgress(r)} tone={r.status === "consegnata" ? "success" : "navy"} className="w-14" />
          <span className="text-xs tabular">{Math.round(deliveryProgress(r))}%</span>
        </div>
      ),
    },
    { key: "status", header: "Stato", sortValue: (r) => OPEN.indexOf(r.status), cell: (r) => <StatusBadge def={REQUEST_STATUS[r.status]} /> },
  ];

  const chip = (label: string, value: number, filter: string, tone: string) => (
    <button
      type="button"
      onClick={() => setStatus(status === filter ? ALL : filter)}
      aria-pressed={status === filter}
      className={cn("flex items-center gap-2 rounded-md border bg-card px-3 py-2 text-left text-sm hover:border-navy/30", status === filter && "border-navy ring-1 ring-navy")}
    >
      <span className={cn("text-lg font-semibold tabular", value ? tone : "text-navy")}>{value}</span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </button>
  );

  return (
    <>
      <PageHeader
        title="Richieste materiali"
        description="L'approvazione non sposta materiale: la giacenza diminuisce solo quando la consegna al cantiere viene registrata."
        actions={
          can("requests.create") && (
            <Button asChild><Link href="/richieste/nuova"><PackagePlus /> Nuova richiesta</Link></Button>
          )
        }
      />
      <div className="mb-3 flex flex-wrap gap-2">
        {chip("in attesa di approvazione", pending, "in_attesa", "text-warning")}
        {chip("da consegnare", toDeliver, "aperte", "text-info")}
      </div>
      <FilterBar>
        <SearchInput value={q} onChange={setQ} placeholder="Cerca numero, cantiere o prodotto…" className="sm:w-72" />
        <FilterSelect label="Stato" value={status} onChange={setStatus} options={STATUS_OPTIONS} allLabel="Tutti gli stati" />
        <FilterSelect label="Cantiere" value={site} onChange={setSite} options={[...new Set(all.map((r) => r.siteId))].map((id) => ({ value: id, label: siteName(id) }))} allLabel="Tutti i cantieri" />
        <FilterSelect label="Priorità" value={priority} onChange={setPriority} options={PRIORITY_ORDER.map((p) => ({ value: p, label: PRIORITY[p].label }))} allLabel="Tutte le priorità" />
      </FilterBar>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/richieste/${r.id}`}
        initialSort={{ key: "date", dir: "desc" }}
        empty={<EmptyState title="Nessuna richiesta" description="Modifica i filtri o crea una nuova richiesta." />}
        mobileCard={(r) => (
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-navy">{siteName(r.siteId)}</p>
                <p className="text-xs text-muted-foreground"><Mono>{r.number}</Mono> · {userName(db, r.requesterId)}</p>
              </div>
              <StatusBadge def={REQUEST_STATUS[r.status]} />
            </div>
            <p className="line-clamp-2 text-sm">{r.items.map((it) => productName(it.productId)).join(", ")}</p>
            <div className="flex items-center gap-2">
              <ProgressBar value={deliveryProgress(r)} className="flex-1" tone={r.status === "consegnata" ? "success" : "navy"} />
              <span className={cn("text-xs", late(r) ? "font-medium text-danger" : "text-muted-foreground")}>entro {formatDate(r.neededBy)}</span>
            </div>
          </div>
        )}
      />
    </>
  );
}
