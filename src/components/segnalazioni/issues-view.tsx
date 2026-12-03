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

  return (
    <>
      <PageHeader
        eyebrow={singleSite ? singleSite.name : "Operatività"}
        title="Segnalazioni"
        description={
          user.role === "operaio"
            ? "Problemi che hai visto in cantiere. Il capocantiere e il titolare ricevono subito la segnalazione."
            : `${open} ${open === 1 ? "problema aperto" : "problemi aperti"} nei cantieri che segui.`
        }
        actions={
          can("issues.create") && (
            <IssueDialog
              defaultSiteId={singleSite?.id}
              trigger={
                <Button size="lg" className="w-full sm:w-auto">
                  <TriangleAlert /> Segnala un problema
                </Button>
              }
            />
          )
        }
      />

      <FilterBar>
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
        <p className="text-xs text-muted-foreground sm:ml-auto">{rows.length} segnalazioni</p>
      </FilterBar>

      {rows.length === 0 ? (
        <EmptyState
          icon={TriangleAlert}
          title={status === "aperta" ? "Nessun problema aperto" : "Nessuna segnalazione"}
          description={status === "aperta" ? "Quando qualcuno segnala un problema in cantiere lo trovi qui." : "Prova a cambiare i filtri."}
          className="rounded-lg border bg-card"
        />
      ) : (
        <ul className="grid grid-cols-1 gap-2">
          {rows.map((i) => {
            const siteRow = db.sites.find((s) => s.id === i.siteId);
            const isOpen = i.status === "aperta";
            return (
              <li key={i.id} className={cn("rounded-lg border bg-card p-4", isOpen && i.severity === "alta" && "border-l-[3px] border-l-danger")}>
                <div className="flex items-start gap-3">
                  <TriangleAlert className={cn("mt-0.5 size-5 shrink-0", !isOpen ? "text-muted-foreground" : i.severity === "alta" ? "text-danger" : "text-warning")} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[0.9375rem] font-semibold text-foreground">{i.title}</p>
                      <StatusBadge def={ISSUE_STATUS[i.status]} />
                      {isOpen && <StatusBadge label={`Urgenza ${ISSUE_SEVERITY[i.severity].label.toLowerCase()}`} tone={ISSUE_SEVERITY[i.severity].tone} dot={false} />}
                    </div>
                    {i.description && <p className="mt-1 text-sm text-foreground/85">{i.description}</p>}
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      {siteRow && (
                        <Link href={`/cantieri/${siteRow.id}`} className="font-medium text-muted-foreground-strong underline-offset-2 hover:underline">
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
                </div>
                {isOpen && can("issues.resolve") && (
                  <div className="mt-3 flex justify-end">
                    <IssueResolveDialog issue={i} trigger={<Button variant="outline">Chiudi segnalazione</Button>} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
