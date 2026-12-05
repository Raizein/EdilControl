"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ArrowLeftRight, Download, PackageMinus, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard, InfoItem } from "@/components/shared/section-card";
import { ListGroup, ListRow } from "@/components/shared/list-row";
import { MoreActions } from "@/components/shared/more-actions";
import { KpiStrip, KpiStripItem } from "@/components/shared/kpi-strip";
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
import { ProductDialog } from "./product-dialog";
import { MovementDialog } from "./movement-dialog";
import { movementRoute, SignedQty } from "./movement-helpers";
import type { StockMovement } from "@/types/domain";

/**
 * DataTable dentro una SectionCard (`contentClassName="p-0"`): niente seconda cornice né ombra,
 * piè (conteggio, pagine, "Mostra altri") con i margini della card.
 */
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
    { key: "date", header: "Data", sortValue: (r) => r.m.occurredAt, cell: (r) => <span className="whitespace-nowrap tabular">{formatDateTime(r.m.occurredAt)}</span> },
    { key: "type", header: "Tipo", cell: (r) => <StatusBadge def={MOVEMENT_TYPE[r.m.type]} label={MOVEMENT_TYPE[r.m.type].short} /> },
    { key: "qty", header: "Quantità", align: "right", cell: (r) => <SignedQty m={r.m} unit={product.unit} /> },
    { key: "route", header: "Percorso", cell: (r) => <span className="text-[0.8125rem]">{movementRoute(db, r.m)}</span> },
    { key: "reason", header: "Causale / documento", cell: (r) => <span className="line-clamp-2 text-xs text-muted-foreground">{[r.m.reason, r.m.documentRef].filter(Boolean).join(" · ") || "—"}</span> },
    { key: "user", header: "Utente", cell: (r) => <span className="text-[0.8125rem] whitespace-nowrap">{userName(db, r.m.userId)}</span> },
    { key: "balance", header: "Saldo", align: "right", cell: (r) => <span className="font-medium whitespace-nowrap text-navy">{formatQty(r.balance, product.unit)}</span> },
  ];

  // Azioni: 1 primaria + 1 secondaria visibili, il resto nel menu ⋯.
  const manage = can("inventory.manage");
  const move = manage && product.active;
  const unload = can("inventory.unload") && product.active;
  const consumption = (trigger: React.ReactNode) => <ConsumptionDialog defaultProductId={product.id} trigger={trigger} />;
  const hasActions = move || unload || manage;

  // Giacenza: totale + un indicatore per magazzino (+ valore per chi vede i costi).
  const stripCols = Math.min(6, Math.max(2, db.warehouses.length + 1 + (showMoney ? 1 : 0))) as 2 | 3 | 4 | 5 | 6;

  return (
    <>
      <PageHeader
        back={{ href: "/magazzino", label: "Magazzino" }}
        title={product.name}
        meta={
          <>
            {!product.active ? <StatusBadge label="Non attivo" tone="neutral" /> : low ? <StatusBadge label="Sotto scorta" tone="danger" /> : <StatusBadge label="Disponibile" tone="success" />}
            <Mono>{product.sku}</Mono>
            <span className="text-muted-foreground">{PRODUCT_CATEGORY[product.category]}</span>
          </>
        }
        actions={
          hasActions ? (
            <>
              {manage && <ProductDialog product={product} trigger={<Button variant="outline"><Pencil /> Modifica</Button>} />}
              {move ? (
                <MovementDialog defaultProductId={product.id} trigger={<Button><ArrowLeftRight /> Registra movimento</Button>} />
              ) : (
                unload && consumption(<Button><PackageMinus /> Registra consumo</Button>)
              )}
              {move && unload && (
                <MoreActions label="Altre azioni sul prodotto">
                  {consumption(
                    <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                      <PackageMinus /> Registra consumo
                    </DropdownMenuItem>,
                  )}
                </MoreActions>
              )}
            </>
          ) : undefined
        }
      />

      <KpiStrip cols={stripCols} label="Giacenza del prodotto">
        <KpiStripItem
          label="Giacenza totale"
          value={formatQty(total, product.unit)}
          tone={low ? "danger" : undefined}
          hint={`Minimo ${formatQty(product.minStock, product.unit)}`}
          emphasis={low}
        />
        {db.warehouses.map((w) => (
          <KpiStripItem key={w.id} label={w.name} value={formatQty(stockFromIndex(index, product.id, w.id), product.unit)} />
        ))}
        {showMoney && <KpiStripItem label="Valore giacenza" value={formatCurrency(total * product.unitCost)} hint="A costo unitario" />}
      </KpiStrip>

      {/* Lo storico movimenti ha 7 colonne: affiancato alla scheda solo da 1536px, sotto resta a tutta larghezza. */}
      <div className="grid grid-cols-1 gap-4 2xl:grid-cols-3">
        <div className="min-w-0 space-y-4 2xl:col-span-2">
          <SectionCard
            title={`Movimenti (${ledger.length})`}
            description="Saldo progressivo sulla giacenza totale (i trasferimenti tra magazzini non la modificano)."
            action={
              <Button variant="ghost" size="sm" onClick={exportCsv} disabled={ledger.length === 0}>
                <Download /> Esporta CSV
              </Button>
            }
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
                embedded
                mobileCard={(r) => (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-3">
                      <StatusBadge def={MOVEMENT_TYPE[r.m.type]} label={MOVEMENT_TYPE[r.m.type].short} />
                      <SignedQty m={r.m} unit={product.unit} className="text-sm" />
                    </div>
                    <p className="truncate text-xs text-muted-foreground">{movementRoute(db, r.m)}</p>
                    <p className="truncate text-xs text-muted-foreground tabular">
                      {formatDateTime(r.m.occurredAt)} · saldo {formatQty(r.balance, product.unit)}
                    </p>
                  </div>
                )}
              />
            )}
          </SectionCard>
        </div>

        <div className="grid min-w-0 content-start gap-4 lg:grid-cols-2 2xl:grid-cols-1">
          <SectionCard title="Scheda prodotto">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-3 lg:grid-cols-2">
              <InfoItem label="Unità di misura">{UNIT[product.unit].label}</InfoItem>
              <InfoItem label="Scorta minima">{formatQty(product.minStock, product.unit)}</InfoItem>
              {showMoney && <InfoItem label="Costo unitario">{formatCurrency(product.unitCost)}</InfoItem>}
              <InfoItem label="Ubicazione">{product.location || "—"}</InfoItem>
              <InfoItem label="Fornitore abituale" className="col-span-2 md:col-span-1 lg:col-span-2">
                {supplier ? (
                  can("suppliers.manage") ? (
                    <Link href={`/fornitori/${supplier.id}`} className="text-navy underline-offset-2 hover:underline">
                      {supplier.name}
                    </Link>
                  ) : (
                    supplier.name
                  )
                ) : (
                  "—"
                )}
              </InfoItem>
              {product.description && (
                <InfoItem label="Descrizione" className="col-span-full">
                  <span className="font-normal">{product.description}</span>
                </InfoItem>
              )}
            </dl>
          </SectionCard>

          <SectionCard title="Consumi per cantiere" description="Scarichi al netto dei resi, dal primo movimento." contentClassName="p-0">
            {siteRows.length === 0 ? (
              <EmptyState compact title="Nessun consumo registrato" />
            ) : (
              <ListGroup label="Consumi per cantiere">
                {siteRows.map((r) => {
                  const site = db.sites.find((s) => s.id === r.siteId);
                  return (
                    <ListRow
                      key={r.siteId}
                      href={`/cantieri/${r.siteId}?tab=materiali`}
                      title={site?.name ?? "—"}
                      trailing={<span className="text-sm font-semibold whitespace-nowrap text-navy tabular">{formatQty(r.net, product.unit)}</span>}
                    >
                      <ProgressBar value={(Math.max(0, r.net) / maxNet) * 100} className="mt-1.5" label={`Consumo netto di ${site?.name ?? "cantiere"}`} />
                      <span className="mt-1 block truncate text-xs text-muted-foreground">
                        Scaricati {formatQty(r.issued, product.unit)}
                        {r.returned ? ` · resi ${formatQty(r.returned, product.unit)}` : ""}
                        {showMoney ? ` · ${formatCurrency(r.value)}` : ""}
                      </span>
                    </ListRow>
                  );
                })}
              </ListGroup>
            )}
          </SectionCard>
        </div>
      </div>
    </>
  );
}
