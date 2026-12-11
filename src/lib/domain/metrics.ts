import { format, parseISO, startOfMonth, subMonths } from "date-fns";
import { it } from "date-fns/locale";
import type { AppNotification, DailyReport, DemoDatabase, DemoUser, ID, Site } from "@/types/domain";
import { consumptionValue, inventoryValue, lowStockProducts, stockIndexOf } from "./inventory";
import { orderOpenValue } from "@/features/procurement/orders";
import { inPeriod, isPastDate, type PeriodKey } from "@/lib/utils/dates";
import { availabilityOf } from "@/lib/domain/people";

/** Rapportini che contribuiscono alle ore/costi (inviati o approvati, non bozze o respinti). */
export const COUNTED_REPORT_STATUSES: DailyReport["status"][] = ["inviato", "da_revisionare", "approvato"];

export function isSiteLate(site: Site, now: Date = new Date()): boolean {
  if (site.status === "in_ritardo") return true;
  return site.status === "attivo" && isPastDate(site.expectedEndDate, now) && site.progress < 100;
}

export function reportHours(report: DailyReport): number {
  return report.workers.reduce((s, w) => s + w.hours, 0);
}

export interface SiteCostSummary {
  siteId: ID;
  budget: number;
  contractValue: number | null;
  materials: number;
  laborHours: number;
  labor: number;
  suppliers: number;
  equipment: number;
  others: number;
  estimatedExpenses: number;
  /** Materiali (da movimenti) + spese registrate con documento */
  registered: number;
  /** Manodopera stimata (ore × costo orario) + spese stimate */
  estimated: number;
  total: number;
  /** Ordini aperti non ancora consegnati */
  commitments: number;
  budgetUsedPct: number;
  variance: number;
  plannedMargin: number | null;
  projectedCostAtCompletion: number | null;
  projectedMargin: number | null;
}

export function siteCosts(db: DemoDatabase, siteId: ID, period: PeriodKey = "tutto", now = new Date()): SiteCostSummary {
  const site = db.sites.find((s) => s.id === siteId);
  const budget = site?.budget ?? 0;
  const contractValue = site?.contractValue ?? null;
  let materials = 0;
  for (const m of db.movements) {
    if (m.siteId === siteId && inPeriod(m.occurredAt, period, now)) materials += consumptionValue(m);
  }
  const rate = new Map(db.employees.map((e) => [e.id, e.hourlyCost]));
  let laborHours = 0;
  let labor = 0;
  for (const r of db.dailyReports) {
    if (r.siteId !== siteId || !COUNTED_REPORT_STATUSES.includes(r.status) || !inPeriod(r.date, period, now)) continue;
    for (const w of r.workers) {
      laborHours += w.hours;
      labor += w.hours * (rate.get(w.employeeId) ?? 0);
    }
  }
  let suppliers = 0;
  let equipment = 0;
  let others = 0;
  let estimatedExpenses = 0;
  for (const x of db.expenses) {
    if (x.siteId !== siteId || !inPeriod(x.date, period, now)) continue;
    if (x.nature === "stimato") {
      estimatedExpenses += x.amount;
      continue;
    }
    if (x.category === "fornitori") suppliers += x.amount;
    else if (x.category === "mezzi") equipment += x.amount;
    else others += x.amount;
  }
  const registered = materials + suppliers + equipment + others;
  const estimated = labor + estimatedExpenses;
  const total = registered + estimated;
  const commitments = db.purchaseOrders.filter((o) => o.siteId === siteId).reduce((s, o) => s + orderOpenValue(o), 0);
  const progress = site?.progress ?? 0;
  const projectedCostAtCompletion = progress > 0 && period === "tutto" ? total / (progress / 100) : null;
  return {
    siteId,
    budget,
    contractValue,
    materials,
    laborHours,
    labor,
    suppliers,
    equipment,
    others,
    estimatedExpenses,
    registered,
    estimated,
    total,
    commitments,
    budgetUsedPct: budget > 0 ? (total / budget) * 100 : 0,
    variance: budget - total,
    plannedMargin: contractValue !== null ? contractValue - budget : null,
    projectedCostAtCompletion,
    projectedMargin: contractValue !== null && projectedCostAtCompletion !== null ? contractValue - projectedCostAtCompletion : null,
  };
}

export function companyKpis(db: DemoDatabase, period: PeriodKey, now = new Date()) {
  const liveSites = db.sites.filter((s) => !s.deletedAt);
  const index = stockIndexOf(db);
  const consumption = db.movements
    .filter((m) => inPeriod(m.occurredAt, period, now))
    .reduce((s, m) => s + consumptionValue(m), 0);
  const costs = liveSites.reduce((s, site) => s + siteCosts(db, site.id, period, now).registered, 0);
  return {
    activeSites: liveSites.filter((s) => s.status === "attivo" || s.status === "in_ritardo").length,
    lateSites: liveSites.filter((s) => isSiteLate(s, now)).length,
    completedSites: liveSites.filter((s) => s.status === "completato").length,
    planningSites: liveSites.filter((s) => s.status === "pianificazione").length,
    activeEmployees: db.employees.filter((e) => availabilityOf(e) === "attivo").length,
    totalEmployees: db.employees.length,
    pendingRequests: db.materialRequests.filter((r) => r.status === "in_attesa").length,
    reportsToReview: db.dailyReports.filter((r) => r.status === "inviato" || r.status === "da_revisionare").length,
    inventoryValue: inventoryValue(db, index),
    lowStock: lowStockProducts(db, index).length,
    consumption,
    registeredCosts: costs,
  };
}

