import type { DemoDatabase, ID } from "@/types/domain";
import { MOVEMENT_TYPE, REPORT_STATUS } from "@/config/labels";
import { userName } from "@/lib/domain/core";
import { reportHours } from "@/lib/domain/metrics";
import { formatCurrency, formatNumber, formatQty } from "@/lib/utils/format";

export type TimelineKind = "cantiere" | "rapportino" | "attivita" | "materiale" | "segnalazione" | "richiesta" | "documento" | "spesa";

export interface TimelineEvent {
  id: string;
  /** Data/ora ISO usata per l'ordinamento. */
  at: string;
  kind: TimelineKind;
  title: string;
  detail?: string;
  href?: string;
}

/** Normalizza una data "YYYY-MM-DD" in un istante confrontabile con i timestamp ISO. */
function asInstant(value: string): string {
  return value.length === 10 ? `${value}T12:00:00.000Z` : value;
}

/**
 * Cronologia del cantiere ricavata dai dati operativi (non da un registro separato):
 * rapportini, attività, movimenti di materiale, segnalazioni, richieste, documenti,
 * spese e variazioni di stato. Ordinata dal più recente.
 */
export function buildSiteTimeline(db: DemoDatabase, siteId: ID): TimelineEvent[] {
  const out: TimelineEvent[] = [];
  const site = db.sites.find((s) => s.id === siteId);
  if (!site) return out;

  out.push({ id: `site:${site.id}`, at: site.createdAt, kind: "cantiere", title: "Cantiere creato", detail: `${site.code} · ${site.client}` });

  for (const log of db.auditLogs) {
    if (log.entityType === "site" && log.entityId === siteId && log.action !== "cantiere.creato") {
      out.push({ id: `audit:${log.id}`, at: log.at, kind: "cantiere", title: log.summary, detail: userName(db, log.userId) });
    }
  }

  for (const r of db.dailyReports) {
    if (r.siteId !== siteId || r.status === "bozza") continue;
    out.push({
      id: `report:${r.id}`,
      at: r.submittedAt ?? asInstant(r.date),
      kind: "rapportino",
      title: `Rapportino ${r.number} del ${r.date.split("-").reverse().join("/")}`,
      detail: `${REPORT_STATUS[r.status].label} · ${formatNumber(reportHours(r), 1)} h · ${userName(db, r.authorId)}`,
      href: `/rapportini/${r.id}`,
    });
  }

  for (const a of db.activities) {
    if (a.siteId !== siteId) continue;
    out.push({ id: `act:${a.id}:c`, at: a.createdAt, kind: "attivita", title: `Pianificata: ${a.title}`, detail: a.category });
    if (a.status === "completata") {
      out.push({ id: `act:${a.id}:d`, at: a.updatedAt, kind: "attivita", title: `Completata: ${a.title}`, detail: `${formatNumber(a.actualHours, 1)} h effettive` });
    }
  }

  const products = new Map(db.products.map((p) => [p.id, p]));
  for (const m of db.movements) {
    if (m.siteId !== siteId || (m.type !== "scarico_cantiere" && m.type !== "reso_cantiere")) continue;
    const p = products.get(m.productId);
    out.push({
      id: `mov:${m.id}`,
      at: m.occurredAt,
      kind: "materiale",
      title: `${MOVEMENT_TYPE[m.type].short}: ${p ? formatQty(m.quantity, p.unit) : formatNumber(m.quantity, 3)} ${p?.name ?? "prodotto"}`,
      detail: m.reason || undefined,
      href: p ? `/magazzino/${p.id}` : undefined,
    });
  }

  for (const i of db.issues) {
    if (i.siteId !== siteId) continue;
    out.push({ id: `issue:${i.id}:o`, at: i.createdAt, kind: "segnalazione", title: `Segnalazione: ${i.title}`, detail: userName(db, i.reportedBy) });
    if (i.resolvedAt) {
      out.push({ id: `issue:${i.id}:r`, at: i.resolvedAt, kind: "segnalazione", title: `Risolta: ${i.title}`, detail: i.resolutionNote || undefined });
    }
  }

  for (const r of db.materialRequests) {
    if (r.siteId !== siteId) continue;
    out.push({
      id: `req:${r.id}`,
      at: r.createdAt,
      kind: "richiesta",
      title: `Richiesta materiali ${r.number}`,
      detail: `${r.items.length} ${r.items.length === 1 ? "articolo" : "articoli"} · ${userName(db, r.requesterId)}`,
      href: `/richieste/${r.id}`,
    });
  }

  for (const d of db.documents) {
    if (d.siteId !== siteId || d.deletedAt) continue;
    out.push({ id: `doc:${d.id}`, at: d.createdAt, kind: "documento", title: `Documento: ${d.name}`, detail: d.fileName });
  }

  for (const e of db.expenses) {
    if (e.siteId !== siteId) continue;
    out.push({
      id: `exp:${e.id}`,
      at: asInstant(e.date),
      kind: "spesa",
      title: `Spesa: ${e.description}`,
      detail: `${formatCurrency(e.amount)}${e.nature === "stimato" ? " (stima)" : ""}`,
    });
  }

  return out.sort((a, b) => b.at.localeCompare(a.at));
}
