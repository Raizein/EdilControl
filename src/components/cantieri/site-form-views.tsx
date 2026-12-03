"use client";

import { PageHeader } from "@/components/shared/page-header";
import { AccessDenied, NotFoundState } from "@/components/shared/misc";
import { useDb, usePermission } from "@/store/hooks";
import { SiteForm } from "./site-form";

export function NewSiteView() {
  const can = usePermission();
  if (!can("sites.create")) return <AccessDenied message="Solo il titolare può creare nuovi cantieri." />;
  return (
    <>
      <PageHeader back={{ href: "/cantieri", label: "Cantieri" }} title="Nuovo cantiere" description="I campi con * sono obbligatori." />
      <SiteForm />
    </>
  );
}

export function EditSiteView({ id }: { id: string }) {
  const db = useDb();
  const can = usePermission();
  const site = db.sites.find((s) => s.id === id && !s.deletedAt);
  if (!site) return <NotFoundState what="Cantiere" backHref="/cantieri" backLabel="Torna ai cantieri" />;
  if (!can("sites.edit")) return <AccessDenied message="Solo il titolare può modificare l'anagrafica del cantiere." />;
  return (
    <>
      <PageHeader back={{ href: `/cantieri/${site.id}`, label: site.name }} title={`Modifica ${site.code}`} description={site.name} />
      <SiteForm site={site} />
    </>
  );
}
