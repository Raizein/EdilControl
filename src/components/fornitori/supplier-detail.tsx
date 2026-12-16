"use client";

import Link from "next/link";
import { Mail, Pencil, Phone, Power } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/shared/page-header";
import { MoreActions } from "@/components/shared/more-actions";
import { KpiStrip, KpiStripItem } from "@/components/shared/kpi-strip";
import { SectionCard, InfoItem } from "@/components/shared/section-card";
import { ListGroup, ListRow } from "@/components/shared/list-row";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DataTable, type Column } from "@/components/shared/data-table";
import { AccessDenied, Mono, NotFoundState } from "@/components/shared/misc";
import { SupplierFormDialog } from "./supplier-form-dialog";
import { useActions, useDb, usePermission } from "@/store/hooks";
import { setSupplierActive } from "@/features/misc/service";
import { appStore } from "@/store/app-store";
import { useOnline } from "@/hooks/use-online";
import { useOperationKey } from "@/hooks/use-operation-key";
import { orderOpenValue, orderTotal } from "@/features/procurement/orders";
import { MOVEMENT_TYPE, ORDER_STATUS, PRODUCT_CATEGORY } from "@/config/labels";
import { userName } from "@/lib/domain/core";
import { formatCurrency, formatDate, formatQty } from "@/lib/utils/format";
import type { PurchaseOrder, StockMovement } from "@/types/domain";

/**
 * DataTable dentro una SectionCard (`contentClassName="p-0"`): niente seconda cornice né ombra,
 * piè (conteggio, pagine, "Mostra altri") con i margini della card.
 */
