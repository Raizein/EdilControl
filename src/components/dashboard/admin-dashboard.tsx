"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertOctagon,
  ArrowRight,
  Boxes,
  Building2,
  CheckCircle2,
  ClipboardList,
  Clock,
  PackagePlus,
  Plus,
  TrendingDown,
  Users,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { KpiCard } from "@/components/shared/kpi-card";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { ProgressBar } from "@/components/shared/misc";
import { EmptyState } from "@/components/shared/empty-state";
import { ColumnChart, RankedBars, SegmentedBreakdown } from "@/components/charts/chart-kit";
import { useCurrentUser, useDb } from "@/store/hooks";
import { companyKpis, isSiteLate, monthlyTrend, siteAlerts, siteCosts } from "@/lib/domain/metrics";
import { buildStockIndex, consumptionValue, lowStockProducts, movementSign } from "@/lib/domain/inventory";
import { MOVEMENT_TYPE, PRODUCT_CATEGORY, REPORT_STATUS, REQUEST_STATUS, SITE_STATUS } from "@/config/labels";
import { PERIODS, inPeriod, type PeriodKey } from "@/lib/utils/dates";
import { formatCurrency, formatDate, formatQty, formatRelative } from "@/lib/utils/format";
import { employeeName, userName } from "@/lib/domain/core";
import { cn } from "@/lib/utils";

