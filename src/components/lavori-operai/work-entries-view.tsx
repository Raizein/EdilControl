"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ClipboardList, ClipboardPen, Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterBar, FilterSelect, ALL } from "@/components/shared/filters";
import { WorkEntryCard } from "@/components/lavori-operai/work-entry-card";
import { importableWorkEntries, visibleWorkEntries, workerEntryState } from "@/features/worker/service";
import { useCurrentUser, useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import type { WorkEntryStatus } from "@/types/domain";

const TABS: { key: WorkEntryStatus; label: string; empty: string }[] = [
  { key: "da_verificare", label: "Da verificare", empty: "Nessun lavoro in attesa di verifica." },
  { key: "verificato", label: "Verificati", empty: "Nessun lavoro verificato con questi filtri." },
  { key: "da_correggere", label: "Da correggere", empty: "Nessun lavoro rimandato all'operaio per una correzione." },
];

/**
 * "Lavori degli operai": le registrazioni inviate con "Registra lavoro".
 * Capocantiere (i propri cantieri) e titolare (tutti) le verificano; l'operaio vede le proprie
 * e il loro stato. Confermare non muove il magazzino né contabilizza ore: lo fa il rapportino.
 */
export function WorkEntriesView() {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const siteIds = useVisibleSiteIds();
  const params = useSearchParams();
  const isWorker = user.role === "operaio";

  const all = useMemo(() => visibleWorkEntries(db, user, siteIds), [db, user, siteIds]);
  const [tab, setTab] = useState<WorkEntryStatus>(() => {
    const t = params.get("stato");
    return t === "verificato" || t === "da_correggere" ? t : "da_verificare";
  });
  const [site, setSite] = useState(params.get("cantiere") ?? ALL);
  const [worker, setWorker] = useState(ALL);
  const [date, setDate] = useState("");

  const sites = db.sites.filter((s) => !s.deletedAt && (siteIds === null || siteIds.has(s.id)));
  const authors = [...new Set(all.map((w) => w.authorId))]
    .map((id) => db.users.find((u) => u.id === id))
    .filter((u): u is NonNullable<typeof u> => Boolean(u))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));

  const filtered = all.filter((w) => (site === ALL || w.siteId === site) && (worker === ALL || w.authorId === worker) && (!date || w.date === date));
  const counts = Object.fromEntries(TABS.map((t) => [t.key, filtered.filter((w) => w.status === t.key).length])) as Record<WorkEntryStatus, number>;
  const pendingTotal = all.filter((w) => w.status === "da_verificare").length;

  // Rapportino con i lavori confermati non ancora usati (solo quando il cantiere è uno)
  const reportSite = site !== ALL ? site : sites.length === 1 ? sites[0].id : null;
  const importable = reportSite && can("reports.create") ? importableWorkEntries(db, reportSite) : [];

  if (isWorker) {
    const toFix = all.filter((w) => w.status === "da_correggere");
    return (
      <>
        <PageHeader
          eyebrow="Il mio lavoro"
          title="I miei lavori registrati"
          description="Qui vedi se il capocantiere ha controllato i lavori che hai inviato."
          actions={
            <Button asChild size="lg" className="w-full sm:w-auto">
              <Link href="/lavoro">
                <ClipboardPen /> Registra lavoro
              </Link>
            </Button>
          }
        />
        {toFix.length > 0 && (
          <p role="status" className="mb-4 rounded-lg border border-danger/25 bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
            {toFix.length === 1 ? "1 lavoro da correggere" : `${toFix.length} lavori da correggere`}: leggi cosa chiede il capocantiere e premi «Correggi».
          </p>
        )}
        {all.length === 0 ? (
          <div className="rounded-lg border bg-card">
            <EmptyState icon={Inbox} title="Non hai ancora registrato lavori" description="Quando registri un lavoro lo trovi qui con il suo stato." />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {[...all]
              .sort((a, b) => Number(workerEntryState(b) === "da_correggere") - Number(workerEntryState(a) === "da_correggere") || b.createdAt.localeCompare(a.createdAt))
              .map((w) => (
                <WorkEntryCard key={w.id} db={db} entry={w} perspective="operaio" />
              ))}
          </div>
        )}
      </>
    );
  }

  const rows = filtered.filter((w) => w.status === tab);
  const current = TABS.find((t) => t.key === tab)!;

  return (
    <>
      <PageHeader
        eyebrow="Operatività"
        title="Lavori degli operai"
        description={
          <>
            {pendingTotal === 0 ? "Nessun lavoro da verificare." : pendingTotal === 1 ? "1 lavoro da verificare." : `${pendingTotal} lavori da verificare.`} Confermare un lavoro non scarica il magazzino e non conta le ore: succede solo con il rapportino.
          </>
        }
        actions={
          importable.length > 0 && (
            <Button asChild size="lg" className="w-full sm:w-auto">
              <Link href={`/rapportini/nuovo?cantiere=${reportSite}&lavori=${importable.map((w) => w.id).join(",")}`}>
                <ClipboardList /> Rapportino con {importable.length === 1 ? "1 lavoro confermato" : `${importable.length} lavori confermati`}
              </Link>
            </Button>
          )
        }
      />

      <FilterBar>
        {sites.length > 1 && <FilterSelect label="Cantiere" value={site} onChange={setSite} allLabel="Tutti i cantieri" options={sites.map((s) => ({ value: s.id, label: s.name }))} />}
        <FilterSelect label="Operaio" value={worker} onChange={setWorker} allLabel="Tutti gli operai" options={authors.map((u) => ({ value: u.id, label: u.fullName }))} />
        <div className="flex items-center gap-2">
          <label htmlFor="filtro-data" className="sr-only">
            Data del lavoro
          </label>
          <Input id="filtro-data" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-9 w-full sm:w-44" aria-label="Data del lavoro" />
          {date && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setDate("")}>
              Tutte le date
            </Button>
          )}
        </div>
      </FilterBar>

      <Tabs value={tab} onValueChange={(v) => setTab(v as WorkEntryStatus)} className="gap-4">
        <div className="scrollbar-thin -mx-3 overflow-x-auto px-3 md:mx-0 md:px-0">
          <TabsList className="w-max" aria-label="Stato delle registrazioni">
            {TABS.map((t) => (
              <TabsTrigger key={t.key} value={t.key} className="gap-1.5 px-3">
                {t.label}
                <span
                  className={
                    t.key === "da_verificare" && counts[t.key] > 0
                      ? "tabular rounded-full bg-amber px-1.5 text-xs font-semibold text-navy"
                      : "tabular rounded-full bg-muted px-1.5 text-xs font-medium text-muted-foreground-strong"
                  }
                >
                  {counts[t.key]}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </Tabs>

      <div className="mt-4" role="region" aria-label={current.label}>
        {rows.length === 0 ? (
          <div className="rounded-lg border bg-card">
            <EmptyState
              icon={Inbox}
              title={current.empty}
              description={all.length === 0 ? "Quando un operaio usa «Registra lavoro» la registrazione compare qui." : undefined}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {rows.map((w) => (
              <WorkEntryCard key={w.id} db={db} entry={w} perspective="staff" />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
