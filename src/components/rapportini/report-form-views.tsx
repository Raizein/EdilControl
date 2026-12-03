"use client";

import { useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { AccessDenied, NotFoundState } from "@/components/shared/misc";
import { useCurrentUser, useDb, usePermission } from "@/store/hooks";
import { canAccessSite } from "@/lib/permissions";
import { ReportForm } from "./report-form";

export function NewReportView() {
  const can = usePermission();
  const params = useSearchParams();
  if (!can("reports.create")) return <AccessDenied message="Solo titolare e capocantiere possono compilare i rapportini." />;
  return (
    <>
      <PageHeader back={{ href: "/rapportini", label: "Rapportini" }} title="Nuovo rapportino" description="Puoi salvare una bozza in qualsiasi momento e inviarla quando è completa." />
      <ReportForm defaultSiteId={params.get("cantiere")} importIds={params.get("lavori")?.split(",").filter(Boolean)} />
    </>
  );
}

export function EditReportView({ id }: { id: string }) {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const report = db.dailyReports.find((r) => r.id === id);
  if (!report) return <NotFoundState what="Rapportino" backHref="/rapportini" backLabel="Torna ai rapportini" />;
  const editable = report.status === "bozza" || report.status === "respinto";
  if (!can("reports.create") || !canAccessSite(db, user, report.siteId) || (user.role !== "admin" && report.authorId !== user.id)) {
    return <AccessDenied message="Solo l'autore può modificare questo rapportino." />;
  }
  if (!editable) return <AccessDenied message="Il rapportino è già stato inviato e non è più modificabile." />;
  return (
    <>
      <PageHeader back={{ href: `/rapportini/${report.id}`, label: report.number }} title={`Modifica ${report.number}`} />
      <ReportForm key={report.id} report={report} />
    </>
  );
}
