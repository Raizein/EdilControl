"use client";

import { useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { CountBadge } from "./status-badge";

export const ALL = "all";

/** Aspetto comune di un filtro attivo (select, interruttori): bordo e fondo navy tenue, testo navy. */
const ACTIVE_FILTER = "border-navy/70 bg-navy-soft/60 font-medium text-navy hover:bg-navy-soft";

export function SearchInput({
  value,
  onChange,
  placeholder = "Cerca…",
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={cn("relative col-span-2 w-full sm:w-72", className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground md:left-2.5" aria-hidden />
      <Input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="bg-card pr-11 pl-9 shadow-xs md:pr-9 md:pl-8 [&::-webkit-search-cancel-button]:hidden"
        aria-label={placeholder}
        enterKeyHint="search"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          className="absolute top-1/2 right-0.5 grid size-10 -translate-y-1/2 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:size-8"
          aria-label="Cancella ricerca"
        >
          <X className="size-4" aria-hidden />
        </button>
      )}
    </div>
  );
}

export interface Option {
  value: string;
  label: string;
}

/** Select di filtro con opzione "Tutti" (valore `all`). Quando filtra, lo dice anche visivamente. */
export function FilterSelect({
  value,
  onChange,
  options,
  allLabel = "Tutti",
  label,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  options: Option[];
  allLabel?: string;
  label: string;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={cn("w-full bg-card shadow-xs sm:w-auto sm:min-w-40", value !== ALL && ACTIVE_FILTER, className)} aria-label={label}>
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent position="popper">
        <SelectItem value={ALL}>{allLabel}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Filtro sì/no (es. "Solo scadute", "Sotto scorta"): pulsante con `aria-pressed`,
 * stesso aspetto dei filtri attivi quando è acceso. `count` mostra quanti elementi riguarda.
 */
export function FilterToggle({
  pressed,
  onPressedChange,
  label,
  icon: Icon,
  count,
  className,
}: {
  pressed: boolean;
  onPressedChange: (v: boolean) => void;
  label: string;
  icon?: LucideIcon;
  count?: number;
  className?: string;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      aria-pressed={pressed}
      onClick={() => onPressedChange(!pressed)}
      className={cn("justify-start sm:justify-center", pressed && ACTIVE_FILTER, className)}
    >
      {Icon && <Icon aria-hidden />}
      {label}
      {count !== undefined && <span className="tabular text-muted-foreground-strong">({count})</span>}
    </Button>
  );
}

/**
 * Barra filtri (toolbar sopra elenchi e tabelle).
 *
 * Con `search`: su smartphone resta visibile la ricerca più il pulsante "Filtri" (con il numero dei
 * filtri attivi), che apre un pannello dal basso con i filtri, "Azzera" e "Mostra N risultati";
 * da tablet tutto è in linea, con il riepilogo (`summary`) allineato a destra.
 * Senza `search`: i filtri stanno in riga (due per riga su smartphone).
 */
export function FilterBar({
  children,
  className,
  search,
  activeCount = 0,
  onReset,
  summary,
  resultCount,
  actions,
}: {
  children?: React.ReactNode;
  className?: string;
  search?: React.ReactNode;
  /** Filtri attivi (esclusa la ricerca). */
  activeCount?: number;
  onReset?: () => void;
  /** Riepilogo dei risultati (es. "12 cantieri"), a destra da tablet e sotto la barra su smartphone. */
  summary?: React.ReactNode;
  /** Numero di risultati, per il pulsante "Mostra N risultati" del pannello filtri su smartphone. */
  resultCount?: number;
  /** Comandi della barra (es. esportazione), a destra da tablet; su smartphone nel pannello filtri. */
  actions?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Il pannello si apre da un pulsante fuori dal <Sheet>: alla chiusura il fuoco torna lì.
  const panelButton = useRef<HTMLButtonElement>(null);
  const reset = onReset && activeCount > 0 && (
    <Button type="button" variant="ghost" onClick={onReset} className="text-muted-foreground-strong">
      <X aria-hidden /> Azzera filtri
    </Button>
  );
  const summaryNode = summary && <p className="text-xs text-muted-foreground tabular sm:ml-auto sm:text-right">{summary}</p>;

  if (!search) {
    return (
      <div className={cn("mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center", className)}>
        {children && <div className="grid grid-cols-2 gap-2 *:min-w-0 [&>*:last-child:nth-child(odd)]:col-span-2 sm:contents">{children}</div>}
        {reset}
        {(summaryNode || actions) && (
          <div className="flex items-center justify-between gap-2 sm:ml-auto sm:justify-start">
            {summaryNode}
            {actions}
          </div>
        )}
      </div>
    );
  }

  const hasPanel = Boolean(children || actions);

  return (
    <div className={cn("mb-4", className)}>
      <div className="flex items-center gap-2 sm:flex-wrap">
        <div className="min-w-0 flex-1 sm:flex-none">{search}</div>
        {hasPanel && (
          <Button
            type="button"
            variant="outline"
            className={cn("shrink-0 bg-card sm:hidden", activeCount > 0 && ACTIVE_FILTER)}
            aria-haspopup="dialog"
            ref={panelButton}
            onClick={() => setOpen(true)}
          >
            <SlidersHorizontal aria-hidden />
            Filtri
            {activeCount > 0 && <CountBadge value={activeCount} strong label={activeCount === 1 ? "filtro attivo" : "filtri attivi"} />}
          </Button>
        )}
        <div className="hidden sm:contents">
          {children}
          {reset}
          {(summary || actions) && (
            <div className="ml-auto flex items-center gap-2">
              {summary && <p className="text-xs text-muted-foreground tabular">{summary}</p>}
              {actions}
            </div>
          )}
        </div>
      </div>
      {summary && <p className="mt-2 text-xs text-muted-foreground tabular sm:hidden">{summary}</p>}
      {hasPanel && (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent
            side="bottom"
            className="max-h-[85dvh] gap-0 rounded-t-xl p-0 sm:hidden"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              panelButton.current?.focus();
            }}
          >
            <SheetHeader className="border-b px-4 pt-4 pb-3">
              <SheetTitle className="text-base font-semibold text-navy">Filtri</SheetTitle>
              <SheetDescription>
                {activeCount > 0 ? `${activeCount} ${activeCount === 1 ? "filtro attivo" : "filtri attivi"}` : "Nessun filtro attivo"}
              </SheetDescription>
            </SheetHeader>
            <div className="grid min-h-0 grid-cols-1 gap-3 overflow-y-auto px-4 py-4">
              {children}
              {actions && <div className="flex flex-wrap gap-2 border-t pt-3">{actions}</div>}
            </div>
            <SheetFooter className="flex-row gap-2 border-t bg-card px-4 pt-3 [padding-bottom:max(0.75rem,env(safe-area-inset-bottom))]">
              {onReset && (
                <Button type="button" variant="outline" className="flex-1" onClick={onReset} disabled={activeCount === 0}>
                  Azzera
                </Button>
              )}
              <Button type="button" className="flex-[2]" onClick={() => setOpen(false)}>
                {resultCount === undefined ? "Mostra risultati" : `Mostra ${resultCount} ${resultCount === 1 ? "risultato" : "risultati"}`}
              </Button>
            </SheetFooter>
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}
