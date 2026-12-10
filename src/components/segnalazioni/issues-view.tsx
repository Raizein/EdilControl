"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Camera, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterBar, FilterSelect, ALL } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { IssueDialog } from "@/components/quick-actions/issue-dialog";
import { IssueResolveDialog } from "@/components/cantieri/issue-resolve-dialog";
import { ISSUE_SEVERITY, ISSUE_STATUS } from "@/config/labels";
import { userName } from "@/lib/domain/core";
import { useCurrentUser, useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { formatDateTime, formatRelative } from "@/lib/utils/format";
import { cn } from "@/lib/utils";

const SEVERITY_ORDER = { alta: 0, media: 1, bassa: 2 } as const;

/** Segnalazioni dal cantiere: problemi aperti in evidenza, poi quelli risolti. */
export function IssuesView() {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const siteIds = useVisibleSiteIds();
  const [status, setStatus] = useState<string>("aperta");
  const [site, setSite] = useState<string>(ALL);
  const [mine, setMine] = useState<string>(ALL);
  const now = useMemo(() => new Date(), []);

  const sites = db.sites.filter((s) => !s.deletedAt && (siteIds === null || siteIds.has(s.id)));
  const scoped = db.issues.filter((i) => siteIds === null || siteIds.has(i.siteId));
  const rows = scoped
    .filter((i) => (status === ALL || i.status === status) && (site === ALL || i.siteId === site) && (mine === ALL || i.reportedBy === user.id))
    .sort((a, b) => (a.status === b.status ? SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.createdAt.localeCompare(a.createdAt) : a.status === "aperta" ? -1 : 1));
  const open = scoped.filter((i) => i.status === "aperta").length;
  const singleSite = sites.length === 1 ? sites[0] : null;

  const isWorker = user.role === "operaio";

  return (
    <>
      <PageHeader
        eyebrow={singleSite ? singleSite.name : "Operatività"}
        title="Segnalazioni"
        description={
          isWorker
            ? "Problemi che hai visto in cantiere. Il capocantiere e il titolare ricevono subito la segnalazione."
            : `${open} ${open === 1 ? "segnalazione aperta" : "segnalazioni aperte"} nei cantieri che segui.`
        }
        actions={
          can("issues.create") && (
            <IssueDialog
              defaultSiteId={singleSite?.id}
              trigger={
                <Button size={isWorker ? "lg" : "default"}>
                  <TriangleAlert /> Segnala un problema
                </Button>
              }
            />
          )
        }
      />

      <FilterBar summary={`${rows.length} ${rows.length === 1 ? "segnalazione" : "segnalazioni"}`}>
        <FilterSelect
          label="Stato"
          value={status}
          onChange={setStatus}
          allLabel="Tutte"
          options={[
            { value: "aperta", label: "Aperte" },
            { value: "risolta", label: "Risolte" },
          ]}
        />
        {sites.length > 1 && <FilterSelect label="Cantiere" value={site} onChange={setSite} allLabel="Tutti i cantieri" options={sites.map((s) => ({ value: s.id, label: s.name }))} />}
        <FilterSelect label="Autore" value={mine} onChange={setMine} allLabel="Di tutti" options={[{ value: "mine", label: "Solo le mie" }]} />
      </FilterBar>

      {rows.length === 0 ? (
        <div className="rounded-lg border bg-card shadow-xs">
          <EmptyState
            icon={TriangleAlert}
            title={status === "aperta" ? "Nessuna segnalazione aperta" : "Nessuna segnalazione"}
            description={status === "aperta" ? "Quando qualcuno segnala un problema in cantiere lo trovi qui." : "Prova a cambiare i filtri."}
          />
        </div>
      ) : (
        <ul className="divide-y overflow-hidden rounded-lg border bg-card shadow-xs" aria-label="Segnalazioni">
          {rows.map((i) => {
            const siteRow = db.sites.find((s) => s.id === i.siteId);
            const isOpen = i.status === "aperta";
            const urgent = isOpen && i.severity === "alta";
            return (
              <li key={i.id} className={cn("relative px-4 py-4 md:px-5", urgent && "before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-danger")}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                      <p className="min-w-0 text-sm font-semibold text-navy">{i.title}</p>
                      <StatusBadge def={ISSUE_STATUS[i.status]} />
                      {isOpen && <StatusBadge label={`Urgenza ${ISSUE_SEVERITY[i.severity].label.toLowerCase()}`} tone={ISSUE_SEVERITY[i.severity].tone} dot={false} />}
                    </div>
                    {i.description && <p className="mt-1 text-sm text-pretty text-foreground/85">{i.description}</p>}
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      {siteRow && (
                        <Link href={`/cantieri/${siteRow.id}`} className="font-medium text-muted-foreground-strong underline-offset-2 hover:text-navy hover:underline">
                          {siteRow.name}
                        </Link>
                      )}
                      {" · "}
                      {userName(db, i.reportedBy)} · <time dateTime={i.createdAt} title={formatDateTime(i.createdAt)}>{formatRelative(i.createdAt, now)}</time>
                      {i.photoIds.length > 0 && (
                        <span className="ml-1 inline-flex items-center gap-1">
                          · <Camera className="size-3.5" aria-hidden /> {i.photoIds.length} foto
                        </span>
                      )}
                    </p>
                    {!isOpen && i.resolutionNote && (
                      <p className="mt-2 rounded-md bg-success-soft px-3 py-2 text-xs text-success">
                        Risolta {i.resolvedAt ? formatRelative(i.resolvedAt, now) : ""}
                        {i.resolvedBy ? ` da ${userName(db, i.resolvedBy)}` : ""}: {i.resolutionNote}
                      </p>
                    )}
                  </div>
                  {isOpen && can("issues.resolve") && (
                    <div className="flex flex-col sm:shrink-0 sm:flex-row">
                      <IssueResolveDialog issue={i} trigger={<Button variant="outline" className="w-full sm:w-auto">Segna come risolta</Button>} />
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
