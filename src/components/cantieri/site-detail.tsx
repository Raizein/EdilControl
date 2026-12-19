"use client";

import { useMemo } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ClipboardPlus, MapPin, PackageMinus, PackagePlus, Pencil, RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/shared/page-header";
import { MoreActions } from "@/components/shared/more-actions";
import { StatusBadge } from "@/components/shared/status-badge";
import { AccessDenied, Mono, NotFoundState } from "@/components/shared/misc";
import { ConsumptionDialog } from "@/components/quick-actions/consumption-dialog";
import { IssueDialog } from "@/components/quick-actions/issue-dialog";
import { SiteStatusDialog } from "./site-status-dialog";
import { ErpCodeCard } from "@/components/impostazioni/erp-code-card";
import { ActivitiesPanel, CostsPanel, DocumentsPanel, MaterialsPanel, OverviewPanel, PeoplePanel, PhotosPanel, ReportsPanel } from "./site-panels";
import { useCurrentUser, useDb, usePermission } from "@/store/hooks";
import { canAccessSite } from "@/lib/permissions";
import { isSiteLate } from "@/lib/domain/metrics";
import { SITE_STATUS } from "@/config/labels";

export function SiteDetail({ id }: { id: string }) {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const pathname = usePathname();
  const params = useSearchParams();
  const now = useMemo(() => new Date(), []);

  const site = db.sites.find((s) => s.id === id && !s.deletedAt);
  if (!site) return <NotFoundState what="Cantiere" backHref="/cantieri" backLabel="Torna ai cantieri" />;
  if (!canAccessSite(db, user, site.id)) return <AccessDenied title="Fuori dai tuoi cantieri" message="Questo cantiere non è tra quelli assegnati al tuo profilo." />;

  const tabs = [
    { key: "panoramica", label: "Panoramica", show: true },
    { key: "attivita", label: "Attività", show: true },
    { key: "rapportini", label: "Rapportini", show: can("reports.create") || can("reports.review") },
    { key: "materiali", label: "Materiali", show: true },
    { key: "personale", label: "Personale", show: can("employees.view") },
    { key: "foto", label: "Fotografie", show: true },
    { key: "documenti", label: "Documenti", show: can("documents.view") },
    { key: "costi", label: "Costi", show: can("costs.view") },
  ].filter((t) => t.show);

  const requested = params.get("tab");
  const tab = tabs.some((t) => t.key === requested) ? (requested as string) : "panoramica";
  const setTab = (v: string) => {
    const next = new URLSearchParams(params.toString());
    if (v === "panoramica") next.delete("tab");
    else next.set("tab", v);
    const qs = next.toString();
    // History API nativa: Next aggiorna useSearchParams senza passare dal router (cambio scheda immediato).
    window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
  };

  const late = isSiteLate(site, now);
  const operational = site.status !== "completato" && site.status !== "archiviato";

  // Azioni: "Rapportino" resta visibile (anche su smartphone); il resto nel menu ⋯.
  const canReport = operational && can("reports.create");
  const manage = { status: can("sites.status"), edit: can("sites.edit") };
  const field = operational
    ? { request: can("requests.create"), unload: can("inventory.unload"), issue: can("issues.create") }
    : { request: false, unload: false, issue: false };
  const hasManage = manage.status || manage.edit;
  const hasField = field.request || field.unload || field.issue;

  return (
    <>
      <PageHeader
        back={{ href: "/cantieri", label: "Cantieri" }}
        title={site.name}
        meta={
          <>
            <Mono>{site.code}</Mono>
            <StatusBadge def={late && site.status === "attivo" ? SITE_STATUS.in_ritardo : SITE_STATUS[site.status]} />
            <span className="flex min-w-0 basis-full items-start gap-1 text-[0.8125rem] text-muted-foreground sm:basis-auto">
              <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span className="min-w-0">
                {site.address}, {site.city}
              </span>
            </span>
          </>
        }
        actions={
          (canReport || hasManage || hasField) && (
            <>
              {canReport && (
                <Button asChild>
                  <Link href={`/rapportini/nuovo?cantiere=${site.id}`}>
                    <ClipboardPlus /> Nuovo rapportino
                  </Link>
                </Button>
              )}
              {(hasManage || hasField) && (
                <MoreActions showLabel>
                  {manage.status && (
                    <SiteStatusDialog
                      site={site}
                      trigger={
                        <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                          <RefreshCw /> Aggiorna stato
                        </DropdownMenuItem>
                      }
                    />
                  )}
                  {manage.edit && (
                    <DropdownMenuItem asChild>
                      <Link href={`/cantieri/${site.id}/modifica`}>
                        <Pencil /> Modifica cantiere
                      </Link>
                    </DropdownMenuItem>
                  )}
                  {hasManage && hasField && <DropdownMenuSeparator />}
                  {field.request && (
                    <DropdownMenuItem asChild>
                      <Link href={`/richieste/nuova?cantiere=${site.id}`}>
                        <PackagePlus /> Richiedi materiali
                      </Link>
                    </DropdownMenuItem>
                  )}
                  {field.unload && (
                    <ConsumptionDialog
                      defaultSiteId={site.id}
                      trigger={
                        <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                          <PackageMinus /> Registra consumo
                        </DropdownMenuItem>
                      }
                    />
                  )}
                  {field.issue && (
                    <IssueDialog
                      defaultSiteId={site.id}
                      trigger={
                        <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                          <TriangleAlert /> Segnala un problema
                        </DropdownMenuItem>
                      }
                    />
                  )}
                </MoreActions>
              )}
            </>
          )
        }
      />

      <Tabs value={tab} onValueChange={setTab} className="gap-4 md:gap-5">
        <TabsList aria-label="Sezioni del cantiere">
          {tabs.map((t) => (
            <TabsTrigger key={t.key} value={t.key}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="panoramica"><div className="space-y-4"><ErpCodeCard kind="site" id={site.id} /><OverviewPanel site={site} now={now} /></div></TabsContent>
        <TabsContent value="attivita"><ActivitiesPanel site={site} now={now} /></TabsContent>
        <TabsContent value="rapportini"><ReportsPanel site={site} /></TabsContent>
        <TabsContent value="materiali"><MaterialsPanel site={site} /></TabsContent>
        <TabsContent value="personale"><PeoplePanel site={site} /></TabsContent>
        <TabsContent value="foto"><PhotosPanel site={site} /></TabsContent>
        <TabsContent value="documenti"><DocumentsPanel site={site} now={now} /></TabsContent>
        <TabsContent value="costi"><CostsPanel site={site} now={now} /></TabsContent>
      </Tabs>
    </>
  );
}
