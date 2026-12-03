"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";
import { cn } from "@/lib/utils";
import { formatCurrency, formatNumber } from "@/lib/utils/format";

/**
 * Palette categoriale validata (scripts/validate_palette.js, modalità chiara):
 * CVD ΔE min 11,2 · visione normale ΔE min 22,1. Ordine fisso, mai ciclato.
 * Arancio e ambra sono sotto 3:1 sul bianco: i grafici mostrano sempre legenda e valori.
 */
export const SERIES = ["#2b6cb0", "#e07b24", "#119c86", "#d4a017", "#b5508f"] as const;
/** Colore per grafici a serie singola (magnitudine). */
export const SINGLE = "#24384d";
const GRID = "#e5e8ec";
const AXIS_TEXT = "#64748b";

export type ValueFormat = "currency" | "number" | "hours";

export function formatValue(v: number, fmt: ValueFormat): string {
  if (fmt === "currency") return formatCurrency(v);
  if (fmt === "hours") return `${formatNumber(v, 1)} h`;
  return formatNumber(v, 1);
}

function axisFormat(v: number, fmt: ValueFormat): string {
  if (fmt === "currency") return formatCurrency(v, { compact: true });
  if (fmt === "hours") return `${formatNumber(v)} h`;
  return formatNumber(v);
}

function ChartTooltip({ active, payload, label, fmt }: Partial<TooltipContentProps<number, string>> & { fmt: ValueFormat }) {
  if (!active || !payload?.length) return null;
  const total = payload.reduce((s, p) => s + (Number(p.value) || 0), 0);
  return (
    <div className="min-w-44 rounded-md border bg-white px-3 py-2 text-xs shadow-md">
      <p className="mb-1.5 font-semibold text-foreground">{label}</p>
      <ul className="grid grid-cols-1 gap-1">
        {payload.map((p) => (
          <li key={String(p.dataKey)} className="flex items-center gap-2">
            <span className="size-2.5 rounded-sm" style={{ background: p.color }} aria-hidden />
            <span className="flex-1 text-muted-foreground">{p.name}</span>
            <span className="font-medium tabular text-foreground">{formatValue(Number(p.value) || 0, fmt)}</span>
          </li>
        ))}
      </ul>
      {payload.length > 1 && (
        <p className="mt-1.5 flex justify-between border-t pt-1.5 font-medium">
          <span className="text-muted-foreground">Totale</span>
          <span className="tabular">{formatValue(total, fmt)}</span>
        </p>
      )}
    </div>
  );
}

/** Istogramma a barre (anche impilate) con asse unico, griglia leggera e tooltip. */
export function ColumnChart({
  data,
  xKey,
  series,
  fmt = "currency",
  height = 260,
  stacked,
}: {
  data: object[];
  xKey: string;
  series: { key: string; label: string }[];
  fmt?: ValueFormat;
  height?: number;
  stacked?: boolean;
}) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data as Record<string, unknown>[]} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey={xKey} tickLine={false} axisLine={{ stroke: GRID }} tick={{ fill: AXIS_TEXT, fontSize: 11 }} />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={{ fill: AXIS_TEXT, fontSize: 11 }}
            width={64}
            tickFormatter={(v: number) => axisFormat(v, fmt)}
          />
          <Tooltip cursor={{ fill: "rgba(23,38,56,0.05)" }} content={(p) => <ChartTooltip {...(p as TooltipContentProps<number, string>)} fmt={fmt} />} />
          {series.length > 1 && (
            <Legend
              iconType="square"
              iconSize={10}
              wrapperStyle={{ fontSize: 12, color: AXIS_TEXT, paddingTop: 8 }}
              formatter={(value) => <span style={{ color: "#1f2937" }}>{value}</span>}
            />
          )}
          {series.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              stackId={stacked ? "a" : undefined}
              fill={series.length === 1 ? SINGLE : SERIES[i % SERIES.length]}
              stroke="#ffffff"
              strokeWidth={stacked ? 1 : 0}
              radius={!stacked || i === series.length - 1 ? [4, 4, 0, 0] : 0}
              maxBarSize={36}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Classifica con barre orizzontali in HTML: leggibile anche su smartphone. */
export function RankedBars({
  rows,
  fmt = "currency",
  emptyText = "Nessun dato nel periodo selezionato.",
  max,
}: {
  rows: { key: string; label: string; value: number; hint?: string }[];
  fmt?: ValueFormat;
  emptyText?: string;
  max?: number;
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
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full" style={{ width: `${Math.max(2, (r.value / top) * 100)}%`, background: SINGLE }} />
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
