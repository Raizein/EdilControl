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

/** Data della prossima manutenzione con evidenza se scaduta o entro 30 giorni. */
export function MaintenanceDate({ value, now, className }: { value: string | null; now: Date; className?: string }) {
  const state = maintenanceState(value, now);
  if (state === "nd") return <span className={cn("text-muted-foreground", className)}>Non pianificata</span>;
  const d = daysUntil(value as string, now);
  return (
    <span className={cn("tabular", state === "scaduta" && "font-medium text-danger", state === "imminente" && "font-medium text-warning", className)}>
      {formatDate(value)}
      {state === "scaduta" ? ` · scaduta da ${-d} gg` : state === "imminente" ? ` · tra ${d} gg` : ""}
    </span>
  );
}
