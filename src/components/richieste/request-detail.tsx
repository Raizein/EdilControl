"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Ban, Check, CircleSlash, CircleX, Pencil, ShoppingCart, TriangleAlert, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/shared/page-header";
import { MoreActions } from "@/components/shared/more-actions";
import { StickyActionBar } from "@/components/shared/sticky-action-bar";
import { SectionCard, InfoItem, ViewAllLink } from "@/components/shared/section-card";
import { InlineNote } from "@/components/shared/inline-note";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { ClosuresCard, CloseResidualDialog } from "@/components/shared/close-residual-dialog";
import { AccessDenied, Mono, NotFoundState, ProgressBar } from "@/components/shared/misc";
import { cancelRequest, closeRequestResidual } from "@/features/procurement/requests";
import { ORDER_AWAITING_RECEIPT, REQUEST_AWAITING_DELIVERY, REQUEST_CLOSABLE, requestItemResidual, stockFromIndex, stockIndexOf } from "@/lib/domain/inventory";
import { userName } from "@/lib/domain/core";
import { canAccessSite } from "@/lib/permissions";
import { useActions, useCurrentUser, useDb, usePermission } from "@/store/hooks";
import { ORDER_STATUS, PRIORITY, REQUEST_STATUS } from "@/config/labels";
import { isPastDate } from "@/lib/utils/dates";
import { formatDate, formatDateTime, formatQty } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import { ApproveRequestDialog, DeliverRequestDialog, OrderFromRequestDialog, RejectRequestDialog } from "./request-dialogs";
import { deliveryProgress } from "./requests-list";

/** Celle delle tabelle di dettaglio (stesso aspetto di DataTable, allineate al titolo della sezione). */
const TH = "h-10 px-3 text-left text-xs font-semibold whitespace-nowrap text-muted-foreground-strong first:pl-4 last:pr-4 md:first:pl-5 md:last:pr-5";
const TD = "px-3 py-2.5 align-middle first:pl-4 last:pr-4 md:first:pl-5 md:last:pr-5";

/** Giacenza insufficiente per il residuo da consegnare: colore + icona + testo per i lettori di schermo. */
function StockShortage({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 font-medium text-danger">
      <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
      {children}
      <span className="sr-only"> (giacenza insufficiente per la quantità da consegnare)</span>
    </span>
  );
}

