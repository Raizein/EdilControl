"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Ban, Pencil, ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard, InfoItem } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { AccessDenied, Mono, NotFoundState, ProgressBar } from "@/components/shared/misc";
import { cancelRequest } from "@/features/procurement/requests";
import { buildStockIndex, stockFromIndex } from "@/lib/domain/inventory";
import { roundQty, userName } from "@/lib/domain/core";
import { canAccessSite } from "@/lib/permissions";
import { useActions, useCurrentUser, useDb, usePermission } from "@/store/hooks";
import { ORDER_STATUS, PRIORITY, REQUEST_STATUS } from "@/config/labels";
import { isPastDate } from "@/lib/utils/dates";
import { formatDate, formatDateTime, formatQty } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import { ApproveRequestDialog, DeliverRequestDialog, OrderFromRequestDialog, RejectRequestDialog } from "./request-dialogs";
import { deliveryProgress } from "./requests-list";

export function RequestDetail({ id }: { id: string }) {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const { run } = useActions();
  const now = useMemo(() => new Date(), []);
  const index = useMemo(() => buildStockIndex(db.movements), [db.movements]);

  const request = db.materialRequests.find((r) => r.id === id);
  if (!request) return <NotFoundState what="Richiesta" backHref="/richieste" backLabel="Torna alle richieste" />;
  if (!can("requests.view") || !canAccessSite(db, user, request.siteId)) return <AccessDenied message="Non hai accesso a questa richiesta." />;

  const site = db.sites.find((s) => s.id === request.siteId);
  const order = request.purchaseOrderId ? db.purchaseOrders.find((o) => o.id === request.purchaseOrderId) : null;
  const open = ["in_attesa", "approvata", "in_ordine", "parzialmente_consegnata"].includes(request.status);
  const late = open && isPastDate(request.neededBy, now);
  const canApprove = can("requests.approve") && request.status === "in_attesa";
  const canDeliver = can("requests.deliver") && ["approvata", "in_ordine", "parzialmente_consegnata"].includes(request.status);
  const canOrder = can("orders.manage") && !request.purchaseOrderId && ["approvata", "parzialmente_consegnata"].includes(request.status);
  const canEdit = (user.role === "admin" || request.requesterId === user.id) && request.status === "in_attesa";
  const canCancel = (user.role === "admin" || request.requesterId === user.id) && request.deliveries.length === 0 && ["in_attesa", "approvata"].includes(request.status);

  return (
    <>
      <PageHeader
        back={{ href: "/richieste", label: "Richieste materiali" }}
        title={`Richiesta ${request.number}`}
        meta={
          <>
            <StatusBadge def={REQUEST_STATUS[request.status]} />
            <StatusBadge def={PRIORITY[request.priority]} dot={false} />
            <span className="text-xs text-muted-foreground">
              {site ? <Link href={`/cantieri/${site.id}`} className="hover:underline">{site.name}</Link> : "—"} · {userName(db, request.requesterId)}
            </span>
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {canCancel && (
              <ConfirmDialog
                trigger={<Button variant="ghost"><Ban /> Annulla richiesta</Button>}
                title="Annullare la richiesta?"
                description="La richiesta non potrà più essere approvata né consegnata."
                confirmLabel="Annulla richiesta"
                destructive
                onConfirm={() => run(cancelRequest, { id: request.id }, { success: "Richiesta annullata" }).ok}
              />
            )}
            {canEdit && (
              <Button variant="outline" asChild>
                <Link href={`/richieste/${request.id}/modifica`}><Pencil /> Modifica</Link>
              </Button>
            )}
            {canApprove && <RejectRequestDialog request={request} />}
            {canApprove && <ApproveRequestDialog request={request} />}
            {canOrder && <OrderFromRequestDialog request={request} />}
            {canDeliver && <DeliverRequestDialog request={request} />}
          </div>
        }
      />

      {request.status === "rifiutata" && request.rejectionReason && (
        <div className="mb-4 rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger">
          <p className="font-semibold">Richiesta rifiutata</p>
          <p className="mt-0.5">{request.rejectionReason}</p>
        </div>
      )}
      {request.status === "approvata" && (
        <div className="mb-4 rounded-lg border border-info/30 bg-info-soft p-3 text-sm text-info">
          Richiesta approvata: il materiale non è ancora stato scaricato dal magazzino. La giacenza cambierà solo quando verrà registrata la consegna.
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 xl:col-span-2">
          <SectionCard title="Materiali" description={`Consegnato ${Math.round(deliveryProgress(request))}% di quanto ${request.items.some((it) => it.quantityApproved !== null) ? "approvato" : "richiesto"}`} contentClassName="p-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 font-medium">Prodotto</th>
                    <th className="px-3 py-2 text-right font-medium">Richiesti</th>
                    <th className="px-3 py-2 text-right font-medium">Approvati</th>
                    <th className="px-3 py-2 text-right font-medium">Consegnati</th>
                    <th className="px-3 py-2 font-medium">Avanzamento</th>
                    <th className="px-4 py-2 text-right font-medium">In magazzino</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {request.items.map((it) => {
                    const p = db.products.find((x) => x.id === it.productId);
                    const target = it.quantityApproved ?? it.quantityRequested;
                    const pct = target > 0 ? (it.quantityDelivered / target) * 100 : 0;
                    const residual = roundQty((it.quantityApproved ?? 0) - it.quantityDelivered);
                    const stock = stockFromIndex(index, it.productId);
                    const fmt = (v: number) => (p ? formatQty(v, p.unit) : String(v));
                    return (
                      <tr key={it.id}>
                        <td className="px-4 py-2">
                          {p ? <Link href={`/magazzino/${p.id}`} className="font-medium hover:underline">{p.name}</Link> : "—"}
                          <p className="text-xs text-muted-foreground">{p && <Mono>{p.sku}</Mono>}{it.note ? ` · ${it.note}` : ""}</p>
                        </td>
                        <td className="px-3 py-2 text-right tabular">{fmt(it.quantityRequested)}</td>
                        <td className="px-3 py-2 text-right tabular">{it.quantityApproved === null ? <span className="text-muted-foreground">—</span> : fmt(it.quantityApproved)}</td>
                        <td className="px-3 py-2 text-right font-medium tabular">{fmt(it.quantityDelivered)}</td>
                        <td className="px-3 py-2">
                          <ProgressBar value={pct} tone={pct >= 100 ? "success" : "navy"} className="w-20" />
                        </td>
                        <td className={cn("px-4 py-2 text-right tabular", open && residual > stock ? "font-medium text-danger" : "text-muted-foreground")}>{fmt(stock)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </SectionCard>

          <SectionCard title={`Consegne registrate (${request.deliveries.length})`} contentClassName="p-0">
            {request.deliveries.length === 0 ? (
              <EmptyState compact title="Nessuna consegna" description={open ? "Il materiale sarà scaricato dal magazzino quando registrerai la consegna." : undefined} />
            ) : (
              <ul className="divide-y">
                {[...request.deliveries].reverse().map((d) => (
                  <li key={d.id} className="px-4 py-3">
                    <p className="text-sm font-medium">
                      {formatDateTime(d.date)} · da {db.warehouses.find((w) => w.id === d.warehouseId)?.name ?? "magazzino"}
                    </p>
                    <p className="text-xs text-muted-foreground">Registrata da {userName(db, d.userId)}{d.note ? ` · ${d.note}` : ""}</p>
                    <ul className="mt-1.5 grid grid-cols-1 gap-0.5">
                      {d.lines.map((l) => {
                        const it = request.items.find((x) => x.id === l.itemId);
                        const p = db.products.find((x) => x.id === it?.productId);
                        return (
                          <li key={l.itemId} className="flex justify-between gap-2 text-xs">
                            <span className="truncate">{p?.name}</span>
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
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <SectionCard title="Dettagli">
            <dl className="grid grid-cols-2 gap-3">
              <InfoItem label="Data richiesta">{formatDate(request.requestDate)}</InfoItem>
              <InfoItem label="Serve entro"><span className={late ? "font-medium text-danger" : undefined}>{formatDate(request.neededBy)}{late ? " (scaduta)" : ""}</span></InfoItem>
              <InfoItem label="Cantiere">{site?.name ?? "—"}</InfoItem>
              <InfoItem label="Richiedente">{userName(db, request.requesterId)}</InfoItem>
            </dl>
            {request.notes && <p className="mt-3 border-t pt-3 text-sm">{request.notes}</p>}
            {order && (
              <div className="mt-3 flex items-center justify-between gap-2 rounded-md border bg-muted/30 p-2.5 text-sm">
                <span className="flex items-center gap-2"><ShoppingCart className="size-4 text-muted-foreground" /> Ordine <Mono>{order.number}</Mono></span>
                <span className="flex items-center gap-2">
                  <StatusBadge def={ORDER_STATUS[order.status]} />
                  {can("orders.manage") && <Link href={`/acquisti/${order.id}`} className="text-xs font-medium text-info hover:underline">Apri</Link>}
                </span>
              </div>
            )}
          </SectionCard>
          <SectionCard title="Storico" contentClassName="p-0">
            <ol className="divide-y">
              {[...request.history].reverse().map((h, i) => (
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
