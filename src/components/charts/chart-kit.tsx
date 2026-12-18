"use client";

/**
 * Kit grafici leggero (solo HTML): palette, formattazione, classifiche e composizioni.
 * L'istogramma con recharts è in `column-chart.tsx`, da caricare con `next/dynamic`
 * così la libreria (~125 KB gzip) arriva solo nelle pagine che lo mostrano.
 */
import { cn } from "@/lib/utils";
import { formatCurrency, formatNumber } from "@/lib/utils/format";

/**
 * Palette categoriale validata (validate_palette.js, modalità chiara, coppie adiacenti):
 * CVD ΔE min 13,6 · visione normale ΔE min 17,4. Ordine fisso, mai ciclato; stessa entità =
 * stesso colore in tutte le pagine (materiali → blu, manodopera → verde acqua, spese → oro).
 * Oro e arancio sono sotto 3:1 sul bianco: i grafici mostrano sempre legenda, valori e tabella dati.
 * Gli stessi valori sono in globals.css (`--chart-1` … `--chart-5`).
 */
export const SERIES = ["#2b6cb0", "#119c86", "#d4a017", "#b5508f", "#e07b24"] as const;
/** Colore per grafici a serie singola (magnitudine). */
export const SINGLE = "#24384d";

/** Segnaposto di un grafico in caricamento, alto quanto il grafico (nessun salto del layout). */
export function ChartSkeleton({ height = 260, className }: { height?: number; className?: string }) {
  return <div className={cn("w-full animate-pulse rounded-md bg-muted/60 motion-reduce:animate-none", className)} style={{ height }} aria-hidden />;
}

export type ValueFormat = "currency" | "number" | "hours";

export function formatValue(v: number, fmt: ValueFormat): string {
  if (fmt === "currency") return formatCurrency(v);
  if (fmt === "hours") return `${formatNumber(v, 1)} h`;
  return formatNumber(v, 1);
}

/** Classifica con barre orizzontali in HTML: leggibile anche su smartphone. */
export function RankedBars({
  rows,
  fmt = "currency",
  emptyText = "Nessun dato nel periodo selezionato.",
  max,
  color = SINGLE,
}: {
  rows: { key: string; label: string; value: number; hint?: string; color?: string }[];
  fmt?: ValueFormat;
  emptyText?: string;
  max?: number;
  /** Colore delle barre (di base blu scuro); ogni riga può averne uno proprio. */
  color?: string;
}) {
  const top = Math.max(max ?? 0, ...rows.map((r) => r.value), 1);
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <ul className="flex min-w-0 flex-col gap-2.5">
      {rows.map((r) => (
        <li key={r.key} title={`${r.label}: ${formatValue(r.value, fmt)}`}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
            <span className="min-w-0 truncate text-foreground">{r.label}</span>
            <span className="shrink-0 font-medium tabular text-foreground">{formatValue(r.value, fmt)}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full" style={{ width: `${Math.max(2, (r.value / top) * 100)}%`, background: r.color ?? color }} />
          </div>
          {r.hint && <p className="mt-0.5 text-xs text-muted-foreground">{r.hint}</p>}
        </li>
      ))}
    </ul>
  );
}

/** Composizione (parte-tutto): barra segmentata + legenda con valori e percentuali. */
export function SegmentedBreakdown({
  parts,
  fmt = "currency",
  className,
}: {
  parts: { key: string; label: string; value: number; note?: string }[];
  fmt?: ValueFormat;
  className?: string;
}) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0);
  if (total <= 0) return <p className="py-6 text-center text-sm text-muted-foreground">Nessun costo nel periodo selezionato.</p>;
  return (
    <div className={cn("flex min-w-0 flex-col gap-4", className)}>
      <div className="flex h-3.5 w-full gap-[2px] overflow-hidden rounded" role="img" aria-label="Composizione dei costi">
        {parts.map((p, i) =>
          p.value > 0 ? (
            <div
              key={p.key}
              title={`${p.label}: ${formatValue(p.value, fmt)} (${Math.round((p.value / total) * 100)}%)`}
              style={{ width: `${(p.value / total) * 100}%`, background: SERIES[i % SERIES.length] }}
            />
          ) : null,
        )}
      </div>
      <table className="w-full text-sm">
        <tbody>
          {parts.map((p, i) => (
            <tr key={p.key} className="border-b last:border-0">
              <td className="py-1.5 pr-2">
                <span className="flex items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-sm" style={{ background: SERIES[i % SERIES.length] }} aria-hidden />
                  <span>{p.label}</span>
                  {p.note && <span className="text-xs text-muted-foreground">({p.note})</span>}
                </span>
              </td>
              <td className="py-1.5 text-right font-medium tabular">{formatValue(p.value, fmt)}</td>
              <td className="w-14 py-1.5 text-right text-xs text-muted-foreground tabular">{Math.round((Math.max(0, p.value) / total) * 100)}%</td>
            </tr>
          ))}
          <tr>
            <td className="pt-2 font-medium">Totale</td>
            <td className="pt-2 text-right font-semibold tabular">{formatValue(total, fmt)}</td>
            <td />
          </tr>
        </tbody>
      </table>
    </div>
  );
}