export function SupplierDetail({ id }: { id: string }) {
  const db = useDb();
  const can = usePermission();
  const { runAsync, pending } = useActions();
  const online = useOnline();
  const offline = appStore.isRemote && !online;
  const [opKey, renewKey] = useOperationKey();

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
  const received = movements.reduce((s, m) => s + (m.type === "acquisto" ? 1 : -1) * m.quantity * (m.unitCost ?? 0), 0);

  // Solo online (set_supplier_active, 0024): con ordini aperti il fornitore non si disattiva.
  const toggleActive = async () => {
    const res = await runAsync(setSupplierActive, { id: supplier.id, active: !supplier.active, operationKey: opKey }, {
      success: supplier.active ? "Fornitore disattivato" : "Fornitore riattivato",
      duplicate: "Già salvato: nulla è stato registrato due volte.",
    });
    if (res.ok) renewKey();
    return res.ok;
  };

  const siteName = (o: PurchaseOrder) => (o.siteId ? db.sites.find((s) => s.id === o.siteId)?.name ?? "—" : "Scorta di magazzino");

  const orderColumns: Column<PurchaseOrder>[] = [
    {
      key: "number",
      header: "Ordine",
      sortValue: (o) => o.number,
      cell: (o) => (
        <div className="min-w-0">
          <Mono className="font-medium text-navy">{o.number}</Mono>
          <p className="truncate text-xs text-muted-foreground">{siteName(o)}</p>
        </div>
      ),
    },
    { key: "date", header: "Data", sortValue: (o) => o.orderDate, cell: (o) => <span className="whitespace-nowrap tabular">{formatDate(o.orderDate)}</span> },
    { key: "expected", header: "Consegna prevista", sortValue: (o) => o.expectedDate, cell: (o) => <span className="whitespace-nowrap tabular">{formatDate(o.expectedDate)}</span> },
    { key: "total", header: "Totale", align: "right", sortValue: (o) => orderTotal(o), cell: (o) => <span className="font-medium whitespace-nowrap">{formatCurrency(orderTotal(o))}</span> },
    { key: "status", header: "Stato", sortValue: (o) => o.status, cell: (o) => <StatusBadge def={ORDER_STATUS[o.status]} /> },
  ];

  const movementColumns: Column<StockMovement>[] = [
    { key: "date", header: "Data", sortValue: (m) => m.occurredAt, cell: (m) => <span className="whitespace-nowrap tabular">{formatDate(m.occurredAt)}</span> },
    {
      key: "product",
      header: "Prodotto",
      cell: (m) => {
        const p = db.products.find((x) => x.id === m.productId);
        return p ? (
          <Link href={`/magazzino/${p.id}`} className="font-medium text-navy underline-offset-2 hover:underline" onClick={(e) => e.stopPropagation()}>
            {p.name}
          </Link>
        ) : (
          "—"
        );
      },
    },
    { key: "type", header: "Tipo", cell: (m) => <StatusBadge def={MOVEMENT_TYPE[m.type]} label={MOVEMENT_TYPE[m.type].short} /> },
    {
      key: "qty",
      header: "Quantità",
      align: "right",
      sortValue: (m) => m.quantity,
      cell: (m) => {
        const p = db.products.find((x) => x.id === m.productId);
        return <span className="whitespace-nowrap">{p ? formatQty(m.quantity, p.unit) : m.quantity}</span>;
      },
    },
    { key: "value", header: "Valore", align: "right", sortValue: (m) => m.quantity * (m.unitCost ?? 0), cell: (m) => <span className="whitespace-nowrap">{formatCurrency(m.unitCost === null ? null : m.quantity * m.unitCost)}</span> },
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
            <span className="text-muted-foreground">{supplier.city || "—"} · dati dimostrativi</span>
          </>
        }
        actions={
          <>
            <SupplierFormDialog supplier={supplier} trigger={<Button variant="outline"><Pencil /> Modifica</Button>} />
            <MoreActions label="Altre azioni sul fornitore">
              <ConfirmDialog
                trigger={
                  <DropdownMenuItem onSelect={(e) => e.preventDefault()} disabled={offline || pending}>
                    <Power /> {supplier.active ? "Disattiva fornitore" : "Riattiva fornitore"}
                    {offline && <span className="ml-auto text-xs text-muted-foreground">Serve la connessione</span>}
                  </DropdownMenuItem>
                }
                title={supplier.active ? "Disattivare il fornitore?" : "Riattivare il fornitore?"}
                description={
                  supplier.active
                    ? "Il fornitore resterà nello storico di ordini e movimenti, ma non sarà proposto per i nuovi ordini. Con ordini aperti non si disattiva."
                    : "Il fornitore tornerà disponibile per i nuovi ordini."
                }
                confirmLabel={supplier.active ? "Disattiva" : "Riattiva"}
                onConfirm={toggleActive}
              />
            </MoreActions>
          </>
        }
      />

      <KpiStrip cols={4} label="Riepilogo fornitore">
        <KpiStripItem label="Ordini (esclusi annullati)" value={valid.length} />
        <KpiStripItem label="Totale ordinato" value={formatCurrency(ordered)} />
        <KpiStripItem label="Ancora da ricevere" value={formatCurrency(open)} hint="Impegni: non ancora costi" />
        <KpiStripItem label="Merce ricevuta (netto resi)" value={formatCurrency(received)} hint="Da movimenti di magazzino" />
      </KpiStrip>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="min-w-0 space-y-4 xl:col-span-2">
          <SectionCard title={`Ordini di acquisto (${orders.length})`} description="Gli ordini della demo non vengono mai inviati realmente al fornitore." contentClassName="p-0">
            {orders.length === 0 ? (
              <EmptyState compact title="Nessun ordine" />
            ) : (
              <DataTable
                rows={orders}
                columns={orderColumns}
                rowKey={(o) => o.id}
                rowHref={(o) => `/acquisti/${o.id}`}
                initialSort={{ key: "date", dir: "desc" }}
                pageSize={8}
                embedded
                mobileCard={(o) => (
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-3">
                      <Mono className="min-w-0 truncate text-sm font-semibold text-navy">{o.number}</Mono>
                      <StatusBadge def={ORDER_STATUS[o.status]} />
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="min-w-0 truncate text-xs text-muted-foreground tabular">
                        {formatDate(o.orderDate)} · consegna {formatDate(o.expectedDate)}
                      </p>
                      <span className="shrink-0 text-sm font-semibold text-navy tabular">{formatCurrency(orderTotal(o))}</span>
                    </div>
                  </div>
                )}
              />
            )}
          </SectionCard>
          <SectionCard title={`Movimenti di acquisto e resi (${movements.length})`} contentClassName="p-0">
            {movements.length === 0 ? (
              <EmptyState compact title="Nessun movimento registrato" />
            ) : (
              <DataTable
                rows={movements}
                columns={movementColumns}
                rowKey={(m) => m.id}
                initialSort={{ key: "date", dir: "desc" }}
                pageSize={8}
                dense
                embedded
                mobileCard={(m) => {
                  const p = db.products.find((x) => x.id === m.productId);
                  return (
                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-3">
                        <p className="min-w-0 truncate text-sm font-semibold text-navy">{p?.name ?? "—"}</p>
                        <span className="shrink-0 text-sm font-medium whitespace-nowrap tabular">{p ? formatQty(m.quantity, p.unit) : m.quantity}</span>
                      </div>
                      <div className="flex min-w-0 items-center gap-2">
                        <StatusBadge def={MOVEMENT_TYPE[m.type]} label={MOVEMENT_TYPE[m.type].short} />
                        <span className="min-w-0 truncate text-xs text-muted-foreground tabular">
                          {formatDate(m.occurredAt)} · {userName(db, m.userId)}
                          {m.documentRef ? ` · ${m.documentRef}` : ""}
                        </span>
                      </div>
                    </div>
                  );
                }}
              />
            )}
          </SectionCard>
        </div>

        <div className="min-w-0 space-y-4">
          <SectionCard title="Dati del fornitore">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-3 xl:grid-cols-2">
              <InfoItem label="Referente">{supplier.contactName}</InfoItem>
              <InfoItem label="Telefono">
                {supplier.phone ? (
                  <a href={`tel:${supplier.phone.replace(/\s/g, "")}`} className="inline-flex min-h-6 items-center gap-1.5 text-navy underline-offset-2 hover:underline">
                    <Phone className="size-3.5 shrink-0" aria-hidden />
                    <span className="tabular">{supplier.phone}</span>
                  </a>
                ) : (
                  "—"
                )}
              </InfoItem>
              <InfoItem label="Email" className="col-span-2 md:col-span-1 xl:col-span-2">
                {supplier.email ? (
                  <a href={`mailto:${supplier.email}`} className="inline-flex min-h-6 items-center gap-1.5 break-all text-navy underline-offset-2 hover:underline">
                    <Mail className="size-3.5 shrink-0" aria-hidden />
                    {supplier.email}
                  </a>
                ) : (
                  "—"
                )}
              </InfoItem>
              <InfoItem label="Indirizzo" className="col-span-2">
                {[supplier.address, supplier.city].filter(Boolean).join(", ")}
              </InfoItem>
              {supplier.code && (
                <InfoItem label="Codice">
                  <Mono>{supplier.code}</Mono>
                </InfoItem>
              )}
              <InfoItem label="Partita IVA">
                <span className="tabular break-all">{supplier.vatNumber || "—"}</span>
              </InfoItem>
              {supplier.paymentTerms !== null && (
                <InfoItem label="Condizioni di pagamento" className="col-span-2">
                  <span className="font-normal">{supplier.paymentTerms || "—"}</span>
                </InfoItem>
              )}
              {supplier.iban !== null && (
                <InfoItem label="IBAN" className="col-span-2">
                  <span className="tabular break-all">{supplier.iban || "—"}</span>
                </InfoItem>
              )}
              <InfoItem label="Categorie" className="col-span-2">
                {supplier.categories.map((c) => PRODUCT_CATEGORY[c]).join(", ")}
              </InfoItem>
              {supplier.notes && (
                <InfoItem label="Note" className="col-span-full">
                  <span className="font-normal">{supplier.notes}</span>
                </InfoItem>
              )}
            </dl>
          </SectionCard>
          <SectionCard title={`Prodotti forniti (${products.length})`} contentClassName="p-0">
            {products.length === 0 ? (
              <EmptyState compact title="Nessun prodotto collegato" />
            ) : (
              <ListGroup label="Prodotti forniti">
                {products.map((p) => (
                  <ListRow
                    key={p.id}
                    href={`/magazzino/${p.id}`}
                    title={p.name}
                    meta={
                      <>
                        <Mono className="text-xs">{p.sku}</Mono>
                        {p.active ? "" : " · non attivo"}
                      </>
                    }
                    trailing={<span className="text-xs whitespace-nowrap text-muted-foreground tabular">{formatCurrency(p.unitCost)}</span>}
                  />
                ))}
              </ListGroup>
            )}
          </SectionCard>
        </div>
      </div>
    </>
  );
}
