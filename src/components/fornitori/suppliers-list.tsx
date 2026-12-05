"use client";

import { useState } from "react";
import { Plus, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, SearchInput } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { AccessDenied } from "@/components/shared/misc";
import { SupplierFormDialog } from "./supplier-form-dialog";
import { useDb, usePermission } from "@/store/hooks";
import { orderOpenValue, orderTotal } from "@/features/procurement/orders";
import { PRODUCT_CATEGORY } from "@/config/labels";
import { formatCurrency } from "@/lib/utils/format";
import type { ProductCategory, Supplier } from "@/types/domain";

interface Row {
  supplier: Supplier;
  orders: number;
  ordered: number;
  open: number;
  products: number;
}

export function SuppliersList() {
  const db = useDb();
  const can = usePermission();
  const [q, setQ] = useState("");
  // Stato: il valore iniziale (ALL) mostra solo i fornitori attivi; il filtro risulta attivo solo se cambiato.
  const [state, setState] = useState(ALL);
  const [category, setCategory] = useState(ALL);

  if (!can("suppliers.manage")) return <AccessDenied message="L'anagrafica fornitori è riservata al titolare." />;

  const rows: Row[] = db.suppliers.map((supplier) => {
    const orders = db.purchaseOrders.filter((o) => o.supplierId === supplier.id && o.status !== "annullato");
    return {
      supplier,
      orders: orders.length,
      ordered: orders.reduce((s, o) => s + orderTotal(o), 0),
      open: orders.reduce((s, o) => s + orderOpenValue(o), 0),
      products: db.products.filter((p) => p.supplierId === supplier.id).length,
    };
  });

  const filtered = rows.filter(({ supplier: s }) => {
    if (state === ALL && !s.active) return false;
    if (state === "inattivi" && s.active) return false;
    if (category !== ALL && !s.categories.includes(category as ProductCategory)) return false;
    if (q) {
      const hay = `${s.name} ${s.contactName} ${s.city} ${s.email} ${s.phone}`.toLowerCase();
      if (!hay.includes(q.toLowerCase())) return false;
    }
    return true;
  });

  const cats = (s: Supplier) => s.categories.map((c) => PRODUCT_CATEGORY[c]).join(", ");
  const activeCount = [state !== ALL, category !== ALL].filter(Boolean).length;
  const resetFilters = () => {
    setState(ALL);
    setCategory(ALL);
  };
  const stateBadge = (r: Row) => <StatusBadge label={r.supplier.active ? "Attivo" : "Non attivo"} tone={r.supplier.active ? "success" : "neutral"} />;

  const columns: Column<Row>[] = [
    {
      key: "name",
      header: "Fornitore",
      sortValue: (r) => r.supplier.name,
      cell: (r) => (
        <div className="min-w-0">
          <p className="font-medium text-navy">{r.supplier.name}</p>
          <p className="max-w-80 truncate text-xs text-muted-foreground">{cats(r.supplier) || "Nessuna categoria"}</p>
        </div>
      ),
    },
    { key: "city", header: "Città", sortValue: (r) => r.supplier.city, cell: (r) => r.supplier.city || "—" },
    {
      key: "contact",
      header: "Referente",
      sortValue: (r) => r.supplier.contactName,
      cell: (r) => (
        <div className="min-w-0">
          <p>{r.supplier.contactName || "—"}</p>
          {r.supplier.phone && <p className="text-xs whitespace-nowrap text-muted-foreground tabular">{r.supplier.phone}</p>}
        </div>
      ),
    },
    { key: "products", header: "Prodotti", align: "right", sortValue: (r) => r.products, cell: (r) => r.products },
    { key: "orders", header: "Ordini", align: "right", sortValue: (r) => r.orders, cell: (r) => r.orders },
    { key: "ordered", header: "Ordinato", align: "right", sortValue: (r) => r.ordered, cell: (r) => <span className="font-medium whitespace-nowrap">{formatCurrency(r.ordered)}</span> },
    {
      key: "open",
      header: "Da ricevere",
      align: "right",
      sortValue: (r) => r.open,
      cell: (r) => <span className="whitespace-nowrap text-muted-foreground">{r.open ? formatCurrency(r.open) : "—"}</span>,
    },
    { key: "state", header: "Stato", sortValue: (r) => Number(r.supplier.active), cell: stateBadge },
  ];

  return (
    <>
      <PageHeader
        title="Fornitori"
        description="Anagrafica dei fornitori con ordini, impegni aperti e prodotti forniti. Dati dimostrativi."
        actions={<SupplierFormDialog trigger={<Button><Plus /> Nuovo fornitore</Button>} />}
      />
      <FilterBar
        search={<SearchInput value={q} onChange={setQ} placeholder="Cerca ragione sociale, referente, città…" />}
        activeCount={activeCount}
        onReset={resetFilters}
        resultCount={filtered.length}
        summary={`${filtered.length} di ${rows.length} fornitori`}
      >
        <FilterSelect
          label="Stato"
          value={state}
          onChange={setState}
          options={[{ value: "tutti", label: "Attivi e non attivi" }, { value: "inattivi", label: "Solo non attivi" }]}
          allLabel="Solo attivi"
        />
        <FilterSelect
          label="Categoria"
          value={category}
          onChange={setCategory}
          options={(Object.keys(PRODUCT_CATEGORY) as ProductCategory[]).map((c) => ({ value: c, label: PRODUCT_CATEGORY[c] }))}
          allLabel="Tutte le categorie"
        />
      </FilterBar>
      <DataTable
        rows={filtered}
        columns={columns}
        rowKey={(r) => r.supplier.id}
        rowHref={(r) => `/fornitori/${r.supplier.id}`}
        initialSort={{ key: "name", dir: "asc" }}
        empty={<EmptyState icon={Truck} title="Nessun fornitore" description="Modifica i filtri o crea un nuovo fornitore." />}
        mobileCard={(r) => (
          <div className="space-y-1">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 truncate text-sm font-semibold text-navy">{r.supplier.name}</p>
              {stateBadge(r)}
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {r.supplier.city || "—"} · {r.supplier.contactName || "nessun referente"}
            </p>
            <p className="truncate text-xs text-muted-foreground tabular">
              {r.orders} {r.orders === 1 ? "ordine" : "ordini"} · {formatCurrency(r.ordered)}
              {r.open ? ` · da ricevere ${formatCurrency(r.open)}` : ""}
            </p>
          </div>
        )}
      />
    </>
  );
}
