"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ArrowLeftRight, Download, PackageMinus, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard, InfoItem } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { DataTable, type Column } from "@/components/shared/data-table";
import { AccessDenied, Mono, NotFoundState, ProgressBar } from "@/components/shared/misc";
import { ConsumptionDialog } from "@/components/quick-actions/consumption-dialog";
import { useDb, usePermission } from "@/store/hooks";
import { buildStockIndex, movementSign, stockFromIndex } from "@/lib/domain/inventory";
import { roundQty, userName } from "@/lib/domain/core";
import { MOVEMENT_TYPE, PRODUCT_CATEGORY, UNIT } from "@/config/labels";
import { formatCurrency, formatDateTime, formatQty } from "@/lib/utils/format";
import { downloadCsv } from "@/lib/utils/csv";
import { todayISO } from "@/lib/utils/dates";
import { cn } from "@/lib/utils";
import { ProductDialog } from "./product-dialog";
import { MovementDialog } from "./movement-dialog";
import { movementRoute, SignedQty } from "./movement-helpers";
import type { StockMovement } from "@/types/domain";

interface LedgerRow {
  m: StockMovement;
  balance: number;
}

export function ProductDetail({ id }: { id: string }) {
  const db = useDb();
  const can = usePermission();
  const index = useMemo(() => buildStockIndex(db.movements), [db.movements]);

  const product = db.products.find((p) => p.id === id);
  const ledger: LedgerRow[] = useMemo(() => {
    const ms = db.movements.filter((m) => m.productId === id).sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.createdAt.localeCompare(b.createdAt));
    return ms.reduce<LedgerRow[]>((rows, m) => {
      const previous = rows.length > 0 ? rows[rows.length - 1].balance : 0;
      rows.push({ m, balance: roundQty(previous + movementSign(m) * m.quantity) });
      return rows;
    }, []);
  }, [db.movements, id]);

  if (!can("inventory.view")) return <AccessDenied />;
  if (!product) return <NotFoundState what="Prodotto" backHref="/magazzino" backLabel="Torna al magazzino" />;

  const showMoney = can("costs.view");
  const total = stockFromIndex(index, product.id);
  const low = product.active && total < product.minStock;
  const supplier = product.supplierId ? db.suppliers.find((s) => s.id === product.supplierId) : null;

  // Consumi netti per cantiere (scarichi − resi)
  const bySite = new Map<string, { issued: number; returned: number; value: number }>();
  for (const { m } of ledger) {
    if (!m.siteId || (m.type !== "scarico_cantiere" && m.type !== "reso_cantiere")) continue;
    const row = bySite.get(m.siteId) ?? { issued: 0, returned: 0, value: 0 };
    if (m.type === "scarico_cantiere") {
      row.issued = roundQty(row.issued + m.quantity);
      row.value += m.quantity * m.unitCost;
    } else {
      row.returned = roundQty(row.returned + m.quantity);
      row.value -= m.quantity * m.unitCost;
    }
    bySite.set(m.siteId, row);
  }
  const siteRows = [...bySite.entries()].map(([siteId, r]) => ({ siteId, ...r, net: roundQty(r.issued - r.returned) })).sort((a, b) => b.net - a.net);
  const maxNet = Math.max(1, ...siteRows.map((r) => r.net));

  const exportCsv = () =>
    downloadCsv(
      `movimenti-${product.sku}-${todayISO()}.csv`,
      ["Data", "Tipo", "Quantità", "Unità", "Percorso", "Causale", "Documento", "Utente", "Saldo totale"],
      [...ledger].reverse().map(({ m, balance }) => [
        formatDateTime(m.occurredAt),
        MOVEMENT_TYPE[m.type].label,
        movementSign(m) * m.quantity,
        UNIT[product.unit].short,
        movementRoute(db, m),
        m.reason,
        m.documentRef,
        userName(db, m.userId),
        balance,
      ]),
    );

  const columns: Column<LedgerRow>[] = [
    { key: "date", header: "Data", sortValue: (r) => r.m.occurredAt, cell: (r) => <span className="text-xs whitespace-nowrap tabular">{formatDateTime(r.m.occurredAt)}</span> },
    { key: "type", header: "Tipo", cell: (r) => <StatusBadge def={MOVEMENT_TYPE[r.m.type]} label={MOVEMENT_TYPE[r.m.type].short} /> },
    { key: "qty", header: "Quantità", align: "right", cell: (r) => <SignedQty m={r.m} unit={product.unit} /> },
    { key: "route", header: "Percorso", cell: (r) => <span className="text-xs">{movementRoute(db, r.m)}</span> },
    { key: "reason", header: "Causale / documento", cell: (r) => <span className="line-clamp-2 text-xs text-muted-foreground">{[r.m.reason, r.m.documentRef].filter(Boolean).join(" · ") || "—"}</span> },
    { key: "user", header: "Utente", cell: (r) => <span className="text-xs">{userName(db, r.m.userId)}</span> },
    { key: "balance", header: "Saldo", align: "right", cell: (r) => <span className="font-medium tabular">{formatQty(r.balance, product.unit)}</span> },
  ];

  return (
    <>
      <PageHeader
        back={{ href: "/magazzino", label: "Magazzino" }}
        title={product.name}
        meta={
          <>
            <Mono>{product.sku}</Mono>
            <span className="text-xs text-muted-foreground">{PRODUCT_CATEGORY[product.category]}</span>
            {!product.active ? <StatusBadge label="Non attivo" tone="neutral" /> : low ? <StatusBadge label="Sotto scorta" tone="danger" /> : <StatusBadge label="Disponibile" tone="success" />}
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {can("inventory.consume") && product.active && (
              <ConsumptionDialog defaultProductId={product.id} trigger={<Button variant="outline"><PackageMinus /> Registra consumo</Button>} />
            )}
            {can("inventory.manage") && (
              <>
                {product.active && <MovementDialog defaultProductId={product.id} trigger={<Button variant="outline"><ArrowLeftRight /> Registra movimento</Button>} />}
                <ProductDialog product={product} trigger={<Button variant="outline"><Pencil /> Modifica</Button>} />
              </>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 xl:col-span-2">
          <SectionCard title="Giacenza" description="Calcolata dalla somma dei movimenti registrati.">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {db.warehouses.map((w) => (
                <div key={w.id} className="rounded-md border p-3">
                  <p className="text-xs text-muted-foreground">{w.name}</p>
                  <p className="mt-1 text-xl font-semibold text-navy tabular">{formatQty(stockFromIndex(index, product.id, w.id), product.unit)}</p>
                </div>
              ))}
              <div className={cn("rounded-md border p-3", low ? "border-danger/40 bg-danger-soft" : "bg-muted/40")}>
                <p className="text-xs text-muted-foreground">Totale (minimo {formatQty(product.minStock, product.unit)})</p>
                <p className={cn("mt-1 text-xl font-semibold tabular", low ? "text-danger" : "text-navy")}>{formatQty(total, product.unit)}</p>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            title={`Movimenti (${ledger.length})`}
            description="Saldo progressivo sulla giacenza totale (i trasferimenti tra magazzini non la modificano)."
            action={<Button variant="ghost" size="sm" onClick={exportCsv} disabled={ledger.length === 0}><Download /> CSV</Button>}
            contentClassName="p-0"
          >
            {ledger.length === 0 ? (
              <EmptyState compact title="Nessun movimento registrato" description="Registra un carico iniziale o un acquisto per inserire la giacenza." />
            ) : (
            <DataTable
              rows={ledger}
              columns={columns}
              rowKey={(r) => r.m.id}
              initialSort={{ key: "date", dir: "desc" }}
              pageSize={15}
              dense
              className="p-2 md:p-0 [&>div]:rounded-none [&>div]:border-0"
              mobileCard={(r) => (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge def={MOVEMENT_TYPE[r.m.type]} label={MOVEMENT_TYPE[r.m.type].short} />
                    <SignedQty m={r.m} unit={product.unit} />
                  </div>
                  <p className="text-xs text-muted-foreground">{movementRoute(db, r.m)}</p>
                  <p className="text-xs text-muted-foreground">{formatDateTime(r.m.occurredAt)} · saldo {formatQty(r.balance, product.unit)}</p>
                </div>
              )}
            />
            )}
          </SectionCard>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <SectionCard title="Scheda prodotto">
            <dl className="grid grid-cols-2 gap-3">
              <InfoItem label="Unità di misura">{UNIT[product.unit].label}</InfoItem>
              <InfoItem label="Scorta minima">{formatQty(product.minStock, product.unit)}</InfoItem>
              {showMoney && <InfoItem label="Costo unitario">{formatCurrency(product.unitCost)}</InfoItem>}
              {showMoney && <InfoItem label="Valore giacenza">{formatCurrency(total * product.unitCost)}</InfoItem>}
              <InfoItem label="Ubicazione">{product.location || "—"}</InfoItem>
              <InfoItem label="Fornitore abituale">
                {supplier ? (
                  can("suppliers.manage") ? <Link href={`/fornitori/${supplier.id}`} className="hover:underline">{supplier.name}</Link> : supplier.name
                ) : (
                  "—"
                )}
              </InfoItem>
            </dl>
            {product.description && <p className="mt-3 border-t pt-3 text-sm text-foreground/90">{product.description}</p>}
          </SectionCard>

          <SectionCard title="Consumi per cantiere" description="Scarichi meno resi, da sempre." contentClassName="p-0">
            {siteRows.length === 0 ? (
              <EmptyState compact title="Nessun consumo registrato" />
            ) : (
              <ul className="divide-y">
                {siteRows.map((r) => {
                  const site = db.sites.find((s) => s.id === r.siteId);
                  return (
                    <li key={r.siteId} className="px-4 py-2.5">
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <Link href={`/cantieri/${r.siteId}?tab=materiali`} className="min-w-0 truncate hover:underline">{site?.name ?? "—"}</Link>
                        <span className="shrink-0 font-medium tabular">{formatQty(r.net, product.unit)}</span>
                      </div>
                      <ProgressBar value={(Math.max(0, r.net) / maxNet) * 100} className="mt-1.5" />
                      <p className="mt-1 text-[0.7rem] text-muted-foreground">
                        Scaricati {formatQty(r.issued, product.unit)}{r.returned ? ` · resi ${formatQty(r.returned, product.unit)}` : ""}
                        {showMoney ? ` · ${formatCurrency(r.value)}` : ""}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>
        </div>
      </div>
    </>
  );
}
