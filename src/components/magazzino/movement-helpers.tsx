import type { DemoDatabase, StockMovement } from "@/types/domain";
import { movementSign } from "@/lib/domain/inventory";
import { formatQty } from "@/lib/utils/format";
import { cn } from "@/lib/utils";

/** Descrizione testuale del percorso del movimento (origine → destinazione). */
export function movementRoute(db: DemoDatabase, m: StockMovement): string {
  const wh = (id: string | null) => (id ? db.warehouses.find((w) => w.id === id)?.name ?? "Magazzino" : null);
  const site = m.siteId ? db.sites.find((s) => s.id === m.siteId)?.name ?? "Cantiere" : null;
  const supplier = m.supplierId ? db.suppliers.find((s) => s.id === m.supplierId)?.name ?? "Fornitore" : null;
  const from = wh(m.fromWarehouseId);
  const to = wh(m.toWarehouseId);
  switch (m.type) {
    case "scarico_cantiere":
      return `${from} → ${site ?? "cantiere"}`;
    case "reso_cantiere":
      return `${site ?? "cantiere"} → ${to}`;
    case "acquisto":
      return `${supplier ?? "Fornitore"} → ${to}`;
    case "reso_fornitore":
      return `${from} → ${supplier ?? "fornitore"}`;
    case "trasferimento":
      return `${from} → ${to}`;
    case "rettifica":
      return from ? `${from} (diminuzione)` : `${to} (aumento)`;
    default:
      return to ?? from ?? "—";
  }
}

/** Quantità con segno rispetto alla giacenza totale (+ entrata, − uscita, ⇄ trasferimento). */
export function SignedQty({ m, unit, className }: { m: StockMovement; unit: Parameters<typeof formatQty>[1]; className?: string }) {
  const sign = movementSign(m);
  return (
    <span className={cn("font-medium tabular whitespace-nowrap", sign > 0 && "text-success", sign < 0 && "text-danger", className)}>
      {sign > 0 ? "+" : sign < 0 ? "−" : "⇄ "}
      {formatQty(m.quantity, unit)}
    </span>
  );
}
