"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertOctagon,
  ArrowRight,
  Bot,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Clock,
  PackagePlus,
  Plus,
  ClipboardCheck,
  Ban,
  CalendarX2,
} from "lucide-react";
import { AttentionList, type AttentionItem } from "@/components/shared/attention-list";
import { ListGroup, ListRow } from "@/components/shared/list-row";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { KpiStrip, KpiStripItem } from "@/components/shared/kpi-strip";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { ProgressBar } from "@/components/shared/misc";
import { EmptyState } from "@/components/shared/empty-state";
import { ChartSkeleton, RankedBars, SegmentedBreakdown } from "@/components/charts/chart-kit";
import { useCurrentUser, useDb } from "@/store/hooks";
import { companyKpis, isSiteLate, monthlyTrend, siteAlerts, siteCosts } from "@/lib/domain/metrics";
import { buildStockIndex, consumptionValue, lowStockProducts, movementSign } from "@/lib/domain/inventory";
import { MOVEMENT_TYPE, PRIORITY, PRODUCT_CATEGORY, REPORT_STATUS, SITE_STATUS } from "@/config/labels";
import { PERIODS, inPeriod, isPastDate, type PeriodKey } from "@/lib/utils/dates";
import { ActivityCalendar } from "./activity-calendar";
import { formatCurrency, formatDate, formatQty, formatRelative } from "@/lib/utils/format";
import { employeeName, userName } from "@/lib/domain/core";
import { cn } from "@/lib/utils";

