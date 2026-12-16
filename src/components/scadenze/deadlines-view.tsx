"use client";

import { useMemo, useState } from "react";
import { AlertCircle, CalendarClock, FileText, ListChecks, Wrench, type LucideIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterBar, FilterSelect, ALL } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { KpiStrip, KpiStripItem } from "@/components/shared/kpi-strip";
import { ListGroup, ListRow } from "@/components/shared/list-row";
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
        if (!e.active || !e.nextMaintenance || !inScope(e.siteId)) continue;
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
        eyebrow="Risorse"
        title="Scadenze"
        description="Documenti, manutenzioni dei mezzi e attività con termine vicino, in un unico elenco ordinato per urgenza."
      />

      <KpiStrip cols={3} label="Riepilogo delle scadenze">
        <KpiStripItem label="Scadute" value={overdue} hint="Da gestire subito" tone={overdue ? "danger" : undefined} emphasis={overdue > 0} />
        <KpiStripItem label="Entro 7 giorni" value={week} hint="Da pianificare questa settimana" tone={week ? "warning" : undefined} />
        <KpiStripItem label="Entro 30 giorni" value={month} hint="Da tenere sotto controllo" />
      </KpiStrip>

      <FilterBar
        activeCount={(kind !== ALL ? 1 : 0) + (horizon !== ALL ? 1 : 0)}
        onReset={() => {
          setKind(ALL);
          setHorizon(ALL);
        }}
        summary={`${rows.length} ${rows.length === 1 ? "scadenza" : "scadenze"}`}
      >
        <FilterSelect
          label="Tipo di scadenza"
          value={kind}
          onChange={setKind}
          allLabel="Tutti i tipi"
          options={(Object.keys(KIND) as Kind[]).filter((k) => k !== "manutenzione" || can("equipment.view")).map((k) => ({ value: k, label: KIND[k].label }))}
        />
        <FilterSelect label="Periodo" value={horizon} onChange={setHorizon} allLabel="Prossimi 60 giorni" options={HORIZONS} />
      </FilterBar>

      {groups.length === 0 ? (
        <div className="rounded-lg border bg-card shadow-xs">
          <EmptyState icon={CalendarClock} title="Nessuna scadenza nel periodo" description="Allarga il periodo o cambia il tipo di scadenza." />
        </div>
      ) : (
        <div className="space-y-4 md:space-y-6">
          {groups.map((g) => {
            const b = bucket(g.items[0].days);
            return (
              <SectionCard
                key={g.key}
                id={`scadenze-${g.key}`}
                title={
                  <span className="flex items-center gap-2">
                    {b.label}
                    <StatusBadge label={String(g.items.length)} tone={b.tone} dot={false} className="h-5 px-1.5 tabular" />
                  </span>
                }
                contentClassName="p-0"
              >
                <ListGroup>
                  {g.items.map((d) => {
                    const Icon = KIND[d.kind].icon;
                    return (
                      <ListRow
                        key={d.id}
                        href={d.href}
                        leading={<Icon className="size-4 text-muted-foreground" aria-hidden />}
                        title={d.title}
                        meta={`${KIND[d.kind].label} · ${d.detail}${d.siteName ? ` · ${d.siteName}` : ""}`}
                        trailing={
                          <span className="hidden text-right md:block">
                            <When days={d.days} className="justify-end" />
                            <span className="block text-xs text-muted-foreground tabular">{formatDate(d.date)}</span>
                          </span>
                        }
                      >
                        <span className="mt-1 flex items-center gap-1.5 text-xs md:hidden">
                          <When days={d.days} />
                          <span className="text-muted-foreground tabular">· {formatDate(d.date)}</span>
                        </span>
                      </ListRow>
                    );
                  })}
                </ListGroup>
              </SectionCard>
            );
          })}
        </div>
      )}
    </>
  );
}

/** Quando scade: testo e colore, più l'icona di allarme per quelle già scadute (mai solo colore). */
function When({ days, className }: { days: number; className?: string }) {
  const overdue = days < 0;
  return (
    <span className={cn("flex items-center gap-1 text-xs font-semibold", overdue ? "text-danger" : days <= 7 ? "text-warning" : "text-foreground", className)}>
      {overdue && <AlertCircle className="size-3.5 shrink-0" aria-hidden />}
      {whenLabel(days)}
    </span>
  );
}
