"use client";

import { Fragment, useMemo } from "react";
import { AlertTriangle, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, FilterToggle, SearchInput } from "@/components/shared/filters";
import { EmptyState } from "@/components/shared/empty-state";
import { Mono } from "@/components/shared/misc";
import { useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { committedToSites, stockFromIndex, stockLevel, type StockLevel, stockIndexOf } from "@/lib/domain/inventory";
import { PRODUCT_CATEGORY, PRODUCT_LEGACY_LOCATION_LABEL, UNIT } from "@/config/labels";
import { formatCurrency, formatQty } from "@/lib/utils/format";
import { downloadCsv } from "@/lib/utils/csv";
import { todayISO } from "@/lib/utils/dates";
import { cn } from "@/lib/utils";
import type { Product, ProductCategory } from "@/types/domain";
import { STOCK_LEVEL_LABEL, StockLevelBadge } from "./movement-helpers";
import { replaceQuery, useQueryParam, useQueryText } from "./use-query-state";

interface Row {
  product: Product;
  byWh: Record<string, number>;
  total: number;
  /** Sotto la scorta minima (stessa regola di avvisi e dashboard). */
  low: boolean;
  level: StockLevel;
  committed: number;
  value: number;
}

const LEVEL_ORDER: Record<StockLevel, number> = { esaurito: 0, sotto_scorta: 1, disponibile: 2, non_attivo: 3 };

/**
 * Giacenze per articolo e magazzino. Filtri e ricerca vivono nell'URL (`q`, `categoria`, `magazzino`,
 * `scorta=bassa`, `inattivi=1`): restano scelti tornando dalla scheda di un articolo.
 */
export function ProductsTab() {
  const db = useDb();
  const can = usePermission();
  const visible = useVisibleSiteIds();
  const showMoney = can("costs.view");
  const [q, setQ] = useQueryText("q");
  const [category, setCategory] = useQueryParam("categoria", ALL);
  const [warehouse, setWarehouse] = useQueryParam("magazzino", ALL);
  const [scorta, setScorta] = useQueryParam("scorta", "");
  const [inactive, setInactive] = useQueryParam("inattivi", "");
  const lowOnly = scorta === "bassa";
  const showInactive = inactive === "1";

  const index = useMemo(() => stockIndexOf({ movements: db.movements, stockLevels: db.stockLevels }), [db.movements, db.stockLevels]);
  const committed = useMemo(() => committedToSites(db, visible), [db, visible]);
  const rows: Row[] = useMemo(
    () =>
      db.products.map((product) => {
        const byWh = Object.fromEntries(db.warehouses.map((w) => [w.id, stockFromIndex(index, product.id, w.id)]));
        const total = stockFromIndex(index, product.id);
        return {
          product,
          byWh,
          total,
          low: product.active && total < product.minStock,
          level: stockLevel(product, total),
          committed: committed.get(product.id) ?? 0,
          value: total * (product.unitCost ?? 0),
        };
      }),
    [db.products, db.warehouses, index, committed],
  );

  const selectedWh = warehouse !== ALL ? db.warehouses.find((w) => w.id === warehouse) ?? null : null;
  const needle = q.trim().toLowerCase();
  const filtered = rows.filter(({ product, byWh, low }) => {
    if (!showInactive && !product.active) return false;
    if (category !== ALL && product.category !== category) return false;
    if (selectedWh && (byWh[selectedWh.id] ?? 0) <= 0) return false;
    if (lowOnly && !low) return false;
    if (needle && !`${product.sku} ${product.name} ${product.location} ${PRODUCT_CATEGORY[product.category]}`.toLowerCase().includes(needle)) return false;
    return true;
  });
  const lowCount = rows.filter((r) => r.low).length;
  const totalValue = filtered.reduce((s, r) => s + r.value, 0);

  const activeCount = [category !== ALL, warehouse !== ALL, lowOnly, showInactive].filter(Boolean).length;
  const resetFilters = () => {
    setQ("");
    replaceQuery((next) => {
      for (const k of ["categoria", "magazzino", "scorta", "inattivi"]) next.delete(k);
    });
  };

  const exportCsv = () => {
    const headers = ["Codice", "Articolo", "Categoria", "Unità", ...db.warehouses.map((w) => `Giacenza ${w.name}`), "Giacenza totale", "Scorta minima", "Stato", visible ? "Da consegnare ai tuoi cantieri" : "Da consegnare ai cantieri", PRODUCT_LEGACY_LOCATION_LABEL];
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
        STOCK_LEVEL_LABEL[r.level],
        r.committed,
        r.product.location,
        ...(showMoney ? [r.product.unitCost, Math.round(r.value * 100) / 100] : []),
      ]),
    );
  };

  const columns: Column<Row>[] = [
    {
      key: "name",
      header: "Articolo",
      sortValue: (r) => r.product.name,
      className: "max-w-72 2xl:max-w-md",
      cell: (r) => (
        <div className="min-w-0">
          <p className={cn("truncate font-medium text-navy", !r.product.active && "text-muted-foreground")}>{r.product.name}</p>
          <p className="truncate text-xs text-muted-foreground">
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
      // Con un magazzino scelto la sua colonna è messa in evidenza.
      className: cn(selectedWh?.id === w.id && "bg-navy-soft/30"),
      cell: (r) => (
        <span className={cn("whitespace-nowrap", (r.byWh[w.id] ?? 0) === 0 && "text-muted-foreground", selectedWh?.id === w.id && "font-semibold text-navy")}>
          {formatQty(r.byWh[w.id] ?? 0, r.product.unit)}
        </span>
      ),
    })),
    {
      key: "total",
      header: "Totale",
      align: "right",
      sortValue: (r) => r.total,
      cell: (r) => (
        <span className={cn("font-semibold whitespace-nowrap text-navy", r.low && "text-warning")}>
          {formatQty(r.total, r.product.unit)}
          {r.low && <span className="sr-only"> (sotto scorta)</span>}
        </span>
      ),
    },
    {
      key: "min",
      header: "Scorta minima",
      align: "right",
      sortValue: (r) => r.product.minStock,
      cell: (r) => <span className="whitespace-nowrap text-muted-foreground">{formatQty(r.product.minStock, r.product.unit)}</span>,
    },
    {
      key: "committed",
      header: "Da consegnare",
      align: "right",
      sortValue: (r) => r.committed,
      // Colonna di dettaglio: da 1536px (tra 1280 e 1535 la tabella non deve scorrere di lato).
      className: "hidden 2xl:table-cell",
      headerClassName: "hidden 2xl:table-cell",
      cell: (r) => <span className={cn("whitespace-nowrap", r.committed === 0 && "text-muted-foreground")}>{r.committed ? formatQty(r.committed, r.product.unit) : "—"}</span>,
    },
    ...(showMoney
      ? [
          {
            key: "value",
            header: "Valore",
            align: "right" as const,
            sortValue: (r: Row) => r.value,
            className: "hidden xl:table-cell",
            headerClassName: "hidden xl:table-cell",
            cell: (r: Row) => <span className="whitespace-nowrap">{formatCurrency(r.value)}</span>,
          },
        ]
      : []),
    {
      key: "status",
      header: "Stato",
      sortValue: (r) => LEVEL_ORDER[r.level],
      cell: (r) => <StockLevelBadge level={r.level} />,
    },
  ];

  const summary = [
    `${filtered.length} ${filtered.length === 1 ? "articolo" : "articoli"}`,
    selectedWh ? `presenti in ${selectedWh.name}` : null,
    showMoney ? `valore a costo ${formatCurrency(totalValue)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <FilterBar
        search={<SearchInput value={q} onChange={setQ} placeholder="Cerca per nome, codice, ubicazione…" />}
        activeCount={activeCount}
        onReset={resetFilters}
        resultCount={filtered.length}
        summary={summary}
        actions={
          <Button variant="outline" onClick={exportCsv} disabled={filtered.length === 0}>
            <Download /> Esporta CSV
          </Button>
        }
      >
        <FilterSelect label="Magazzino" value={warehouse} onChange={setWarehouse} options={db.warehouses.map((w) => ({ value: w.id, label: `Presenti in ${w.name}` }))} allLabel="Tutti i magazzini" />
        <FilterSelect
          label="Categoria"
          value={category}
          onChange={setCategory}
          options={(Object.keys(PRODUCT_CATEGORY) as ProductCategory[]).map((c) => ({ value: c, label: PRODUCT_CATEGORY[c] }))}
          allLabel="Tutte le categorie"
        />
        <FilterToggle pressed={lowOnly} onPressedChange={(v) => setScorta(v ? "bassa" : "")} label="Sotto scorta" icon={AlertTriangle} count={lowCount} />
        <FilterToggle pressed={showInactive} onPressedChange={(v) => setInactive(v ? "1" : "")} label="Mostra non attivi" />
      </FilterBar>
      <DataTable
        rows={filtered}
        columns={columns}
        rowKey={(r) => r.product.id}
        rowHref={(r) => `/magazzino/${r.product.id}`}
        initialSort={{ key: "name", dir: "asc" }}
        pageSize={15}
        empty={
          <EmptyState
            title={rows.length === 0 ? "Nessun articolo in catalogo" : "Nessun articolo con questi filtri"}
            description={rows.length === 0 ? "Aggiungi il primo articolo dal menu «Altro»." : "Cambia la ricerca o azzera i filtri."}
          />
        }
        mobileCard={(r) => (
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className={cn("line-clamp-2 text-sm font-semibold text-navy", !r.product.active && "text-muted-foreground")}>{r.product.name}</p>
                <p className="truncate text-xs text-muted-foreground">{PRODUCT_CATEGORY[r.product.category]} · <Mono className="text-xs">{r.product.sku}</Mono></p>
              </div>
              <div className="shrink-0 text-right">
                <p className={cn("text-base font-semibold whitespace-nowrap text-navy tabular", r.low && "text-warning")}>{formatQty(r.total, r.product.unit)}</p>
                <p className="text-xs whitespace-nowrap text-muted-foreground">min {formatQty(r.product.minStock, r.product.unit)}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              {db.warehouses.length > 1 && (
                <p className="min-w-0 text-xs text-muted-foreground tabular">
                  {/* Il separatore resta fuori dal blocco non spezzabile: la riga va a capo tra un magazzino e l'altro. */}
                  {db.warehouses.map((w, i) => (
                    <Fragment key={w.id}>
                      {i > 0 && " · "}
                      <span className={cn("whitespace-nowrap", selectedWh?.id === w.id && "font-semibold text-navy")}>
                        {w.name} {formatQty(r.byWh[w.id] ?? 0, r.product.unit)}
                      </span>
                    </Fragment>
                  ))}
                </p>
              )}
              {r.level !== "disponibile" && <StockLevelBadge level={r.level} />}
            </div>
          </div>
        )}
      />
    </>
  );
}
