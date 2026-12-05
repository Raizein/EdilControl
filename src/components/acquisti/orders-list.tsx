"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Clock, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, FilterToggle, SearchInput } from "@/components/shared/filters";
import { KpiStrip, KpiStripItem } from "@/components/shared/kpi-strip";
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

/** Aggiorna la query string senza navigazione: Next intercetta `replaceState` e aggiorna `useSearchParams`. */
function replaceQuery(edit: (next: URLSearchParams) => void) {
  const next = new URLSearchParams(window.location.search);
  edit(next);
  const qs = next.toString();
  const { pathname } = window.location;
  window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
}

/** Parametri dei filtri nell'URL: i riquadri di riepilogo e i link di altre pagine li impostano direttamente. */
const FILTER_PARAMS = ["stato", "fornitore", "cantiere", "ritardo"] as const;

export function OrdersList() {
  const db = useDb();
  const can = usePermission();
  const params = useSearchParams();
  const now = useMemo(() => new Date(), []);
  const [q, setQ] = useState("");

  if (!can("orders.manage")) return <AccessDenied message="Gli acquisti sono gestiti dal titolare." />;

  const statusParam = params.get("stato");
  const status = statusParam && STATUS_OPTIONS.some((o) => o.value === statusParam) ? statusParam : ALL;
  const supplier = params.get("fornitore") ?? ALL;
  const site = params.get("cantiere") ?? ALL;
  const lateOnly = params.get("ritardo") === "1";
  const setParam = (key: (typeof FILTER_PARAMS)[number]) => (value: string) =>
    replaceQuery((next) => {
      if (value === ALL) next.delete(key);
      else next.set(key, value);
    });
  const setLateOnly = (v: boolean) => setParam("ritardo")(v ? "1" : ALL);
  const activeCount = [status !== ALL, supplier !== ALL, site !== ALL, lateOnly].filter(Boolean).length;
  const resetFilters = () => replaceQuery((next) => FILTER_PARAMS.forEach((k) => next.delete(k)));

  const supplierName = (id: string) => db.suppliers.find((s) => s.id === id)?.name ?? "—";
  const siteName = (id: string | null) => (id ? db.sites.find((s) => s.id === id)?.name ?? "—" : "Scorta di magazzino");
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
    {
      key: "supplier",
      header: "Fornitore",
      sortValue: (o) => supplierName(o.supplierId),
      cell: (o) => (
        <div className="min-w-0">
          <p className="font-medium text-navy">{supplierName(o.supplierId)}</p>
          <p className="text-xs text-muted-foreground">
            <Mono className="text-xs">{o.number}</Mono> · {siteName(o.siteId)}
            {o.requestId ? " · da richiesta" : ""}
          </p>
        </div>
      ),
    },
    { key: "date", header: "Data ordine", sortValue: (o) => o.orderDate, cell: (o) => <span className="whitespace-nowrap tabular">{formatDate(o.orderDate)}</span> },
    {
      key: "expected",
      header: "Consegna prevista",
      sortValue: (o) => o.expectedDate,
      cell: (o) => (
        <div className="whitespace-nowrap tabular">
          <p className={cn(late(o) && "font-medium text-danger")}>{formatDate(o.expectedDate)}</p>
          {late(o) && <p className="text-xs font-medium text-danger">In ritardo</p>}
        </div>
      ),
    },
    { key: "total", header: "Importo", align: "right", sortValue: (o) => orderTotal(o), cell: (o) => <span className="font-medium whitespace-nowrap">{formatCurrency(orderTotal(o))}</span> },
    {
      key: "open",
      header: "Da ricevere",
      align: "right",
      sortValue: (o) => orderOpenValue(o),
      cell: (o) => <span className="whitespace-nowrap text-muted-foreground">{orderOpenValue(o) ? formatCurrency(orderOpenValue(o)) : "—"}</span>,
    },
    {
      key: "received",
      header: "Ricevuto",
      sortValue: (o) => receivedProgress(o),
      className: "w-32",
      cell: (o) => {
        const pct = Math.round(receivedProgress(o));
        return (
          <div className="flex items-center gap-2">
            <ProgressBar value={pct} tone={o.status === "consegnato" ? "success" : "navy"} className="w-14" label={`Ricevuto ${pct}%`} />
            <span className="text-xs text-muted-foreground tabular">{pct}%</span>
          </div>
        );
      },
    },
    { key: "status", header: "Stato", sortValue: (o) => o.status, cell: (o) => <StatusBadge def={ORDER_STATUS[o.status]} /> },
  ];

  return (
    <>
      <PageHeader
        title="Acquisti e ordini"
        description="Ordini ai fornitori: quando registri il ricevimento, la merce viene caricata in magazzino. L'app non invia gli ordini ai fornitori."
        actions={
          <Button asChild>
            <Link href="/acquisti/nuovo">
              <Plus /> Nuovo ordine
            </Link>
          </Button>
        }
      />
      <KpiStrip cols={3} label="Riepilogo acquisti">
        <KpiStripItem label="Impegni aperti" value={formatCurrency(openValue)} hint="Merce ancora da ricevere" href="/acquisti?stato=aperti" />
        <KpiStripItem label="Ordini in bozza" value={drafts} hint={drafts ? "Da completare e inviare" : undefined} href={drafts ? "/acquisti?stato=bozza" : undefined} />
        <KpiStripItem
          label="Consegne in ritardo"
          value={lateCount}
          tone={lateCount ? "danger" : undefined}
          hint={lateCount ? "Da sollecitare al fornitore" : undefined}
          href={lateCount ? "/acquisti?ritardo=1" : undefined}
          emphasis={lateCount > 0}
        />
      </KpiStrip>
      <FilterBar
        search={<SearchInput value={q} onChange={setQ} placeholder="Cerca numero, fornitore, cantiere…" />}
        activeCount={activeCount}
        onReset={resetFilters}
        resultCount={rows.length}
        summary={`${rows.length} ${rows.length === 1 ? "ordine" : "ordini"}`}
      >
        <FilterSelect label="Stato" value={status} onChange={setParam("stato")} options={STATUS_OPTIONS} allLabel="Tutti gli stati" />
        <FilterSelect label="Fornitore" value={supplier} onChange={setParam("fornitore")} options={db.suppliers.map((s) => ({ value: s.id, label: s.name }))} allLabel="Tutti i fornitori" />
        <FilterSelect
          label="Cantiere"
          value={site}
          onChange={setParam("cantiere")}
          options={[...new Set(db.purchaseOrders.map((o) => o.siteId).filter(Boolean) as string[])].map((id) => ({ value: id, label: siteName(id) }))}
          allLabel="Tutti i cantieri"
        />
        <FilterToggle pressed={lateOnly} onPressedChange={setLateOnly} label="In ritardo" icon={Clock} count={lateCount} />
      </FilterBar>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(o) => o.id}
        rowHref={(o) => `/acquisti/${o.id}`}
        initialSort={{ key: "date", dir: "desc" }}
        empty={<EmptyState title="Nessun ordine" description="Modifica i filtri o crea un nuovo ordine." />}
        mobileCard={(o) => (
          <div className="space-y-1">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 truncate text-sm font-semibold text-navy">{supplierName(o.supplierId)}</p>
              <StatusBadge def={ORDER_STATUS[o.status]} />
            </div>
            <p className="truncate text-xs text-muted-foreground">
              <Mono className="text-xs">{o.number}</Mono> · {siteName(o.siteId)}
            </p>
            <div className="flex items-baseline justify-between gap-3">
              <span className={cn("text-xs tabular", late(o) ? "font-medium text-danger" : "text-muted-foreground")}>
                Consegna prevista {formatDate(o.expectedDate)}
                {late(o) ? " · in ritardo" : ""}
              </span>
              <span className="text-sm font-semibold whitespace-nowrap text-navy tabular">{formatCurrency(orderTotal(o))}</span>
            </div>
            {OPEN.includes(o.status) && <ProgressBar value={receivedProgress(o)} className="mt-1.5" label={`Ricevuto ${Math.round(receivedProgress(o))}%`} />}
          </div>
        )}
      />
    </>
  );
}
