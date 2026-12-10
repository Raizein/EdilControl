import { AlertCircle } from "lucide-react";
import { daysUntil } from "@/lib/utils/dates";
import { formatDate } from "@/lib/utils/format";
import { cn } from "@/lib/utils";

export type MaintenanceState = "scaduta" | "imminente" | "ok" | "nd";

export function maintenanceState(nextMaintenance: string | null, now: Date): MaintenanceState {
  if (!nextMaintenance) return "nd";
  const d = daysUntil(nextMaintenance, now);
  if (d < 0) return "scaduta";
  if (d <= 30) return "imminente";
  return "ok";
}

/**
 * Data della prossima manutenzione con evidenza se scaduta o entro 30 giorni (testo + colore, più
 * l'icona di allarme se scaduta). `stacked` mette l'indicazione relativa su una seconda riga (tabelle).
 */
export function MaintenanceDate({ value, now, className, stacked }: { value: string | null; now: Date; className?: string; stacked?: boolean }) {
  const state = maintenanceState(value, now);
  if (state === "nd") return <span className={cn("text-muted-foreground", className)}>Non pianificata</span>;
  const d = daysUntil(value as string, now);
  const tone = state === "scaduta" ? "font-medium text-danger" : state === "imminente" ? "font-medium text-warning" : "";
  const relative = state === "scaduta" ? `scaduta da ${-d} ${-d === 1 ? "giorno" : "giorni"}` : state === "imminente" ? (d === 0 ? "scade oggi" : `tra ${d} ${d === 1 ? "giorno" : "giorni"}`) : "";
  const icon = state === "scaduta" && <AlertCircle className="size-3.5 shrink-0" aria-hidden />;
  if (stacked) {
    return (
      <span className={cn("block whitespace-nowrap", tone, className)}>
        <span className="block tabular">{formatDate(value)}</span>
        {relative && (
          <span className="flex items-center gap-1 text-xs">
            {icon}
            {relative}
          </span>
        )}
      </span>
    );
  }
  return (
    <span className={cn("inline-flex items-center gap-1 tabular", tone, className)}>
      {icon}
      {formatDate(value)}
      {relative && ` · ${relative}`}
    </span>
  );
}
