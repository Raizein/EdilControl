"use client";

import { Fragment, useMemo } from "react";
import { AlertTriangle, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, FilterToggle, SearchInput } from "@/components/shared/filters";
import { EmptyState } from "@/components/shared/empty-state";
import { Mono } from "@/components/shared/misc";
import { useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { committedToSites, entrustedStock, isPermanentWarehouse, permanentStock, stockFromIndex, stockLevel, type StockLevel, stockIndexOf } from "@/lib/domain/inventory";
import { categoryLabels, mainCategories, subcategoriesOf } from "@/features/inventory/categories";
import { productLocationPaths } from "@/features/inventory/locations";
import { PRODUCT_LEGACY_LOCATION_LABEL, UNIT } from "@/config/labels";
import { formatCurrency, formatQty } from "@/lib/utils/format";
import { downloadCsv } from "@/lib/utils/csv";
import { todayISO } from "@/lib/utils/dates";
import { cn } from "@/lib/utils";
import type { Product } from "@/types/domain";
import { STOCK_LEVEL_LABEL, StockLevelBadge } from "./movement-helpers";
import { replaceQuery, useQueryParam, useQueryText } from "./use-query-state";

interface Row {
  product: Product;
  byWh: Record<string, number>;
  /** Somma dei magazzini temporanei visibili (furgoni, squadre, cantieri). */
  entrusted: number;
  /** Magazzini fissi + affidamento. */
  total: number;
  /** Giacenza nei magazzini fissi: è quella che si confronta con la scorta minima. */
  permanent: number;
  category: string;
  subcategory: string;
  locations: string[];
  /** Sotto la scorta minima (stessa regola di avvisi e dashboard). */
  low: boolean;
  level: StockLevel;
  committed: number;
  value: number;
}

const LEVEL_ORDER: Record<StockLevel, number> = { esaurito: 0, sotto_scorta: 1, disponibile: 2, non_attivo: 3 };

/** Valore del filtro «Categoria» per gli articoli senza categoria. */
const NO_CATEGORY = "nessuna";

/**
 * Giacenze per articolo: una colonna per magazzino fisso e «In affidamento» (somma dei temporanei). La scorta
 * minima si confronta con i soli magazzini fissi. Filtri e ricerca vivono nell'URL (`q`, `categoria`,
 * `sottocategoria`, `magazzino`, `scorta=bassa`, `inattivi=1`): restano scelti tornando dalla scheda di un articolo.
 */
export function ProductsTab() {
  const db = useDb();
  const can = usePermission();
  const visible = useVisibleSiteIds();
  const showMoney = can("costs.view");
  // 0031: scorta minima, stato della scorta e filtro «Sotto scorta» solo per il titolare.
  const showLow = can("inventory.low_stock");
  const [q, setQ] = useQueryText("q");
  const [category] = useQueryParam("categoria", ALL);
  const [subcategory, setSubcategory] = useQueryParam("sottocategoria", ALL);
  const setCategory = (v: string) =>
    replaceQuery((next) => {
      if (v === ALL) next.delete("categoria");
      else next.set("categoria", v);
      next.delete("sottocategoria");
    });
  const [warehouse, setWarehouse] = useQueryParam("magazzino", ALL);
  const [scorta, setScorta] = useQueryParam("scorta", "");
  const [inactive, setInactive] = useQueryParam("inattivi", "");
  const lowOnly = showLow && scorta === "bassa";
  const showInactive = inactive === "1";

  const index = useMemo(() => stockIndexOf({ movements: db.movements, stockLevels: db.stockLevels }), [db.movements, db.stockLevels]);
  const committed = useMemo(() => committedToSites(db, visible), [db, visible]);
  // Un magazzino si chiude solo con giacenza zero: le colonne sono quelle dei fissi aperti.
  const permanentWhs = useMemo(() => db.warehouses.filter((w) => w.active && isPermanentWarehouse(w)), [db.warehouses]);
  const hasTemporary = db.warehouses.some((w) => !isPermanentWarehouse(w));
  const rows: Row[] = useMemo(
    () =>
      db.products.map((product) => {
        const byWh = Object.fromEntries(permanentWhs.map((w) => [w.id, stockFromIndex(index, product.id, w.id)]));
        const permanent = permanentStock(db, index, product.id);
        const entrusted = entrustedStock(db, index, product.id);
        const total = permanent + entrusted;
        const labels = categoryLabels(db, product);
        return {
          product,
          byWh,
          entrusted,
          total,
          permanent,
          category: labels.category,
          subcategory: labels.subcategory,
          locations: productLocationPaths(db, product.id),
          low: product.active && permanent < product.minStock,
          level: stockLevel(product, permanent),
          committed: committed.get(product.id) ?? 0,
          value: total * (product.unitCost ?? 0),
        };
      }),
    [db, permanentWhs, index, committed],
  );

  const selectedWh = warehouse !== ALL ? db.warehouses.find((w) => w.id === warehouse) ?? null : null;
  const needle = q.trim().toLowerCase();
  const filtered = rows.filter((r) => {
    const { product, low } = r;
    if (!showInactive && !product.active) return false;
    if (category === NO_CATEGORY && product.categoryId) return false;
    if (category !== ALL && category !== NO_CATEGORY && product.categoryId !== category) return false;
    if (subcategory !== ALL && product.subcategoryId !== subcategory) return false;
    if (selectedWh && stockFromIndex(index, product.id, selectedWh.id) <= 0) return false;
    if (lowOnly && !low) return false;
    if (needle && !`${product.sku} ${product.name} ${product.location} ${r.category} ${r.subcategory} ${r.locations.join(" ")}`.toLowerCase().includes(needle)) return false;
    return true;
  });
  const lowCount = rows.filter((r) => r.low).length;
  const totalValue = filtered.reduce((s, r) => s + r.value, 0);

  const activeCount = [category !== ALL, subcategory !== ALL, warehouse !== ALL, lowOnly, showInactive].filter(Boolean).length;
  const resetFilters = () => {
    setQ("");
    replaceQuery((next) => {
      for (const k of ["categoria", "sottocategoria", "magazzino", "scorta", "inattivi"]) next.delete(k);
    });
  };

  const exportCsv = () => {
    const headers = [
      "Codice", "Articolo", "Categoria", "Sottocategoria", "Unità",
      ...permanentWhs.map((w) => `Giacenza ${w.name}`), ...(hasTemporary ? ["In affidamento"] : []), "Giacenza totale",
      ...(showLow ? ["Scorta minima", "Stato"] : []), visible ? "Da consegnare ai tuoi cantieri" : "Da consegnare ai cantieri", "Ubicazioni", PRODUCT_LEGACY_LOCATION_LABEL,
    ];
    if (showMoney) headers.push("Costo unitario (€)", "Valore (€)");
    downloadCsv(
      `giacenze-${todayISO()}.csv`,
      headers,
      filtered.map((r) => [
        r.product.sku,
        r.product.name,
        r.category,
        r.subcategory,
        UNIT[r.product.unit].short,
        ...permanentWhs.map((w) => r.byWh[w.id] ?? 0),
        ...(hasTemporary ? [r.entrusted] : []),
        r.total,
        ...(showLow ? [r.product.minStock, STOCK_LEVEL_LABEL[r.level]] : []),
        r.committed,
        r.locations.join(" | "),
        r.product.location,
        ...(showMoney ? [r.product.unitCost, Math.round(r.value * 100) / 100] : []),
      ]),
    );
  };

  const allColumns: Column<Row>[] = [
    {
      key: "name",
      header: "Articolo",
      sortValue: (r) => r.product.name,
      className: "max-w-72 2xl:max-w-md",
      cell: (r) => (
        <div className="min-w-0">
          <p className={cn("truncate font-medium text-navy", !r.product.active && "text-muted-foreground")}>{r.product.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            <Mono>{r.product.sku}</Mono>
            {r.category && <> · {[r.category, r.subcategory].filter(Boolean).join(" › ")}</>}
          </p>
        </div>
      ),
    },
    ...permanentWhs.map<Column<Row>>((w) => ({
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
    ...(hasTemporary
      ? [
          {
            key: "entrusted",
            header: "In affidamento",
            align: "right" as const,
            sortValue: (r: Row) => r.entrusted,
            cell: (r: Row) => (
              <span className={cn("whitespace-nowrap", r.entrusted === 0 && "text-muted-foreground")}>{formatQty(r.entrusted, r.product.unit)}</span>
            ),
          },
        ]
      : []),
    {
      key: "total",
      header: "Totale",
      align: "right",
      sortValue: (r) => r.total,
      cell: (r) => (
        <span className="font-semibold whitespace-nowrap text-navy">{formatQty(r.total, r.product.unit)}</span>
      ),
    },
    {
      key: "min",
      header: "Scorta minima",
      align: "right",
      sortValue: (r) => r.product.minStock,
      cell: (r) => (
        <span className={cn("whitespace-nowrap text-muted-foreground", r.low && "font-semibold text-warning")}>
          {formatQty(r.product.minStock, r.product.unit)}
          {r.low && <span className="sr-only"> (sotto scorta: nei magazzini fissi {formatQty(r.permanent, r.product.unit)})</span>}
        </span>
      ),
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
  const columns = showLow ? allColumns : allColumns.filter((c) => c.key !== "min" && c.key !== "status");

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
          options={[...mainCategories(db).map((c) => ({ value: c.id, label: c.name })), { value: NO_CATEGORY, label: "Senza categoria" }]}
          allLabel="Tutte le categorie"
        />
        {category !== ALL && category !== NO_CATEGORY && subcategoriesOf(db, category).length > 0 && (
          <FilterSelect
            label="Sottocategoria"
            value={subcategory}
            onChange={setSubcategory}
            options={subcategoriesOf(db, category).map((c) => ({ value: c.id, label: c.name }))}
            allLabel="Tutte le sottocategorie"
          />
        )}
        {showLow && <FilterToggle pressed={lowOnly} onPressedChange={(v) => setScorta(v ? "bassa" : "")} label="Sotto scorta" icon={AlertTriangle} count={lowCount} />}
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
                <p className="truncate text-xs text-muted-foreground">
                  <Mono className="text-xs">{r.product.sku}</Mono>
                  {r.category && <> · {[r.category, r.subcategory].filter(Boolean).join(" › ")}</>}
                </p>
                {r.locations.length > 0 && <p className="truncate text-xs text-muted-foreground">{r.locations.join(" · ")}</p>}
              </div>
              <div className="shrink-0 text-right">
                <p className="text-base font-semibold whitespace-nowrap text-navy tabular">{formatQty(r.total, r.product.unit)}</p>
                {showLow && <p className={cn("text-xs whitespace-nowrap text-muted-foreground", r.low && "font-medium text-warning")}>min {formatQty(r.product.minStock, r.product.unit)}</p>}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              {(permanentWhs.length > 1 || hasTemporary) && (
                <p className="min-w-0 text-xs text-muted-foreground tabular">
                  {/* Il separatore resta fuori dal blocco non spezzabile: la riga va a capo tra un magazzino e l'altro. */}
                  {permanentWhs.map((w, i) => (
                    <Fragment key={w.id}>
                      {i > 0 && " · "}
                      <span className={cn("whitespace-nowrap", selectedWh?.id === w.id && "font-semibold text-navy")}>
                        {w.name} {formatQty(r.byWh[w.id] ?? 0, r.product.unit)}
                      </span>
                    </Fragment>
                  ))}
                  {hasTemporary && <span className="whitespace-nowrap"> · In affidamento {formatQty(r.entrusted, r.product.unit)}</span>}
                </p>
              )}
              {showLow && r.level !== "disponibile" && <StockLevelBadge level={r.level} />}
            </div>
          </div>
        )}
      />
    </>
  );
}
