"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { KpiStrip, KpiStripItem } from "@/components/shared/kpi-strip";
import { SectionCard } from "@/components/shared/section-card";
import { ListGroup, ListRow } from "@/components/shared/list-row";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { Combobox } from "@/components/shared/combobox";
import { useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { REQUEST_AWAITING_DELIVERY, committedToSites, incomingFromOrders, inventoryValue, lowStockProducts, requestItemResidual, stockFromIndex, stockLevel, stockIndexOf } from "@/lib/domain/inventory";
import { MOVEMENT_TYPE, REQUEST_STATUS } from "@/config/labels";
import { formatCurrency, formatDate, formatDateTime, formatQty } from "@/lib/utils/format";
import { inPeriod } from "@/lib/utils/dates";
import { SignedQty, StockLevelBadge, reorderAction, suggestedReorder, useMovementView } from "./movement-helpers";

const LOW_PREVIEW = 6;
const RECENT = 6;

/**
 * Panoramica del magazzino: cosa richiede attenzione (sotto scorta con l'azione successiva, richieste da
 * consegnare), i magazzini e gli ultimi movimenti. Ogni riquadro porta all'elenco già filtrato.
 */
export function WarehouseOverview() {
  const db = useDb();
  const can = usePermission();
  const router = useRouter();
  const visible = useVisibleSiteIds();
  const view = useMovementView();
  const index = useMemo(() => stockIndexOf({ movements: db.movements, stockLevels: db.stockLevels }), [db.movements, db.stockLevels]);
  // 0031: prodotti sotto scorta solo per il titolare.
  const showLow = can("inventory.low_stock");
  const low = useMemo(() => (showLow ? lowStockProducts(db, index) : []), [db, index, showLow]);
  const committed = useMemo(() => committedToSites(db, visible), [db, visible]);
  // Le quantità in arrivo dagli ordini sono un dato degli acquisti: solo per chi gestisce gli ordini.
  const incoming = useMemo(() => (can("orders.manage") ? incomingFromOrders(db) : null), [db, can]);

  const activeProducts = db.products.filter((p) => p.active);
  // Conteggi, ultimi movimenti e date partono dai soli movimenti visibili: per il capocantiere quelli degli altri
  // cantieri non entrano nemmeno nei numeri.
  const recentCount = view.movements.filter((m) => inPeriod(m.occurredAt, "7g")).length;
  const recent = useMemo(
    () => [...view.movements].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.createdAt.localeCompare(a.createdAt)).slice(0, RECENT),
    [view.movements],
  );
  const toDeliver = can("requests.view")
    ? db.materialRequests
        .filter((r) => REQUEST_AWAITING_DELIVERY.includes(r.status) && (!visible || visible.has(r.siteId)))
        .map((r) => ({ request: r, lines: r.items.filter((it) => requestItemResidual(it) > 0).length }))
        .filter((x) => x.lines > 0)
        .sort((a, b) => a.request.neededBy.localeCompare(b.request.neededBy))
    : [];
  const showMoney = can("costs.view");
  const productName = (id: string) => db.products.find((p) => p.id === id)?.name ?? "Articolo";

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Trova un articolo: il gesto più frequente, subito in alto anche su smartphone. */}
      <div className="max-w-xl">
        <label htmlFor="wh-find" className="mb-1.5 flex items-center gap-1.5 text-[0.8125rem] font-medium text-foreground">
          <Search className="size-4 text-muted-foreground" aria-hidden />
          Trova un articolo
        </label>
        <Combobox
          id="wh-find"
          value={null}
          onChange={(id) => router.push(`/magazzino/${id}`)}
          placeholder="Nome o codice, es. cemento"
          searchPlaceholder="Scrivi il nome o il codice…"
          options={activeProducts.map((p) => ({
            value: p.id,
            label: p.name,
            description: `${p.sku} · ${formatQty(stockFromIndex(index, p.id), p.unit)} in totale`,
            keywords: [p.sku],
          }))}
        />
      </div>

      <KpiStrip
        cols={showMoney ? (showLow ? 5 : 4) : showLow ? 4 : 3}
        label="Riepilogo magazzino"
        // Cinque indicatori a 1024 px (con il menu laterale) non stanno in una riga: come su tablet fino a 1280 px.
        className={`mb-0 md:mb-0${showMoney && showLow ? " lg:grid-cols-2 lg:[&>*:last-child:nth-child(odd)]:col-span-2 xl:grid-cols-5 xl:[&>*:last-child:nth-child(odd)]:col-span-1" : ""}`}
      >
        <KpiStripItem label="Articoli attivi" value={activeProducts.length} hint={`In ${db.warehouses.length} ${db.warehouses.length === 1 ? "magazzino" : "magazzini"}`} href="/magazzino?tab=giacenze" />
        {showLow && (
          <KpiStripItem
            label="Sotto scorta"
            value={low.length}
            tone={low.length ? "warning" : undefined}
            hint={low.length ? "Da riordinare" : "Tutte le scorte sopra il minimo"}
            href="/magazzino?tab=giacenze&scorta=bassa"
            emphasis={low.length > 0}
          />
        )}
        {can("requests.view") ? (
          <KpiStripItem
            label="Da consegnare"
            value={toDeliver.length}
            hint={toDeliver.length ? (toDeliver.length === 1 ? "Richiesta approvata, materiale ancora in magazzino" : "Richieste approvate, materiale ancora in magazzino") : "Nessuna richiesta in sospeso"}
            href="/richieste?stato=da_consegnare"
          />
        ) : (
          <KpiStripItem label="Magazzini" value={db.warehouses.length} />
        )}
        <KpiStripItem label="Movimenti (7 giorni)" value={recentCount} href="/magazzino?tab=movimenti&periodo=7g" />
        {showMoney && <KpiStripItem label="Valore giacenze (a costo)" value={formatCurrency(inventoryValue(db, index), { compact: true })} />}
      </KpiStrip>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="min-w-0 space-y-4 xl:col-span-2">
{showLow && (
          <SectionCard
            id="da-riordinare"
            title={`Da riordinare (${low.length})`}
            description={incoming ? "Sotto la scorta minima, con quanto arriva dagli ordini aperti." : "Sotto la scorta minima. Chiedi il materiale che serve ai tuoi cantieri."}
            viewAll={low.length > 0 ? { href: "/magazzino?tab=giacenze&scorta=bassa", label: "Tutti" } : undefined}
            contentClassName="p-0"
          >
            {low.length === 0 ? (
              <EmptyState compact title="Nessun articolo sotto scorta" description="Le giacenze sono tutte sopra la scorta minima." />
            ) : (
              <ul className="divide-y" aria-label="Articoli sotto scorta">
                {low.slice(0, LOW_PREVIEW).map(({ product, stock }) => {
                  const arriving = incoming?.get(product.id) ?? 0;
                  const promised = committed.get(product.id) ?? 0;
                  const action = reorderAction(can, product.id, suggestedReorder(product, stock, arriving, promised));
                  return (
                    <li key={product.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-3 md:px-5">
                      <Link
                        href={`/magazzino/${product.id}`}
                        className="-m-1 min-w-0 flex-1 rounded-md p-1 outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="truncate text-sm font-medium text-foreground">{product.name}</span>
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground tabular">
                          Giacenza <span className="font-semibold text-foreground">{formatQty(stock, product.unit)}</span> · minimo {formatQty(product.minStock, product.unit)}
                          {promised > 0 && <> · da consegnare{visible ? " ai tuoi cantieri" : ""} {formatQty(promised, product.unit)}</>}
                          {incoming && <> · {arriving > 0 ? `in arrivo ${formatQty(arriving, product.unit)}` : "nessun ordine aperto"}</>}
                        </span>
                      </Link>
                      <div className="flex shrink-0 items-center gap-2 max-sm:justify-between">
                        <StockLevelBadge level={stockLevel(product, stock)} />
                        {action && (
                          <Button asChild size="sm" variant="outline">
                            <Link href={action.href} aria-label={`${action.label}: ${product.name}`}>{action.label}</Link>
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>
          )}

          <SectionCard title="Ultimi movimenti" viewAll={{ href: "/magazzino?tab=movimenti", label: "Tutti i movimenti" }} contentClassName="p-0">
            {recent.length === 0 ? (
              <EmptyState compact title="Nessun movimento registrato" />
            ) : (
              <ListGroup label="Ultimi movimenti">
                {recent.map((m) => {
                  const product = db.products.find((p) => p.id === m.productId);
                  return (
                    <ListRow
                      key={m.id}
                      href={`/magazzino/${m.productId}`}
                      title={productName(m.productId)}
                      meta={`${MOVEMENT_TYPE[m.type].short} · ${view.route(m)} · ${formatDateTime(m.occurredAt)}`}
                      trailing={product ? <SignedQty m={m} unit={product.unit} className="text-sm" /> : undefined}
                    />
                  );
                })}
              </ListGroup>
            )}
          </SectionCard>
        </div>

        <div className="min-w-0 space-y-4">
          <SectionCard title="Magazzini" description="Giacenze e movimenti di ciascun magazzino." contentClassName="p-0">
            <ListGroup label="Magazzini">
              {db.warehouses.map((w) => {
                const present = activeProducts.filter((p) => stockFromIndex(index, p.id, w.id) > 0).length;
                const last = view.movements
                  .filter((m) => m.fromWarehouseId === w.id || m.toWarehouseId === w.id)
                  .reduce<string | null>((max, m) => (!max || m.occurredAt > max ? m.occurredAt : max), null);
                return (
                  <ListRow
                    key={w.id}
                    href={`/magazzino?tab=giacenze&magazzino=${w.id}`}
                    title={
                      <>
                        {w.name}
                        {w.isMain && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(principale)</span>}
                      </>
                    }
                    meta={`${present} ${present === 1 ? "articolo presente" : "articoli presenti"}${last ? ` · ultimo movimento ${formatDate(last)}` : ""}`}
                  />
                );
              })}
            </ListGroup>
          </SectionCard>

          {can("requests.view") && (
            <SectionCard
              title="Richieste da consegnare"
              description="Approvate: il materiale esce dal magazzino solo alla consegna."
              viewAll={toDeliver.length > 0 ? { href: "/richieste?stato=da_consegnare", label: "Tutte" } : undefined}
              contentClassName="p-0"
            >
              {toDeliver.length === 0 ? (
                <EmptyState compact title="Nessuna richiesta da consegnare" />
              ) : (
                <ListGroup label="Richieste da consegnare">
                  {toDeliver.slice(0, 5).map(({ request: r, lines }) => (
                    <ListRow
                      key={r.id}
                      href={`/richieste/${r.id}`}
                      title={`${r.number} · ${db.sites.find((s) => s.id === r.siteId)?.name ?? "Cantiere"}`}
                      meta={`${lines} ${lines === 1 ? "articolo" : "articoli"} · serve entro il ${formatDate(r.neededBy)}`}
                      trailing={<StatusBadge def={REQUEST_STATUS[r.status]} />}
                    />
                  ))}
                </ListGroup>
              )}
            </SectionCard>
          )}
        </div>
      </div>
    </div>
  );
}
