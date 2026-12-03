"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ClipboardList, Clock3, Download, FileDown, Package, ReceiptText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { KpiCard } from "@/components/shared/kpi-card";
import { ALL, FilterBar, FilterSelect } from "@/components/shared/filters";
import { AccessDenied, PlannedBadge } from "@/components/shared/misc";
import { ColumnChart, RankedBars } from "@/components/charts/chart-kit";
import { PeriodSelect, periodLabel } from "./period-select";
import { useDb, usePermission } from "@/store/hooks";
import { COUNTED_REPORT_STATUSES, monthlyTrend, reportHours, siteCosts } from "@/lib/domain/metrics";
import { consumptionValue } from "@/lib/domain/inventory";
import { MOVEMENT_TYPE, PRODUCT_CATEGORY, REPORT_STATUS, UNIT } from "@/config/labels";
import { employeeName, userName } from "@/lib/domain/core";
import { inPeriod, toISODate, type PeriodKey } from "@/lib/utils/dates";
import { downloadCsv } from "@/lib/utils/csv";
import { formatCurrency, formatNumber } from "@/lib/utils/format";
import type { ProductCategory, ReportStatus } from "@/types/domain";

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

const TREND_SERIES = [
  { key: "materiali", label: "Materiali" },
  { key: "spese", label: "Spese registrate" },
  { key: "manodopera", label: "Manodopera stimata" },
];

/** Tabella dati compatta, ripiegabile, abbinata a ogni grafico. */
function DataTableToggle({ headers, rows }: { headers: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-3 rounded-md border bg-muted/20 text-sm">
      <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-muted-foreground select-none">Mostra tabella dati</summary>
      <div className="overflow-x-auto border-t">
        <table className="w-full text-xs">
          <thead className="text-left text-muted-foreground">
            <tr>{headers.map((h, i) => <th key={h} className={i ? "px-3 py-1.5 text-right font-medium" : "px-3 py-1.5 font-medium"}>{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r, i) => (
              <tr key={i}>{r.map((c, j) => <td key={j} className={j ? "px-3 py-1.5 text-right tabular" : "px-3 py-1.5"}>{c}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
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
            round(m.unitCost),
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

  return (
    <>
      <PageHeader
        title="Report e statistiche"
        description="Analisi calcolate dai dati registrati nella demo (rapportini, movimenti di magazzino, spese)."
        actions={
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <PeriodSelect value={period} onChange={setPeriod} />
            <Button variant="outline" disabled title="Funzione pianificata, non disponibile nella demo">
              <FileDown /> Esporta PDF <PlannedBadge className="ml-1" />
            </Button>
          </div>
        }
      />
      <FilterBar>
        <FilterSelect label="Cantiere" value={site} onChange={setSite} options={siteOptions} allLabel="Tutti i cantieri" />
        <p className="text-xs text-muted-foreground sm:ml-2">Ore e manodopera considerano solo i rapportini inviati, in revisione o approvati.</p>
      </FilterBar>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Ore lavorate" value={`${formatNumber(data.totalHours, 1)} h`} hint={`Da ${data.counted.length} rapportini · ${pLabel}`} icon={Clock3} />
        <KpiCard label="Rapportini" value={data.reports.length} hint={`${data.statusCount.get("bozza") ?? 0} in bozza · ${data.statusCount.get("respinto") ?? 0} respinti`} icon={ClipboardList} tone="info" />
        <KpiCard label="Consumi materiali" value={formatCurrency(data.consumption, { compact: true })} hint="Scarichi netti ai cantieri" icon={Package} tone="amber" />
        <KpiCard label="Costi registrati" value={formatCurrency(data.registered, { compact: true })} hint="Materiali + spese documentate" icon={ReceiptText} tone="neutral" />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <SectionCard
          className="min-w-0 xl:col-span-2"
          title="Andamento mensile dei costi"
          description={`Ultimi ${months} mesi${siteFilter ? ` · ${siteName(siteFilter)}` : " · tutti i cantieri"} · manodopera stimata`}
        >
          <ColumnChart data={trend} xKey="label" series={TREND_SERIES} stacked fmt="currency" height={280} />
          <DataTableToggle
            headers={["Mese", "Materiali", "Spese registrate", "Manodopera stimata", "Totale"]}
            rows={trend.map((t) => [t.label, formatCurrency(t.materiali), formatCurrency(t.spese), formatCurrency(t.manodopera), formatCurrency(t.materiali + t.spese + t.manodopera)])}
          />
        </SectionCard>
        <SectionCard className="min-w-0" title="Rapportini per stato" description={pLabel}>
          <RankedBars rows={statusRows} fmt="number" emptyText="Nessun rapportino nel periodo." />
        </SectionCard>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <SectionCard className="min-w-0" title="Ore lavorate per cantiere" description={pLabel}>
          <RankedBars rows={hoursRows} fmt="hours" emptyText="Nessuna ora registrata nel periodo." />
        </SectionCard>
        <SectionCard className="min-w-0" title="Consumi per categoria" description={`Valore netto · ${pLabel}`}>
          <RankedBars rows={categoryRows} fmt="currency" />
        </SectionCard>
        <SectionCard className="min-w-0" title="Consumi per cantiere" description={`Valore netto · ${pLabel}`}>
          <RankedBars rows={siteRows} fmt="currency" />
        </SectionCard>
      </div>

      <SectionCard className="mt-4" title="Esportazioni CSV" description={`Dati filtrati per periodo (${pLabel}) e cantiere. Formato compatibile con Excel: separatore “;” e virgola decimale.`}>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <ExportButton label="Consumi per cantiere" detail={`${data.bySiteProduct.size} righe prodotto/cantiere`} onClick={exportConsumption} disabled={data.bySiteProduct.size === 0} />
          <ExportButton label="Ore per cantiere e persona" detail={`${data.hoursBySitePerson.size} righe`} onClick={exportHours} disabled={data.hoursBySitePerson.size === 0} />
          <ExportButton label="Movimenti di magazzino" detail={`${data.movements.length} movimenti nel periodo`} onClick={exportMovements} disabled={data.movements.length === 0} />
          <ExportButton label="Costi per cantiere" detail={`${data.scopedSites.length} cantieri`} onClick={exportCosts} disabled={data.scopedSites.length === 0} />
        </div>
        <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
          <PlannedBadge /> L&apos;esportazione PDF dei report è pianificata e non è attiva in questa demo.
        </p>
      </SectionCard>
    </>
  );
}

function ExportButton({ label, detail, onClick, disabled }: { label: string; detail: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-14 items-center gap-3 rounded-md border bg-white px-3 py-2 text-left transition-colors hover:border-navy/30 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-navy/10 text-navy">
        <Download className="size-4" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </span>
    </button>
  );
}
