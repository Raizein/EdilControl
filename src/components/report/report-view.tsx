"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { KpiCard, KpiCards } from "@/components/shared/kpi-cards";
import { ALL, FilterSelect } from "@/components/shared/filters";
import { AccessDenied } from "@/components/shared/misc";
import { ChartSkeleton, RankedBars } from "@/components/charts/chart-kit";
import { PeriodSelect, periodLabel } from "./period-select";
import { ExportMenu } from "./export-menu";
import { cn } from "@/lib/utils";
import { useDb, usePermission } from "@/store/hooks";
import { COUNTED_REPORT_STATUSES, monthlyTrend, reportHours, siteCosts } from "@/lib/domain/metrics";
import { consumptionValue } from "@/lib/domain/inventory";
import { MOVEMENT_TYPE, PRODUCT_CATEGORY, REPORT_STATUS, UNIT } from "@/config/labels";
import { employeeName, userName } from "@/lib/domain/core";
import { inPeriod, toISODate, type PeriodKey } from "@/lib/utils/dates";
import { downloadCsv } from "@/lib/utils/csv";
import { formatCurrency, formatNumber } from "@/lib/utils/format";
import type { ProductCategory, ReportStatus } from "@/types/domain";

// recharts (~125 KB gzip) arriva solo quando il grafico viene mostrato.
const ColumnChart = dynamic(() => import("@/components/charts/column-chart").then((m) => m.ColumnChart), {
  ssr: false,
  loading: () => <ChartSkeleton height={280} />,
});

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

const TREND_SERIES = [
  { key: "materiali", label: "Materiali" },
  { key: "manodopera", label: "Manodopera stimata" },
  { key: "spese", label: "Spese registrate" },
];

/**
 * Tabella dati ripiegabile abbinata al grafico (valori esatti, accessibile ai lettori di schermo).
 * Su smartphone mostra solo la prima colonna e quelle indicate in `mobile`: niente scorrimento orizzontale.
 */
