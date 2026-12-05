"use client";

import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ActivityProgressDialog } from "./activity-progress-dialog";
import { ActivityFormDialog } from "./activity-form-dialog";
import { useCurrentUser, usePermission } from "@/store/hooks";
import { cn } from "@/lib/utils";
import type { Activity } from "@/types/domain";

/**
 * Azioni di riga di un'attività: "Aggiorna" (stato, percentuale, ore) e modifica completa.
 * `stacked`: versione per l'elenco su smartphone, con "Aggiorna" a tutta larghezza (area ≥ 44px).
 */
export function ActivityActions({ activity, stacked, className }: { activity: Activity; stacked?: boolean; className?: string }) {
  const user = useCurrentUser();
  const can = usePermission();
  const canProgress = can("activities.update") && (user.role !== "operaio" || activity.assigneeId === user.employeeId);
  const canManage = can("activities.manage");
  if (!canProgress && !canManage) return null;
  return (
    <div className={cn("flex gap-1", stacked ? "gap-2" : "justify-end", className)} onClick={(e) => e.stopPropagation()}>
      {canProgress && (
        <ActivityProgressDialog
          activity={activity}
          trigger={
            <Button variant="outline" size={stacked ? "default" : "sm"} className={cn(stacked && "flex-1")}>
              Aggiorna avanzamento
            </Button>
          }
        />
      )}
      {canManage && (
        <ActivityFormDialog
          activity={activity}
          trigger={
            <Button variant={stacked ? "outline" : "ghost"} size="icon" aria-label={`Modifica ${activity.title}`}>
              <Pencil />
            </Button>
          }
        />
      )}
    </div>
  );
}