// recharts (~125 KB gzip) arriva solo quando il grafico viene mostrato.
const ColumnChart = dynamic(() => import("@/components/charts/column-chart").then((m) => m.ColumnChart), {
  ssr: false,
  loading: () => <ChartSkeleton height={260} />,
});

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

  const liveSites = useMemo(
    () =>
      db.sites
        .filter((s) => !s.deletedAt && s.status !== "archiviato")
        .sort((a, b) => Number(isSiteLate(b, now)) - Number(isSiteLate(a, now)) || b.progress - a.progress)
        .map((site) => ({ site, costs: siteCosts(db, site.id, "tutto", now) })),
    [db, now],
  );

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
      reason: a.status === "bloccata" ? "Bloccata" : isPastDate(a.dueDate, now) ? "In ritardo" : a.priority === "urgente" ? "Urgente" : "",
    }))
    .filter((x) => x.reason)
    .sort((x, y) => Number(y.activity.status === "bloccata") - Number(x.activity.status === "bloccata") || x.activity.dueDate.localeCompare(y.activity.dueDate));
  const monthConsumption = useMemo(() => db.movements.filter((m) => inPeriod(m.occurredAt, "30g", now)).reduce((sum, m) => sum + consumptionValue(m), 0), [db.movements, now]);
  const recentMovements = [...db.movements].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 6);
  const siteName = (id: string | null) => db.sites.find((s) => s.id === id)?.name ?? "—";

  const urgentPending = pending.filter((r) => r.priority === "urgente" || isPastDate(r.neededBy, now)).length;
  const blocked = critical.filter((c) => c.activity.status === "bloccata").length;
  const overdue = critical.filter((c) => c.reason === "In ritardo").length;
  const attention: AttentionItem[] = [
    {
      key: "lavori",
      count: workPending,
      label: workPending === 1 ? "lavoro degli operai da verificare" : "lavori degli operai da verificare",
      hint: "Lavori registrati in cantiere: ore e materiali da confermare",
      href: "/lavori-operai",
      icon: ClipboardCheck,
      tone: "amber",
    },
    {
      key: "richieste",
      count: pending.length,
      label: pending.length === 1 ? "richiesta di materiali da approvare" : "richieste di materiali da approvare",
      hint: urgentPending ? (urgentPending === 1 ? "1 urgente o già in ritardo" : `${urgentPending} urgenti o già in ritardo`) : "Nessuna urgente",
      href: "/richieste?stato=in_attesa",
      icon: PackagePlus,
      tone: urgentPending ? "danger" : "amber",
    },
    {
      key: "bloccate",
      count: blocked,
      label: blocked === 1 ? "attività bloccata" : "attività bloccate",
      hint: "Serve una decisione per ripartire",
      href: "/attivita?stato=bloccata",
      icon: Ban,
      tone: "danger",
    },
    {
      key: "ritardo",
      count: kpi.lateSites,
      label: kpi.lateSites === 1 ? "cantiere in ritardo" : "cantieri in ritardo",
      hint: "Fine lavori prevista superata",
      href: "/cantieri?stato=in_ritardo",
      icon: AlertOctagon,
      tone: "danger",
    },
    {
      key: "scadute",
      count: overdue,
      label: "attività in ritardo",
      hint: "Scadenza superata e non ancora completate",
      href: "/attivita?scadute=1",
      icon: CalendarX2,
      tone: "warning",
    },
    {
      key: "rapportini",
      count: kpi.reportsToReview,
      label: kpi.reportsToReview === 1 ? "rapportino da approvare" : "rapportini da approvare",
      href: "/rapportini?stato=inviato",
      icon: ClipboardList,
      tone: "info",
    },
    {
      key: "scorte",
      count: kpi.lowStock,
      label: kpi.lowStock === 1 ? "prodotto sotto scorta" : "prodotti sotto scorta",
      hint: "Da riordinare",
      href: "/magazzino?scorta=bassa",
      icon: Boxes,
      tone: "warning",
    },
  ];

  return (
    <>
      <PageHeader
        title={`${now.getHours() < 13 ? "Buongiorno" : now.getHours() < 18 ? "Buon pomeriggio" : "Buonasera"}, ${user.fullName.split(" ")[0]}`}
        description={
          <>
            <span className="capitalize">{new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(now)}</span>
            {` · ${db.organization.name}`}
          </>
        }
        actions={
          <>
            <Button asChild variant="outline" className="max-sm:hidden">
              <Link href="/assistente"><Bot /> Assistente digitale</Link>
            </Button>
            <Button asChild>
              <Link href="/cantieri/nuovo"><Plus /> Nuovo cantiere</Link>
            </Button>
          </>
        }
      />

      {/* 1. Da gestire: ciò che richiede una decisione oggi, per gravità. */}
      <section aria-labelledby="da-gestire">
        <h2 id="da-gestire" className="eyebrow mb-2 text-muted-foreground-strong">Da gestire oggi</h2>
        <AttentionList
          items={attention}
          columns={2}
          emptyTitle="Niente da gestire in questo momento"
          emptyHint="Richieste, verifiche e cantieri sono in regola."
        />
      </section>

      <h2 className="sr-only">Indicatori principali</h2>
      <KpiStrip cols={4} className="mt-4 mb-0 md:mb-0" label="Indicatori principali">
        <KpiStripItem label="Cantieri attivi" value={kpi.activeSites} hint={`${kpi.planningSites} in pianificazione · ${kpi.completedSites} completati`} href="/cantieri?stato=operativi" />
        <KpiStripItem label="Cantieri in ritardo" value={kpi.lateSites} hint="Fine lavori prevista superata" tone={kpi.lateSites ? "danger" : undefined} emphasis={kpi.lateSites > 0} href="/cantieri?stato=in_ritardo" />
        <KpiStripItem label="Valore magazzino" value={formatCurrency(kpi.inventoryValue, { compact: true })} hint={`${kpi.lowStock} prodotti sotto scorta`} tone={kpi.lowStock ? "warning" : undefined} href="/magazzino" />
        <KpiStripItem label="Consumi degli ultimi 30 giorni" value={formatCurrency(monthConsumption, { compact: true })} hint="Valore dei materiali scaricati ai cantieri" href="/report" />
      </KpiStrip>

      <h2 className="eyebrow mt-6 mb-2 text-muted-foreground-strong">Dettaglio</h2>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        <SectionCard
          title="Richieste da approvare"
          description={pending.length ? "Ordinate per priorità e data in cui servono" : undefined}
          viewAll={{ href: "/richieste?stato=in_attesa", label: "Tutte" }}
          contentClassName="p-0"
        >
          {pending.length === 0 ? (
            <EmptyState compact icon={CheckCircle2} title="Nessuna richiesta in attesa" />
          ) : (
            <ListGroup>
              {pending.slice(0, 5).map((r) => {
                const late = isPastDate(r.neededBy, now);
                return (
                  <ListRow
                    key={r.id}
                    href={`/richieste/${r.id}`}
                    title={<>{r.number} · {siteName(r.siteId)}</>}
                    meta={<>{userName(db, r.requesterId)} · {r.items.length} {r.items.length === 1 ? "prodotto" : "prodotti"} · {late ? "serviva entro" : "entro"} {formatDate(r.neededBy)}</>}
                    metaClassName={late ? "font-medium text-danger" : undefined}
                    trailing={<StatusBadge def={PRIORITY[r.priority]} />}
                  />
                );
              })}
            </ListGroup>
          )}
        </SectionCard>

        <SectionCard
          title="Attività critiche"
          description="Bloccate, in ritardo o urgenti, non ancora completate"
          viewAll={{ href: "/attivita", label: "Attività" }}
          contentClassName="p-0"
        >
          {critical.length === 0 ? (
            <EmptyState compact icon={CheckCircle2} title="Nessuna attività critica" />
          ) : (
            <ListGroup>
              {critical.slice(0, 5).map(({ activity: a, reason }) => (
                <ListRow
                  key={a.id}
                  href={`/attivita?attivita=${a.id}`}
                  title={a.title}
                  meta={<>{siteName(a.siteId)} · {employeeName(db, a.assigneeId)} · {a.progress}%</>}
                  trailing={<StatusBadge label={reason} tone={a.status === "bloccata" ? "danger" : "warning"} />}
                />
              ))}
            </ListGroup>
          )}
        </SectionCard>

        <SectionCard title="Cantieri con criticità" description="Ritardi, budget, attività e segnalazioni" className="lg:col-span-2 2xl:col-span-1" contentClassName="p-0">
          {alerts.length === 0 ? (
            <EmptyState compact icon={CheckCircle2} title="Nessuna criticità" description="Nessun cantiere in ritardo, oltre il budget, con attività in ritardo o con segnalazioni aperte." />
          ) : (
            <ListGroup>
              {alerts.map((a) => (
                <ListRow
                  key={a.site.id}
                  href={`/cantieri/${a.site.id}`}
                  leading={<AlertOctagon className={cn("size-4", a.severity === "alta" ? "text-danger" : "text-warning")} aria-hidden />}
                  title={<>{a.site.name}<span className="sr-only">, criticità {a.severity}</span></>}
                  meta={a.reasons.join(" · ")}
                  metaClassName="whitespace-normal"
                />
              ))}
            </ListGroup>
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
          viewAll={{ href: "/cantieri", label: "Tutti" }}
          contentClassName="p-0"
        >
          <ul className="divide-y">
            {liveSites.map(({ site: s, costs: c }) => {
              const late = isSiteLate(s, now);
              return (
                <li key={s.id}>
                  <Link href={`/cantieri/${s.id}`} className="grid grid-cols-1 gap-2 px-4 py-3 outline-none hover:bg-muted/40 focus-visible:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:grid-cols-[1fr_160px_130px] sm:items-center sm:gap-4 md:px-5">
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
          title="Prodotti sotto scorta"
          description="Giacenza totale inferiore alla scorta minima"
          viewAll={{ href: "/magazzino?scorta=bassa", label: "Magazzino" }}
          contentClassName="p-0"
        >
          {low.length === 0 ? (
            <EmptyState compact icon={CheckCircle2} title="Nessun prodotto sotto scorta" />
          ) : (
            <ListGroup>
              {low.map(({ product, stock }) => (
                <ListRow
                  key={product.id}
                  href={`/magazzino/${product.id}`}
                  title={product.name}
                  meta={<span className="font-mono">{product.sku}</span>}
                  trailing={
                    <span className="text-right">
                      <span className="block text-sm font-semibold text-danger tabular">{formatQty(stock, product.unit)}</span>
                      <span className="block text-xs text-muted-foreground">scorta minima {formatQty(product.minStock, product.unit)}</span>
                    </span>
                  }
                />
              ))}
            </ListGroup>
          )}
        </SectionCard>
      </div>

      <div className="mt-4">
        <ActivityCalendar db={db} now={now} siteIds={null} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard
          title="Ultimi rapportini"
          viewAll={{ href: "/rapportini", label: "Tutti" }}
          contentClassName="p-0"
        >
          <ListGroup>
            {recentReports.map((r) => (
              <ListRow
                key={r.id}
                href={`/rapportini/${r.id}`}
                title={<>{r.number} · {siteName(r.siteId)}</>}
                meta={<>{formatDate(r.date)} · {userName(db, r.authorId)} · {r.workers.length} {r.workers.length === 1 ? "persona" : "persone"}</>}
                trailing={<StatusBadge def={REPORT_STATUS[r.status]} />}
              />
            ))}
          </ListGroup>
        </SectionCard>
        <SectionCard
          title="Movimenti recenti di magazzino"
          viewAll={{ href: "/magazzino?tab=movimenti", label: "Storico" }}
          contentClassName="p-0"
        >
          <ul className="divide-y">
            {recentMovements.map((m) => {
              const p = db.products.find((x) => x.id === m.productId);
              const sign = movementSign(m);
              return (
                <li key={m.id}>
                  <Link href={`/magazzino/${m.productId}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 outline-none hover:bg-muted/40 focus-visible:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring md:px-5">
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
      <div className="mt-8 mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="eyebrow text-muted-foreground-strong">Costi e consumi · {periodLabel}</h2>
        <Select value={period} onValueChange={(v) => setPeriod(v as PeriodKey)}>
          <SelectTrigger className="w-full bg-card sm:w-52" aria-label="Periodo di costi e consumi">
            <Clock className="size-4 text-muted-foreground" aria-hidden />
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" align="end">
            {PERIODS.map((p) => <SelectItem key={p.key} value={p.key}>{p.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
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
            <div className="rounded-md border bg-surface-subtle p-3">
              <dt className="text-xs text-muted-foreground-strong">Costi registrati</dt>
              <dd className="text-kpi text-navy">{formatCurrency(kpi.registeredCosts, { compact: true })}</dd>
            </div>
            <div className="rounded-md border bg-surface-subtle p-3">
              <dt className="text-xs text-muted-foreground-strong">Consumi materiali</dt>
              <dd className="text-kpi text-navy">{formatCurrency(kpi.consumption, { compact: true })}</dd>
            </div>
          </dl>
          <Button asChild variant="outline" className="mt-3 w-full sm:w-auto">
            <Link href="/costi">Apri costi e contabilità <ArrowRight /></Link>
          </Button>
        </SectionCard>
      </div>

      <SectionCard className="mt-4" title="Registro operazioni" description="Ultime operazioni registrate, con autore e ora" contentClassName="p-0">
        <ul className="divide-y">
          {db.auditLogs.slice(0, 8).map((l) => (
            <li key={l.id} className="flex items-center gap-3 px-4 py-2.5 text-sm md:px-5">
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
