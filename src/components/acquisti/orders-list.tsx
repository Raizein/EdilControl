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
import { AccessDenied, Mono, ProgressBar } from "@/components/shared/misc";
import { useDb, usePermission } from "@/store/hooks";
import { orderOpenValue, orderTotal } from "@/features/procurement/orders";
import { ORDER_STATUS } from "@/config/labels";
import { isPastDate } from "@/lib/utils/dates";
import { formatCurrency, formatDate } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { OrderStatus, PurchaseOrder } from "@/types/domain";

const OPEN: OrderStatus[] = ["inviato", "confermato", "parzialmente_consegnato"];
const STATUS_OPTIONS = [
  { value: "aperti", label: "Aperti (inviati, confermati, parziali)" },
  ...(Object.keys(ORDER_STATUS) as OrderStatus[]).map((s) => ({ value: s, label: ORDER_STATUS[s].label })),
];

export function receivedProgress(o: PurchaseOrder): number {
  const ordered = o.items.reduce((s, it) => s + it.quantity, 0);
  const received = o.items.reduce((s, it) => s + it.quantityReceived, 0);
  return ordered > 0 ? Math.min(100, (received / ordered) * 100) : 0;
}

export function OrdersList() {
  const db = useDb();
  const can = usePermission();
  const params = useSearchParams();
  const now = useMemo(() => new Date(), []);
  const initialStatus = params.get("stato");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState(initialStatus && STATUS_OPTIONS.some((o) => o.value === initialStatus) ? initialStatus : ALL);
  const [supplier, setSupplier] = useState(params.get("fornitore") ?? ALL);
  const [site, setSite] = useState(params.get("cantiere") ?? ALL);
  const [lateOnly, setLateOnly] = useState(params.get("ritardo") === "1");

  if (!can("orders.manage")) return <AccessDenied message="Gli acquisti sono gestiti dal titolare." />;

  const supplierName = (id: string) => db.suppliers.find((s) => s.id === id)?.name ?? "—";
  const siteName = (id: string | null) => (id ? db.sites.find((s) => s.id === id)?.name ?? "—" : "Magazzino");
  const late = (o: PurchaseOrder) => OPEN.includes(o.status) && isPastDate(o.expectedDate, now);

  const rows = db.purchaseOrders.filter((o) => {
    if (status === "aperti" && !OPEN.includes(o.status)) return false;
    if (status !== ALL && status !== "aperti" && o.status !== status) return false;
    if (supplier !== ALL && o.supplierId !== supplier) return false;
    if (site !== ALL && o.siteId !== site) return false;
    if (lateOnly && !late(o)) return false;
    if (q) {
      const hay = `${o.number} ${supplierName(o.supplierId)} ${siteName(o.siteId)}`.toLowerCase();
      if (!hay.includes(q.toLowerCase())) return false;
    }
    return true;
  });
  const openValue = db.purchaseOrders.reduce((s, o) => s + orderOpenValue(o), 0);
  const drafts = db.purchaseOrders.filter((o) => o.status === "bozza").length;
  const lateCount = db.purchaseOrders.filter(late).length;

  const columns: Column<PurchaseOrder>[] = [
    { key: "number", header: "Numero", sortValue: (o) => o.number, cell: (o) => <Mono>{o.number}</Mono> },
    { key: "date", header: "Data", sortValue: (o) => o.orderDate, cell: (o) => <span className="tabular">{formatDate(o.orderDate)}</span> },
    {
      key: "supplier",
      header: "Fornitore",
      sortValue: (o) => supplierName(o.supplierId),
      cell: (o) => (
        <div className="min-w-0">
          <p className="font-medium">{supplierName(o.supplierId)}</p>
          <p className="text-xs text-muted-foreground">{siteName(o.siteId)}{o.requestId ? " · da richiesta" : ""}</p>
        </div>
      ),
    },
    { key: "expected", header: "Consegna prevista", sortValue: (o) => o.expectedDate, cell: (o) => <span className={cn("tabular", late(o) && "font-medium text-danger")}>{formatDate(o.expectedDate)}{late(o) ? " · in ritardo" : ""}</span> },
    { key: "total", header: "Importo", align: "right", sortValue: (o) => orderTotal(o), cell: (o) => <span className="tabular">{formatCurrency(orderTotal(o))}</span> },
    { key: "open", header: "Da ricevere", align: "right", sortValue: (o) => orderOpenValue(o), cell: (o) => <span className="text-muted-foreground tabular">{orderOpenValue(o) ? formatCurrency(orderOpenValue(o)) : "—"}</span> },
    {
      key: "received",
      header: "Ricevuto",
      sortValue: (o) => receivedProgress(o),
      className: "w-28",
      cell: (o) => <ProgressBar value={receivedProgress(o)} tone={o.status === "consegnato" ? "success" : "navy"} className="w-16" />,
    },
    { key: "status", header: "Stato", sortValue: (o) => o.status, cell: (o) => <StatusBadge def={ORDER_STATUS[o.status]} /> },
  ];

  return (
    <>
      <PageHeader
        title="Acquisti e ordini"
        description="Gli ordini aperti sono impegni di spesa, non costi: diventano carichi di magazzino solo al ricevimento della merce. Nessun ordine viene inviato realmente ai fornitori."
        actions={<Button asChild><Link href="/acquisti/nuovo"><Plus /> Nuovo ordine</Link></Button>}
      />
      <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="rounded-lg border bg-card px-3 py-2.5">
          <p className="text-xs text-muted-foreground">Impegni aperti (merce da ricevere)</p>
          <p className="mt-0.5 text-lg font-semibold text-navy tabular">{formatCurrency(openValue)}</p>
        </div>
        <button type="button" onClick={() => setStatus(status === "bozza" ? ALL : "bozza")} aria-pressed={status === "bozza"} className={cn("rounded-lg border bg-card px-3 py-2.5 text-left hover:border-navy/30", status === "bozza" && "border-navy ring-1 ring-navy")}>
          <p className="text-xs text-muted-foreground">Ordini in bozza</p>
          <p className="mt-0.5 text-lg font-semibold text-navy tabular">{drafts}</p>
        </button>
        <button type="button" onClick={() => setLateOnly((v) => !v)} aria-pressed={lateOnly} className={cn("rounded-lg border bg-card px-3 py-2.5 text-left hover:border-navy/30", lateOnly && "border-navy ring-1 ring-navy")}>
          <p className="text-xs text-muted-foreground">Consegne in ritardo</p>
          <p className={cn("mt-0.5 text-lg font-semibold tabular", lateCount ? "text-danger" : "text-navy")}>{lateCount}</p>
        </button>
      </div>
      <FilterBar>
        <SearchInput value={q} onChange={setQ} placeholder="Cerca numero, fornitore, cantiere…" className="sm:w-72" />
        <FilterSelect label="Stato" value={status} onChange={setStatus} options={STATUS_OPTIONS} allLabel="Tutti gli stati" />
        <FilterSelect label="Fornitore" value={supplier} onChange={setSupplier} options={db.suppliers.map((s) => ({ value: s.id, label: s.name }))} allLabel="Tutti i fornitori" />
        <FilterSelect
          label="Cantiere"
          value={site}
          onChange={setSite}
          options={[...new Set(db.purchaseOrders.map((o) => o.siteId).filter(Boolean) as string[])].map((id) => ({ value: id, label: siteName(id) }))}
          allLabel="Tutti i cantieri"
        />
      </FilterBar>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(o) => o.id}
        rowHref={(o) => `/acquisti/${o.id}`}
        initialSort={{ key: "date", dir: "desc" }}
        empty={<EmptyState title="Nessun ordine" description="Modifica i filtri o crea un nuovo ordine." />}
        mobileCard={(o) => (
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-navy">{supplierName(o.supplierId)}</p>
                <p className="text-xs text-muted-foreground"><Mono>{o.number}</Mono> · {siteName(o.siteId)}</p>
              </div>
              <StatusBadge def={ORDER_STATUS[o.status]} />
            </div>
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="font-medium tabular">{formatCurrency(orderTotal(o))}</span>
              <span className={cn("text-xs", late(o) ? "font-medium text-danger" : "text-muted-foreground")}>consegna {formatDate(o.expectedDate)}</span>
            </div>
            <ProgressBar value={receivedProgress(o)} tone={o.status === "consegnato" ? "success" : "navy"} />
          </div>
        )}
      />
    </>
  );
}
