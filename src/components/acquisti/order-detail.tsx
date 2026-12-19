"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Ban, CheckCircle2, ChevronRight, CircleSlash, ClipboardList, Pencil, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/shared/page-header";
import { MoreActions } from "@/components/shared/more-actions";
import { InlineNote } from "@/components/shared/inline-note";
import { SectionCard, InfoItem } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { ClosuresCard, CloseResidualDialog } from "@/components/shared/close-residual-dialog";
import { AccessDenied, Mono, NotFoundState, ProgressBar } from "@/components/shared/misc";
import { closeOrderResidual, orderOpenValue, orderTotal, setOrderStatus } from "@/features/procurement/orders";
import { ORDER_AWAITING_RECEIPT, ORDER_CLOSABLE, REQUEST_AWAITING_DELIVERY, orderItemResidual } from "@/lib/domain/inventory";
import { userName } from "@/lib/domain/core";
import { useActions, useDb, usePermission } from "@/store/hooks";
import { ORDER_STATUS, REQUEST_STATUS } from "@/config/labels";
import { isPastDate } from "@/lib/utils/dates";
import { formatCurrency, formatDate, formatDateTime, formatQty } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { OrderStatus } from "@/types/domain";
import { ReceiveOrderDialog } from "./receive-dialog";
import { receivedProgress } from "./orders-list";
import { DeliveryDdt } from "@/components/ddt/delivery-ddt";

const RECEIVABLE: readonly OrderStatus[] = ORDER_AWAITING_RECEIPT;
const CANCELLABLE: OrderStatus[] = ["bozza", "inviato", "confermato"];