export interface SiteAlert {
  site: Site;
  reasons: string[];
  severity: "alta" | "media";
}

export interface SiteAlertOptions {
  /**
   * Includere i motivi economici (budget) nei motivi e nel calcolo della gravità.
   * Va passato `false` per chi non ha il permesso `costs.view`. Predefinito: `true`.
   */
  includeBudget?: boolean;
}

/** Cantieri con criticità: ritardo, budget, attività bloccate o in ritardo, segnalazioni aperte. */
export function siteAlerts(db: DemoDatabase, now = new Date(), siteIds?: Set<ID> | null, options: SiteAlertOptions = {}): SiteAlert[] {
  const includeBudget = options.includeBudget ?? true;
  const out: SiteAlert[] = [];
  for (const site of db.sites) {
    if (site.deletedAt || site.status === "archiviato") continue;
    if (siteIds && !siteIds.has(site.id)) continue;
    const reasons: string[] = [];
    let severity: SiteAlert["severity"] = "media";
    if (isSiteLate(site, now)) {
      reasons.push("Fine lavori prevista superata");
      severity = "alta";
    }
    if (includeBudget) {
      const costs = siteCosts(db, site.id, "tutto", now);
      if (costs.budget > 0 && costs.budgetUsedPct >= 100) {
        reasons.push(`Budget superato (${Math.round(costs.budgetUsedPct)}%)`);
        severity = "alta";
      } else if (costs.budget > 0 && costs.budgetUsedPct >= 90) {
        reasons.push(`Budget utilizzato al ${Math.round(costs.budgetUsedPct)}%`);
      }
    }
    const acts = db.activities.filter((a) => a.siteId === site.id);
    const blocked = acts.filter((a) => a.status === "bloccata").length;
    const overdue = acts.filter((a) => a.status !== "completata" && isPastDate(a.dueDate, now)).length;
    if (blocked) reasons.push(`${blocked} ${blocked === 1 ? "attività bloccata" : "attività bloccate"}`);
    if (overdue) reasons.push(`${overdue} attività in ritardo`);
    const openIssues = db.issues.filter((i) => i.siteId === site.id && i.status === "aperta");
    if (openIssues.length) {
      reasons.push(`${openIssues.length} ${openIssues.length === 1 ? "segnalazione aperta" : "segnalazioni aperte"}`);
      if (openIssues.some((i) => i.severity === "alta")) severity = "alta";
    }
    if (reasons.length) out.push({ site, reasons, severity });
  }
  return out.sort((a, b) => (a.severity === b.severity ? b.reasons.length - a.reasons.length : a.severity === "alta" ? -1 : 1));
}

/** Andamento mensile degli ultimi N mesi: consumi materiali e spese registrate. */
export function monthlyTrend(db: DemoDatabase, months = 6, now = new Date(), siteId?: ID | null) {
  const start = startOfMonth(subMonths(now, months - 1));
  const buckets = Array.from({ length: months }, (_, i) => {
    const d = startOfMonth(subMonths(now, months - 1 - i));
    return { key: format(d, "yyyy-MM"), label: format(d, "MMM yy", { locale: it }), materiali: 0, spese: 0, manodopera: 0 };
  });
  const byKey = new Map(buckets.map((b) => [b.key, b]));
  for (const m of db.movements) {
    if (siteId && m.siteId !== siteId) continue;
    const d = parseISO(m.occurredAt);
    if (d < start) continue;
    const b = byKey.get(format(d, "yyyy-MM"));
    if (b) b.materiali += consumptionValue(m);
  }
  for (const x of db.expenses) {
    if (siteId && x.siteId !== siteId) continue;
    if (x.nature !== "registrato") continue;
    const b = byKey.get(x.date.slice(0, 7));
    if (b) b.spese += x.amount;
  }
  const rate = new Map(db.employees.map((e) => [e.id, e.hourlyCost]));
  for (const r of db.dailyReports) {
    if (siteId && r.siteId !== siteId) continue;
    if (!COUNTED_REPORT_STATUSES.includes(r.status)) continue;
    const b = byKey.get(r.date.slice(0, 7));
    if (b) b.manodopera += r.workers.reduce((s, w) => s + w.hours * (rate.get(w.employeeId) ?? 0), 0);
  }
  return buckets.map((b) => ({ ...b, materiali: Math.round(b.materiali), spese: Math.round(b.spese), manodopera: Math.round(b.manodopera) }));
}

/** Notifiche visibili all'utente in base al ruolo e ai cantieri accessibili. */
export function visibleNotifications(db: DemoDatabase, user: DemoUser, siteIds: Set<ID> | null): AppNotification[] {
  return db.notifications
    .filter((n) => n.audience.includes(user.role))
    .filter((n) => !n.siteId || siteIds === null || siteIds.has(n.siteId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
