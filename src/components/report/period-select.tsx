"use client";

import { Clock } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PERIODS, type PeriodKey } from "@/lib/utils/dates";
import { cn } from "@/lib/utils";

/** Selettore del periodo di analisi (ultimi 7/30/90/365 giorni o tutto). */
export function PeriodSelect({ value, onChange, className }: { value: PeriodKey; onChange: (v: PeriodKey) => void; className?: string }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as PeriodKey)}>
      <SelectTrigger className={cn("w-full sm:w-48", className)} aria-label="Periodo">
        <Clock className="size-4 text-muted-foreground" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper">
        {PERIODS.map((p) => (
          <SelectItem key={p.key} value={p.key}>
            {p.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function periodLabel(period: PeriodKey): string {
  return PERIODS.find((p) => p.key === period)?.label ?? "";
}
