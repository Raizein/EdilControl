"use client";

import { ChevronDown, Download, FileDown, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PlannedBadge } from "@/components/shared/misc";

export interface ExportItem {
  key: string;
  label: string;
  /** Contenuto del file (es. "12 righe"): aiuta a capire cosa si scarica prima di farlo. */
  detail: string;
  disabled?: boolean;
  onSelect: () => void;
}

/**
 * Menu "Esporta" della testata: file CSV dei dati filtrati e, separate in fondo, le esportazioni
 * pianificate (disattivate, con l'etichetta "Pianificato").
 */
export function ExportMenu({ items, scope, planned = [], primary }: { items: ExportItem[]; scope?: string; planned?: string[]; primary?: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={primary ? "default" : "outline"} className={primary ? "md:h-11" : undefined}>
          <Download aria-hidden />
          Esporta
          <ChevronDown className={primary ? "opacity-80" : "text-muted-foreground"} aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="px-2 pt-1.5 pb-1">
          <span className="block text-xs font-semibold text-foreground">CSV per Excel</span>
          {scope && <span className="block text-xs font-normal text-muted-foreground">{scope}</span>}
        </DropdownMenuLabel>
        {items.map((item) => (
          <DropdownMenuItem key={item.key} disabled={item.disabled} onSelect={item.onSelect} className="items-start">
            <FileSpreadsheet className="mt-0.5 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block">{item.label}</span>
              <span className="block text-xs text-muted-foreground tabular">{item.detail}</span>
            </span>
          </DropdownMenuItem>
        ))}
        {planned.length > 0 && <DropdownMenuSeparator />}
        {planned.map((label) => (
          <DropdownMenuItem key={label} disabled>
            <FileDown aria-hidden />
            <span className="min-w-0 flex-1">{label}</span>
            <PlannedBadge />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
