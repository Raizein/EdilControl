"use client";

import { CalendarRange } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PERIODS, type PeriodKey } from "@/lib/utils/dates";
import { cn } from "@/lib/utils";

/**
 * Selettore del periodo di analisi (ultimi 7/30/90/365 giorni o tutto). Stesso aspetto dei filtri
 * della FilterBar: va passato come figlio della barra, non nella testata.
 */
export function PeriodSelect({ value, onChange, className }: { value: PeriodKey; onChange: (v: PeriodKey) => void; className?: string }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as PeriodKey)}>
      <SelectTrigger className={cn("w-full bg-card shadow-xs sm:w-auto sm:min-w-44", className)} aria-label="Periodo">
        <CalendarRange className="text-muted-foreground" aria-hidden />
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
