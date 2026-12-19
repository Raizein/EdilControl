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
 * Tabella dati: ordinamento, paginazione, piè con il conteggio e — su smartphone —
 * conversione automatica delle righe in un elenco raggruppato (`mobileCard`) con "Mostra altri".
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
  embedded,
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
  /** Tabella dentro una SectionCard (`contentClassName="p-0"`): niente secondo bordo né ombra, piè allineato alla card. */
  embedded?: boolean;
}) {
  const router = useRouter();
  const [sort, setSort] = useState(initialSort ?? null);
  const [page, setPage] = useState(0);
  const [mobileLimit, setMobileLimit] = useState(pageSize);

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

  const mobileVisible = sorted.slice(0, mobileLimit);

  const toggleSort = (key: string) => {
    setPage(0);
    setMobileLimit(pageSize);
    setSort((s) => (s?.key !== key ? { key, dir: "asc" } : s.dir === "asc" ? { key, dir: "desc" } : null));
  };

  const activate = (row: T) => {
    if (onRowClick) onRowClick(row);
    else if (rowHref) router.push(rowHref(row));
  };
  const clickable = Boolean(onRowClick || rowHref);

  if (rows.length === 0) {
    return (
      <div className={cn(!embedded && "rounded-lg border bg-card shadow-xs", className)}>
        {empty ?? <EmptyState title="Nessun elemento da mostrare" description="Se hai impostato filtri o una ricerca, prova a cambiarli." />}
      </div>
    );
  }

  return (
    <div className={className}>
      {/* Desktop. Su tablet (e a 1024 px con il menu laterale) le colonne non ci stanno: si usa l'elenco a card. */}
      <div
        className={cn("overflow-x-auto bg-card", !embedded && "rounded-lg border shadow-xs", mobileCard && "hidden xl:block")}
        // Senza versione a card la tabella può scorrere in orizzontale: la si rende raggiungibile da tastiera.
        tabIndex={mobileCard ? undefined : 0}
        role={mobileCard ? undefined : "region"}
        aria-label={mobileCard ? undefined : "Tabella, scorri in orizzontale per vedere tutte le colonne"}
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-surface-subtle/80">
              {columns.map((c) => {
                const active = sort?.key === c.key;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                    className={cn(
                      "h-10 px-3 text-left text-xs font-semibold whitespace-nowrap text-muted-foreground-strong first:pl-4 last:pr-4",
                      c.align === "right" && "text-right",
                      c.align === "center" && "text-center",
                      c.headerClassName,
                    )}
                  >
                    {c.sortValue ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(c.key)}
                        className={cn(
                          "group/sort -mx-1 inline-flex min-h-8 items-center gap-1 rounded px-1 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                          c.align === "right" && "flex-row-reverse",
                          active && "text-navy",
                        )}
                      >
                        {c.header}
                        {active ? (
                          sort.dir === "asc" ? (
                            <ArrowUp className="size-3.5" aria-hidden />
                          ) : (
                            <ArrowDown className="size-3.5" aria-hidden />
                          )
                        ) : (
                          <ArrowUpDown
                            className="size-3.5 opacity-0 transition-opacity group-hover/sort:opacity-50 group-focus-visible/sort:opacity-50 motion-reduce:transition-none"
                            aria-hidden
                          />
                        )}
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
                  "border-b border-border/70 transition-colors last:border-0 motion-reduce:transition-none",
                  clickable &&
                    "cursor-pointer hover:bg-surface-subtle focus-visible:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                )}
              >
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={cn(
                      "px-3 align-middle first:pl-4 last:pr-4",
                      dense ? "py-2" : "h-12 py-2",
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

      {/* Smartphone e tablet: elenco raggruppato in un'unica superficie, righe da almeno 56px, "Mostra altri" invece delle pagine. */}
      {mobileCard && (
        <div className="xl:hidden">
          <ul className={cn("divide-y divide-border/80 overflow-hidden bg-card", !embedded && "rounded-lg border shadow-xs")}>
            {mobileVisible.map((row) => (
              <li key={rowKey(row)}>
                {clickable ? (
                  <button
                    type="button"
                    onClick={() => activate(row)}
                    className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left outline-none focus-visible:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring active:bg-muted/60"
                  >
                    <div className="min-w-0 flex-1">{mobileCard(row)}</div>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" aria-hidden />
                  </button>
                ) : (
                  <div className="px-4 py-3">{mobileCard(row)}</div>
                )}
              </li>
            ))}
          </ul>
          {/* Con tutte le righe visibili il conteggio resta solo per i lettori di schermo (lo mostra già la barra filtri). */}
          <div
            className={cn(
              "flex flex-col items-center gap-2 text-xs text-muted-foreground",
              mobileVisible.length < sorted.length ? cn("mt-3", embedded && "px-4 pb-3") : "sr-only",
            )}
          >
            <p className="tabular" aria-live="polite">
              {mobileVisible.length === sorted.length
                ? `${sorted.length} ${sorted.length === 1 ? "elemento" : "elementi"}`
                : `${mobileVisible.length} di ${sorted.length}`}
            </p>
            {mobileVisible.length < sorted.length && (
              <Button type="button" variant="outline" className="w-full bg-card" onClick={() => setMobileLimit((n) => n + pageSize)}>
                Mostra altri {Math.min(pageSize, sorted.length - mobileVisible.length)}
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Piè: conteggio sempre visibile, comandi di pagina solo se servono. */}
      <nav
        aria-label="Paginazione"
        className={cn(
          "flex min-h-9 items-center justify-between gap-2 text-xs text-muted-foreground",
          embedded ? "border-t px-4 py-1.5" : "mt-3",
          mobileCard && "hidden md:flex",
        )}
      >
        <span className="tabular">
          {pageCount > 1
            ? `${safePage * pageSize + 1}–${Math.min(sorted.length, (safePage + 1) * pageSize)} di ${sorted.length}`
            : `${sorted.length} ${sorted.length === 1 ? "elemento" : "elementi"}`}
        </span>
        {pageCount > 1 && (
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
        )}
      </nav>
    </div>
  );
}