function DataTableToggle({ headers, rows, mobile = [] }: { headers: string[]; rows: (string | number)[][]; mobile?: number[] }) {
  const cell = (i: number) => cn(i === 0 ? "pr-3 text-left" : "pl-3 text-right tabular", i > 0 && !mobile.includes(i) && "hidden md:table-cell");
  const last = headers.length - 1;
  return (
    <details className="group mt-4 border-t pt-2">
      <summary className="-mx-1.5 inline-flex min-h-10 cursor-pointer list-none items-center gap-1 rounded-md px-1.5 text-[0.8125rem] font-medium text-muted-foreground-strong outline-none select-none hover:text-navy focus-visible:ring-2 focus-visible:ring-ring md:min-h-8 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
        Tabella dati
      </summary>
      <table className="mt-1 w-full text-[0.8125rem]">
        <thead>
          <tr className="border-b">
            {headers.map((h, i) => (
              <th key={h} scope="col" className={cn("py-2 text-xs font-semibold whitespace-nowrap text-muted-foreground-strong", cell(i))}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/70">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={cn("py-2", cell(j), j === last && "font-medium text-foreground")}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

export function ReportView() {
  const db = useDb();
  const can = usePermission();
  const params = useSearchParams();
  const now = useMemo(() => new Date(), []);
  const [period, setPeriod] = useState<PeriodKey>("90g");
  const [site, setSite] = useState(params.get("cantiere") ?? ALL);

  const siteFilter = site === ALL ? null : site;
  const liveSites = useMemo(() => db.sites.filter((s) => !s.deletedAt), [db.sites]);
  const siteName = (id: string | null) => db.sites.find((s) => s.id === id)?.name ?? "—";
  const products = useMemo(() => new Map(db.products.map((p) => [p.id, p])), [db.products]);

  const data = useMemo(() => {
    const inScope = (siteId: string | null) => !siteFilter || siteId === siteFilter;
    const reports = db.dailyReports.filter((r) => inScope(r.siteId) && inPeriod(r.date, period, now));
    const counted = reports.filter((r) => COUNTED_REPORT_STATUSES.includes(r.status));

    // Ore per cantiere e per persona (solo rapportini inviati / approvati)
    const hoursBySite = new Map<string, number>();
    const hoursBySitePerson = new Map<string, { siteId: string; employeeId: string; hours: number; reports: Set<string> }>();
    for (const r of counted) {
      hoursBySite.set(r.siteId, (hoursBySite.get(r.siteId) ?? 0) + reportHours(r));
      for (const w of r.workers) {
        const k = `${r.siteId}|${w.employeeId}`;
        const row = hoursBySitePerson.get(k) ?? { siteId: r.siteId, employeeId: w.employeeId, hours: 0, reports: new Set<string>() };
        row.hours += w.hours;
        row.reports.add(r.id);
        hoursBySitePerson.set(k, row);
      }
    }

    // Consumi (scarichi meno resi ai cantieri)
    const movements = db.movements.filter((m) => inPeriod(m.occurredAt, period, now) && (!siteFilter || m.siteId === siteFilter));
    const byCategory = new Map<ProductCategory, number>();
    const bySite = new Map<string, number>();
    const bySiteProduct = new Map<string, { siteId: string; productId: string; issued: number; returned: number; value: number }>();
    for (const m of movements) {
      const v = consumptionValue(m);
      if (!v || !m.siteId) continue;
      const p = products.get(m.productId);
      if (!p) continue;
      byCategory.set(p.category, (byCategory.get(p.category) ?? 0) + v);
      bySite.set(m.siteId, (bySite.get(m.siteId) ?? 0) + v);
      const k = `${m.siteId}|${m.productId}`;
      const row = bySiteProduct.get(k) ?? { siteId: m.siteId, productId: m.productId, issued: 0, returned: 0, value: 0 };
      if (m.type === "scarico_cantiere") row.issued += m.quantity;
      if (m.type === "reso_cantiere") row.returned += m.quantity;
      row.value += v;
      bySiteProduct.set(k, row);
    }

    const statusCount = new Map<ReportStatus, number>();
    for (const r of reports) statusCount.set(r.status, (statusCount.get(r.status) ?? 0) + 1);

    const totalHours = [...hoursBySite.values()].reduce((s, h) => s + h, 0);
    const consumption = [...bySite.values()].reduce((s, v) => s + v, 0);
    const scopedSites = liveSites.filter((s) => inScope(s.id));
    const registered = scopedSites.reduce((s, x) => s + siteCosts(db, x.id, period, now).registered, 0);

    return { reports, counted, hoursBySite, hoursBySitePerson, movements, byCategory, bySite, bySiteProduct, statusCount, totalHours, consumption, scopedSites, registered };
  }, [db, period, now, siteFilter, products, liveSites]);

  const months = period === "365g" || period === "tutto" ? 12 : 6;
  const trend = useMemo(() => monthlyTrend(db, months, now, siteFilter), [db, months, now, siteFilter]);

  if (!can("analytics.view")) return <AccessDenied message="I report sono disponibili per il titolare." />;

  const pLabel = periodLabel(period).toLowerCase();
  const stamp = toISODate(now);

  const hoursRows = [...data.hoursBySite.entries()].map(([id, v]) => ({ key: id, label: siteName(id), value: v })).sort((a, b) => b.value - a.value);
  const categoryRows = [...data.byCategory.entries()]
    .map(([k, v]) => ({ key: k, label: PRODUCT_CATEGORY[k], value: v }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value);
  const siteRows = [...data.bySite.entries()].map(([id, v]) => ({ key: id, label: siteName(id), value: v })).filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const statusRows = (Object.keys(REPORT_STATUS) as ReportStatus[])
    .map((s) => ({ key: s, label: REPORT_STATUS[s].label, value: data.statusCount.get(s) ?? 0 }))
    .filter((r) => r.value > 0);

  const exportConsumption = () =>
    downloadCsv(
      `consumi-per-cantiere-${stamp}.csv`,
      ["Cantiere", "Codice prodotto", "Prodotto", "Categoria", "Unità", "Scaricato", "Reso", "Netto", "Valore netto"],
      [...data.bySiteProduct.values()]
        .sort((a, b) => siteName(a.siteId).localeCompare(siteName(b.siteId)) || b.value - a.value)
        .map((r) => {
          const p = products.get(r.productId);
          return [siteName(r.siteId), p?.sku, p?.name, p ? PRODUCT_CATEGORY[p.category] : "", p ? UNIT[p.unit].short : "", round(r.issued, 3), round(r.returned, 3), round(r.issued - r.returned, 3), round(r.value)];
        }),
    );

  const exportHours = () =>
    downloadCsv(
      `ore-per-cantiere-e-persona-${stamp}.csv`,
      ["Cantiere", "Persona", "Ore", "Rapportini", "Costo stimato manodopera"],
      [...data.hoursBySitePerson.values()]
        .sort((a, b) => siteName(a.siteId).localeCompare(siteName(b.siteId)) || b.hours - a.hours)
        .map((r) => {
          const rate = db.employees.find((e) => e.id === r.employeeId)?.hourlyCost ?? 0;
          return [siteName(r.siteId), employeeName(db, r.employeeId), round(r.hours, 1), r.reports.size, round(r.hours * rate)];
        }),
    );

  const exportMovements = () =>
    downloadCsv(
      `movimenti-magazzino-${stamp}.csv`,
      ["Data", "Tipo", "Codice prodotto", "Prodotto", "Quantità", "Unità", "Da magazzino", "A magazzino", "Cantiere", "Fornitore", "Causale", "Documento", "Costo unitario", "Utente"],
      [...data.movements]
        .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
        .map((m) => {
          const p = products.get(m.productId);
          const wh = (id: string | null) => (id ? db.warehouses.find((w) => w.id === id)?.name ?? "" : "");
          return [
            m.occurredAt.slice(0, 16).replace("T", " "),
            MOVEMENT_TYPE[m.type].label,
            p?.sku,
            p?.name,
            m.quantity,
            p ? UNIT[p.unit].short : "",
            wh(m.fromWarehouseId),
            wh(m.toWarehouseId),
            m.siteId ? siteName(m.siteId) : "",
            m.supplierId ? db.suppliers.find((s) => s.id === m.supplierId)?.name ?? "" : "",
            m.reason,
            m.documentRef,
            m.unitCost === null ? "" : round(m.unitCost),
            userName(db, m.userId),
          ];
        }),
    );

  const exportCosts = () =>
    downloadCsv(
      `costi-per-cantiere-${stamp}.csv`,
      ["Codice", "Cantiere", "Budget", "Materiali", "Manodopera stimata", "Fornitori", "Mezzi", "Altri", "Spese stimate", "Costi registrati", "Costi stimati", "Totale", "Impegni (ordini aperti)"],
      data.scopedSites.map((s) => {
        const c = siteCosts(db, s.id, period, now);
        return [s.code, s.name, round(c.budget), round(c.materials), round(c.labor), round(c.suppliers), round(c.equipment), round(c.others), round(c.estimatedExpenses), round(c.registered), round(c.estimated), round(c.total), round(c.commitments)];
      }),
    );

  const siteOptions = liveSites.map((s) => ({ value: s.id, label: `${s.code} · ${s.name}` }));

  const periodText = periodLabel(period);
  const scopeText = `${periodText} · ${siteFilter ? siteName(siteFilter) : "tutti i cantieri"}`;
  const plural = (n: number, one: string, many: string) => `${formatNumber(n)} ${n === 1 ? one : many}`;
  const exportItems = [
    { key: "consumi", label: "Consumi per cantiere", detail: plural(data.bySiteProduct.size, "riga prodotto/cantiere", "righe prodotto/cantiere"), disabled: data.bySiteProduct.size === 0, onSelect: exportConsumption },
    { key: "ore", label: "Ore per cantiere e persona", detail: plural(data.hoursBySitePerson.size, "riga", "righe"), disabled: data.hoursBySitePerson.size === 0, onSelect: exportHours },
    { key: "movimenti", label: "Movimenti di magazzino", detail: plural(data.movements.length, "movimento", "movimenti"), disabled: data.movements.length === 0, onSelect: exportMovements },
    { key: "costi", label: "Costi per cantiere", detail: plural(data.scopedSites.length, "cantiere", "cantieri"), disabled: data.scopedSites.length === 0, onSelect: exportCosts },
  ];
  const drafts = data.statusCount.get("bozza") ?? 0;
  const rejected = data.statusCount.get("respinto") ?? 0;

  const STATUS_COLOR: Record<ReportStatus, string> = { bozza: "#64748b", inviato: "#1d4ed8", da_revisionare: "#c2570c", approvato: "#0f766e", respinto: "#b91c1c" };
  const triggerCls = "md:h-11 sm:min-w-40";

  return (
    <div className="vista-pagina">
      <PageHeader
        title="Report e statistiche"
        description="Analisi calcolata da rapportini, movimenti di magazzino e spese registrate."
        actions={
          <>
            <PeriodSelect value={period} onChange={setPeriod} className={triggerCls} />
            <FilterSelect label="Cantiere" value={site} onChange={setSite} options={siteOptions} allLabel="Tutti i cantieri" className={triggerCls} />
            <ExportMenu primary items={exportItems} scope={`${scopeText} · separatore «;»`} planned={["Report in PDF"]} />
          </>
        }
      />

      <KpiCards label={`Indicatori · ${scopeText}`}>
        <KpiCard line="green" label="Ore lavorate" value={`${formatNumber(data.totalHours, 1)} h`} hint={`Da ${plural(data.counted.length, "rapportino", "rapportini")}`} />
        <KpiCard line="blue" label="Rapportini" value={data.reports.length} hint={`${drafts} in bozza · ${rejected} ${rejected === 1 ? "respinto" : "respinti"}`} />
        <KpiCard line="purple" label="Consumi materiali" value={formatCurrency(data.consumption, { compact: true })} hint="Scarichi netti ai cantieri" />
        <KpiCard line="orange" label="Costi registrati" value={formatCurrency(data.registered, { compact: true })} hint="Materiali + spese documentate" />
      </KpiCards>

      <div className="space-y-4 md:space-y-6">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <SectionCard
            className="lg:col-span-2"
            title="Andamento mensile dei costi"
            description={`Ultimi ${months} mesi · ${siteFilter ? siteName(siteFilter) : "tutti i cantieri"}`}
          >
            <ColumnChart data={trend} xKey="label" series={TREND_SERIES} stacked fmt="currency" height={280} />
            <DataTableToggle
              headers={["Mese", "Materiali", "Manodopera stimata", "Spese registrate", "Totale"]}
              mobile={[4]}
              rows={trend.map((t) => [t.label, formatCurrency(t.materiali), formatCurrency(t.manodopera), formatCurrency(t.spese), formatCurrency(t.materiali + t.spese + t.manodopera)])}
            />
          </SectionCard>
          <SectionCard title="Rapportini per stato" description={periodText}>
            <RankedBars rows={statusRows.map((r) => ({ ...r, color: STATUS_COLOR[r.key as ReportStatus] }))} fmt="number" emptyText="Nessun rapportino nel periodo." />
          </SectionCard>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <SectionCard title="Ore lavorate per cantiere" description={periodText}>
            <RankedBars color="#0f766e" rows={hoursRows} fmt="hours" emptyText="Nessuna ora registrata nel periodo." />
          </SectionCard>
          <SectionCard title="Consumi per categoria" description={`Valore netto · ${pLabel}`}>
            <RankedBars color="#7c3aed" rows={categoryRows} fmt="currency" />
          </SectionCard>
          <SectionCard title="Consumi per cantiere" description={`Valore netto · ${pLabel}`}>
            <RankedBars color="#1d4ed8" rows={siteRows} fmt="currency" />
          </SectionCard>
        </div>
      </div>
      <p className="mt-4 text-xs text-muted-foreground">Ore e manodopera: solo rapportini inviati, in revisione o approvati.</p>
    </div>
  );
}