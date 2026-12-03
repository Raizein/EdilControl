"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, SearchInput } from "@/components/shared/filters";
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

export function ProductsTab({ initialLowOnly }: { initialLowOnly: boolean }) {
  const db = useDb();
  const can = usePermission();
  const showMoney = can("costs.view");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState(ALL);
  const [warehouse, setWarehouse] = useState(ALL);
  const [lowOnly, setLowOnly] = useState(initialLowOnly);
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

  const exportCsv = () => {
    const headers = ["SKU", "Prodotto", "Categoria", "Unità", ...db.warehouses.map((w) => `Giacenza ${w.name}`), "Giacenza totale", "Scorta minima", "Sotto scorta", "Ubicazione"];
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
          <p className={cn("font-medium", !r.product.active && "text-muted-foreground")}>{r.product.name}</p>
          <p className="text-xs text-muted-foreground"><Mono>{r.product.sku}</Mono> · {PRODUCT_CATEGORY[r.product.category]}</p>
        </div>
      ),
    },
    ...db.warehouses.map<Column<Row>>((w) => ({
      key: `wh:${w.id}`,
      header: w.name,
      align: "right",
      sortValue: (r) => r.byWh[w.id] ?? 0,
      cell: (r) => <span className={cn("tabular", (r.byWh[w.id] ?? 0) === 0 && "text-muted-foreground")}>{formatQty(r.byWh[w.id] ?? 0, r.product.unit)}</span>,
    })),
    {
      key: "total",
      header: "Totale",
      align: "right",
      sortValue: (r) => r.total,
      cell: (r) => <span className={cn("font-semibold tabular", r.low && "text-danger")}>{formatQty(r.total, r.product.unit)}</span>,
    },
    { key: "min", header: "Scorta min.", align: "right", sortValue: (r) => r.product.minStock, cell: (r) => <span className="text-muted-foreground tabular">{formatQty(r.product.minStock, r.product.unit)}</span> },
    {
      key: "status",
      header: "Stato",
      sortValue: (r) => (r.low ? 0 : r.product.active ? 1 : 2),
      cell: (r) =>
        !r.product.active ? <StatusBadge label="Non attivo" tone="neutral" /> : r.low ? <StatusBadge label="Sotto scorta" tone="danger" /> : <StatusBadge label="Disponibile" tone="success" />,
    },
    ...(showMoney
      ? [{ key: "value", header: "Valore", align: "right" as const, sortValue: (r: Row) => r.value, cell: (r: Row) => <span className="tabular">{formatCurrency(r.value)}</span> }]
      : []),
  ];

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <FilterBar>
        <SearchInput value={q} onChange={setQ} placeholder="Cerca per codice, nome, ubicazione…" className="sm:w-72" />
        <FilterSelect
          label="Categoria"
          value={category}
          onChange={setCategory}
          options={(Object.keys(PRODUCT_CATEGORY) as ProductCategory[]).map((c) => ({ value: c, label: PRODUCT_CATEGORY[c] }))}
          allLabel="Tutte le categorie"
        />
        <FilterSelect label="Magazzino" value={warehouse} onChange={setWarehouse} options={db.warehouses.map((w) => ({ value: w.id, label: `Presenti in ${w.name}` }))} allLabel="Tutti i magazzini" />
        <Button variant={lowOnly ? "default" : "outline"} onClick={() => setLowOnly((v) => !v)} aria-pressed={lowOnly}>
          <AlertTriangle /> Sotto scorta ({lowCount})
        </Button>
        <Button variant={showInactive ? "default" : "outline"} onClick={() => setShowInactive((v) => !v)} aria-pressed={showInactive}>
          Mostra non attivi
        </Button>
        <Button variant="outline" onClick={exportCsv} disabled={filtered.length === 0}>
          <Download /> Esporta CSV
        </Button>
      </FilterBar>
      <p className="text-xs text-muted-foreground">
        {filtered.length} prodotti{showMoney ? ` · valore giacenze filtrate ${formatCurrency(totalValue)} (a costo unitario)` : ""}. La giacenza è calcolata dai movimenti registrati.
      </p>
      <DataTable
        rows={filtered}
        columns={columns}
        rowKey={(r) => r.product.id}
        rowHref={(r) => `/magazzino/${r.product.id}`}
        initialSort={{ key: "name", dir: "asc" }}
        pageSize={15}
        empty={<EmptyState title="Nessun prodotto" description="Modifica i filtri o aggiungi un prodotto." />}
        mobileCard={(r) => (
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium">{r.product.name}</p>
                <p className="text-xs text-muted-foreground"><Mono>{r.product.sku}</Mono> · {PRODUCT_CATEGORY[r.product.category]}</p>
              </div>
              <div className="text-right">
                <p className={cn("font-semibold tabular", r.low && "text-danger")}>{formatQty(r.total, r.product.unit)}</p>
                <p className="text-[0.7rem] text-muted-foreground">min {formatQty(r.product.minStock, r.product.unit)}</p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              {db.warehouses.map((w) => `${w.name}: ${formatQty(r.byWh[w.id] ?? 0, r.product.unit)}`).join(" · ")}
            </p>
            {r.low && <StatusBadge label="Sotto scorta" tone="danger" />}
          </div>
        )}
      />
    </div>
  );
}
