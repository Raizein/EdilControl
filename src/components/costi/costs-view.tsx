"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Info, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { KpiStrip, KpiStripItem } from "@/components/shared/kpi-strip";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, SearchInput } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { MoreActions } from "@/components/shared/more-actions";
import { AccessDenied, Mono, ProgressBar } from "@/components/shared/misc";
import { SegmentedBreakdown } from "@/components/charts/chart-kit";
import { PeriodSelect, periodLabel } from "@/components/report/period-select";
import { ExportMenu } from "@/components/report/export-menu";
import { ExpenseDialog } from "./expense-dialog";
import { useActions, useDb, usePermission } from "@/store/hooks";
import { siteCosts, type SiteCostSummary } from "@/lib/domain/metrics";
import { deleteExpense } from "@/features/misc/service";
import { EXPENSE_CATEGORY, EXPENSE_NATURE, type Tone } from "@/config/labels";
import { inPeriod, toISODate, type PeriodKey } from "@/lib/utils/dates";
import { downloadCsv } from "@/lib/utils/csv";
import { formatCurrency, formatDate, formatNumber } from "@/lib/utils/format";
import { userName } from "@/lib/domain/core";
import { cn } from "@/lib/utils";
import type { Expense, ExpenseCategory, ExpenseNature, Site } from "@/types/domain";

interface SiteRow {
  site: Site;
  c: SiteCostSummary;
}

const roundCents = (v: number) => Math.round(v * 100) / 100;

/** Soglie di utilizzo del budget: stesse per testo, barra e indicatori. */
const budgetText = (p: number) => (p >= 100 ? "text-danger" : p >= 85 ? "text-warning" : "");
const budgetTone = (p: number): Tone => (p >= 100 ? "danger" : p >= 85 ? "warning" : "navy");

const plural = (n: number, one: string, many: string) => `${formatNumber(n)} ${n === 1 ? one : many}`;

function sumCosts(rows: SiteRow[]) {
  const t = { budget: 0, materials: 0, labor: 0, laborHours: 0, suppliers: 0, equipment: 0, others: 0, estimatedExpenses: 0, registered: 0, estimated: 0, total: 0, commitments: 0, plannedMargin: 0, contracts: 0 };
  for (const { c } of rows) {
    t.budget += c.budget;
    t.materials += c.materials;
    t.labor += c.labor;
    t.laborHours += c.laborHours;
    t.suppliers += c.suppliers;
    t.equipment += c.equipment;
    t.others += c.others;
    t.estimatedExpenses += c.estimatedExpenses;
    t.registered += c.registered;
    t.estimated += c.estimated;
    t.total += c.total;
    t.commitments += c.commitments;
    if (c.plannedMargin !== null) {
      t.plannedMargin += c.plannedMargin;
      t.contracts += 1;
    }
  }
  return t;
}

