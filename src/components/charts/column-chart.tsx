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
import { formatCurrency, formatNumber } from "@/lib/utils/format";
import { SERIES, SINGLE, formatValue, type ValueFormat } from "./chart-kit";

/*
 * Istogramma (recharts). Importalo con next/dynamic e un segnaposto della stessa altezza:
 *   const ColumnChart = dynamic(() => import("@/components/charts/column-chart").then((m) => m.ColumnChart), {
 *     ssr: false, loading: () => <ChartSkeleton height={260} />,
 *   });
 */

const GRID = "#e6e9ee";
const AXIS_TEXT = "#5b6779";

function axisFormat(v: number, fmt: ValueFormat): string {
  if (fmt === "currency") return formatCurrency(v, { compact: true });
  if (fmt === "hours") return `${formatNumber(v)} h`;
  return formatNumber(v);
}

function ChartTooltip({ active, payload, label, fmt }: Partial<TooltipContentProps<number, string>> & { fmt: ValueFormat }) {
  if (!active || !payload?.length) return null;
  const total = payload.reduce((s, p) => s + (Number(p.value) || 0), 0);
  return (
    <div className="min-w-48 rounded-lg border bg-popover px-3 py-2.5 text-xs shadow-md">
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
        <BarChart data={data as Record<string, unknown>[]} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barCategoryGap="32%">
          <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="3 4" />
          <XAxis dataKey={xKey} tickLine={false} axisLine={{ stroke: "#d5dae1" }} tickMargin={8} tick={{ fill: AXIS_TEXT, fontSize: 12 }} />
          <YAxis
            tickLine={false}
            axisLine={false}
            tickMargin={6}
            tick={{ fill: AXIS_TEXT, fontSize: 12 }}
            width={64}
            tickFormatter={(v: number) => axisFormat(v, fmt)}
          />
          <Tooltip cursor={{ fill: "rgba(20,33,48,0.05)" }} content={(p) => <ChartTooltip {...(p as TooltipContentProps<number, string>)} fmt={fmt} />} />
          {series.length > 1 && (
            <Legend
              verticalAlign="top"
              align="left"
              iconType="square"
              iconSize={10}
              wrapperStyle={{ fontSize: 12, color: AXIS_TEXT, paddingBottom: 12, marginLeft: 8 }}
              formatter={(value) => <span style={{ color: "#1f2937", marginRight: 8 }}>{value}</span>}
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
              strokeWidth={stacked ? 2 : 0}
              radius={!stacked || i === series.length - 1 ? [4, 4, 0, 0] : 0}
              maxBarSize={32}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

