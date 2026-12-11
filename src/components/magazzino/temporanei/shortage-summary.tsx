"use client";

import { useMemo, useState } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { useDb, usePermission } from "@/store/hooks";
import { shortageSummary, type ShortageBucket } from "@/features/inventory/temporary";
import { ADJUSTMENT_REASON } from "@/config/labels";
import { PERIODS, type PeriodKey } from "@/lib/utils/dates";
import { formatCurrency, formatDateTime } from "@/lib/utils/format";
import { cn } from "@/lib/utils";

const BUCKETS: { key: ShortageBucket; label: string }[] = [
  { key: "ammanco", label: ADJUSTMENT_REASON.ammanco.label },
  { key: "rotto", label: ADJUSTMENT_REASON.rotto.label },
  { key: "smarrito", label: ADJUSTMENT_REASON.smarrito.label },
  { key: "eccedenza", label: ADJUSTMENT_REASON.eccedenza.label },
  { key: "altro", label: "Altre rettifiche" },
];

const qty = (n: number) => (n > 0 ? `+${n.toLocaleString("it-IT")}` : n.toLocaleString("it-IT"));

/**
 * «Ammanchi e rettifiche per responsabile»: solo per il titolare (`warehouses.manage`). Le differenze delle conte
 * per motivo e le altre rettifiche, per persona, con il valore al costo.
 */
export function ShortageSummary() {
  const db = useDb();
  const can = usePermission();
  const [period, setPeriod] = useState<PeriodKey>("30g");
  const allowed = can("warehouses.manage");
  const showMoney = can("costs.view");
  const rows = useMemo(() => (allowed ? shortageSummary(db, period, showMoney) : []), [allowed, db, period, showMoney]);
  if (!allowed) return null;

  return (
    <SectionCard
      title="Ammanchi e rettifiche per responsabile"
      description="Differenze registrate con la conta di fine giornata e rettifiche manuali. Le quantità in calo sono negative."
      action={
        <div className="w-44">
          <Label htmlFor="sh-period" className="sr-only">Periodo</Label>
          <Select value={period} onValueChange={(v) => setPeriod(v as PeriodKey)}>
            <SelectTrigger id="sh-period" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{PERIODS.map((p) => <SelectItem key={p.key} value={p.key}>{p.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      }
    >
      {rows.length === 0 ? (
        <EmptyState compact title="Nessuna rettifica nel periodo" />
      ) : (
        <ul className="divide-y divide-border" aria-label="Rettifiche per responsabile">
          {rows.map((r) => (
            <li key={r.employeeId ?? "nessuno"} className="py-3">
              <details>
                <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="font-semibold text-navy">{r.name}</span>
                  <span className="text-sm text-muted-foreground-strong">
                    {r.counts} {r.counts === 1 ? "conta" : "conte"} con differenze
                    {r.netValue !== null && <> · valore netto <span className={cn("tabular font-semibold", r.netValue < 0 ? "text-danger" : "text-foreground")}>{formatCurrency(r.netValue)}</span></>}
                  </span>
                </summary>
                <dl className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
                  {BUCKETS.map((b) => {
                    const v = r.byReason[b.key];
                    return (
                      <div key={b.key} className="rounded-md border px-2 py-1.5">
                        <dt className="text-xs text-muted-foreground">{b.label}</dt>
                        <dd className="tabular font-medium">
                          {v.lines === 0 ? "—" : <>{qty(v.quantity)} <span className="text-xs font-normal text-muted-foreground">({v.lines} {v.lines === 1 ? "riga" : "righe"})</span></>}
                        </dd>
                        {v.lines > 0 && v.value !== null && <dd className="tabular text-xs text-muted-foreground">{formatCurrency(v.value)}</dd>}
                      </div>
                    );
                  })}
                </dl>
                <ul className="mt-2 space-y-1 text-sm">
                  {r.operations.map((o) => (
                    <li key={o.id} className="flex flex-wrap gap-x-2 text-muted-foreground-strong">
                      <span className="font-mono text-xs text-foreground">{o.number}</span>
                      <span>{formatDateTime(o.occurredAt)}</span>
                      <span className="min-w-0 break-words">{db.warehouses.find((w) => w.id === (o.fromWarehouseId ?? o.toWarehouseId))?.name ?? ""}</span>
                      <span className="min-w-0 break-words">· {o.reason}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
