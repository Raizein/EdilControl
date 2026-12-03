"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Download, HandCoins, Landmark, Plus, ReceiptText, Scale, Trash2, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { KpiCard } from "@/components/shared/kpi-card";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, SearchInput } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { AccessDenied, Mono, ProgressBar } from "@/components/shared/misc";
import { SegmentedBreakdown } from "@/components/charts/chart-kit";
import { PeriodSelect, periodLabel } from "@/components/report/period-select";
import { ExpenseDialog } from "./expense-dialog";
import { useActions, useDb, usePermission } from "@/store/hooks";
import { siteCosts, type SiteCostSummary } from "@/lib/domain/metrics";
import { deleteExpense } from "@/features/misc/service";
import { EXPENSE_CATEGORY, EXPENSE_NATURE } from "@/config/labels";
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

  const columns: Column<SiteRow>[] = [
    {
      key: "site",
      header: "Cantiere",
      sortValue: (r) => r.site.name,
      cell: (r) => (
        <Link href={`/cantieri/${r.site.id}?tab=costi`} className="block min-w-40 hover:underline" onClick={(e) => e.stopPropagation()}>
          <span className="block font-medium text-navy">{r.site.name}</span>
          <Mono>{r.site.code}</Mono>
        </Link>
      ),
    },
    { key: "budget", header: "Budget", align: "right", sortValue: (r) => r.c.budget, cell: (r) => money(r.c.budget) },
    { key: "materials", header: "Materiali", align: "right", sortValue: (r) => r.c.materials, cell: (r) => money(r.c.materials) },
    { key: "labor", header: "Manodopera stim.", align: "right", sortValue: (r) => r.c.labor, cell: (r) => money(r.c.labor) },
    { key: "suppliers", header: "Fornitori", align: "right", sortValue: (r) => r.c.suppliers, cell: (r) => money(r.c.suppliers) },
    { key: "equipment", header: "Mezzi", align: "right", sortValue: (r) => r.c.equipment, cell: (r) => money(r.c.equipment) },
    { key: "others", header: "Altri", align: "right", sortValue: (r) => r.c.others, cell: (r) => money(r.c.others) },
    { key: "estimatedExpenses", header: "Spese stimate", align: "right", sortValue: (r) => r.c.estimatedExpenses, cell: (r) => money(r.c.estimatedExpenses) },
    { key: "total", header: "Totale costi", align: "right", sortValue: (r) => r.c.total, cell: (r) => <span className="font-semibold tabular">{formatCurrency(r.c.total)}</span> },
    {
      key: "pct",
      header: "% budget",
      align: "right",
      sortValue: (r) => pct(r.c),
      cell: (r) => (
        <div className="ml-auto w-24">
          <p className={cn("text-right text-xs font-medium tabular", pct(r.c) >= 100 ? "text-danger" : pct(r.c) >= 85 ? "text-warning" : "")}>{formatNumber(pct(r.c))}%</p>
          <ProgressBar value={Math.min(100, pct(r.c))} tone={pct(r.c) >= 100 ? "danger" : pct(r.c) >= 85 ? "warning" : "navy"} className="mt-1" />
        </div>
      ),
    },
    { key: "commitments", header: "Impegni", align: "right", sortValue: (r) => r.c.commitments, cell: (r) => <span className="tabular text-muted-foreground">{formatCurrency(r.c.commitments)}</span> },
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

  const expenseColumns: Column<Expense>[] = [
    { key: "date", header: "Data", sortValue: (x) => x.date, cell: (x) => <span className="tabular">{formatDate(x.date)}</span> },
    { key: "site", header: "Cantiere", sortValue: (x) => siteName(x.siteId), cell: (x) => siteName(x.siteId) },
    {
      key: "description",
      header: "Descrizione",
      sortValue: (x) => x.description,
      cell: (x) => (
        <div className="min-w-48">
          <p className="font-medium">{x.description}</p>
          <p className="text-xs text-muted-foreground">
            {x.supplierId ? db.suppliers.find((s) => s.id === x.supplierId)?.name ?? "—" : "Nessun fornitore"}
            {x.documentRef ? ` · ${x.documentRef}` : ""}
          </p>
        </div>
      ),
    },
    { key: "category", header: "Categoria", sortValue: (x) => x.category, cell: (x) => EXPENSE_CATEGORY[x.category] },
    { key: "nature", header: "Natura", sortValue: (x) => x.nature, cell: (x) => <StatusBadge def={EXPENSE_NATURE[x.nature]} /> },
    { key: "amount", header: "Importo", align: "right", sortValue: (x) => x.amount, cell: (x) => <span className="font-medium tabular">{formatCurrency(x.amount)}</span> },
    ...(canManage
      ? [
          {
            key: "actions",
            header: "",
            align: "right" as const,
            cell: (x: Expense) => <DeleteExpenseButton expense={x} onDelete={() => run(deleteExpense, { id: x.id }, { success: "Spesa eliminata" }).ok} />,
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

  return (
    <>
      <PageHeader
        title="Costi e contabilità di cantiere"
        description="Controllo di gestione per cantiere: costi registrati, costi stimati e impegni sono tenuti separati."
        actions={
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <PeriodSelect value={period} onChange={setPeriod} />
            <Button variant="outline" onClick={exportSites}><Download /> CSV costi</Button>
            {canManage && <ExpenseDialog defaultSiteId={site !== ALL ? site : null} trigger={<Button><Plus /> Nuova spesa</Button>} />}
          </div>
        }
      />

      <FilterBar>
        <FilterSelect label="Cantiere" value={site} onChange={setSite} options={siteOptions} allLabel="Tutti i cantieri" />
        <p className="text-xs text-muted-foreground sm:ml-2">Periodo: {pLabel}. Gli impegni riflettono sempre la situazione attuale degli ordini.</p>
      </FilterBar>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <KpiCard label="Costi registrati" value={formatCurrency(totals.registered, { compact: true })} hint="Materiali + spese documentate" icon={ReceiptText} />
        <KpiCard label="Costi stimati" value={formatCurrency(totals.estimated, { compact: true })} hint="Manodopera e spese stimate" icon={Scale} tone="amber" />
        <KpiCard label="Totale costi" value={formatCurrency(totals.total, { compact: true })} hint={totals.budget > 0 ? `${formatNumber((totals.total / totals.budget) * 100)}% del budget` : undefined} icon={Wallet} tone="info" />
        <KpiCard label="Budget preventivato" value={formatCurrency(totals.budget, { compact: true })} hint={`${rows.length} ${rows.length === 1 ? "cantiere" : "cantieri"}`} icon={Landmark} tone="neutral" />
        <KpiCard label="Impegni (ordini aperti)" value={formatCurrency(totals.commitments, { compact: true })} hint="Non sono ancora costi" icon={HandCoins} tone="neutral" />
        <KpiCard
          label="Margine previsto"
          value={totals.contracts ? formatCurrency(totals.plannedMargin, { compact: true }) : "n.d."}
          hint={totals.contracts ? `Su ${totals.contracts} contratti con importo` : "Nessun importo contrattuale"}
          icon={Scale}
          tone={totals.plannedMargin < 0 ? "danger" : "success"}
        />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <SectionCard className="min-w-0" title="Composizione dei costi" description={`Tutti i cantieri selezionati · ${pLabel}`}>
          <SegmentedBreakdown parts={parts} />
        </SectionCard>
        <SectionCard className="min-w-0 xl:col-span-2" title="Come leggere i numeri">
          <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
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
              <dd className="mt-0.5 text-muted-foreground">Previsto = importo contrattuale − budget. Proiettato = importo contrattuale − costi totali ÷ avanzamento dichiarato: proiezione lineare, calcolata solo su “Tutto il periodo”.</dd>
            </div>
          </dl>
          <p className="mt-3 rounded-md bg-amber-soft px-3 py-2 text-xs text-[#7a4f0e]">
            Dati dimostrativi a fini gestionali: non sono dati contabili certificati e non sostituiscono la contabilità aziendale o la consulenza del commercialista.
          </p>
        </SectionCard>
      </div>

      <h2 className="mt-6 mb-2 text-sm font-semibold text-navy">Costi per cantiere</h2>
      <div className="flex min-w-0 flex-col gap-2">
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(r) => r.site.id}
          rowHref={(r) => `/cantieri/${r.site.id}?tab=costi`}
          initialSort={{ key: "total", dir: "desc" }}
          pageSize={20}
          empty={<EmptyState compact title="Nessun cantiere" />}
          mobileCard={(r) => (
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-navy">{r.site.name}</p>
                  <p className="text-xs text-muted-foreground"><Mono>{r.site.code}</Mono> · budget {formatCurrency(r.c.budget)}</p>
                </div>
                <p className="text-right text-sm font-semibold tabular">{formatCurrency(r.c.total)}</p>
              </div>
              <ProgressBar value={Math.min(100, pct(r.c))} tone={pct(r.c) >= 100 ? "danger" : pct(r.c) >= 85 ? "warning" : "navy"} />
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                <dt className="text-muted-foreground">Registrati</dt><dd className="text-right tabular">{formatCurrency(r.c.registered)}</dd>
                <dt className="text-muted-foreground">Stimati</dt><dd className="text-right tabular">{formatCurrency(r.c.estimated)}</dd>
                <dt className="text-muted-foreground">Impegni</dt><dd className="text-right tabular">{formatCurrency(r.c.commitments)}</dd>
                <dt className="text-muted-foreground">% budget</dt><dd className="text-right tabular">{formatNumber(pct(r.c))}%</dd>
                <dt className="text-muted-foreground">Margine previsto</dt><dd className="text-right tabular">{r.c.plannedMargin === null ? "n.d." : formatCurrency(r.c.plannedMargin)}</dd>
              </dl>
            </div>
          )}
        />
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg border bg-muted/30 px-4 py-3 text-sm sm:grid-cols-4 lg:grid-cols-7">
          <p className="col-span-2 font-semibold text-navy sm:col-span-4 lg:col-span-1">Totale aziendale</p>
          <TotalItem label="Budget" value={totals.budget} />
          <TotalItem label="Registrati" value={totals.registered} />
          <TotalItem label="Stimati" value={totals.estimated} />
          <TotalItem label="Totale costi" value={totals.total} strong />
          <TotalItem label="Impegni" value={totals.commitments} />
          <TotalItem label="Margine previsto" value={totals.contracts ? totals.plannedMargin : null} />
        </div>
      </div>

      <div className="mt-6 mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-navy">Spese registrate e stimate</h2>
        <Button variant="outline" size="sm" onClick={exportExpenses} disabled={expenses.length === 0}><Download /> CSV spese</Button>
      </div>
      <FilterBar>
        <SearchInput value={q} onChange={setQ} placeholder="Cerca descrizione o documento…" className="sm:w-72" />
        <FilterSelect label="Categoria" value={category} onChange={setCategory} options={(Object.keys(EXPENSE_CATEGORY) as ExpenseCategory[]).map((c) => ({ value: c, label: EXPENSE_CATEGORY[c] }))} allLabel="Tutte le categorie" />
        <FilterSelect label="Natura" value={nature} onChange={setNature} options={(Object.keys(EXPENSE_NATURE) as ExpenseNature[]).map((n) => ({ value: n, label: EXPENSE_NATURE[n].label }))} allLabel="Registrate e stimate" />
        <p className="text-xs text-muted-foreground sm:ml-auto">{expenses.length} spese · {formatCurrency(expensesTotal)}</p>
      </FilterBar>
      <div className="flex min-w-0 flex-col">
        <DataTable
          rows={expenses}
          columns={expenseColumns}
          rowKey={(x) => x.id}
          initialSort={{ key: "date", dir: "desc" }}
          empty={<EmptyState compact title="Nessuna spesa nel periodo" description={canManage ? "Usa “Nuova spesa” per registrarne una." : undefined} />}
          mobileCard={(x) => (
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium">{x.description}</p>
                  <p className="text-xs text-muted-foreground">{formatDate(x.date)} · {siteName(x.siteId)}</p>
                </div>
                <p className="text-sm font-semibold tabular">{formatCurrency(x.amount)}</p>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge def={EXPENSE_NATURE[x.nature]} />
                <span className="text-xs text-muted-foreground">{EXPENSE_CATEGORY[x.category]}{x.documentRef ? ` · ${x.documentRef}` : ""}</span>
                {canManage && (
                  <span className="ml-auto">
                    <DeleteExpenseButton expense={x} onDelete={() => run(deleteExpense, { id: x.id }, { success: "Spesa eliminata" }).ok} />
                  </span>
                )}
              </div>
            </div>
          )}
        />
      </div>
    </>
  );
}

function TotalItem({ label, value, strong }: { label: string; value: number | null; strong?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("tabular", strong ? "font-semibold text-navy" : "font-medium")}>{value === null ? "n.d." : formatCurrency(value)}</p>
    </div>
  );
}

function DeleteExpenseButton({ expense, onDelete }: { expense: Expense; onDelete: () => boolean }) {
  return (
    <span onClick={(e) => e.stopPropagation()}>
      <ConfirmDialog
        trigger={<Button variant="ghost" size="icon" aria-label={`Elimina spesa ${expense.description}`}><Trash2 className="text-danger" /></Button>}
        title="Eliminare la spesa?"
        description={`“${expense.description}” (${formatCurrency(expense.amount)}) verrà rimossa dai costi del cantiere. L'operazione resta nello storico attività.`}
        confirmLabel="Elimina"
        destructive
        onConfirm={onDelete}
      />
    </span>
  );
}