export function CostsView() {
  const db = useDb();
  const can = usePermission();
  const { run } = useActions();
  const params = useSearchParams();
  const now = useMemo(() => new Date(), []);

  const [period, setPeriod] = useState<PeriodKey>("tutto");
  const [site, setSite] = useState(params.get("cantiere") ?? ALL);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState(ALL);
  const [nature, setNature] = useState(ALL);

  const liveSites = useMemo(() => db.sites.filter((s) => !s.deletedAt), [db.sites]);
  const rows: SiteRow[] = useMemo(
    () => liveSites.filter((s) => site === ALL || s.id === site).map((s) => ({ site: s, c: siteCosts(db, s.id, period, now) })),
    [db, liveSites, site, period, now],
  );
  const totals = useMemo(() => sumCosts(rows), [rows]);

  if (!can("costs.view")) return <AccessDenied message="I costi sono visibili solo al titolare." />;

  const canManage = can("costs.manage");
  const siteName = (id: string) => db.sites.find((s) => s.id === id)?.name ?? "—";
  const pLabel = periodLabel(period).toLowerCase();
  const periodText = periodLabel(period);
  const siteScope = site === ALL ? "Tutti i cantieri" : siteName(site);

  const expenses = db.expenses
    .filter((x) => (site === ALL || x.siteId === site) && inPeriod(x.date, period, now))
    .filter((x) => category === ALL || x.category === category)
    .filter((x) => nature === ALL || x.nature === nature)
    .filter((x) => !q || `${x.description} ${x.documentRef}`.toLowerCase().includes(q.toLowerCase()));
  const expensesTotal = expenses.reduce((s, x) => s + x.amount, 0);

  const parts = [
    { key: "materiali", label: "Materiali consumati", value: totals.materials, note: "da movimenti" },
    { key: "manodopera", label: "Manodopera stimata", value: totals.labor, note: `${formatNumber(totals.laborHours, 1)} h` },
    { key: "fornitori", label: "Fornitori e subappalti", value: totals.suppliers },
    { key: "mezzi", label: "Mezzi e noleggi", value: totals.equipment },
    { key: "altri", label: "Altri costi e spese stimate", value: totals.others + totals.estimatedExpenses, note: totals.estimatedExpenses ? `di cui ${formatCurrency(totals.estimatedExpenses)} stimati` : undefined },
  ];

  const pct = (c: SiteCostSummary) => (c.budget > 0 ? c.budgetUsedPct : 0);
  const money = (v: number) => <span className="tabular">{formatCurrency(v)}</span>;
  const totalPct = totals.budget > 0 ? (totals.total / totals.budget) * 100 : 0;
  const removeExpense = (x: Expense) => run(deleteExpense, { id: x.id }, { success: "Spesa eliminata" }).ok;

  /** Voci di dettaglio: in tabella da 1536px; sotto restano nel totale e nella scheda costi del cantiere. */
  const detail = { className: "hidden 2xl:table-cell", headerClassName: "hidden 2xl:table-cell" };
  const columns: Column<SiteRow>[] = [
    {
      key: "site",
      header: "Cantiere",
      sortValue: (r) => r.site.name,
      cell: (r) => (
        <Link
          href={`/cantieri/${r.site.id}?tab=costi`}
          className="block min-w-40 rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="block font-medium text-navy">{r.site.name}</span>
          <Mono className="text-xs">{r.site.code}</Mono>
        </Link>
      ),
    },
    { key: "budget", header: "Budget", align: "right", sortValue: (r) => r.c.budget, cell: (r) => money(r.c.budget) },
    { ...detail, key: "materials", header: "Materiali", align: "right", sortValue: (r) => r.c.materials, cell: (r) => money(r.c.materials) },
    { ...detail, key: "labor", header: "Manodopera (stima)", align: "right", sortValue: (r) => r.c.labor, cell: (r) => money(r.c.labor) },
    { ...detail, key: "suppliers", header: "Fornitori", align: "right", sortValue: (r) => r.c.suppliers, cell: (r) => money(r.c.suppliers) },
    { ...detail, key: "equipment", header: "Mezzi", align: "right", sortValue: (r) => r.c.equipment, cell: (r) => money(r.c.equipment) },
    { ...detail, key: "others", header: "Altri", align: "right", sortValue: (r) => r.c.others, cell: (r) => money(r.c.others) },
    { ...detail, key: "estimatedExpenses", header: "Spese stimate", align: "right", sortValue: (r) => r.c.estimatedExpenses, cell: (r) => money(r.c.estimatedExpenses) },
    { key: "total", header: "Totale costi", align: "right", sortValue: (r) => r.c.total, cell: (r) => <span className="font-semibold text-foreground tabular">{formatCurrency(r.c.total)}</span> },
    {
      key: "pct",
      header: "% budget",
      align: "right",
      sortValue: (r) => pct(r.c),
      cell: (r) => (
        <div className="ml-auto w-24">
          <p className={cn("text-right text-xs font-medium tabular", budgetText(pct(r.c)))}>{formatNumber(pct(r.c))}%</p>
          <ProgressBar value={Math.min(100, pct(r.c))} tone={budgetTone(pct(r.c))} className="mt-1" label={`Budget utilizzato ${r.site.name}`} />
        </div>
      ),
    },
    { key: "commitments", header: "Impegni", align: "right", sortValue: (r) => r.c.commitments, cell: (r) => <span className="text-muted-foreground tabular">{formatCurrency(r.c.commitments)}</span> },
    {
      key: "plannedMargin",
      header: "Margine previsto",
      align: "right",
      sortValue: (r) => r.c.plannedMargin ?? Number.NEGATIVE_INFINITY,
      cell: (r) => (r.c.plannedMargin === null ? <span className="text-muted-foreground">n.d.</span> : money(r.c.plannedMargin)),
    },
    {
      key: "projectedMargin",
      header: "Margine proiettato",
      align: "right",
      sortValue: (r) => r.c.projectedMargin ?? Number.NEGATIVE_INFINITY,
      cell: (r) =>
        r.c.projectedMargin === null ? (
          <span className="text-muted-foreground">n.d.</span>
        ) : (
          <span className={cn("tabular", r.c.projectedMargin < 0 && "font-medium text-danger")}>{formatCurrency(r.c.projectedMargin)}</span>
        ),
    },
  ];

  const supplierName = (x: Expense) => (x.supplierId ? db.suppliers.find((s) => s.id === x.supplierId)?.name ?? "—" : "Nessun fornitore");

  const expenseColumns: Column<Expense>[] = [
    { key: "date", header: "Data", sortValue: (x) => x.date, cell: (x) => <span className="whitespace-nowrap tabular">{formatDate(x.date)}</span> },
    {
      key: "description",
      header: "Descrizione",
      sortValue: (x) => x.description,
      cell: (x) => (
        <div className="min-w-48">
          <p className="font-medium text-foreground">{x.description}</p>
          <p className="text-xs text-muted-foreground">
            {supplierName(x)}
            {x.documentRef ? ` · ${x.documentRef}` : ""}
          </p>
        </div>
      ),
    },
    { key: "site", header: "Cantiere", sortValue: (x) => siteName(x.siteId), cell: (x) => siteName(x.siteId) },
    { key: "category", header: "Categoria", sortValue: (x) => x.category, cell: (x) => EXPENSE_CATEGORY[x.category] },
    { key: "nature", header: "Natura", sortValue: (x) => x.nature, cell: (x) => <StatusBadge def={EXPENSE_NATURE[x.nature]} /> },
    { key: "amount", header: "Importo", align: "right", sortValue: (x) => x.amount, cell: (x) => <span className="font-medium text-foreground tabular">{formatCurrency(x.amount)}</span> },
    ...(canManage
      ? [
          {
            key: "actions",
            header: "",
            align: "right" as const,
            className: "w-14",
            cell: (x: Expense) => <ExpenseActions expense={x} onDelete={() => removeExpense(x)} />,
          },
        ]
      : []),
  ];

  const exportSites = () => {
    downloadCsv(
      `costi-cantieri-${toISODate(now)}.csv`,
      ["Codice", "Cantiere", "Periodo", "Budget", "Materiali", "Ore manodopera", "Manodopera stimata", "Fornitori", "Mezzi", "Altri", "Spese stimate", "Costi registrati", "Costi stimati", "Totale costi", "% budget", "Impegni (ordini aperti)", "Importo contrattuale", "Margine previsto", "Margine proiettato"],
      rows.map(({ site: s, c }) => [
        s.code,
        s.name,
        periodLabel(period),
        roundCents(c.budget),
        roundCents(c.materials),
        roundCents(c.laborHours),
        roundCents(c.labor),
        roundCents(c.suppliers),
        roundCents(c.equipment),
        roundCents(c.others),
        roundCents(c.estimatedExpenses),
        roundCents(c.registered),
        roundCents(c.estimated),
        roundCents(c.total),
        Math.round(pct(c) * 10) / 10,
        roundCents(c.commitments),
        c.contractValue,
        c.plannedMargin === null ? null : roundCents(c.plannedMargin),
        c.projectedMargin === null ? null : roundCents(c.projectedMargin),
      ]),
    );
  };

  const exportExpenses = () => {
    downloadCsv(
      `spese-${toISODate(now)}.csv`,
      ["Data", "Cantiere", "Descrizione", "Categoria", "Natura", "Fornitore", "Documento", "Importo", "Registrata da"],
      expenses.map((x) => [
        x.date,
        siteName(x.siteId),
        x.description,
        EXPENSE_CATEGORY[x.category],
        EXPENSE_NATURE[x.nature].label,
        x.supplierId ? db.suppliers.find((s) => s.id === x.supplierId)?.name ?? "" : "",
        x.documentRef,
        roundCents(x.amount),
        userName(db, x.createdBy),
      ]),
    );
  };

  const siteOptions = liveSites.map((s) => ({ value: s.id, label: `${s.code} · ${s.name}` }));
  const expenseFilters = (category !== ALL ? 1 : 0) + (nature !== ALL ? 1 : 0);

  return (
    <>
      <PageHeader
        title="Costi e contabilità di cantiere"
        description="Controllo di gestione per cantiere: costi registrati, costi stimati e impegni restano separati."
        actions={
          <>
            <ExportMenu
              scope={`${periodText} · ${siteScope}`}
              items={[
                { key: "cantieri", label: "Costi per cantiere", detail: plural(rows.length, "cantiere", "cantieri"), onSelect: exportSites },
                {
                  key: "spese",
                  label: "Spese dell'elenco",
                  detail: `${plural(expenses.length, "spesa", "spese")} con i filtri dell'elenco`,
                  disabled: expenses.length === 0,
                  onSelect: exportExpenses,
                },
              ]}
            />
            {canManage && (
              <ExpenseDialog
                defaultSiteId={site !== ALL ? site : null}
                trigger={
                  <Button>
                    <Plus /> Nuova spesa
                  </Button>
                }
              />
            )}
          </>
        }
      />

      <FilterBar summary={`${plural(rows.length, "cantiere", "cantieri")} · impegni calcolati sugli ordini aperti a oggi`}>
        <PeriodSelect value={period} onChange={setPeriod} />
        <FilterSelect label="Cantiere" value={site} onChange={setSite} options={siteOptions} allLabel="Tutti i cantieri" />
      </FilterBar>

      <KpiStrip cols={6} className="lg:grid-cols-3 2xl:grid-cols-6" label={`Riepilogo costi · ${periodText} · ${siteScope}`}>
        <KpiStripItem
          label="Totale costi"
          value={formatCurrency(totals.total, { compact: true })}
          hint={totals.budget > 0 ? `${formatNumber(totalPct)}% del budget` : "Registrati + stimati"}
          tone={totalPct >= 100 ? "danger" : undefined}
        />
        <KpiStripItem label="Costi registrati" value={formatCurrency(totals.registered, { compact: true })} hint="Materiali + spese documentate" />
        <KpiStripItem label="Costi stimati" value={formatCurrency(totals.estimated, { compact: true })} hint="Manodopera e spese stimate" />
        <KpiStripItem label="Budget preventivato" value={formatCurrency(totals.budget, { compact: true })} hint={plural(rows.length, "cantiere", "cantieri")} />
        <KpiStripItem label="Impegni" value={formatCurrency(totals.commitments, { compact: true })} hint="Ordini aperti · non sono ancora costi" />
        <KpiStripItem
          label="Margine previsto"
          value={totals.contracts ? formatCurrency(totals.plannedMargin, { compact: true }) : "n.d."}
          hint={totals.contracts ? `Su ${plural(totals.contracts, "contratto", "contratti")} con importo` : "Nessun importo contrattuale"}
          tone={totals.contracts && totals.plannedMargin < 0 ? "danger" : undefined}
        />
      </KpiStrip>

      <div className="space-y-4 md:space-y-6">
        <section aria-labelledby="costi-per-cantiere" className="min-w-0">
          <SectionHeading
            id="costi-per-cantiere"
            title="Costi per cantiere"
            description={
              <>
                {periodText}
                <span className="2xl:hidden"> · il dettaglio per voce è nella scheda di ogni cantiere</span>
              </>
            }
          />
          <DataTable
            rows={rows}
            columns={columns}
            rowKey={(r) => r.site.id}
            rowHref={(r) => `/cantieri/${r.site.id}?tab=costi`}
            initialSort={{ key: "total", dir: "desc" }}
            pageSize={20}
            empty={<EmptyState compact title="Nessun cantiere" />}
            mobileCard={(r) => (
              <div className="space-y-1">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 truncate text-sm font-semibold text-navy">{r.site.name}</p>
                  <p className="shrink-0 text-sm font-semibold text-foreground tabular">{formatCurrency(r.c.total)}</p>
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {r.site.code} · budget {formatCurrency(r.c.budget)}
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <ProgressBar value={Math.min(100, pct(r.c))} tone={budgetTone(pct(r.c))} className="flex-1" label={`Budget utilizzato: ${formatNumber(pct(r.c))}%`} />
                  <span className={cn("w-12 shrink-0 text-right text-xs font-medium tabular", budgetText(pct(r.c)))}>{formatNumber(pct(r.c))}%</span>
                </div>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1 text-xs">
                  <MiniStat label="Registrati" value={formatCurrency(r.c.registered)} />
                  <MiniStat label="Stimati" value={formatCurrency(r.c.estimated)} />
                  <MiniStat label="Impegni" value={formatCurrency(r.c.commitments)} />
                  <MiniStat label="Margine previsto" value={r.c.plannedMargin === null ? "n.d." : formatCurrency(r.c.plannedMargin)} />
                </dl>
              </div>
            )}
          />
          <div className="mt-3 rounded-lg border bg-surface-subtle px-4 py-3.5 md:px-5">
            <p className="text-xs font-semibold text-navy">Totale aziendale</p>
            <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 xl:grid-cols-6">
              <TotalItem label="Budget" value={totals.budget} />
              <TotalItem label="Registrati" value={totals.registered} />
              <TotalItem label="Stimati" value={totals.estimated} />
              <TotalItem label="Totale costi" value={totals.total} strong />
              <TotalItem label="Impegni" value={totals.commitments} />
              <TotalItem label="Margine previsto" value={totals.contracts ? totals.plannedMargin : null} />
            </dl>
          </div>
        </section>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <SectionCard title="Composizione dei costi" description={`${siteScope} · ${pLabel}`}>
            <SegmentedBreakdown parts={parts} />
          </SectionCard>
          <SectionCard className="xl:col-span-2" title="Come leggere i numeri">
            <dl className="grid grid-cols-1 gap-x-6 gap-y-4 text-sm md:grid-cols-2">
              <div>
                <dt className="font-semibold text-navy">Costi registrati</dt>
                <dd className="mt-0.5 text-muted-foreground">Materiali scaricati ai cantieri (al costo unitario del movimento, al netto dei resi) più le spese con documento: fornitori e subappalti, mezzi e noleggi, altri costi.</dd>
              </div>
              <div>
                <dt className="font-semibold text-navy">Costi stimati</dt>
                <dd className="mt-0.5 text-muted-foreground">Manodopera stimata come ore dei rapportini inviati o approvati × costo orario indicativo del dipendente, più le spese inserite come stima interna non ancora documentata.</dd>
              </div>
              <div>
                <dt className="font-semibold text-navy">Impegni</dt>
                <dd className="mt-0.5 text-muted-foreground">Valore residuo degli ordini fornitore inviati o confermati e non ancora consegnati. Non sono costi: lo diventano quando la merce viene ricevuta e scaricata al cantiere.</dd>
              </div>
              <div>
                <dt className="font-semibold text-navy">Margini</dt>
                <dd className="mt-0.5 text-muted-foreground">Previsto = importo contrattuale − budget. Proiettato = importo contrattuale − costi totali ÷ avanzamento dichiarato: proiezione lineare, calcolata solo su «Tutto il periodo».</dd>
              </div>
            </dl>
            <p className="mt-4 flex gap-2 rounded-md border bg-surface-subtle px-3 py-2.5 text-xs text-muted-foreground-strong">
              <Info className="mt-px size-3.5 shrink-0" aria-hidden />
              Dati dimostrativi a fini gestionali: non sono dati contabili certificati e non sostituiscono la contabilità aziendale o la consulenza del commercialista.
            </p>
          </SectionCard>
        </div>

        <section aria-labelledby="spese-cantiere" className="min-w-0">
          <SectionHeading id="spese-cantiere" title="Spese registrate e stimate" description={periodText} />
          <FilterBar
            search={<SearchInput value={q} onChange={setQ} placeholder="Cerca descrizione o documento…" />}
            activeCount={expenseFilters}
            onReset={() => {
              setCategory(ALL);
              setNature(ALL);
            }}
            summary={`${plural(expenses.length, "spesa", "spese")} · ${formatCurrency(expensesTotal)}`}
            resultCount={expenses.length}
          >
            <FilterSelect
              label="Categoria"
              value={category}
              onChange={setCategory}
              options={(Object.keys(EXPENSE_CATEGORY) as ExpenseCategory[]).map((c) => ({ value: c, label: EXPENSE_CATEGORY[c] }))}
              allLabel="Tutte le categorie"
            />
            <FilterSelect
              label="Natura"
              value={nature}
              onChange={setNature}
              options={(Object.keys(EXPENSE_NATURE) as ExpenseNature[]).map((n) => ({ value: n, label: EXPENSE_NATURE[n].label }))}
              allLabel="Registrate e stimate"
            />
          </FilterBar>
          <DataTable
            rows={expenses}
            columns={expenseColumns}
            rowKey={(x) => x.id}
            initialSort={{ key: "date", dir: "desc" }}
            empty={<EmptyState compact title="Nessuna spesa nel periodo" description={canManage ? "Usa «Nuova spesa» per registrarne una." : undefined} />}
            mobileCard={(x) => (
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-start justify-between gap-3">
                    <p className="line-clamp-2 min-w-0 text-sm font-semibold text-navy">{x.description}</p>
                    <p className="shrink-0 text-sm font-semibold text-foreground tabular">{formatCurrency(x.amount)}</p>
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {formatDate(x.date)} · {siteName(x.siteId)}
                  </p>
                  <div className="flex min-w-0 items-center gap-2 pt-0.5">
                    <StatusBadge def={EXPENSE_NATURE[x.nature]} />
                    <span className="min-w-0 truncate text-xs text-muted-foreground">
                      {EXPENSE_CATEGORY[x.category]}
                      {x.documentRef ? ` · ${x.documentRef}` : ""}
                    </span>
                  </div>
                </div>
                {canManage && (
                  <div className="-mt-1 -mr-2 shrink-0">
                    <ExpenseActions expense={x} onDelete={() => removeExpense(x)} />
                  </div>
                )}
              </div>
            )}
          />
        </section>
      </div>
    </>
  );
}

