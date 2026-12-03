"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarClock, ChevronRight, FileText, ListChecks, Wrench, type LucideIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterBar, FilterSelect, ALL } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { KpiCard } from "@/components/shared/kpi-card";
import { AccessDenied } from "@/components/shared/misc";
import { DOCUMENT_CATEGORY, type Tone } from "@/config/labels";
import { useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { daysUntil } from "@/lib/utils/dates";
import { formatDate } from "@/lib/utils/format";
import { cn } from "@/lib/utils";

type Kind = "documento" | "manutenzione" | "attivita";

interface Deadline {
  id: string;
  kind: Kind;
  title: string;
  detail: string;
  siteName: string | null;
  date: string;
  days: number;
  href: string;
}

const KIND: Record<Kind, { label: string; icon: LucideIcon }> = {
  documento: { label: "Documento", icon: FileText },
  manutenzione: { label: "Manutenzione", icon: Wrench },
  attivita: { label: "Attività", icon: ListChecks },
};

const HORIZONS = [
  { value: "30", label: "Prossimi 30 giorni" },
  { value: "120", label: "Prossimi 120 giorni" },
];

function bucket(days: number): { key: string; label: string; tone: Tone } {
  if (days < 0) return { key: "scadute", label: "Scadute", tone: "danger" };
  if (days <= 7) return { key: "settimana", label: "Entro 7 giorni", tone: "warning" };
  if (days <= 30) return { key: "mese", label: "Entro 30 giorni", tone: "amber" };
  return { key: "oltre", label: "Più avanti", tone: "neutral" };
}

function whenLabel(days: number): string {
  if (days < -1) return `Scaduta da ${-days} giorni`;
  if (days === -1) return "Scaduta ieri";
  if (days === 0) return "Scade oggi";
  if (days === 1) return "Scade domani";
  return `Tra ${days} giorni`;
}

/** Scadenze di documenti, manutenzioni dei mezzi e attività, nel perimetro del ruolo. */
export function DeadlinesView() {
  const db = useDb();
  const can = usePermission();
  const siteIds = useVisibleSiteIds();
  const [kind, setKind] = useState<string>(ALL);
  const [horizon, setHorizon] = useState<string>(ALL);
  const now = useMemo(() => new Date(), []);

  const all = useMemo<Deadline[]>(() => {
    const inScope = (siteId: string | null) => siteIds === null || (siteId !== null && siteIds.has(siteId));
    const siteName = (id: string | null) => (id ? db.sites.find((s) => s.id === id)?.name ?? null : null);
    const out: Deadline[] = [];
    for (const d of db.documents) {
      if (d.deletedAt || d.status === "archiviato" || !d.expiryDate || !inScope(d.siteId)) continue;
      out.push({
        id: `doc-${d.id}`,
        kind: "documento",
        title: d.name,
        detail: DOCUMENT_CATEGORY[d.category],
        siteName: siteName(d.siteId) ?? "Documento aziendale",
        date: d.expiryDate,
        days: daysUntil(d.expiryDate, now),
        href: d.siteId ? `/cantieri/${d.siteId}?tab=documenti` : "/documenti",
      });
    }
    if (can("equipment.view")) {
      for (const e of db.equipment) {
        if (!e.nextMaintenance || !inScope(e.siteId)) continue;
        out.push({
          id: `eq-${e.id}`,
          kind: "manutenzione",
          title: `${e.name}`,
          detail: `Manutenzione programmata · ${e.code}`,
          siteName: siteName(e.siteId) ?? "In deposito",
          date: e.nextMaintenance,
          days: daysUntil(e.nextMaintenance, now),
          href: `/attrezzature/${e.id}`,
        });
      }
    }
    for (const a of db.activities) {
      if (a.status === "completata" || !inScope(a.siteId)) continue;
      out.push({
        id: `act-${a.id}`,
        kind: "attivita",
        title: a.title,
        detail: `Avanzamento ${a.progress}%`,
        siteName: siteName(a.siteId),
        date: a.dueDate,
        days: daysUntil(a.dueDate, now),
        href: `/attivita?cantiere=${a.siteId}`,
      });
    }
    return out.sort((x, y) => x.days - y.days);
  }, [db, siteIds, can, now]);

  if (!can("documents.view")) return <AccessDenied />;

  const limit = horizon === ALL ? 60 : Number(horizon);
  const rows = all.filter((d) => (kind === ALL || d.kind === kind) && d.days <= limit);
  const overdue = all.filter((d) => d.days < 0).length;
  const week = all.filter((d) => d.days >= 0 && d.days <= 7).length;
  const month = all.filter((d) => d.days > 7 && d.days <= 30).length;
  const groups = ["scadute", "settimana", "mese", "oltre"]
    .map((key) => ({ key, items: rows.filter((r) => bucket(r.days).key === key) }))
    .filter((g) => g.items.length > 0);

  return (
    <>
      <PageHeader
        eyebrow="Documenti"
        title="Scadenze"
        description="Documenti in scadenza, manutenzioni dei mezzi e attività con termine vicino, in un unico elenco ordinato per urgenza."
      />

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KpiCard label="Scadute" value={overdue} icon={CalendarClock} tone={overdue ? "danger" : "neutral"} emphasis={overdue > 0} hint="Da gestire subito" />
        <KpiCard label="Entro 7 giorni" value={week} icon={CalendarClock} tone={week ? "warning" : "neutral"} hint="Da pianificare questa settimana" />
        <KpiCard label="Entro 30 giorni" value={month} icon={CalendarClock} tone="neutral" hint="Da tenere sotto controllo" />
      </div>

      <FilterBar>
        <FilterSelect
          label="Tipo di scadenza"
          value={kind}
          onChange={setKind}
          allLabel="Tutti i tipi"
          options={(Object.keys(KIND) as Kind[]).filter((k) => k !== "manutenzione" || can("equipment.view")).map((k) => ({ value: k, label: KIND[k].label }))}
        />
        <FilterSelect label="Periodo" value={horizon} onChange={setHorizon} allLabel="Prossimi 60 giorni" options={HORIZONS} />
        <p className="text-xs text-muted-foreground sm:ml-auto">{rows.length} scadenze</p>
      </FilterBar>

      {groups.length === 0 ? (
        <EmptyState icon={CalendarClock} title="Nessuna scadenza nel periodo" description="Allarga il periodo o cambia il tipo di scadenza." className="rounded-lg border bg-card" />
      ) : (
        <div className="space-y-4">
          {groups.map((g) => {
            const b = bucket(g.items[0].days);
            return (
              <SectionCard key={g.key} title={<span className="flex items-center gap-2">{b.label} <StatusBadge label={String(g.items.length)} tone={b.tone} dot={false} /></span>} contentClassName="p-0">
                <ul className="divide-y">
                  {g.items.map((d) => {
                    const Icon = KIND[d.kind].icon;
                    return (
                      <li key={d.id}>
                        <Link
                          href={d.href}
                          className="flex min-h-14 items-center gap-3 px-4 py-3 outline-none hover:bg-muted/40 focus-visible:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                        >
                          <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-foreground">{d.title}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {KIND[d.kind].label} · {d.detail}
                              {d.siteName && ` · ${d.siteName}`}
                            </span>
                          </span>
                          <span className="shrink-0 text-right">
                            <span className={cn("block text-xs font-semibold", d.days < 0 ? "text-danger" : d.days <= 7 ? "text-warning" : "text-foreground")}>{whenLabel(d.days)}</span>
                            <span className="tabular block text-xs text-muted-foreground">{formatDate(d.date)}</span>
                          </span>
                          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </SectionCard>
            );
          })}
        </div>
      )}
    </>
  );
}