export function OrderDetail({ id }: { id: string }) {
  const db = useDb();
  const can = usePermission();
  const { run } = useActions();
  const now = useMemo(() => new Date(), []);

  if (!can("orders.manage")) return <AccessDenied message="Gli ordini sono gestiti dal titolare." />;
  const order = db.purchaseOrders.find((o) => o.id === id);
  if (!order) return <NotFoundState what="Ordine" backHref="/acquisti" backLabel="Torna agli ordini" />;

  const supplier = db.suppliers.find((s) => s.id === order.supplierId);
  const site = order.siteId ? db.sites.find((s) => s.id === order.siteId) : null;
  const request = order.requestId ? db.materialRequests.find((r) => r.id === order.requestId) : null;
  const total = orderTotal(order);
  const open = orderOpenValue(order);
  const late = RECEIVABLE.includes(order.status) && isPastDate(order.expectedDate, now);
  const canCancel = CANCELLABLE.includes(order.status) && order.deliveries.length === 0;
  const setStatus = (status: OrderStatus, success: string) => run(setOrderStatus, { id: order.id, status }, { success }).ok;
  const lines = order.items.map((it) => {
    const p = db.products.find((x) => x.id === it.productId);
    return {
      it,
      p,
      pct: it.quantity > 0 ? (it.quantityReceived / it.quantity) * 100 : 0,
      residual: orderItemResidual(it),
      fmt: (v: number) => (p ? formatQty(v, p.unit) : String(v)),
    };
  });

  const closures = order.closures ?? [];
  const canClose = ORDER_CLOSABLE.includes(order.status) && lines.some((l) => l.residual > 0);
  const closeItem = canClose && (
    <CloseResidualDialog
      trigger={
        <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
          <CircleSlash /> Chiudi residuo
        </DropdownMenuItem>
      }
      title={`Chiudi il residuo di ${order.number}`}
      description="Le righe scelte non saranno più attese dal fornitore ed escono dal materiale in arrivo. Quantità ricevute, carichi di magazzino e storico restano come sono. L'operazione non si può annullare."
      lines={lines
        .filter((l) => l.residual > 0)
        .map((l) => ({ id: l.it.id, name: l.p?.name ?? "Prodotto", residual: l.fmt(l.residual), progress: `ricevuti ${l.fmt(l.it.quantityReceived)} di ${l.fmt(l.it.quantity)}` }))}
      note={
        request && REQUEST_AWAITING_DELIVERY.includes(request.status) ? (
          <InlineNote tone="warning" icon={ClipboardList}>
            La richiesta <Mono>{request.number}</Mono> collegata resta aperta: il cantiere attende ancora la consegna dal magazzino.
          </InlineNote>
        ) : undefined
      }
      onConfirm={(input) => run(closeOrderResidual, { id: order.id, ...input }, { success: `Residuo dell'ordine ${order.number} chiuso` }).ok}
    />
  );
  const menuActions = (canCancel || canClose) && (
    <MoreActions label="Altre azioni sull'ordine">
      {closeItem}
      {canCancel && (
        <ConfirmDialog
          trigger={
            <DropdownMenuItem variant="destructive" onSelect={(e) => e.preventDefault()}>
              <Ban /> Annulla ordine
            </DropdownMenuItem>
          }
          title="Annullare l'ordine?"
          description={`L'ordine ${order.number} passerà allo stato «Annullato» e non potrà più ricevere merce.${request ? " La richiesta collegata tornerà disponibile per un nuovo ordine o per la consegna dal magazzino." : ""} Nella demo non viene inviata alcuna comunicazione al fornitore.`}
          confirmLabel="Annulla ordine"
          destructive
          onConfirm={() => setStatus("annullato", "Ordine annullato")}
        />
      )}
    </MoreActions>
  );
  const receivable = RECEIVABLE.includes(order.status);
  const hasActions = canCancel || canClose || order.status === "bozza" || receivable;

  return (
    <>
      <PageHeader
        back={{ href: "/acquisti", label: "Acquisti e ordini" }}
        title={`Ordine ${order.number}`}
        meta={
          <>
            <StatusBadge def={ORDER_STATUS[order.status]} />
            {late && <StatusBadge label="Consegna in ritardo" tone="danger" />}
            <span className="text-muted-foreground">
              {supplier?.name ?? "—"} · <span className="tabular">{formatCurrency(total)}</span>
            </span>
          </>
        }
        actions={
          hasActions ? (
            <>
              {order.status === "bozza" && (
                <Button variant="outline" asChild>
                  <Link href={`/acquisti/${order.id}/modifica`}>
                    <Pencil /> Modifica
                  </Link>
                </Button>
              )}
              {order.status === "inviato" && (
                <ConfirmDialog
                  trigger={<Button variant="outline"><CheckCircle2 /> Conferma<span className="max-sm:hidden"> del fornitore</span></Button>}
                  title="Registrare la conferma del fornitore?"
                  description="Annota che il fornitore ha confermato l'ordine (es. per telefono o email ricevuta). Cambia solo lo stato: non muove il magazzino."
                  confirmLabel="Segna come confermato"
                  onConfirm={() => setStatus("confermato", "Conferma del fornitore registrata")}
                />
              )}
              {order.status === "bozza" && (
                <ConfirmDialog
                  trigger={<Button><Send /> Segna come inviato</Button>}
                  title="Segnare l'ordine come inviato?"
                  description="Demo: questa azione cambia solo lo stato dell'ordine in «Inviato». Al fornitore non arriva nulla (né ordine, né email, né PEC): invialo tu con i canali abituali. Dopo questo passaggio l'ordine non sarà più modificabile."
                  confirmLabel="Segna come inviato"
                  onConfirm={() => setStatus("inviato", "Ordine segnato come inviato. Al fornitore non è stato inviato nulla.")}
                />
              )}
              {receivable && <ReceiveOrderDialog order={order} />}
              {menuActions}
            </>
          ) : undefined
        }
      />

      {order.status === "bozza" && (
        <InlineNote className="mb-4 md:mb-6">
          Ordine in bozza: puoi ancora modificarlo. «Segna come inviato» cambia solo lo stato nella demo, non invia nulla al fornitore.
        </InlineNote>
      )}
      {order.status === "annullato" && (
        <InlineNote tone="neutral" icon={Ban} className="mb-4 md:mb-6">
          Ordine annullato: non è più possibile registrare ricevimenti.
        </InlineNote>
      )}
      {closures.length > 0 && (
        <InlineNote tone="neutral" icon={CircleSlash} className="mb-4 md:mb-6" title={order.status === "chiuso" ? "Ordine chiuso senza ricevimento completo" : "Residuo chiuso su alcune righe"}>
          Le quantità chiuse non sono più attese dal fornitore. Ricevimenti, carichi di magazzino e storico restano invariati.
        </InlineNote>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="min-w-0 space-y-4 xl:col-span-2">
          <SectionCard
            title="Righe ordine"
            description={`Ricevuto ${Math.round(receivedProgress(order))}%${open > 0 ? ` · da ricevere ${formatCurrency(open)}` : ""} · importi IVA esclusa, dimostrativi`}
            contentClassName="p-0"
          >
            {/* Da tablet: tabella. */}
            <div className="hidden md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-surface-subtle/80 text-left text-xs font-semibold text-muted-foreground-strong">
                    <th scope="col" className="h-10 py-2 pr-3 pl-5">Prodotto</th>
                    <th scope="col" className="h-10 px-3 py-2 text-right">Quantità</th>
                    <th scope="col" className="h-10 px-3 py-2 text-right">Prezzo unit.</th>
                    <th scope="col" className="h-10 px-3 py-2 text-right">Importo</th>
                    <th scope="col" className="h-10 px-3 py-2 text-right">Ricevuti</th>
                    <th scope="col" className="h-10 py-2 pr-5 pl-3">Avanzamento</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map(({ it, p, pct, residual, fmt }) => (
                    <tr key={it.id} className="border-b border-border/70 last:border-0">
                      <td className="py-2.5 pr-3 pl-5">
                        {p ? (
                          <Link href={`/magazzino/${p.id}`} className="font-medium text-navy underline-offset-2 hover:underline">
                            {p.name}
                          </Link>
                        ) : (
                          "—"
                        )}
                        {p && (
                          <p className="text-xs text-muted-foreground">
                            <Mono className="text-xs">{p.sku}</Mono>
                            {!p.active ? " · prodotto disattivato" : ""}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap tabular">{fmt(it.quantity)}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap tabular">{formatCurrency(it.unitPrice)}</td>
                      <td className="px-3 py-2.5 text-right font-medium whitespace-nowrap tabular">{formatCurrency(it.quantity * it.unitPrice)}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap tabular">
                        {fmt(it.quantityReceived)}
                        {residual > 0 && receivable && <p className="text-xs text-muted-foreground">da ricevere {fmt(residual)}</p>}
                        {(it.quantityClosed ?? 0) > 0 && <p className="text-xs text-muted-foreground">chiusi {fmt(it.quantityClosed ?? 0)}</p>}
                      </td>
                      <td className="py-2.5 pr-5 pl-3">
                        <ProgressBar value={pct} tone={pct >= 100 ? "success" : "navy"} className="w-20" label={`Ricevuto ${Math.round(pct)}%`} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t bg-surface-subtle/60">
                    <td className="py-2.5 pr-3 pl-5 font-semibold text-navy" colSpan={3}>
                      Totale ordine
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold whitespace-nowrap text-navy tabular">{formatCurrency(total)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Smartphone: una riga per voce, niente scorrimento orizzontale. */}
            <ul className="divide-y md:hidden">
              {lines.map(({ it, p, pct, residual, fmt }) => (
                <li key={it.id} className="px-4 py-3">
                  {p ? (
                    <Link href={`/magazzino/${p.id}`} className="text-sm font-medium text-navy underline-offset-2 hover:underline">
                      {p.name}
                    </Link>
                  ) : (
                    <p className="text-sm font-medium">—</p>
                  )}
                  {p && (
                    <p className="text-xs text-muted-foreground">
                      <Mono className="text-xs">{p.sku}</Mono>
                      {!p.active ? " · prodotto disattivato" : ""}
                    </p>
                  )}
                  <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
                    <div className="flex gap-1.5">
                      <dt className="text-muted-foreground">Quantità</dt>
                      <dd className="font-medium tabular">{fmt(it.quantity)}</dd>
                    </div>
                    <div className="flex gap-1.5">
                      <dt className="text-muted-foreground">Prezzo</dt>
                      <dd className="font-medium tabular">{formatCurrency(it.unitPrice)}</dd>
                    </div>
                    <div className="flex gap-1.5">
                      <dt className="text-muted-foreground">Importo</dt>
                      <dd className="font-semibold text-navy tabular">{formatCurrency(it.quantity * it.unitPrice)}</dd>
                    </div>
                    <div className="flex gap-1.5">
                      <dt className="text-muted-foreground">Ricevuti</dt>
                      <dd className="font-medium tabular">{fmt(it.quantityReceived)}</dd>
                    </div>
                    {(it.quantityClosed ?? 0) > 0 && (
                      <div className="flex gap-1.5">
                        <dt className="text-muted-foreground">Chiusi</dt>
                        <dd className="font-medium tabular">{fmt(it.quantityClosed ?? 0)}</dd>
                      </div>
                    )}
                  </dl>
                  <div className="mt-2 flex items-center gap-2">
                    <ProgressBar value={pct} tone={pct >= 100 ? "success" : "navy"} className="flex-1" label={`Ricevuto ${Math.round(pct)}%`} />
                    {residual > 0 && receivable && <span className="shrink-0 text-xs text-muted-foreground tabular">da ricevere {fmt(residual)}</span>}
                  </div>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between gap-3 border-t bg-surface-subtle/60 px-4 py-3 text-sm font-semibold text-navy md:hidden">
              <span>Totale ordine</span>
              <span className="tabular">{formatCurrency(total)}</span>
            </div>
          </SectionCard>

          <SectionCard title={`Ricevimenti registrati (${order.deliveries.length})`} contentClassName="p-0">
            {order.deliveries.length === 0 ? (
              <EmptyState
                compact
                title="Nessun ricevimento"
                description={receivable ? "Quando arriva la merce registra il DDT: verranno creati i carichi di magazzino." : order.status === "bozza" ? "La merce potrà essere ricevuta dopo che l'ordine è stato segnato come inviato." : undefined}
              />
            ) : (
              <ul className="divide-y">
                {[...order.deliveries].reverse().map((d) => (
                  <li key={d.id} className="px-4 py-3 md:px-5">
                    <p className="text-sm font-medium text-foreground">
                      DDT {d.ddtNumber} · in {db.warehouses.find((w) => w.id === d.warehouseId)?.name ?? "magazzino"}
                    </p>
                    {can("ddt.manage") && <DeliveryDdt deliveryId={d.id} />}
                    <p className="text-xs text-muted-foreground">
                      <span className="tabular">{formatDateTime(d.date)}</span> · registrato da {userName(db, d.userId)}
                      {d.note ? ` · ${d.note}` : ""}
                    </p>
                    <ul className="mt-1">
                      {d.lines.map((l) => {
                        const it = order.items.find((x) => x.id === l.itemId);
                        const p = db.products.find((x) => x.id === it?.productId);
                        return (
                          <li key={l.itemId} className="flex items-center justify-between gap-3 text-xs">
                            {p ? (
                              <Link href={`/magazzino/${p.id}`} className="min-w-0 truncate py-1 text-foreground underline-offset-2 hover:underline">
                                {p.name}
                              </Link>
                            ) : (
                              <span className="truncate">—</span>
                            )}
                            <span className="shrink-0 whitespace-nowrap text-muted-foreground">
                              <span className="font-medium text-foreground tabular">{p ? formatQty(l.quantity, p.unit) : l.quantity}</span> · carico registrato
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          {closures.length > 0 && <ClosuresCard closures={closures} items={order.items} />}
        </div>

        <div className="min-w-0 space-y-4">
          <SectionCard title="Dettagli">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-3 xl:grid-cols-2">
              <InfoItem label="Fornitore">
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
              <InfoItem label="Destinazione">
                {site ? (
                  <Link href={`/cantieri/${site.id}`} className="text-navy underline-offset-2 hover:underline">
                    {site.name}
                  </Link>
                ) : (
                  "Scorta di magazzino"
                )}
              </InfoItem>
              <InfoItem label="Importo">
                <span className="tabular">{formatCurrency(total)}</span>
              </InfoItem>
              <InfoItem label="Data ordine">
                <span className="tabular">{formatDate(order.orderDate)}</span>
              </InfoItem>
              <InfoItem label="Consegna prevista">
                <span className={cn("tabular", late && "text-danger")}>
                  {formatDate(order.expectedDate)}
                  {late ? " (in ritardo)" : ""}
                </span>
              </InfoItem>
              <InfoItem label="Creato da">{userName(db, order.createdBy)}</InfoItem>
              {order.notes && (
                <InfoItem label="Note" className="col-span-full">
                  <span className="font-normal">{order.notes}</span>
                </InfoItem>
              )}
            </dl>
            {request && (
              <div className="mt-4 border-t pt-4">
                <p className="text-xs text-muted-foreground">Richiesta collegata</p>
                <Link
                  href={`/richieste/${request.id}`}
                  className="-mx-2 mt-1 flex min-h-11 items-center justify-between gap-3 rounded-md px-2 outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring md:min-h-9"
                >
                  <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-navy">
                    <ClipboardList className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="truncate">Richiesta {request.number}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <StatusBadge def={REQUEST_STATUS[request.status]} />
                    <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                  </span>
                </Link>
                <p className="mt-1 text-xs text-muted-foreground">La merce ricevuta viene caricata in magazzino; la consegna al cantiere si registra poi dalla richiesta.</p>
              </div>
            )}
          </SectionCard>
          <SectionCard title="Storico" contentClassName="p-0">
            <ol className="divide-y">
              {[...order.history].reverse().map((h, i) => (
                <li key={`${h.at}-${i}`} className="px-4 py-2.5 md:px-5">
                  <p className="text-sm text-foreground">{h.label}</p>
                  <p className="text-xs text-muted-foreground">
                    <span className="tabular">{formatDateTime(h.at)}</span> · {userName(db, h.userId)}
                  </p>
                </li>
              ))}
            </ol>
          </SectionCard>
        </div>
      </div>
    </>
  );
}
