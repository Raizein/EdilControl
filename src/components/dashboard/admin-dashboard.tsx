"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertOctagon,
  ArrowRight,
  Bot,
  Boxes,
  Building2,
  CheckCircle2,
  ClipboardList,
  Clock,
  ListChecks,
  PackagePlus,
  Plus,
  TrendingDown,
  Users,
  ClipboardCheck,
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
import { MOVEMENT_TYPE, PRIORITY, PRODUCT_CATEGORY, REPORT_STATUS, SITE_STATUS } from "@/config/labels";
import { PERIODS, inPeriod, isPastDate, type PeriodKey } from "@/lib/utils/dates";
import { ActivityCalendar } from "./activity-calendar";
import { formatCurrency, formatDate, formatQty, formatRelative } from "@/lib/utils/format";
import { employeeName, userName } from "@/lib/domain/core";
import { cn } from "@/lib/utils";

export function AdminDashboard() {
  const db = useDb();
  const user = useCurrentUser();
  const workPending = db.workEntries.filter((w) => w.status === "da_verificare").length;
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
  const PRIORITY_RANK = { urgente: 0, alta: 1, media: 2, bassa: 3 } as const;
  const pending = db.materialRequests
    .filter((r) => r.status === "in_attesa")
    .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.neededBy.localeCompare(b.neededBy));
  const critical = db.activities
    .filter((a) => a.status !== "completata" && db.sites.some((s) => s.id === a.siteId && !s.deletedAt && s.status !== "archiviato"))
    .map((a) => ({
      activity: a,
      reason: a.status === "bloccata" ? "Bloccata" : isPastDate(a.dueDate, now) ? "Scaduta" : a.priority === "urgente" ? "Urgente" : "",
    }))
    .filter((x) => x.reason)
    .sort((x, y) => Number(y.activity.status === "bloccata") - Number(x.activity.status === "bloccata") || x.activity.dueDate.localeCompare(y.activity.dueDate));
  const monthConsumption = useMemo(() => db.movements.filter((m) => inPeriod(m.occurredAt, "30g", now)).reduce((sum, m) => sum + consumptionValue(m), 0), [db.movements, now]);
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
            <Button asChild variant="outline">
              <Link href="/assistente"><Bot /> Assistente digitale</Link>
            </Button>
            <Button asChild>
              <Link href="/cantieri/nuovo"><Plus /> Nuovo cantiere</Link>
            </Button>
          </>
        }
      />

      <h2 className="sr-only">Indicatori principali</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        <KpiCard label="Cantieri attivi" value={kpi.activeSites} hint={`${kpi.planningSites} in pianificazione · ${kpi.completedSites} completati`} icon={Building2} href="/cantieri?stato=operativi" />
        <KpiCard label="Cantieri in ritardo" value={kpi.lateSites} hint="Stato o data di fine superata" icon={AlertOctagon} tone={kpi.lateSites ? "danger" : "success"} href="/cantieri?stato=in_ritardo" />
        <KpiCard label="Dipendenti attivi" value={kpi.activeEmployees} hint={`su ${kpi.totalEmployees} in organico`} icon={Users} href="/personale" />
        <KpiCard label="Richieste in attesa" value={kpi.pendingRequests} hint={`${kpi.reportsToReview} rapportini da revisionare`} icon={PackagePlus} tone={kpi.pendingRequests ? "amber" : "neutral"} href="/richieste?stato=in_attesa" emphasis={kpi.pendingRequests > 0} />
        <KpiCard label="Valore magazzino" value={formatCurrency(kpi.inventoryValue, { compact: true })} hint={`${kpi.lowStock} prodotti sotto scorta`} icon={Boxes} tone={kpi.lowStock ? "warning" : "neutral"} href="/magazzino" />
        <KpiCard label="Consumi mensili" value={formatCurrency(monthConsumption, { compact: true })} hint="Materiali scaricati ai cantieri · 30 giorni" icon={TrendingDown} href="/report" />
      </div>

      {/* 1. Da gestire: ciò che richiede una decisione oggi. */}
      <h2 className="eyebrow mt-6 mb-2 text-muted-foreground-strong">Da gestire</h2>
      {workPending > 0 && (
        <Link
          href="/lavori-operai"
          className="mb-4 flex items-center gap-3 rounded-lg border border-amber/50 bg-amber-soft px-4 py-3 text-sm outline-none hover:border-amber focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ClipboardCheck className="size-5 shrink-0 text-navy" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="font-semibold text-navy">
              {workPending === 1 ? "1 lavoro degli operai da verificare" : `${workPending} lavori degli operai da verificare`}
            </span>
            <span className="block text-xs text-muted-foreground-strong">Registrazioni inviate dal cantiere, in attesa del capocantiere o del titolare.</span>
          </span>
          <ArrowRight className="size-4 shrink-0 text-navy" aria-hidden />
        </Link>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <SectionCard
          title="Richieste da approvare"
          description={pending.length ? "In ordine di urgenza: priorità e data di necessità" : undefined}
          action={<Button asChild variant="ghost" size="sm"><Link href="/richieste?stato=in_attesa">Tutte <ArrowRight /></Link></Button>}
          contentClassName="p-0"
        >
          {pending.length === 0 ? (
            <EmptyState compact icon={CheckCircle2} title="Nessuna richiesta in attesa" />
          ) : (
            <ul className="divide-y">
              {pending.slice(0, 5).map((r) => {
                const late = isPastDate(r.neededBy, now);
                return (
                  <li key={r.id}>
                    <Link href={`/richieste/${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40">
                      <PackagePlus className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{r.number} · {siteName(r.siteId)}</span>
                        <span className={cn("block truncate text-xs", late ? "font-medium text-danger" : "text-muted-foreground")}>
                          {userName(db, r.requesterId)} · {r.items.length} {r.items.length === 1 ? "prodotto" : "prodotti"} · {late ? "serviva entro" : "entro"} {formatDate(r.neededBy)}
                        </span>
                      </span>
                      <StatusBadge def={PRIORITY[r.priority]} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title="Attività critiche"
          description="Bloccate, scadute o urgenti non completate"
          action={<Button asChild variant="ghost" size="sm"><Link href="/attivita">Attività <ArrowRight /></Link></Button>}
          contentClassName="p-0"
        >
          {critical.length === 0 ? (
            <EmptyState compact icon={CheckCircle2} title="Nessuna attività critica" />
          ) : (
            <ul className="divide-y">
              {critical.slice(0, 5).map(({ activity: a, reason }) => (
                <li key={a.id}>
                  <Link href={`/attivita?cantiere=${a.siteId}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40">
                    <ListChecks className={cn("size-4 shrink-0", a.status === "bloccata" ? "text-danger" : "text-warning")} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{a.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">{siteName(a.siteId)} · {employeeName(db, a.assigneeId)} · {a.progress}%</span>
                    </span>
                    <StatusBadge label={reason} tone={a.status === "bloccata" ? "danger" : "warning"} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard title="Cantieri con criticità" description="Ritardi, budget, attività e segnalazioni" className="lg:col-span-2 xl:col-span-1" contentClassName="p-0">
          {alerts.length === 0 ? (
            <EmptyState compact icon={CheckCircle2} title="Nessuna criticità" description="Tutti i cantieri sono nei parametri." />
          ) : (
            <ul className="divide-y">
              {alerts.map((a) => (
                <li key={a.site.id}>
                  <Link href={`/cantieri/${a.site.id}`} className="flex gap-3 px-4 py-3 hover:bg-muted/40">
                    <AlertOctagon className={cn("mt-0.5 size-4 shrink-0", a.severity === "alta" ? "text-danger" : "text-warning")} aria-hidden />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">
                        {a.site.name}
                        <span className="sr-only">: criticità {a.severity}</span>
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{a.reasons.join(" · ")}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>

      {/* 2. Andamento dei lavori. */}
      <h2 className="eyebrow mt-6 mb-2 text-muted-foreground-strong">Andamento lavori</h2>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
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
                  <Link href={`/cantieri/${s.id}`} className="grid grid-cols-1 gap-2 px-4 py-3 hover:bg-muted/40 sm:grid-cols-[1fr_160px_130px] sm:items-center sm:gap-4">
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
                      <ProgressBar value={c.budgetUsedPct} tone={c.budgetUsedPct >= 100 ? "danger" : c.budgetUsedPct >= 90 ? "warning" : "info"} label={`Budget ${s.name}`} />
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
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
      </div>

      <div className="mt-4">
        <ActivityCalendar db={db} now={now} siteIds={null} />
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
          title="Movimenti recenti di magazzino"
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

      {/* 3. Analisi: grafici secondari. */}
      <h2 className="eyebrow mt-6 mb-2 text-muted-foreground-strong">Costi e consumi · {periodLabel}</h2>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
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

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard title="Consumi materiali per categoria" description={`Valore scaricato ai cantieri · ${periodLabel}`}>
          <RankedBars rows={consumptionByCategory} />
        </SectionCard>
        <SectionCard title="Costi registrati" description={`${formatCurrency(kpi.registeredCosts)} tra materiali e spese · ${periodLabel}`}>
          <dl className="grid grid-cols-2 gap-3">
            <div className="rounded-md border bg-muted/30 p-3">
              <dt className="text-xs text-muted-foreground-strong">Costi registrati</dt>
              <dd className="tabular text-xl font-semibold text-navy">{formatCurrency(kpi.registeredCosts, { compact: true })}</dd>
            </div>
            <div className="rounded-md border bg-muted/30 p-3">
              <dt className="text-xs text-muted-foreground-strong">Consumi materiali</dt>
              <dd className="tabular text-xl font-semibold text-navy">{formatCurrency(kpi.consumption, { compact: true })}</dd>
            </div>
          </dl>
          <Button asChild variant="outline" className="mt-3 w-full sm:w-auto">
            <Link href="/costi">Apri costi e contabilità <ArrowRight /></Link>
          </Button>
        </SectionCard>
      </div>

      <SectionCard className="mt-4" title="Registro operazioni" description="Ultime operazioni salvate (audit log)" contentClassName="p-0">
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
