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
  const [state, setState] = useState("attivi");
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
    if (state === "attivi" && !s.active) return false;
    if (state === "inattivi" && s.active) return false;
    if (category !== ALL && !s.categories.includes(category as ProductCategory)) return false;
    if (q) {
      const hay = `${s.name} ${s.contactName} ${s.city} ${s.email} ${s.phone}`.toLowerCase();
      if (!hay.includes(q.toLowerCase())) return false;
    }
    return true;
  });

  const cats = (s: Supplier) => s.categories.map((c) => PRODUCT_CATEGORY[c]).join(", ");

  const columns: Column<Row>[] = [
    {
      key: "name",
      header: "Fornitore",
      sortValue: (r) => r.supplier.name,
      cell: (r) => (
        <div className="min-w-0">
          <p className="font-medium text-navy">{r.supplier.name}</p>
          <p className="truncate text-xs text-muted-foreground">{cats(r.supplier) || "Nessuna categoria"}</p>
        </div>
      ),
    },
    { key: "city", header: "Città", sortValue: (r) => r.supplier.city, cell: (r) => r.supplier.city || "—" },
    {
      key: "contact",
      header: "Referente",
      sortValue: (r) => r.supplier.contactName,
      cell: (r) => (
        <div className="text-sm">
          <p>{r.supplier.contactName || "—"}</p>
          <p className="text-xs text-muted-foreground tabular">{r.supplier.phone}</p>
        </div>
      ),
    },
    { key: "products", header: "Prodotti", align: "right", sortValue: (r) => r.products, cell: (r) => <span className="tabular">{r.products}</span> },
    { key: "orders", header: "Ordini", align: "right", sortValue: (r) => r.orders, cell: (r) => <span className="tabular">{r.orders}</span> },
    { key: "ordered", header: "Ordinato", align: "right", sortValue: (r) => r.ordered, cell: (r) => <span className="tabular">{formatCurrency(r.ordered)}</span> },
    { key: "open", header: "Da ricevere", align: "right", sortValue: (r) => r.open, cell: (r) => <span className="tabular">{r.open ? formatCurrency(r.open) : "—"}</span> },
    { key: "state", header: "Stato", sortValue: (r) => Number(r.supplier.active), cell: (r) => <StatusBadge label={r.supplier.active ? "Attivo" : "Non attivo"} tone={r.supplier.active ? "success" : "neutral"} /> },
  ];

  return (
    <>
      <PageHeader
        title="Fornitori"
        description={`${rows.filter((r) => r.supplier.active).length} attivi su ${rows.length} · dati dimostrativi`}
        actions={<SupplierFormDialog trigger={<Button><Plus /> Nuovo fornitore</Button>} />}
      />
      <FilterBar>
        <SearchInput value={q} onChange={setQ} placeholder="Cerca ragione sociale, referente, città…" className="sm:w-72" />
        <FilterSelect
          label="Stato"
          value={state}
          onChange={setState}
          options={[{ value: "attivi", label: "Solo attivi" }, { value: "inattivi", label: "Solo non attivi" }]}
          allLabel="Attivi e non attivi"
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
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-navy">{r.supplier.name}</p>
                <p className="text-xs text-muted-foreground">{r.supplier.city || "—"} · {r.supplier.contactName || "nessun referente"}</p>
              </div>
              <StatusBadge label={r.supplier.active ? "Attivo" : "Non attivo"} tone={r.supplier.active ? "success" : "neutral"} />
            </div>
            <p className="truncate text-xs text-muted-foreground">{cats(r.supplier)}</p>
            <p className="text-xs text-muted-foreground">
              {r.orders} ordini · {formatCurrency(r.ordered)}{r.open ? ` · da ricevere ${formatCurrency(r.open)}` : ""}
            </p>
          </div>
        )}
      />
    </>
  );
}
