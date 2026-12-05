"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, FilterToggle, SearchInput } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { Mono } from "@/components/shared/misc";
import { useDb, usePermission } from "@/store/hooks";
import { buildStockIndex, stockFromIndex } from "@/lib/domain/inventory";
import { PRODUCT_CATEGORY, UNIT } from "@/config/labels";
import { formatCurrency, formatQty } from "@/lib/utils/format";
import { downloadCsv } from "@/lib/utils/csv";
import { todayISO } from "@/lib/utils/dates";
import { cn } from "@/lib/utils";
import type { Product, ProductCategory } from "@/types/domain";

interface Row {
  product: Product;
  byWh: Record<string, number>;
  total: number;
  low: boolean;
  value: number;
}

function ProductStatus({ row }: { row: Row }) {
  if (!row.product.active) return <StatusBadge label="Non attivo" tone="neutral" />;
  return row.low ? <StatusBadge label="Sotto scorta" tone="danger" /> : <StatusBadge label="Disponibile" tone="success" />;
}

/** Elenco prodotti con giacenze per magazzino. Il filtro "Sotto scorta" è controllato dalla pagina (URL). */
export function ProductsTab({ lowOnly, onLowOnlyChange }: { lowOnly: boolean; onLowOnlyChange: (v: boolean) => void }) {
  const db = useDb();
  const can = usePermission();
  const showMoney = can("costs.view");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState(ALL);
  const [warehouse, setWarehouse] = useState(ALL);
  const [showInactive, setShowInactive] = useState(false);

  const index = useMemo(() => buildStockIndex(db.movements), [db.movements]);
  const rows: Row[] = useMemo(
    () =>
      db.products.map((product) => {
        const byWh = Object.fromEntries(db.warehouses.map((w) => [w.id, stockFromIndex(index, product.id, w.id)]));
        const total = stockFromIndex(index, product.id);
        return { product, byWh, total, low: product.active && total < product.minStock, value: total * product.unitCost };
      }),
    [db.products, db.warehouses, index],
  );

  const filtered = rows.filter(({ product, byWh, low }) => {
    if (!showInactive && !product.active) return false;
    if (category !== ALL && product.category !== category) return false;
    if (warehouse !== ALL && (byWh[warehouse] ?? 0) <= 0) return false;
    if (lowOnly && !low) return false;
    if (q && !`${product.sku} ${product.name} ${product.location}`.toLowerCase().includes(q.toLowerCase())) return false;
    return true;
  });
  const lowCount = rows.filter((r) => r.low).length;
  const totalValue = filtered.reduce((s, r) => s + r.value, 0);

  const activeCount = [category !== ALL, warehouse !== ALL, lowOnly, showInactive].filter(Boolean).length;
  const resetFilters = () => {
    setCategory(ALL);
    setWarehouse(ALL);
    setShowInactive(false);
    if (lowOnly) onLowOnlyChange(false);
  };

  const exportCsv = () => {
    const headers = ["Codice", "Prodotto", "Categoria", "Unità", ...db.warehouses.map((w) => `Giacenza ${w.name}`), "Giacenza totale", "Scorta minima", "Sotto scorta", "Ubicazione"];
    if (showMoney) headers.push("Costo unitario (€)", "Valore (€)");
    downloadCsv(
      `giacenze-${todayISO()}.csv`,
      headers,
      filtered.map((r) => [
        r.product.sku,
        r.product.name,
        PRODUCT_CATEGORY[r.product.category],
        UNIT[r.product.unit].short,
        ...db.warehouses.map((w) => r.byWh[w.id] ?? 0),
        r.total,
        r.product.minStock,
        r.low,
        r.product.location,
        ...(showMoney ? [r.product.unitCost, Math.round(r.value * 100) / 100] : []),
      ]),
    );
  };

  const columns: Column<Row>[] = [
    {
      key: "name",
      header: "Prodotto",
      sortValue: (r) => r.product.name,
      cell: (r) => (
        <div className="min-w-0">
          <p className={cn("font-medium text-navy", !r.product.active && "text-muted-foreground")}>{r.product.name}</p>
          <p className="text-xs text-muted-foreground">
            <Mono>{r.product.sku}</Mono> · {PRODUCT_CATEGORY[r.product.category]}
          </p>
        </div>
      ),
    },
    ...db.warehouses.map<Column<Row>>((w) => ({
      key: `wh:${w.id}`,
      header: w.name,
      align: "right",
      sortValue: (r) => r.byWh[w.id] ?? 0,
      cell: (r) => <span className={cn("whitespace-nowrap", (r.byWh[w.id] ?? 0) === 0 && "text-muted-foreground")}>{formatQty(r.byWh[w.id] ?? 0, r.product.unit)}</span>,
    })),
    {
      key: "total",
      header: "Totale",
      align: "right",
      sortValue: (r) => r.total,
      cell: (r) => <span className={cn("font-semibold whitespace-nowrap text-navy", r.low && "text-danger")}>{formatQty(r.total, r.product.unit)}</span>,
    },
    {
      key: "min",
      header: "Scorta minima",
      align: "right",
      sortValue: (r) => r.product.minStock,
      cell: (r) => <span className="whitespace-nowrap text-muted-foreground">{formatQty(r.product.minStock, r.product.unit)}</span>,
    },
    ...(showMoney
      ? [{ key: "value", header: "Valore", align: "right" as const, sortValue: (r: Row) => r.value, cell: (r: Row) => <span className="whitespace-nowrap">{formatCurrency(r.value)}</span> }]
      : []),
    {
      key: "status",
      header: "Stato",
      sortValue: (r) => (r.low ? 0 : r.product.active ? 1 : 2),
      cell: (r) => <ProductStatus row={r} />,
    },
  ];

  return (
    <>
      <FilterBar
        search={<SearchInput value={q} onChange={setQ} placeholder="Cerca per codice, nome, ubicazione…" />}
        activeCount={activeCount}
        onReset={resetFilters}
        resultCount={filtered.length}
        summary={`${filtered.length} ${filtered.length === 1 ? "prodotto" : "prodotti"}${showMoney ? ` · valore a costo ${formatCurrency(totalValue)}` : ""}`}
        actions={
          <Button variant="outline" onClick={exportCsv} disabled={filtered.length === 0}>
            <Download /> Esporta CSV
          </Button>
        }
      >
        <FilterSelect
          label="Categoria"
          value={category}
          onChange={setCategory}
          options={(Object.keys(PRODUCT_CATEGORY) as ProductCategory[]).map((c) => ({ value: c, label: PRODUCT_CATEGORY[c] }))}
          allLabel="Tutte le categorie"
        />
        <FilterSelect label="Magazzino" value={warehouse} onChange={setWarehouse} options={db.warehouses.map((w) => ({ value: w.id, label: `Presenti in ${w.name}` }))} allLabel="Tutti i magazzini" />
        <FilterToggle pressed={lowOnly} onPressedChange={onLowOnlyChange} label="Sotto scorta" icon={AlertTriangle} count={lowCount} />
        <FilterToggle pressed={showInactive} onPressedChange={setShowInactive} label="Mostra non attivi" />
      </FilterBar>
      <DataTable
        rows={filtered}
        columns={columns}
        rowKey={(r) => r.product.id}
        rowHref={(r) => `/magazzino/${r.product.id}`}
        initialSort={{ key: "name", dir: "asc" }}
        pageSize={15}
        empty={<EmptyState title="Nessun prodotto" description="Modifica i filtri o aggiungi un prodotto." />}
        mobileCard={(r) => (
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className={cn("truncate text-sm font-semibold text-navy", !r.product.active && "text-muted-foreground")}>{r.product.name}</p>
              <p className="truncate text-xs text-muted-foreground">
                <Mono>{r.product.sku}</Mono> · {PRODUCT_CATEGORY[r.product.category]}
              </p>
            </div>
            <div className="shrink-0 space-y-1 text-right">
              <p className={cn("text-sm font-semibold whitespace-nowrap text-navy tabular", r.low && "text-danger")}>{formatQty(r.total, r.product.unit)}</p>
              <p className={cn("text-xs whitespace-nowrap", r.low ? "font-medium text-danger" : "text-muted-foreground")}>
                {r.low ? "Sotto scorta" : r.product.active ? `min ${formatQty(r.product.minStock, r.product.unit)}` : "Non attivo"}
              </p>
            </div>
          </div>
        )}
      />
    </>
  );
}
