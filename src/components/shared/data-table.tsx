"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { EmptyState } from "./empty-state";

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  /** Valore usato per l'ordinamento; se assente la colonna non è ordinabile. */
  sortValue?: (row: T) => string | number | null;
  className?: string;
  headerClassName?: string;
  align?: "left" | "right" | "center";
}

/**
 * Tabella dati professionale: ordinamento, paginazione e — su smartphone —
 * conversione automatica delle righe in card (`mobileCard`).
 */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  rowHref,
  onRowClick,
  mobileCard,
  pageSize = 12,
  initialSort,
  empty,
  className,
  dense,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  rowHref?: (row: T) => string;
  onRowClick?: (row: T) => void;
  mobileCard?: (row: T) => React.ReactNode;
  pageSize?: number;
  initialSort?: { key: string; dir: "asc" | "desc" };
  empty?: React.ReactNode;
  className?: string;
  dense?: boolean;
}) {
  const router = useRouter();
  const [sort, setSort] = useState(initialSort ?? null);
  const [page, setPage] = useState(0);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    if (!col?.sortValue) return rows;
    const get = col.sortValue;
    return [...rows].sort((a, b) => {
      const va = get(a);
      const vb = get(b);
      if (va === vb) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "it");
      return sort.dir === "asc" ? cmp : -cmp;
    });
  }, [rows, columns, sort]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const visible = sorted.slice(safePage * pageSize, safePage * pageSize + pageSize);

  const toggleSort = (key: string) => {
    setPage(0);
    setSort((s) => (s?.key !== key ? { key, dir: "asc" } : s.dir === "asc" ? { key, dir: "desc" } : null));
  };

  const activate = (row: T) => {
    if (onRowClick) onRowClick(row);
    else if (rowHref) router.push(rowHref(row));
  };
  const clickable = Boolean(onRowClick || rowHref);

  if (rows.length === 0) {
    return <div className={cn("rounded-lg border bg-card", className)}>{empty ?? <EmptyState title="Nessun risultato" description="Modifica i filtri o la ricerca." />}</div>;
  }

  return (
    <div className={className}>
      {/* Desktop / tablet */}
      <div
        className={cn("overflow-x-auto rounded-lg border bg-card", mobileCard && "hidden md:block")}
        // Senza versione a card la tabella può scorrere in orizzontale: la si rende raggiungibile da tastiera.
        tabIndex={mobileCard ? undefined : 0}
        role={mobileCard ? undefined : "region"}
        aria-label={mobileCard ? undefined : "Tabella scorrevole"}
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-surface-subtle">
              {columns.map((c) => {
                const active = sort?.key === c.key;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                    className={cn(
                      "eyebrow h-10 px-3 text-left whitespace-nowrap text-muted-foreground-strong first:pl-4 last:pr-4",
                      c.align === "right" && "text-right",
                      c.align === "center" && "text-center",
                      c.headerClassName,
                    )}
                  >
                    {c.sortValue ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(c.key)}
                        className={cn("-mx-1 inline-flex min-h-8 items-center gap-1 rounded px-1 uppercase outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", active && "text-foreground")}
                      >
                        {c.header}
                        {active ? sort.dir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" /> : <ArrowUpDown className="size-3 opacity-40" />}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={clickable ? () => activate(row) : undefined}
                onKeyDown={
                  clickable
                    ? (e) => {
                        // Solo la riga stessa: Invio su un link o un pulsante interno non apre anche la riga.
                        if (e.target !== e.currentTarget) return;
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          activate(row);
                        }
                      }
                    : undefined
                }
                tabIndex={clickable ? 0 : undefined}
                className={cn(
                  "border-b last:border-0",
                  clickable && "cursor-pointer hover:bg-muted/40 focus-visible:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                )}
              >
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={cn(
                      "px-3 align-middle first:pl-4 last:pr-4",
                      dense ? "py-2" : "h-14 py-2.5",
                      c.align === "right" && "text-right tabular",
                      c.align === "center" && "text-center",
                      c.className,
                    )}
                  >
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Smartphone: card */}
      {mobileCard && (
        <ul className="grid grid-cols-1 gap-2 md:hidden">
          {visible.map((row) => (
            <li key={rowKey(row)}>
              {clickable ? (
                <button
                  type="button"
                  onClick={() => activate(row)}
                  className="flex w-full items-center gap-2 rounded-lg border bg-card p-3.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-muted/50"
                >
                  <div className="min-w-0 flex-1">{mobileCard(row)}</div>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" aria-hidden />
                </button>
              ) : (
                <div className="rounded-lg border bg-card p-3.5">{mobileCard(row)}</div>
              )}
            </li>
          ))}
        </ul>
      )}

      {pageCount > 1 && (
        <nav aria-label="Paginazione" className="mt-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {safePage * pageSize + 1}–{Math.min(sorted.length, (safePage + 1) * pageSize)} di {sorted.length}
          </span>
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon" onClick={() => setPage(safePage - 1)} disabled={safePage === 0} aria-label="Pagina precedente">
              <ChevronLeft />
            </Button>
            <span className="px-2" aria-live="polite">
              Pagina {safePage + 1} di {pageCount}
            </span>
            <Button variant="outline" size="icon" onClick={() => setPage(safePage + 1)} disabled={safePage >= pageCount - 1} aria-label="Pagina successiva">
              <ChevronRight />
            </Button>
          </div>
        </nav>
      )}
    </div>
  );
}
