"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeftRight, ClipboardPlus, Download, PackageMinus, PackageX, Pencil, Scale, ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard, InfoItem } from "@/components/shared/section-card";
import { ListGroup, ListRow } from "@/components/shared/list-row";
import { MoreActions } from "@/components/shared/more-actions";
import { KpiStrip, KpiStripItem } from "@/components/shared/kpi-strip";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { InlineNote } from "@/components/shared/inline-note";
import { DataTable, type Column } from "@/components/shared/data-table";
import { AccessDenied, Mono, NotFoundState, ProgressBar } from "@/components/shared/misc";
import { ConsumptionDialog } from "@/components/quick-actions/consumption-dialog";
import { useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { committedToSites, incomingOrderLines, movementSign, openRequestLines, isPermanentWarehouse, permanentStock, entrustedStock, selectableWarehouses, stockFromIndex, stockLevel, stockIndexOf } from "@/lib/domain/inventory";
import { productLocationPaths } from "@/features/inventory/locations";
import { categoryPath } from "@/features/inventory/categories";
import { roundQty } from "@/lib/domain/core";
import { MOVEMENT_TYPE, ORDER_STATUS, PRODUCT_CATEGORY, PRODUCT_LEGACY_LOCATION_LABEL, REQUEST_STATUS, UNIT } from "@/config/labels";
import { formatCurrency, formatDate, formatDateTime, formatQty } from "@/lib/utils/format";
import { downloadCsv } from "@/lib/utils/csv";
import { todayISO } from "@/lib/utils/dates";
import { ProductDialog } from "./product-dialog";
import { OperationDialog } from "./operation-dialog";
import { SignedQty, StockLevelBadge, movementDirection, reorderAction, suggestedReorder, useMovementView } from "./movement-helpers";
import { lastWarehouseList } from "./use-query-state";
import type { StockMovement } from "@/types/domain";

interface LedgerRow {
  m: StockMovement;
  /** Giacenza totale dell'impresa dopo il movimento: calcolata e mostrata solo a chi vede tutti i movimenti. */
  balance: number | null;
}

/** Voce del menu ⋯ che apre un dialog. */
const keepMenu = (e: Event) => e.preventDefault();

export function ProductDetail({ id }: { id: string }) {
  const db = useDb();
  const can = usePermission();
  const visible = useVisibleSiteIds();
  const view = useMovementView();
  const [backHref] = useState(lastWarehouseList);
  const index = useMemo(() => stockIndexOf({ movements: db.movements, stockLevels: db.stockLevels }), [db.movements, db.stockLevels]);

  const product = db.products.find((p) => p.id === id);
  // Registro dei soli movimenti visibili all'utente. Il saldo progressivo («Totale dopo») c'è solo per chi li vede
  // tutti: per gli altri due saldi consecutivi rivelerebbero i movimenti dei cantieri esclusi.
  const ledger: LedgerRow[] = useMemo(() => {
    const ms = view.movements.filter((m) => m.productId === id).sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.createdAt.localeCompare(b.createdAt));
    const balances = ms.reduce<number[]>((acc, m) => [...acc, roundQty((acc[acc.length - 1] ?? 0) + movementSign(m) * m.quantity)], []);
    return ms.map((m, i) => ({ m, balance: view.all ? balances[i] : null }));
  }, [view.movements, view.all, id]);

  if (!can("inventory.view")) return <AccessDenied message="Il magazzino è consultabile da titolare e capocantiere." />;
  if (!product) return <NotFoundState what="Articolo" backHref={backHref} backLabel="Torna al magazzino" />;

  const showMoney = can("costs.view");
  const showOrders = can("orders.manage");
  // Scorta minima e riordino sulla giacenza dei magazzini fissi (il materiale affidato non è disponibile).
  const total = permanentStock(db, index, product.id);
  const level = stockLevel(product, total);
  const locationPaths = productLocationPaths(db, product.id);
  const classification = categoryPath(db, product);
  // 0031: scorta minima, stato della scorta e giacenza dei magazzini fissi solo per il titolare.
  const showLow = can("inventory.low_stock");
  const low = showLow && product.active && total < product.minStock;
  const supplier = product.supplierId ? db.suppliers.find((s) => s.id === product.supplierId) : null;
  const requestLines = can("requests.view") ? openRequestLines(db, product.id, visible) : [];
  const committed = committedToSites(db, visible).get(product.id) ?? 0;
  const orderLines = showOrders ? incomingOrderLines(db, product.id) : [];
  const incoming = roundQty(orderLines.reduce((s, l) => s + l.quantity, 0));
  const action = product.active ? reorderAction(can, product.id, suggestedReorder(product, total, incoming, committed)) : null;

  // Consumi netti per cantiere (scarichi − resi), solo sui cantieri che l'utente segue (il registro è già filtrato).
  const bySite = new Map<string, { issued: number; returned: number; value: number }>();
  for (const { m } of ledger) {
    if (!m.siteId || (m.type !== "scarico_cantiere" && m.type !== "reso_cantiere")) continue;
    const row = bySite.get(m.siteId) ?? { issued: 0, returned: 0, value: 0 };
    if (m.type === "scarico_cantiere") {
      row.issued = roundQty(row.issued + m.quantity);
      row.value += m.quantity * (m.unitCost ?? 0);
    } else {
      row.returned = roundQty(row.returned + m.quantity);
      row.value -= m.quantity * (m.unitCost ?? 0);
    }
    bySite.set(m.siteId, row);
  }
  const siteRows = [...bySite.entries()].map(([siteId, r]) => ({ siteId, ...r, net: roundQty(r.issued - r.returned) })).sort((a, b) => b.net - a.net);
  const maxNet = Math.max(1, ...siteRows.map((r) => r.net));

  const exportCsv = () =>
    downloadCsv(
      `movimenti-${product.sku}-${todayISO()}.csv`,
      ["Data", "Tipo", "Verso", "Quantità", "Unità", "Da → a", "Causale", "Documento", "Registrato da", ...(view.all ? ["Giacenza totale dopo"] : [])],
      [...ledger].reverse().map(({ m, balance }) => {
        const hidden = view.detailHidden(m);
        return [
          formatDateTime(m.occurredAt),
          MOVEMENT_TYPE[m.type].label,
          movementDirection(m),
          movementSign(m) * m.quantity,
          UNIT[product.unit].short,
          view.route(m),
          hidden ? "" : m.reason,
          hidden ? "" : m.documentRef,
          view.author(m),
          ...(view.all ? [balance ?? ""] : []),
        ];
      }),
    );

  const columns: Column<LedgerRow>[] = [
    { key: "date", header: "Data", sortValue: (r) => r.m.occurredAt, cell: (r) => <span className="whitespace-nowrap tabular">{formatDateTime(r.m.occurredAt)}</span> },
    { key: "type", header: "Tipo", cell: (r) => <StatusBadge def={MOVEMENT_TYPE[r.m.type]} label={MOVEMENT_TYPE[r.m.type].short} /> },
    { key: "qty", header: "Quantità", align: "right", cell: (r) => <SignedQty m={r.m} unit={product.unit} /> },
    { key: "route", header: "Da → a", cell: (r) => <span className="text-[0.8125rem]">{view.route(r.m)}</span> },
    {
      key: "reason",
      header: "Causale / documento",
      className: "hidden xl:table-cell max-w-56",
      headerClassName: "hidden xl:table-cell",
      cell: (r) => <span className={view.detailHidden(r.m) ? "text-xs text-muted-foreground italic" : "line-clamp-2 text-xs text-muted-foreground"}>{view.detail(r.m)}</span>,
    },
    { key: "user", header: "Registrato da", className: "hidden lg:table-cell", headerClassName: "hidden lg:table-cell", cell: (r) => <span className="text-[0.8125rem] whitespace-nowrap">{view.author(r.m)}</span> },
    ...(view.all
      ? [{ key: "balance", header: "Totale dopo", align: "right" as const, cell: (r: LedgerRow) => <span className="font-medium whitespace-nowrap text-navy">{formatQty(r.balance ?? 0, product.unit)}</span> }]
      : []),
  ];

  // Azioni: 1 primaria + 1 secondaria visibili, il resto nel menu ⋯.
  const manage = can("inventory.manage");
  const move = manage && product.active;
  const unload = can("inventory.unload") && product.active;
  const consumption = (trigger: React.ReactNode) => <ConsumptionDialog defaultProductId={product.id} trigger={trigger} />;
  const reorderButton = action && (
    <Button asChild variant="outline">
      <Link href={action.href}>{action.kind === "ordine" ? <ShoppingCart /> : <ClipboardPlus />} {action.label}</Link>
    </Button>
  );

  let actions: React.ReactNode = undefined;
  if (move) {
    // Su smartphone restano "Registra movimento" e il menu ⋯ (Modifica passa nel menu); il riordino è già nell'avviso di scorta.
    actions = (
      <>
        <ProductDialog product={product} trigger={<Button variant="outline" className="hidden sm:inline-flex"><Pencil /> Modifica</Button>} />
        <OperationDialog defaultProductId={product.id} trigger={<Button><ArrowLeftRight /> Registra operazione</Button>} />
        <MoreActions label="Altre azioni sull'articolo">
          <ProductDialog product={product} trigger={<DropdownMenuItem onSelect={keepMenu} className="sm:hidden"><Pencil /> Modifica articolo</DropdownMenuItem>} />
          {action && (
            <DropdownMenuItem asChild>
              <Link href={action.href}><ShoppingCart /> {action.label}</Link>
            </DropdownMenuItem>
          )}
          {selectableWarehouses(db).length > 1 && (
            <OperationDialog defaultProductId={product.id} defaultKind="trasferimento" title="Trasferimento tra magazzini" trigger={<DropdownMenuItem onSelect={keepMenu}><ArrowLeftRight /> Trasferisci tra magazzini</DropdownMenuItem>} />
          )}
          <OperationDialog defaultProductId={product.id} defaultKind="rettifica" title="Rettifica inventario" trigger={<DropdownMenuItem onSelect={keepMenu}><Scale /> Rettifica inventario</DropdownMenuItem>} />
          {unload && consumption(<DropdownMenuItem onSelect={keepMenu}><PackageMinus /> Registra consumo</DropdownMenuItem>)}
        </MoreActions>
      </>
    );
  } else if (manage) {
    actions = <ProductDialog product={product} trigger={<Button variant="outline"><Pencil /> Modifica</Button>} />;
  } else if (unload || (action && !low)) {
    // Sotto scorta il pulsante "Richiedi materiale" è già nell'avviso: niente doppione nell'intestazione.
    actions = (
      <>
        {unload && consumption(<Button><PackageMinus /> Registra consumo</Button>)}
        {!low && reorderButton}
      </>
    );
  }

  // Giacenza: totale + un indicatore per magazzino + impegni e arrivi (+ valore per chi vede i costi).
  const stripItems = (showLow ? 1 : 0) + db.warehouses.filter((w) => isPermanentWarehouse(w)).length + (db.warehouses.some((w) => !isPermanentWarehouse(w)) ? 1 : 0) + (can("requests.view") ? 1 : 0) + (showOrders ? 1 : 0) + (showMoney ? 1 : 0);
  const stripCols = Math.min(6, Math.max(2, stripItems)) as 2 | 3 | 4 | 5 | 6;
  const shortage = roundQty(Math.max(0, product.minStock - total));

  return (
    <>
      <PageHeader
        back={{ href: backHref, label: "Magazzino" }}
        title={product.name}
        meta={
          <>
            {showLow && <StockLevelBadge level={level} />}
            <Mono>{product.sku}</Mono>
            <span className="text-muted-foreground">{PRODUCT_CATEGORY[product.category]}</span>
          </>
        }
        actions={actions}
      />

      {low && (
        <InlineNote
          tone={level === "esaurito" ? "danger" : "warning"}
          icon={level === "esaurito" ? PackageX : AlertTriangle}
          className="mb-4 md:mb-6"
          title={level === "esaurito" ? "Articolo esaurito" : `Sotto scorta: mancano ${formatQty(shortage, product.unit)} per arrivare al minimo`}
          action={
            action && (
              <Button asChild size="sm">
                <Link href={action.href}>{action.label}</Link>
              </Button>
            )
          }
        >
          {showOrders
            ? `${incoming > 0 ? `In arrivo ${formatQty(incoming, product.unit)} con ordini aperti` : "Nessun ordine aperto per questo articolo"}${committed > 0 ? `; ${formatQty(committed, product.unit)} già promessi ai cantieri` : ""}. L'ordine si prepara in bozza: lo confermi tu prima dell'invio.`
            : action
              ? "Se serve ai tuoi cantieri, chiedi il materiale: la richiesta arriva al titolare, che decide se ordinarlo."
              : "La scorta minima è sotto controllo del titolare."}
        </InlineNote>
      )}

      <KpiStrip cols={stripCols} label="Giacenza dell'articolo">
        {showLow && (
          <KpiStripItem
            label="Nei magazzini fissi"
            value={formatQty(total, product.unit)}
            tone={level === "esaurito" ? "danger" : low ? "warning" : undefined}
            hint={`Scorta minima ${formatQty(product.minStock, product.unit)}`}
            emphasis={low}
          />
        )}
        {db.warehouses.filter((w) => isPermanentWarehouse(w)).map((w) => (
          <KpiStripItem key={w.id} label={w.name} value={formatQty(stockFromIndex(index, product.id, w.id), product.unit)} hint={w.isMain ? "Magazzino principale" : undefined} />
        ))}
        {db.warehouses.some((w) => !isPermanentWarehouse(w)) && (
          <KpiStripItem label="In affidamento" value={formatQty(entrustedStock(db, index, product.id), product.unit)} hint="Furgoni, squadre e magazzini di cantiere" />
        )}
        {can("requests.view") && (
          // «Libera» (giacenza meno tutto il materiale promesso) solo per chi vede le richieste di tutti i cantieri:
          // con i soli cantieri propri sarebbe sovrastimata, e con tutti rivelerebbe le richieste degli altri.
          <KpiStripItem
            label={visible ? "Da consegnare ai tuoi cantieri" : "Da consegnare ai cantieri"}
            value={formatQty(committed, product.unit)}
            hint={
              committed === 0
                ? "Nessuna richiesta approvata aperta"
                : visible
                  ? "Richieste approvate non ancora consegnate"
                  : total - committed >= 0
                    ? `Libera: ${formatQty(roundQty(total - committed), product.unit)}`
                    : `Libera: nessuna, mancano ${formatQty(roundQty(committed - total), product.unit)}`
            }
            tone={committed > total ? "danger" : undefined}
          />
        )}
        {showOrders && <KpiStripItem label="In arrivo dagli ordini" value={formatQty(incoming, product.unit)} hint={orderLines.length ? `${orderLines.length} ${orderLines.length === 1 ? "ordine aperto" : "ordini aperti"}` : "Nessun ordine aperto"} />}
        {showMoney && <KpiStripItem label="Valore giacenza" value={formatCurrency(product.unitCost === null ? null : stockFromIndex(index, product.id) * product.unitCost)} hint="A costo unitario" />}
      </KpiStrip>

      {/* Lo storico movimenti ha molte colonne: affiancato alla scheda solo da 1536px, sotto resta a tutta larghezza. */}
      <div className="grid grid-cols-1 gap-4 2xl:grid-cols-3">
        <div className="min-w-0 space-y-4 2xl:col-span-2">
          <SectionCard
            title={`Movimenti (${ledger.length})`}
            description={
              view.all
                ? "Il «Totale dopo» è la giacenza dell'impresa dopo ogni movimento: i trasferimenti non la cambiano."
                : "Movimenti interni del magazzino e dei tuoi cantieri. La giacenza in alto è quella dell'impresa."
            }
            action={
              <Button variant="ghost" size="sm" onClick={exportCsv} disabled={ledger.length === 0}>
                <Download /> Esporta CSV
              </Button>
            }
            contentClassName="p-0"
          >
            {ledger.length === 0 ? (
              <EmptyState compact title="Nessun movimento registrato" description={move ? "Registra un carico iniziale o un acquisto per inserire la giacenza." : "La giacenza comparirà dopo il primo carico."} />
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
                    <p className="text-xs text-muted-foreground">{view.route(r.m)}</p>
                    <p className="text-xs text-muted-foreground tabular">
                      {formatDateTime(r.m.occurredAt)}
                      {r.balance !== null && ` · totale dopo ${formatQty(r.balance, product.unit)}`}
                    </p>
                  </div>
                )}
              />
            )}
          </SectionCard>
        </div>

        <div className="grid min-w-0 content-start gap-4 lg:grid-cols-2 2xl:grid-cols-1">
          <SectionCard title="Scheda articolo">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-3 lg:grid-cols-2">
              <InfoItem label="Unità di misura">{UNIT[product.unit].label}</InfoItem>
              {showLow && <InfoItem label="Scorta minima">{formatQty(product.minStock, product.unit)}</InfoItem>}
              {showMoney && <InfoItem label="Costo unitario">{formatCurrency(product.unitCost)}</InfoItem>}
              <InfoItem label="Categoria">{classification || "Senza categoria"}</InfoItem>
              <InfoItem label="Dove si trova" className="col-span-2 md:col-span-1 lg:col-span-2">
                {locationPaths.length ? (
                  <span className="block space-y-0.5">{locationPaths.map((path) => <span key={path} className="block">{path}</span>)}</span>
                ) : (
                  "—"
                )}
              </InfoItem>
              {product.location && <InfoItem label={PRODUCT_LEGACY_LOCATION_LABEL}>{product.location}</InfoItem>}
              {/* Il fornitore è un dato degli acquisti: solo per chi gestisce i fornitori. */}
              {can("suppliers.manage") && (
                <InfoItem label="Fornitore abituale" className="col-span-2 md:col-span-1 lg:col-span-2">
                  {supplier ? (
                    <Link href={`/fornitori/${supplier.id}`} className="text-navy underline-offset-2 hover:underline">
                      {supplier.name}
                    </Link>
                  ) : (
                    "—"
                  )}
                </InfoItem>
              )}
              {product.description && (
                <InfoItem label="Descrizione" className="col-span-full">
                  <span className="font-normal">{product.description}</span>
                </InfoItem>
              )}
            </dl>
          </SectionCard>

          {can("requests.view") && (
            <SectionCard
              title="Richieste aperte"
              description={visible ? "Dei tuoi cantieri: in attesa di approvazione o da consegnare." : "In attesa di approvazione o approvate e da consegnare."}
              contentClassName="p-0"
            >
              {requestLines.length === 0 ? (
                <EmptyState compact title="Nessuna richiesta aperta per questo articolo" />
              ) : (
                <ListGroup label="Richieste aperte per l'articolo">
                  {requestLines.map((l) => (
                    <ListRow
                      key={l.item.id}
                      href={`/richieste/${l.request.id}`}
                      title={`${l.request.number} · ${db.sites.find((s) => s.id === l.request.siteId)?.name ?? "Cantiere"}`}
                      meta={`${l.stage === "da_approvare" ? "Richiesti" : "Da consegnare"} ${formatQty(l.quantity, product.unit)} · serve entro il ${formatDate(l.request.neededBy)}`}
                      trailing={<StatusBadge def={REQUEST_STATUS[l.request.status]} />}
                    />
                  ))}
                </ListGroup>
              )}
            </SectionCard>
          )}

          {showOrders && (
            <SectionCard title="Ordini in arrivo" description="Quantità ordinate e non ancora ricevute." contentClassName="p-0">
              {orderLines.length === 0 ? (
                <EmptyState compact title="Nessun ordine aperto per questo articolo" />
              ) : (
                <ListGroup label="Ordini in arrivo per l'articolo">
                  {orderLines.map((l) => (
                    <ListRow
                      key={l.item.id}
                      href={`/acquisti/${l.order.id}`}
                      title={`${l.order.number} · ${db.suppliers.find((s) => s.id === l.order.supplierId)?.name ?? "Fornitore"}`}
                      meta={`Da ricevere ${formatQty(l.quantity, product.unit)} · consegna prevista il ${formatDate(l.order.expectedDate)}`}
                      trailing={<StatusBadge def={ORDER_STATUS[l.order.status]} />}
                    />
                  ))}
                </ListGroup>
              )}
            </SectionCard>
          )}

          <SectionCard title="Consumi per cantiere" description={visible ? "Nei tuoi cantieri, scarichi al netto dei resi." : "Scarichi al netto dei resi, dal primo movimento."} contentClassName="p-0">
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
