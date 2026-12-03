"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Ban, CheckCircle2, ClipboardList, Pencil, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard, InfoItem } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { AccessDenied, Mono, NotFoundState, ProgressBar } from "@/components/shared/misc";
import { orderOpenValue, orderTotal, setOrderStatus } from "@/features/procurement/orders";
import { roundQty, userName } from "@/lib/domain/core";
import { useActions, useDb, usePermission } from "@/store/hooks";
import { ORDER_STATUS, REQUEST_STATUS } from "@/config/labels";
import { isPastDate } from "@/lib/utils/dates";
import { formatCurrency, formatDate, formatDateTime, formatQty } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { OrderStatus } from "@/types/domain";
import { ReceiveOrderDialog } from "./receive-dialog";
import { receivedProgress } from "./orders-list";

const RECEIVABLE: OrderStatus[] = ["inviato", "confermato", "parzialmente_consegnato"];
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

  return (
    <>
      <PageHeader
        back={{ href: "/acquisti", label: "Acquisti e ordini" }}
        title={`Ordine ${order.number}`}
        meta={
          <>
            <StatusBadge def={ORDER_STATUS[order.status]} />
            <span className="text-xs text-muted-foreground">
              {supplier?.name ?? "—"} · {formatCurrency(total)}
            </span>
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {canCancel && (
              <ConfirmDialog
                trigger={<Button variant="ghost"><Ban /> Annulla ordine</Button>}
                title="Annullare l'ordine?"
                description={`L'ordine ${order.number} passerà allo stato "Annullato" e non potrà più ricevere merce.${request ? " La richiesta collegata tornerà disponibile per un nuovo ordine o per la consegna dal magazzino." : ""} Nella demo non viene inviata alcuna comunicazione al fornitore.`}
                confirmLabel="Annulla ordine"
                destructive
                onConfirm={() => setStatus("annullato", "Ordine annullato")}
              />
            )}
            {order.status === "bozza" && (
              <Button variant="outline" asChild>
                <Link href={`/acquisti/${order.id}/modifica`}><Pencil /> Modifica</Link>
              </Button>
            )}
            {order.status === "bozza" && (
              <ConfirmDialog
                trigger={<Button><Send /> Segna come inviato</Button>}
                title="Segnare l'ordine come inviato?"
                description="Demo: questa azione cambia solo lo stato dell'ordine in “Inviato”. Nessun ordine, email o PEC viene inviato al fornitore: l'invio va fatto con i vostri canali abituali. Dopo questo passaggio l'ordine non sarà più modificabile."
                confirmLabel="Cambia stato in Inviato"
                onConfirm={() => setStatus("inviato", "Stato aggiornato: inviato (demo, nessun invio reale)")}
              />
            )}
            {order.status === "inviato" && (
              <ConfirmDialog
                trigger={<Button variant="outline"><CheckCircle2 /> Conferma del fornitore</Button>}
                title="Registrare la conferma del fornitore?"
                description="Annota che il fornitore ha confermato l'ordine (es. per telefono o email ricevuta). Cambia solo lo stato: non muove il magazzino."
                confirmLabel="Segna come confermato"
                onConfirm={() => setStatus("confermato", "Conferma del fornitore registrata")}
              />
            )}
            {RECEIVABLE.includes(order.status) && <ReceiveOrderDialog order={order} />}
          </div>
        }
      />

      {order.status === "bozza" && (
        <div className="mb-4 rounded-lg border border-info/30 bg-info-soft p-3 text-sm text-info">
          Ordine in bozza: puoi ancora modificarlo. “Segna come inviato” cambia solo lo stato nella demo, non invia nulla al fornitore.
        </div>
      )}
      {order.status === "annullato" && (
        <div className="mb-4 rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">Ordine annullato: non è più possibile registrare ricevimenti.</div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 xl:col-span-2">
          <SectionCard
            title="Righe ordine"
            description={`Ricevuto ${Math.round(receivedProgress(order))}%${open > 0 ? ` · da ricevere ${formatCurrency(open)}` : ""} · importi IVA esclusa, dimostrativi`}
            contentClassName="p-0"
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 font-medium">Prodotto</th>
                    <th className="px-3 py-2 text-right font-medium">Quantità</th>
                    <th className="px-3 py-2 text-right font-medium">Prezzo unit.</th>
                    <th className="px-3 py-2 text-right font-medium">Importo</th>
                    <th className="px-3 py-2 text-right font-medium">Ricevuti</th>
                    <th className="px-4 py-2 font-medium">Avanzamento</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {order.items.map((it) => {
                    const p = db.products.find((x) => x.id === it.productId);
                    const pct = it.quantity > 0 ? (it.quantityReceived / it.quantity) * 100 : 0;
                    const residual = roundQty(Math.max(0, it.quantity - it.quantityReceived));
                    const fmt = (v: number) => (p ? formatQty(v, p.unit) : String(v));
                    return (
                      <tr key={it.id}>
                        <td className="px-4 py-2">
                          {p ? <Link href={`/magazzino/${p.id}`} className="font-medium hover:underline">{p.name}</Link> : "—"}
                          <p className="text-xs text-muted-foreground">{p && <Mono>{p.sku}</Mono>}{p && !p.active ? " · non attivo" : ""}</p>
                        </td>
                        <td className="px-3 py-2 text-right tabular">{fmt(it.quantity)}</td>
                        <td className="px-3 py-2 text-right tabular">{formatCurrency(it.unitPrice)}</td>
                        <td className="px-3 py-2 text-right font-medium tabular">{formatCurrency(it.quantity * it.unitPrice)}</td>
                        <td className="px-3 py-2 text-right tabular">
                          {fmt(it.quantityReceived)}
                          {residual > 0 && RECEIVABLE.includes(order.status) && <p className="text-xs text-muted-foreground">residuo {fmt(residual)}</p>}
                        </td>
                        <td className="px-4 py-2">
                          <ProgressBar value={pct} tone={pct >= 100 ? "success" : "navy"} className="w-20" />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="border-t bg-muted/20">
                  <tr>
                    <td className="px-4 py-2 text-sm font-semibold" colSpan={3}>Totale ordine</td>
                    <td className="px-3 py-2 text-right font-semibold tabular">{formatCurrency(total)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </div>
          </SectionCard>

          <SectionCard title={`Ricevimenti registrati (${order.deliveries.length})`} contentClassName="p-0">
            {order.deliveries.length === 0 ? (
              <EmptyState
                compact
                title="Nessun ricevimento"
                description={RECEIVABLE.includes(order.status) ? "Quando arriva la merce registra il DDT: verranno creati i carichi di magazzino." : order.status === "bozza" ? "La merce potrà essere ricevuta dopo che l'ordine è stato segnato come inviato." : undefined}
              />
            ) : (
              <ul className="divide-y">
                {[...order.deliveries].reverse().map((d) => (
                  <li key={d.id} className="px-4 py-3">
                    <p className="text-sm font-medium">
                      DDT {d.ddtNumber} · {formatDateTime(d.date)} · in {db.warehouses.find((w) => w.id === d.warehouseId)?.name ?? "magazzino"}
                    </p>
                    <p className="text-xs text-muted-foreground">Registrato da {userName(db, d.userId)}{d.note ? ` · ${d.note}` : ""}</p>
                    <ul className="mt-1.5 grid grid-cols-1 gap-0.5">
                      {d.lines.map((l) => {
                        const it = order.items.find((x) => x.id === l.itemId);
                        const p = db.products.find((x) => x.id === it?.productId);
                        return (
                          <li key={l.itemId} className="flex justify-between gap-2 text-xs">
                            {p ? <Link href={`/magazzino/${p.id}`} className="truncate hover:underline">{p.name}</Link> : <span className="truncate">—</span>}
                            <span className="shrink-0 font-medium tabular">{p ? formatQty(l.quantity, p.unit) : l.quantity} · carico registrato</span>
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <SectionCard title="Dettagli">
            <dl className="grid grid-cols-2 gap-3">
              <InfoItem label="Fornitore">
                {supplier ? (can("suppliers.manage") ? <Link href={`/fornitori/${supplier.id}`} className="hover:underline">{supplier.name}</Link> : supplier.name) : "—"}
              </InfoItem>
              <InfoItem label="Destinazione">
                {site ? <Link href={`/cantieri/${site.id}`} className="hover:underline">{site.name}</Link> : "Scorta di magazzino"}
              </InfoItem>
              <InfoItem label="Data ordine">{formatDate(order.orderDate)}</InfoItem>
              <InfoItem label="Consegna prevista">
                <span className={cn(late && "font-medium text-danger")}>{formatDate(order.expectedDate)}{late ? " (in ritardo)" : ""}</span>
              </InfoItem>
              <InfoItem label="Creato da">{userName(db, order.createdBy)}</InfoItem>
              <InfoItem label="Importo">{formatCurrency(total)}</InfoItem>
            </dl>
            {order.notes && <p className="mt-3 border-t pt-3 text-sm">{order.notes}</p>}
            {request && (
              <div className="mt-3 flex items-center justify-between gap-2 rounded-md border bg-muted/30 p-2.5 text-sm">
                <span className="flex items-center gap-2"><ClipboardList className="size-4 text-muted-foreground" /> Richiesta <Mono>{request.number}</Mono></span>
                <span className="flex items-center gap-2">
                  <StatusBadge def={REQUEST_STATUS[request.status]} />
                  <Link href={`/richieste/${request.id}`} className="text-xs font-medium text-info hover:underline">Apri</Link>
                </span>
              </div>
            )}
            {request && (
              <p className="mt-2 text-xs text-muted-foreground">
                La merce ricevuta viene caricata in magazzino; la consegna al cantiere si registra poi dalla richiesta.
              </p>
            )}
          </SectionCard>
          <SectionCard title="Storico" contentClassName="p-0">
            <ol className="divide-y">
              {[...order.history].reverse().map((h, i) => (
                <li key={`${h.at}-${i}`} className="px-4 py-2">
                  <p className="text-sm">{h.label}</p>
                  <p className="text-xs text-muted-foreground">{formatDateTime(h.at)} · {userName(db, h.userId)}</p>
                </li>
              ))}
            </ol>
          </SectionCard>
        </div>
      </div>
    </>
  );
}