export function RequestDetail({ id }: { id: string }) {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const { run } = useActions();
  const now = useMemo(() => new Date(), []);
  const index = useMemo(() => stockIndexOf({ movements: db.movements, stockLevels: db.stockLevels }), [db.movements, db.stockLevels]);

  const request = db.materialRequests.find((r) => r.id === id);
  if (!request) return <NotFoundState what="Richiesta" backHref="/richieste" backLabel="Torna alle richieste" />;
  if (!can("requests.view")) return <AccessDenied message="Non hai accesso a questa richiesta." />;
  if (!canAccessSite(db, user, request.siteId)) return <AccessDenied title="Fuori dai tuoi cantieri" message="La richiesta è di un cantiere che non segui." />;

  const site = db.sites.find((s) => s.id === request.siteId);
  const order = request.purchaseOrderId ? db.purchaseOrders.find((o) => o.id === request.purchaseOrderId) : null;
  const open = request.status === "in_attesa" || REQUEST_AWAITING_DELIVERY.includes(request.status);
  const late = open && isPastDate(request.neededBy, now);
  // Giacenza solo per chi approva (titolare): il capocantiere vede soltanto i propri magazzini, non il confronto con il totale.
  const showStock = can("requests.approve");
  const canApprove = can("requests.approve") && request.status === "in_attesa";
  const canDeliver = can("requests.deliver") && REQUEST_AWAITING_DELIVERY.includes(request.status);
  const canOrder = can("orders.manage") && !request.purchaseOrderId && ["approvata", "parzialmente_consegnata"].includes(request.status);
  const canEdit = (user.role === "admin" || request.requesterId === user.id) && request.status === "in_attesa";
  const canCancel = (user.role === "admin" || request.requesterId === user.id) && request.deliveries.length === 0 && ["in_attesa", "approvata"].includes(request.status);
  // Chiusura del residuo: dopo una consegna parziale, dal richiedente o dal titolare (stessa regola del servizio).
  const residualLines = request.items.filter((it) => requestItemResidual(it) > 0);
  const canClose =
    (request.requesterId === user.id || can("requests.approve")) && REQUEST_CLOSABLE.includes(request.status) && residualLines.length > 0;
  const closures = request.closures ?? [];
  const orderOpen = Boolean(order && (order.status === "bozza" || ORDER_AWAITING_RECEIPT.includes(order.status)));

  // Azioni per fase: una principale (approvare o consegnare), al massimo una secondaria, il resto nel menu ⋯.
  const hasPrimary = canApprove || canDeliver;
  const editInMenu = canEdit && canApprove;
  // Senza altre azioni (es. il capocantiere su una consegna parziale) la chiusura è il pulsante visibile.
  const closeAsButton = canClose && !hasPrimary && !canOrder && !canEdit;
  const closeInMenu = canClose && !closeAsButton;
  const hasMenu = editInMenu || canCancel || closeInMenu;
  const hasActions = hasPrimary || canOrder || canEdit || closeAsButton || hasMenu;
  const editLink = (
    <Link href={`/richieste/${request.id}/modifica`}>
      <Pencil /> Modifica
    </Link>
  );
  const closeDialog = (trigger: React.ReactNode) => (
    <CloseResidualDialog
      trigger={trigger}
      title={`Chiudi il residuo di ${request.number}`}
      description="Le righe scelte non saranno più da consegnare. Le quantità già consegnate, il magazzino e lo storico restano come sono. L'operazione non si può annullare."
      lines={residualLines.map((it) => {
        const p = db.products.find((x) => x.id === it.productId);
        const fmt = (v: number) => (p ? formatQty(v, p.unit) : String(v));
        return { id: it.id, name: p?.name ?? "Prodotto", residual: fmt(requestItemResidual(it)), progress: `consegnati ${fmt(it.quantityDelivered)} di ${fmt(it.quantityApproved ?? 0)}` };
      })}
      note={
        order && orderOpen ? (
          <InlineNote tone="warning" icon={ShoppingCart}>
            L&apos;ordine al fornitore <Mono>{order.number}</Mono> collegato a questa richiesta resta aperto: chiudere il residuo non lo modifica.
          </InlineNote>
        ) : undefined
      }
      onConfirm={(input) => run(closeRequestResidual, { id: request.id, ...input }, { success: `Residuo della richiesta ${request.number} chiuso` }).ok}
    />
  );

  return (
    <>
      <PageHeader
        back={{ href: "/richieste", label: "Richieste materiali" }}
        title={`Richiesta ${request.number}`}
        meta={
          <>
            <StatusBadge def={REQUEST_STATUS[request.status]} />
            <StatusBadge def={PRIORITY[request.priority]} dot={false} />
            <span className="text-muted-foreground">
              {site ? (
                <Link href={`/cantieri/${site.id}`} className="underline-offset-2 hover:text-navy hover:underline">
                  {site.name}
                </Link>
              ) : (
                "—"
              )}{" "}
              · {userName(db, request.requesterId)}
            </span>
          </>
        }
        actions={
          hasActions && (
            <>
              {canApprove ? (
                <RejectRequestDialog request={request} />
              ) : canOrder ? (
                <OrderFromRequestDialog request={request} />
              ) : canEdit ? (
                <Button variant="outline" asChild>
                  {editLink}
                </Button>
              ) : (
                closeAsButton &&
                closeDialog(
                  <Button variant="outline">
                    <CircleSlash /> Chiudi residuo
                  </Button>,
                )
              )}
              {hasPrimary && (
                <StickyActionBar>
                  {canApprove ? (
                    <ApproveRequestDialog
                      request={request}
                      trigger={
                        <Button className="flex-1">
                          <Check /> Approva richiesta
                        </Button>
                      }
                    />
                  ) : (
                    <DeliverRequestDialog
                      request={request}
                      trigger={
                        <Button className="flex-1">
                          <Truck /> Registra consegna
                        </Button>
                      }
                    />
                  )}
                </StickyActionBar>
              )}
              {hasMenu && (
                <MoreActions>
                  {editInMenu && <DropdownMenuItem asChild>{editLink}</DropdownMenuItem>}
                  {closeInMenu &&
                    closeDialog(
                      <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                        <CircleSlash /> Chiudi residuo
                      </DropdownMenuItem>,
                    )}
                  {editInMenu && canCancel && <DropdownMenuSeparator />}
                  {canCancel && (
                    <ConfirmDialog
                      trigger={
                        <DropdownMenuItem variant="destructive" onSelect={(e) => e.preventDefault()}>
                          <Ban /> Annulla richiesta
                        </DropdownMenuItem>
                      }
                      title="Annullare la richiesta?"
                      description="La richiesta non potrà più essere approvata né consegnata."
                      confirmLabel="Annulla richiesta"
                      destructive
                      onConfirm={() => run(cancelRequest, { id: request.id }, { success: "Richiesta annullata" }).ok}
                    />
                  )}
                </MoreActions>
              )}
            </>
          )
        }
      />

      <div className={cn("space-y-4 md:space-y-6", hasPrimary && "pb-20 lg:pb-0")}>
        {request.status === "rifiutata" && request.rejectionReason && (
          <InlineNote tone="danger" icon={CircleX} title="Richiesta rifiutata">
            {request.rejectionReason}
          </InlineNote>
        )}
        {closures.length > 0 && (
          <InlineNote tone="neutral" icon={CircleSlash} title={request.status === "chiusa" ? "Richiesta chiusa senza consegna completa" : "Residuo chiuso su alcune righe"}>
            Le quantità chiuse non saranno più consegnate. Consegne, scarichi di magazzino e storico restano invariati.
          </InlineNote>
        )}
        {request.status === "approvata" && (
          <InlineNote tone="info">
            Richiesta approvata: il materiale non è ancora stato scaricato dal magazzino. La giacenza cambierà solo quando verrà registrata la consegna.
          </InlineNote>
        )}

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <div className="grid min-w-0 grid-cols-1 content-start gap-4 xl:col-span-2">
            <SectionCard
              title="Materiali"
              description={`Consegnato ${Math.round(deliveryProgress(request))}% di quanto ${request.items.some((it) => it.quantityApproved !== null) ? "approvato" : "richiesto"}`}
              contentClassName="p-0"
            >
              <div className="hidden md:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-surface-subtle/80">
                      <th scope="col" className={TH}>Prodotto</th>
                      <th scope="col" className={cn(TH, "text-right")}>Richiesti</th>
                      <th scope="col" className={cn(TH, "text-right")}>Approvati</th>
                      <th scope="col" className={cn(TH, "text-right")}>Consegnati</th>
                      {closures.length > 0 && <th scope="col" className={cn(TH, "text-right")}>Chiusi</th>}
                      <th scope="col" className={cn(TH, "text-right")}>Da consegnare</th>
                      <th scope="col" className={TH}>Avanzamento</th>
                      {showStock && <th scope="col" className={cn(TH, "text-right")}>In magazzino</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {request.items.map((it) => {
                      const p = db.products.find((x) => x.id === it.productId);
                      const target = it.quantityApproved ?? it.quantityRequested;
                      const pct = target > 0 ? (it.quantityDelivered / target) * 100 : 0;
                      const residual = requestItemResidual(it);
                      const stock = stockFromIndex(index, it.productId);
                      const fmt = (v: number) => (p ? formatQty(v, p.unit) : String(v));
                      return (
                        <tr key={it.id} className="border-b border-border/70 last:border-0">
                          <td className={TD}>
                            {p ? (
                              <Link href={`/magazzino/${p.id}`} className="font-medium text-navy underline-offset-2 hover:underline">
                                {p.name}
                              </Link>
                            ) : (
                              "—"
                            )}
                            <p className="text-xs text-muted-foreground">
                              {p?.sku}
                              {it.note ? ` · ${it.note}` : ""}
                            </p>
                          </td>
                          <td className={cn(TD, "text-right whitespace-nowrap tabular")}>{fmt(it.quantityRequested)}</td>
                          <td className={cn(TD, "text-right whitespace-nowrap tabular")}>
                            {it.quantityApproved === null ? <span className="text-muted-foreground">—</span> : fmt(it.quantityApproved)}
                          </td>
                          <td className={cn(TD, "text-right font-medium whitespace-nowrap tabular")}>{fmt(it.quantityDelivered)}</td>
                          {closures.length > 0 && (
                            <td className={cn(TD, "text-right whitespace-nowrap tabular", !it.quantityClosed && "text-muted-foreground")}>
                              {it.quantityClosed ? fmt(it.quantityClosed) : "—"}
                            </td>
                          )}
                          <td className={cn(TD, "text-right whitespace-nowrap tabular", residual <= 0 && "text-muted-foreground")}>
                            {it.quantityApproved === null ? "—" : fmt(residual)}
                          </td>
                          <td className={TD}>
                            <ProgressBar value={pct} tone={pct >= 100 ? "success" : "navy"} className="w-20" label={`Consegnato ${p?.name ?? ""}`.trim()} />
                          </td>
                          {showStock && (
                            <td className={cn(TD, "text-right whitespace-nowrap tabular", !(open && residual > stock) && "text-muted-foreground")}>
                              {open && residual > stock ? <StockShortage>{fmt(stock)}</StockShortage> : fmt(stock)}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <ul className="divide-y md:hidden">
                {request.items.map((it) => {
                  const p = db.products.find((x) => x.id === it.productId);
                  const target = it.quantityApproved ?? it.quantityRequested;
                  const pct = target > 0 ? (it.quantityDelivered / target) * 100 : 0;
                  const residual = requestItemResidual(it);
                  const stock = stockFromIndex(index, it.productId);
                  const fmt = (v: number) => (p ? formatQty(v, p.unit) : String(v));
                  const sub = [p?.sku, it.note].filter(Boolean).join(" · ");
                  return (
                    <li key={it.id} className="px-4 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          {p ? (
                            <Link href={`/magazzino/${p.id}`} className="text-sm font-medium text-navy underline-offset-2 hover:underline">
                              {p.name}
                            </Link>
                          ) : (
                            <p className="text-sm font-medium">—</p>
                          )}
                          {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
                        </div>
                        <span className="shrink-0 text-xs font-medium tabular">{Math.round(pct)}%</span>
                      </div>
                      <ProgressBar value={pct} tone={pct >= 100 ? "success" : "navy"} className="mt-2" label={`Consegnato ${p?.name ?? ""}`.trim()} />
                      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
                        <div className="flex justify-between gap-2">
                          <dt className="text-muted-foreground">Richiesti</dt>
                          <dd className="tabular">{fmt(it.quantityRequested)}</dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-muted-foreground">Approvati</dt>
                          <dd className="tabular">{it.quantityApproved === null ? "—" : fmt(it.quantityApproved)}</dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-muted-foreground">Consegnati</dt>
                          <dd className="font-medium tabular">{fmt(it.quantityDelivered)}</dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-muted-foreground">Da consegnare</dt>
                          <dd className="tabular">{it.quantityApproved === null ? "—" : fmt(residual)}</dd>
                        </div>
                        {(it.quantityClosed ?? 0) > 0 && (
                          <div className="flex justify-between gap-2">
                            <dt className="text-muted-foreground">Chiusi</dt>
                            <dd className="tabular">{fmt(it.quantityClosed ?? 0)}</dd>
                          </div>
                        )}
                        {showStock && (
                          <div className="flex justify-between gap-2">
                            <dt className="text-muted-foreground">In magazzino</dt>
                            <dd className="tabular">{open && residual > stock ? <StockShortage>{fmt(stock)}</StockShortage> : fmt(stock)}</dd>
                          </div>
                        )}
                      </dl>
                    </li>
                  );
                })}
              </ul>
            </SectionCard>

            <SectionCard title={`Consegne registrate (${request.deliveries.length})`} contentClassName="p-0">
              {request.deliveries.length === 0 ? (
                <EmptyState compact title="Nessuna consegna" description={open ? "Il materiale sarà scaricato dal magazzino quando registrerai la consegna." : undefined} />
              ) : (
                <ul className="divide-y">
                  {[...request.deliveries].reverse().map((d) => (
                    <li key={d.id} className="px-4 py-3 md:px-5">
                      <p className="text-sm font-medium">
                        {formatDateTime(d.date)} · da {db.warehouses.find((w) => w.id === d.warehouseId)?.name ?? "magazzino"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Registrata da {userName(db, d.userId)}
                        {d.note ? ` · ${d.note}` : ""}
                      </p>
                      <ul className="mt-2 grid grid-cols-1 gap-1 border-l-2 pl-3">
                        {d.lines.map((l) => {
                          const it = request.items.find((x) => x.id === l.itemId);
                          const p = db.products.find((x) => x.id === it?.productId);
                          return (
                            <li key={l.itemId} className="flex justify-between gap-3 text-xs">
                              <span className="min-w-0 truncate">{p?.name}</span>
                              <span className="shrink-0 font-medium tabular">{p ? formatQty(l.quantity, p.unit) : l.quantity} · scarico registrato</span>
                            </li>
                          );
                        })}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>

            {closures.length > 0 && <ClosuresCard closures={closures} items={request.items} />}
          </div>

          <div className="grid min-w-0 grid-cols-1 content-start gap-4">
            <SectionCard title="Dettagli">
              <dl className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-4 xl:grid-cols-2">
                <InfoItem label="Data richiesta">{formatDate(request.requestDate)}</InfoItem>
                <InfoItem label="Serve entro">
                  {late ? (
                    <span className="inline-flex items-center gap-1 text-danger">
                      <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
                      {formatDate(request.neededBy)} (in ritardo)
                    </span>
                  ) : (
                    formatDate(request.neededBy)
                  )}
                </InfoItem>
                <InfoItem label="Cantiere">{site?.name ?? "—"}</InfoItem>
                <InfoItem label="Richiedente">{userName(db, request.requesterId)}</InfoItem>
                {request.notes && (
                  <InfoItem label="Note" className="col-span-2 md:col-span-4 xl:col-span-2">
                    <span className="font-normal">{request.notes}</span>
                  </InfoItem>
                )}
              </dl>
              {order && (
                <div className="mt-4 flex items-center justify-between gap-3 rounded-md border bg-surface-subtle py-1.5 pr-1.5 pl-3 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <ShoppingCart className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="truncate">
                      Ordine <Mono>{order.number}</Mono>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <StatusBadge def={ORDER_STATUS[order.status]} />
                    {can("orders.manage") && <ViewAllLink href={`/acquisti/${order.id}`} label="Apri" />}
                  </span>
                </div>
              )}
            </SectionCard>
            <SectionCard title="Storico" contentClassName="p-0">
              <ol className="divide-y">
                {[...request.history].reverse().map((h, i) => (
                  <li key={`${h.at}-${i}`} className="px-4 py-2.5 md:px-5">
                    <p className="text-sm">{h.label}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(h.at)} · {userName(db, h.userId)}
                    </p>
                  </li>
                ))}
              </ol>
            </SectionCard>
          </div>
        </div>
      </div>
    </>
  );
}
