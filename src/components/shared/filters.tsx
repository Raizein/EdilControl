"use client";

import { useId, useState } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { CountBadge } from "./status-badge";

export const ALL = "all";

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
    <div className={cn("relative w-full sm:w-64", className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground md:left-2.5" aria-hidden />
      <Input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="pr-11 pl-9 md:pr-9 md:pl-8 [&::-webkit-search-cancel-button]:hidden"
        aria-label={placeholder}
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

/** Select di filtro con opzione "Tutti" (valore `all`). */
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
      <SelectTrigger className={cn("w-full sm:w-auto sm:min-w-40", value !== ALL && "border-navy/60 bg-navy-soft/40", className)} aria-label={label}>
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
 * Barra filtri responsive.
 * Con `search` separato: su smartphone resta visibile solo la ricerca e gli altri filtri si aprono
 * con "Filtri" (il numero indica quanti sono attivi); da tablet tutto è in linea.
 * Senza `search` si comporta come una semplice riga di controlli.
 */
export function FilterBar({
  children,
  className,
  search,
  activeCount = 0,
  onReset,
}: {
  children?: React.ReactNode;
  className?: string;
  search?: React.ReactNode;
  /** Filtri attivi (esclusa la ricerca). */
  activeCount?: number;
  onReset?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  if (!search) {
    return <div className={cn("mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center", className)}>{children}</div>;
  }

  return (
    <div className={cn("mb-4", className)}>
      <div className="flex items-center gap-2 sm:flex-wrap">
        <div className="min-w-0 flex-1 sm:flex-none">{search}</div>
        {children && (
          <Button
            type="button"
            variant="outline"
            className="shrink-0 sm:hidden"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((o) => !o)}
          >
            <SlidersHorizontal aria-hidden />
            Filtri
            {activeCount > 0 && <CountBadge value={activeCount} strong label={activeCount === 1 ? "filtro attivo" : "filtri attivi"} />}
          </Button>
        )}
        <div className="hidden sm:contents">
          {children}
          {onReset && activeCount > 0 && (
            <Button type="button" variant="ghost" onClick={onReset}>
              <X aria-hidden /> Azzera filtri
            </Button>
          )}
        </div>
      </div>
      {children && (
        <div id={panelId} className={cn("mt-2 grid grid-cols-1 gap-2 rounded-lg border bg-card p-3 sm:hidden", !open && "hidden")}>
          {children}
          {onReset && activeCount > 0 && (
            <Button type="button" variant="ghost" onClick={onReset} className="justify-self-start">
              <X aria-hidden /> Azzera filtri
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