export function AdminDashboard() {
  const db = useDb();
  const user = useCurrentUser();
  const [period, setPeriod] = useState<PeriodKey>("30g");
  const now = useMemo(() => new Date(), []);
  const periodLabel = PERIODS.find((p) => p.key === period)?.label.toLowerCase() ?? "";

  const kpi = useMemo(() => companyKpis(db, period, now), [db, period, now]);
  const alerts = useMemo(() => siteAlerts(db, now), [db, now]);
  const trend = useMemo(() => monthlyTrend(db, 6, now), [db, now]);
  const index = useMemo(() => buildStockIndex(db.movements), [db.movements]);
  const low = useMemo(() => lowStockProducts(db, index), [db, index]);

  const liveSites = db.sites
    .filter((s) => !s.deletedAt && s.status !== "archiviato")
    .sort((a, b) => Number(isSiteLate(b, now)) - Number(isSiteLate(a, now)) || b.progress - a.progress);

  const costParts = useMemo(() => {
    const totals = { materials: 0, labor: 0, suppliers: 0, equipment: 0, others: 0 };
    for (const s of db.sites) {
      const c = siteCosts(db, s.id, period, now);
      totals.materials += c.materials;
      totals.labor += c.labor;
      totals.suppliers += c.suppliers;
      totals.equipment += c.equipment;
      totals.others += c.others;
    }
    return [
      { key: "materials", label: "Materiali", value: totals.materials },
      { key: "labor", label: "Manodopera", value: totals.labor, note: "stimata" },
      { key: "suppliers", label: "Fornitori e subappalti", value: totals.suppliers },
      { key: "equipment", label: "Mezzi e noleggi", value: totals.equipment },
      { key: "others", label: "Altri costi", value: totals.others },
    ];
  }, [db, period, now]);

  const consumptionByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of db.movements) {
      if (!inPeriod(m.occurredAt, period, now)) continue;
      const v = consumptionValue(m);
      if (!v) continue;
      const p = db.products.find((x) => x.id === m.productId);
      if (!p) continue;
      map.set(p.category, (map.get(p.category) ?? 0) + v);
    }
    return [...map.entries()]
      .map(([k, v]) => ({ key: k, label: PRODUCT_CATEGORY[k as keyof typeof PRODUCT_CATEGORY], value: v }))
      .filter((r) => r.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [db, period, now]);

  const recentReports = [...db.dailyReports].filter((r) => r.status !== "bozza").sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).slice(0, 5);
  const recentRequests = [...db.materialRequests].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5);
  const recentMovements = [...db.movements].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 6);
  const siteName = (id: string | null) => db.sites.find((s) => s.id === id)?.name ?? "—";

  return (
    <>
      <PageHeader
        title={`${now.getHours() < 13 ? "Buongiorno" : now.getHours() < 18 ? "Buon pomeriggio" : "Buonasera"}, ${user.fullName.split(" ")[0]}`}
        description={
          <>
            <span className="capitalize">{new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(now)}</span>
            {` · situazione di ${db.organization.name}. Tutti i valori sono calcolati dai dati registrati.`}
          </>
        }
        actions={
          <>
            <Select value={period} onValueChange={(v) => setPeriod(v as PeriodKey)}>
              <SelectTrigger className="w-full sm:w-48" aria-label="Periodo">
                <Clock className="size-4 text-muted-foreground" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                {PERIODS.map((p) => <SelectItem key={p.key} value={p.key}>{p.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button asChild>
              <Link href="/cantieri/nuovo"><Plus /> Nuovo cantiere</Link>
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Cantieri attivi" value={kpi.activeSites} hint={`${kpi.planningSites} in pianificazione`} icon={Building2} href="/cantieri?stato=operativi" />
        <KpiCard label="Cantieri in ritardo" value={kpi.lateSites} hint="Stato o data di fine superata" icon={AlertOctagon} tone={kpi.lateSites ? "danger" : "success"} href="/cantieri?stato=in_ritardo" emphasis={kpi.lateSites > 0} />
        <KpiCard label="Cantieri completati" value={kpi.completedSites} icon={CheckCircle2} tone="success" href="/cantieri?stato=completato" />
        <KpiCard label="Dipendenti attivi" value={kpi.activeEmployees} hint={`su ${kpi.totalEmployees} in organico`} icon={Users} tone="info" href="/personale" />
        <KpiCard label="Richieste in attesa" value={kpi.pendingRequests} hint={`${kpi.reportsToReview} rapportini da revisionare`} icon={PackagePlus} tone="amber" href="/richieste?stato=in_attesa" emphasis={kpi.pendingRequests > 0} />
        <KpiCard label="Valore magazzino" value={formatCurrency(kpi.inventoryValue, { compact: true })} hint={`${kpi.lowStock} prodotti sotto scorta`} icon={Boxes} tone={kpi.lowStock ? "warning" : "navy"} href="/magazzino" />
        <KpiCard label="Consumi materiali" value={formatCurrency(kpi.consumption, { compact: true })} hint={`Scarichi netti · ${periodLabel}`} icon={TrendingDown} href="/report" />
        <KpiCard label="Costi registrati" value={formatCurrency(kpi.registeredCosts, { compact: true })} hint={`Materiali e spese · ${periodLabel}`} icon={Wallet} href="/costi" />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <SectionCard
          className="xl:col-span-2"
          title="Avanzamento cantieri"
          description="Percentuale dichiarata e utilizzo del budget (costi registrati e stimati)"
          action={<Button asChild variant="ghost" size="sm"><Link href="/cantieri">Tutti <ArrowRight /></Link></Button>}
          contentClassName="p-0"
        >
          <ul className="divide-y">
            {liveSites.map((s) => {
              const c = siteCosts(db, s.id, "tutto", now);
              const late = isSiteLate(s, now);
              return (
                <li key={s.id}>
                  <Link href={`/cantieri/${s.id}`} className="grid grid-cols-1 gap-2 px-4 py-3 hover:bg-muted/40 sm:grid-cols-[1fr_180px_150px] sm:items-center sm:gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-medium text-foreground">{s.name}</p>
                        <StatusBadge def={late && s.status === "attivo" ? SITE_STATUS.in_ritardo : SITE_STATUS[s.status]} />
                      </div>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {s.code} · {s.city} · {employeeName(db, s.foremanId)} · fine prevista {formatDate(s.expectedEndDate)}
                      </p>
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-xs"><span className="text-muted-foreground">Avanzamento</span><span className="font-medium tabular">{s.progress}%</span></div>
                      <ProgressBar value={s.progress} tone={late ? "danger" : s.status === "completato" ? "success" : "navy"} label={`Avanzamento ${s.name}`} />
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-xs"><span className="text-muted-foreground">Budget</span><span className={cn("font-medium tabular", c.budgetUsedPct >= 90 && "text-warning", c.budgetUsedPct >= 100 && "text-danger")}>{Math.round(c.budgetUsedPct)}%</span></div>
                      <ProgressBar value={c.budgetUsedPct} tone={c.budgetUsedPct >= 100 ? "danger" : c.budgetUsedPct >= 90 ? "warning" : "amber"} label={`Budget ${s.name}`} />
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </SectionCard>

        <SectionCard title="Cantieri con criticità" description="Ritardi, budget, attività e segnalazioni" contentClassName="p-0">
          {alerts.length === 0 ? (
            <EmptyState compact icon={CheckCircle2} title="Nessuna criticità" description="Tutti i cantieri sono nei parametri." />
          ) : (
            <ul className="divide-y">
              {alerts.map((a) => (
                <li key={a.site.id}>
                  <Link href={`/cantieri/${a.site.id}`} className="flex gap-3 px-4 py-3 hover:bg-muted/40">
                    <span className={cn("mt-1 size-2 shrink-0 rounded-full", a.severity === "alta" ? "bg-danger" : "bg-warning")} aria-hidden />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{a.site.name}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{a.reasons.join(" · ")}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <SectionCard className="xl:col-span-2" title="Andamento mensile dei costi" description="Ultimi 6 mesi · materiali da movimenti, manodopera stimata da rapportini, spese registrate">
          <ColumnChart
            data={trend}
            xKey="label"
            stacked
            series={[
              { key: "materiali", label: "Materiali" },
              { key: "manodopera", label: "Manodopera (stima)" },
              { key: "spese", label: "Spese registrate" },
            ]}
          />
        </SectionCard>
        <SectionCard title="Distribuzione dei costi" description={`Tutti i cantieri · ${periodLabel}`}>
          <SegmentedBreakdown parts={costParts} />
        </SectionCard>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <SectionCard title="Consumi materiali per categoria" description={`Valore scaricato ai cantieri · ${periodLabel}`}>
          <RankedBars rows={consumptionByCategory} />
        </SectionCard>
        <SectionCard
          title="Materiali sotto scorta"
          description="Giacenza totale inferiore alla scorta minima"
          action={<Button asChild variant="ghost" size="sm"><Link href="/magazzino?scorta=bassa">Magazzino <ArrowRight /></Link></Button>}
          contentClassName="p-0"
        >
          {low.length === 0 ? (
            <EmptyState compact icon={CheckCircle2} title="Scorte regolari" />
          ) : (
            <ul className="divide-y">
              {low.map(({ product, stock }) => (
                <li key={product.id}>
                  <Link href={`/magazzino/${product.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/40">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{product.name}</span>
                      <span className="font-mono text-xs text-muted-foreground">{product.sku}</span>
                    </span>
                    <span className="text-right">
                      <span className="block text-sm font-semibold text-danger tabular">{formatQty(stock, product.unit)}</span>
                      <span className="block text-xs text-muted-foreground">min {formatQty(product.minStock, product.unit)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
        <SectionCard
          title="Ultimi movimenti di magazzino"
          action={<Button asChild variant="ghost" size="sm"><Link href="/magazzino?tab=movimenti">Storico <ArrowRight /></Link></Button>}
          contentClassName="p-0"
        >
          <ul className="divide-y">
            {recentMovements.map((m) => {
              const p = db.products.find((x) => x.id === m.productId);
              const sign = movementSign(m);
              return (
                <li key={m.id}>
                  <Link href={`/magazzino/${m.productId}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/50">
                  <StatusBadge def={MOVEMENT_TYPE[m.type]} label={MOVEMENT_TYPE[m.type].short} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{p?.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{m.siteId ? siteName(m.siteId) : m.reason} · {formatRelative(m.occurredAt, now)}</span>
                  </span>
                  <span className={cn("shrink-0 whitespace-nowrap text-sm font-medium tabular", sign > 0 ? "text-success" : sign < 0 ? "text-foreground" : "text-muted-foreground")}>
                    {sign > 0 ? "+" : sign < 0 ? "−" : "↔"}{p ? formatQty(m.quantity, p.unit) : m.quantity}
                  </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </SectionCard>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard
          title="Ultimi rapportini"
          action={<Button asChild variant="ghost" size="sm"><Link href="/rapportini">Tutti <ArrowRight /></Link></Button>}
          contentClassName="p-0"
        >
          <ul className="divide-y">
            {recentReports.map((r) => (
              <li key={r.id}>
                <Link href={`/rapportini/${r.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/40">
                  <ClipboardList className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{r.number} · {siteName(r.siteId)}</span>
                    <span className="block truncate text-xs text-muted-foreground">{formatDate(r.date)} · {userName(db, r.authorId)} · {r.workers.length} persone</span>
                  </span>
                  <StatusBadge def={REPORT_STATUS[r.status]} />
                </Link>
              </li>
            ))}
          </ul>
        </SectionCard>
        <SectionCard
          title="Ultime richieste materiali"
          action={<Button asChild variant="ghost" size="sm"><Link href="/richieste">Tutte <ArrowRight /></Link></Button>}
          contentClassName="p-0"
        >
          <ul className="divide-y">
            {recentRequests.map((r) => (
              <li key={r.id}>
                <Link href={`/richieste/${r.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/40">
                  <PackagePlus className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{r.number} · {siteName(r.siteId)}</span>
                    <span className="block truncate text-xs text-muted-foreground">{r.items.length} {r.items.length === 1 ? "prodotto" : "prodotti"} · necessaria entro {formatDate(r.neededBy)}</span>
                  </span>
                  <StatusBadge def={REQUEST_STATUS[r.status]} />
                </Link>
              </li>
            ))}
          </ul>
        </SectionCard>
      </div>

      <SectionCard className="mt-4" title="Attività recenti" description="Registro delle operazioni (audit log)" contentClassName="p-0">
        <ul className="divide-y">
          {db.auditLogs.slice(0, 8).map((l) => (
            <li key={l.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <span className="w-24 shrink-0 text-xs text-muted-foreground">{formatRelative(l.at, now)}</span>
              <span className="min-w-0 flex-1 truncate">{l.summary}</span>
              <span className="hidden shrink-0 text-xs text-muted-foreground sm:block">{userName(db, l.userId)}</span>
            </li>
          ))}
        </ul>
      </SectionCard>
    </>
  );
}
