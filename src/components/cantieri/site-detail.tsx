"use client";

import { useMemo } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ClipboardPlus, MapPin, MoreHorizontal, PackageMinus, PackagePlus, Pencil, RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { AccessDenied, Mono, NotFoundState } from "@/components/shared/misc";
import { ConsumptionDialog } from "@/components/quick-actions/consumption-dialog";
import { IssueDialog } from "@/components/quick-actions/issue-dialog";
import { SiteStatusDialog } from "./site-status-dialog";
import { ActivitiesPanel, CostsPanel, DocumentsPanel, MaterialsPanel, OverviewPanel, PeoplePanel, PhotosPanel, ReportsPanel } from "./site-panels";
import { useCurrentUser, useDb, usePermission } from "@/store/hooks";
import { canAccessSite } from "@/lib/permissions";
import { isSiteLate } from "@/lib/domain/metrics";
import { SITE_STATUS } from "@/config/labels";

export function SiteDetail({ id }: { id: string }) {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const now = useMemo(() => new Date(), []);

  const site = db.sites.find((s) => s.id === id && !s.deletedAt);
  if (!site) return <NotFoundState what="Cantiere" backHref="/cantieri" backLabel="Torna ai cantieri" />;
  if (!canAccessSite(db, user, site.id)) return <AccessDenied message="Questo cantiere non è tra quelli assegnati al tuo profilo." />;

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
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const late = isSiteLate(site, now);
  const operational = site.status !== "completato" && site.status !== "archiviato";

  return (
    <>
      <PageHeader
        back={{ href: "/cantieri", label: "Cantieri" }}
        title={site.name}
        meta={
          <>
            <Mono>{site.code}</Mono>
            <StatusBadge def={late && site.status === "attivo" ? SITE_STATUS.in_ritardo : SITE_STATUS[site.status]} />
            <span className="flex items-center gap-1 text-xs text-muted-foreground"><MapPin className="size-3" />{site.address}, {site.city}</span>
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {operational && can("reports.create") && (
              <Button asChild className="hidden sm:inline-flex">
                <Link href={`/rapportini/nuovo?cantiere=${site.id}`}><ClipboardPlus /> Rapportino</Link>
              </Button>
            )}
            {can("sites.status") && (
              <SiteStatusDialog site={site} trigger={<Button variant="outline"><RefreshCw /> Aggiorna stato</Button>} />
            )}
            {can("sites.edit") && (
              <Button asChild variant="outline">
                <Link href={`/cantieri/${site.id}/modifica`}><Pencil /> Modifica</Link>
              </Button>
            )}
            {operational && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label="Altre azioni"><MoreHorizontal /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  {can("reports.create") && (
                    <DropdownMenuItem asChild><Link href={`/rapportini/nuovo?cantiere=${site.id}`}><ClipboardPlus /> Nuovo rapportino</Link></DropdownMenuItem>
                  )}
                  {can("requests.create") && (
                    <DropdownMenuItem asChild><Link href={`/richieste/nuova?cantiere=${site.id}`}><PackagePlus /> Richiedi materiali</Link></DropdownMenuItem>
                  )}
                  {can("inventory.consume") && (
                    <ConsumptionDialog
                      defaultSiteId={site.id}
                      trigger={<DropdownMenuItem onSelect={(e) => e.preventDefault()}><PackageMinus /> Registra consumo</DropdownMenuItem>}
                    />
                  )}
                  {can("issues.create") && (
                    <IssueDialog
                      defaultSiteId={site.id}
                      trigger={<DropdownMenuItem onSelect={(e) => e.preventDefault()}><TriangleAlert /> Segnala un problema</DropdownMenuItem>}
                    />
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        }
      />

      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <div className="scrollbar-thin -mx-3 overflow-x-auto px-3 md:mx-0 md:px-0">
          <TabsList className="w-max">
            {tabs.map((t) => (
              <TabsTrigger key={t.key} value={t.key} className="px-3">{t.label}</TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="panoramica"><OverviewPanel site={site} now={now} /></TabsContent>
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
