"use client";

import { useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { AccessDenied, NotFoundState } from "@/components/shared/misc";
import { useCurrentUser, useDb, useOutbox, usePermission } from "@/store/hooks";
import { canAccessSite } from "@/lib/permissions";
import type { ReportInput } from "@/lib/validation/schemas";
import { ReportForm, type ReportCorrection } from "./report-form";

export function NewReportView() {
  const can = usePermission();
  const db = useDb();
  const params = useSearchParams();
  const outbox = useOutbox();
  if (!can("reports.create")) return <AccessDenied message="Solo titolare e capocantiere possono compilare i rapportini." />;
  const queueKey = params.get("coda");
  if (queueKey) {
    // «Correggi e rinvia» di un salvataggio rifiutato: il modulo riparte dai dati della voce in coda.
    const entry = outbox.entries.find((e) => e.operationKey === queueKey && e.action === "reports.save");
    if (!entry) return <NotFoundState what="Operazione in coda" backHref="/invii-in-attesa" backLabel="Torna agli invii in attesa" />;
    const input = entry.input as { id?: string; newId?: string; values: ReportInput };
    const reportId = input.id ?? input.newId ?? entry.group ?? "";
    const existing = db.dailyReports.find((r) => r.id === reportId);
    const correction: ReportCorrection = { values: input.values, reportId, existing: Boolean(existing), operationKey: entry.operationKey };
    return (
      <>
        <PageHeader back={{ href: "/invii-in-attesa", label: "Invii in attesa" }} title="Correggi il rapportino" description={entry.lastError ?? undefined} />
        <ReportForm key={entry.operationKey} report={existing} correction={correction} />
      </>
    );
  }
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
  if (!editable) return <AccessDenied title="Rapportino non più modificabile" message="Il rapportino è già stato inviato: non si può più modificare." />;
  return (
    <>
      <PageHeader back={{ href: `/rapportini/${report.id}`, label: report.number }} title={`Modifica ${report.number}`} />
      <ReportForm key={report.id} report={report} />
    </>
  );
}
