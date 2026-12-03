"use client";

import Link from "next/link";
import { Mail, Pencil, Phone, Power } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard, InfoItem } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DataTable, type Column } from "@/components/shared/data-table";
import { AccessDenied, Mono, NotFoundState } from "@/components/shared/misc";
import { SupplierFormDialog } from "./supplier-form-dialog";
import { useActions, useDb, usePermission } from "@/store/hooks";
import { updateSupplier } from "@/features/misc/service";
import { orderOpenValue, orderTotal } from "@/features/procurement/orders";
import { MOVEMENT_TYPE, ORDER_STATUS, PRODUCT_CATEGORY } from "@/config/labels";
import { userName } from "@/lib/domain/core";
import { formatCurrency, formatDate, formatQty } from "@/lib/utils/format";
import type { PurchaseOrder, StockMovement } from "@/types/domain";

export function SupplierDetail({ id }: { id: string }) {
  const db = useDb();
  const can = usePermission();
  const { run } = useActions();

  const supplier = db.suppliers.find((s) => s.id === id);
  if (!supplier) return <NotFoundState what="Fornitore" backHref="/fornitori" backLabel="Torna ai fornitori" />;
  if (!can("suppliers.manage")) return <AccessDenied message="L'anagrafica fornitori è riservata al titolare." />;

  const products = db.products.filter((p) => p.supplierId === supplier.id);
  const orders = db.purchaseOrders.filter((o) => o.supplierId === supplier.id);
  const valid = orders.filter((o) => o.status !== "annullato");
  const ordered = valid.reduce((s, o) => s + orderTotal(o), 0);
  const open = valid.reduce((s, o) => s + orderOpenValue(o), 0);
  const movements = db.movements
    .filter((m) => m.supplierId === supplier.id && (m.type === "acquisto" || m.type === "reso_fornitore"))
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const received = movements.reduce((s, m) => s + (m.type === "acquisto" ? 1 : -1) * m.quantity * m.unitCost, 0);

  const toggleActive = () => {
    const values = {
      name: supplier.name,
      contactName: supplier.contactName,
      phone: supplier.phone,
      email: supplier.email,
      address: supplier.address,
      city: supplier.city,
      vatNumber: supplier.vatNumber,
      categories: [...supplier.categories],
      notes: supplier.notes,
    };
    const res = run(updateSupplier, { id: supplier.id, values, active: !supplier.active }, {
      success: supplier.active ? "Fornitore disattivato" : "Fornitore riattivato",
    });
    return res.ok;
  };

  const orderColumns: Column<PurchaseOrder>[] = [
    { key: "number", header: "Ordine", sortValue: (o) => o.number, cell: (o) => <Mono>{o.number}</Mono> },
    { key: "date", header: "Data", sortValue: (o) => o.orderDate, cell: (o) => <span className="tabular">{formatDate(o.orderDate)}</span> },
    { key: "expected", header: "Consegna prevista", sortValue: (o) => o.expectedDate, cell: (o) => <span className="tabular">{formatDate(o.expectedDate)}</span> },
    { key: "site", header: "Destinazione", cell: (o) => (o.siteId ? db.sites.find((s) => s.id === o.siteId)?.name ?? "—" : "Magazzino") },
    { key: "total", header: "Totale", align: "right", sortValue: (o) => orderTotal(o), cell: (o) => <span className="tabular">{formatCurrency(orderTotal(o))}</span> },
    { key: "status", header: "Stato", sortValue: (o) => o.status, cell: (o) => <StatusBadge def={ORDER_STATUS[o.status]} /> },
  ];

  const movementColumns: Column<StockMovement>[] = [
    { key: "date", header: "Data", sortValue: (m) => m.occurredAt, cell: (m) => <span className="tabular">{formatDate(m.occurredAt)}</span> },
    { key: "type", header: "Tipo", cell: (m) => <StatusBadge def={MOVEMENT_TYPE[m.type]} label={MOVEMENT_TYPE[m.type].short} /> },
    {
      key: "product",
      header: "Prodotto",
      cell: (m) => {
        const p = db.products.find((x) => x.id === m.productId);
        return p ? <Link href={`/magazzino/${p.id}`} className="hover:underline" onClick={(e) => e.stopPropagation()}>{p.name}</Link> : "—";
      },
    },
    {
      key: "qty",
      header: "Quantità",
      align: "right",
      sortValue: (m) => m.quantity,
      cell: (m) => {
        const p = db.products.find((x) => x.id === m.productId);
        return <span className="tabular">{p ? formatQty(m.quantity, p.unit) : m.quantity}</span>;
      },
    },
    { key: "value", header: "Valore", align: "right", sortValue: (m) => m.quantity * m.unitCost, cell: (m) => <span className="tabular">{formatCurrency(m.quantity * m.unitCost)}</span> },
    { key: "doc", header: "Documento", cell: (m) => <span className="text-xs text-muted-foreground">{m.documentRef || "—"}</span> },
  ];

  return (
    <>
      <PageHeader
        back={{ href: "/fornitori", label: "Fornitori" }}
        title={supplier.name}
        meta={
          <>
            <StatusBadge label={supplier.active ? "Attivo" : "Non attivo"} tone={supplier.active ? "success" : "neutral"} />
            <span className="text-xs text-muted-foreground">{supplier.city || "—"} · dati dimostrativi</span>
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <ConfirmDialog
              trigger={<Button variant="outline"><Power /> {supplier.active ? "Disattiva" : "Riattiva"}</Button>}
              title={supplier.active ? "Disattivare il fornitore?" : "Riattivare il fornitore?"}
              description={
                supplier.active
                  ? "Il fornitore resterà nello storico di ordini e movimenti, ma non sarà proposto per i nuovi ordini."
                  : "Il fornitore tornerà disponibile per i nuovi ordini."
              }
              confirmLabel={supplier.active ? "Disattiva" : "Riattiva"}
              onConfirm={toggleActive}
            />
            <SupplierFormDialog supplier={supplier} trigger={<Button variant="outline"><Pencil /> Modifica</Button>} />
          </div>
        }
      />

      <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Ordini (esclusi annullati)", value: String(valid.length) },
          { label: "Totale ordinato", value: formatCurrency(ordered) },
          { label: "Ancora da ricevere", value: formatCurrency(open), hint: "Impegni: non ancora costi" },
          { label: "Merce ricevuta (netto resi)", value: formatCurrency(received), hint: "Da movimenti di magazzino" },
        ].map((t) => (
          <div key={t.label} className="rounded-lg border bg-card p-3">
            <p className="text-xs text-muted-foreground">{t.label}</p>
            <p className="mt-1 text-lg font-semibold text-navy tabular">{t.value}</p>
            {t.hint && <p className="text-[0.7rem] text-muted-foreground">{t.hint}</p>}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 xl:col-span-2">
          <SectionCard title="Ordini di acquisto" description="Gli ordini della demo non vengono mai inviati realmente al fornitore." contentClassName="p-2 md:p-0">
            {orders.length === 0 ? <EmptyState compact title="Nessun ordine" /> : <DataTable
              rows={orders}
              columns={orderColumns}
              rowKey={(o) => o.id}
              rowHref={(o) => `/acquisti/${o.id}`}
              initialSort={{ key: "date", dir: "desc" }}
              pageSize={8}
              className="[&>div]:rounded-none [&>div]:border-0"
              mobileCard={(o) => (
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium"><Mono>{o.number}</Mono> · {formatCurrency(orderTotal(o))}</p>
                    <p className="text-xs text-muted-foreground">{formatDate(o.orderDate)} · consegna {formatDate(o.expectedDate)}</p>
                  </div>
                  <StatusBadge def={ORDER_STATUS[o.status]} />
                </div>
              )}
            />}
          </SectionCard>
          <SectionCard title="Movimenti di acquisto e resi" contentClassName="p-2 md:p-0">
            {movements.length === 0 ? <EmptyState compact title="Nessun movimento registrato" /> : <DataTable
              rows={movements}
              columns={movementColumns}
              rowKey={(m) => m.id}
              initialSort={{ key: "date", dir: "desc" }}
              pageSize={8}
              dense
              className="[&>div]:rounded-none [&>div]:border-0"
              mobileCard={(m) => {
                const p = db.products.find((x) => x.id === m.productId);
                return (
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <StatusBadge def={MOVEMENT_TYPE[m.type]} label={MOVEMENT_TYPE[m.type].short} />
                      <span className="shrink-0 whitespace-nowrap text-sm font-medium tabular">{p ? formatQty(m.quantity, p.unit) : m.quantity}</span>
                    </div>
                    <p className="mt-1 truncate text-sm">{p?.name}</p>
                    <p className="text-xs text-muted-foreground">{formatDate(m.occurredAt)} · {userName(db, m.userId)}{m.documentRef ? ` · ${m.documentRef}` : ""}</p>
                  </div>
                );
              }}
            />}
          </SectionCard>
        </div>

        <div className="grid grid-cols-1 min-w-0 content-start gap-4">
          <SectionCard title="Dati del fornitore">
            <dl className="grid grid-cols-1 gap-3">
              <InfoItem label="Referente">{supplier.contactName}</InfoItem>
              <InfoItem label="Telefono">
                {supplier.phone ? <a href={`tel:${supplier.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1 hover:underline"><Phone className="size-3.5" />{supplier.phone}</a> : "—"}
              </InfoItem>
              <InfoItem label="Email">
                {supplier.email ? <a href={`mailto:${supplier.email}`} className="inline-flex items-center gap-1 break-all hover:underline"><Mail className="size-3.5 shrink-0" />{supplier.email}</a> : "—"}
              </InfoItem>
              <InfoItem label="Indirizzo">{[supplier.address, supplier.city].filter(Boolean).join(", ")}</InfoItem>
              <InfoItem label="Partita IVA (dimostrativa)">{supplier.vatNumber}</InfoItem>
              <InfoItem label="Categorie">{supplier.categories.map((c) => PRODUCT_CATEGORY[c]).join(", ")}</InfoItem>
              {supplier.notes && <InfoItem label="Note">{supplier.notes}</InfoItem>}
            </dl>
          </SectionCard>
          <SectionCard title={`Prodotti forniti (${products.length})`} contentClassName="p-0">
            {products.length === 0 ? (
              <EmptyState compact title="Nessun prodotto collegato" />
            ) : (
              <ul className="divide-y">
                {products.map((p) => (
                  <li key={p.id}>
                    <Link href={`/magazzino/${p.id}`} className="flex items-center justify-between gap-2 px-4 py-2 hover:bg-muted/40">
                      <span className="min-w-0">
                        <span className="block truncate text-sm">{p.name}</span>
                        <span className="block text-xs text-muted-foreground"><Mono>{p.sku}</Mono>{p.active ? "" : " · non attivo"}</span>
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground tabular">{formatCurrency(p.unitCost)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      </div>
    </>
  );
}