function SectionHeading({ id, title, description }: { id: string; title: string; description?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <h2 id={id} className="text-[0.9375rem] leading-6 font-semibold text-navy">
        {title}
      </h2>
      {description && <p className="text-xs text-muted-foreground">{description}</p>}
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium text-foreground tabular">{value}</dd>
    </div>
  );
}

function TotalItem({ label, value, strong }: { label: string; value: number | null; strong?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("mt-0.5 text-sm tabular", strong ? "font-semibold text-navy" : "font-medium text-foreground")}>{value === null ? "n.d." : formatCurrency(value)}</dd>
    </div>
  );
}

/** Azioni di riga della spesa: l'eliminazione sta nel menu ⋯, con il testo, e chiede conferma. */
function ExpenseActions({ expense, onDelete }: { expense: Expense; onDelete: () => boolean }) {
  return (
    <MoreActions label={`Azioni per la spesa «${expense.description}»`}>
      <ConfirmDialog
        trigger={
          <DropdownMenuItem variant="destructive" onSelect={(e) => e.preventDefault()}>
            <Trash2 aria-hidden /> Elimina spesa
          </DropdownMenuItem>
        }
        title="Eliminare la spesa?"
        description={`«${expense.description}» (${formatCurrency(expense.amount)}) verrà rimossa dai costi del cantiere. L'eliminazione resta nel registro delle operazioni.`}
        confirmLabel="Elimina"
        destructive
        onConfirm={onDelete}
      />
    </MoreActions>
  );
}
