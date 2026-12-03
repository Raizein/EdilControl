"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ClipboardCheck, Eye, Lock, Pencil, Send, ShieldAlert, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard, InfoItem } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Field } from "@/components/shared/form-field";
import { AccessDenied, Mono, NotFoundState } from "@/components/shared/misc";
import { PhotoGallery } from "@/components/shared/photos";
import { approveReport, canSeeIncident, deleteReportDraft, rejectReport, submitReport, takeReportInReview, submittedMessage } from "@/features/reports/service";
import { DEMO_STEP_REPORT_SENT, markDemoStep } from "@/components/layout/demo-tour";
import { blobRepository } from "@/repositories/local/indexeddb-blob-repository";
import { useActions, useCurrentUser, useDb, usePermission } from "@/store/hooks";
import { canAccessSite } from "@/lib/permissions";
import { reportHours } from "@/lib/domain/metrics";
import { employeeName, userName } from "@/lib/domain/core";
import { MATERIAL_SOURCE, REPORT_STATUS, WEATHER } from "@/config/labels";
import { formatDate, formatDateLong, formatDateTime, formatNumber, formatQty } from "@/lib/utils/format";

function RejectDialog({ reportId, number }: { reportId: string; number: string }) {
  const { run } = useActions();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const save = () => {
    const res = run(rejectReport, { id: reportId, reason }, { success: `Rapportino ${number} respinto: il capocantiere riceverà la motivazione` });
    if (res.ok) setOpen(false);
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (o) setReason(""); setOpen(o); }}>
      <DialogTrigger asChild>
        <Button variant="outline" className="text-danger hover:text-danger"><X /> Respingi</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Respingi rapportino {number}</DialogTitle>
          <DialogDescription>Il rapportino torna modificabile dall&apos;autore. I materiali già scaricati restano registrati.</DialogDescription>
        </DialogHeader>
        <Field label="Motivazione" required hint="Almeno 5 caratteri: verrà mostrata al capocantiere.">
          <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Es. Mancano le ore di Paolo Conti e la quantità di intonaco." />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button variant="destructive" onClick={save}>Respingi</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReportDetail({ id }: { id: string }) {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const router = useRouter();
  const { run } = useActions();

  const report = db.dailyReports.find((r) => r.id === id);
  if (!report) return <NotFoundState what="Rapportino" backHref="/rapportini" backLabel="Torna ai rapportini" />;
  if (!(can("reports.create") || can("reports.review")) || !canAccessSite(db, user, report.siteId)) {
    return <AccessDenied message="Non hai accesso a questo rapportino." />;
  }

  const site = db.sites.find((s) => s.id === report.siteId);
  const editable = (report.status === "bozza" || report.status === "respinto") && (user.role === "admin" || report.authorId === user.id) && can("reports.create");
  const reviewable = can("reports.review") && (report.status === "inviato" || report.status === "da_revisionare");
  const photos = db.photos.filter((p) => report.photoIds.includes(p.id));
  const history = db.auditLogs.filter((l) => l.entityId === report.id).sort((a, b) => b.at.localeCompare(a.at));
  const showIncident = canSeeIncident(report, user);
  const hours = reportHours(report);

  const onSubmit = () => {
    const res = run(submitReport, { id: report.id }, {
      success: submittedMessage,
    });
    if (res.ok) markDemoStep(DEMO_STEP_REPORT_SENT);
    return res.ok;
  };

  const onDelete = async () => {
    const res = run(deleteReportDraft, { id: report.id }, { success: "Bozza eliminata" });
    if (res.ok) {
      await Promise.all(res.value.removedPhotoIds.map((pid) => blobRepository.delete(pid).catch(() => undefined)));
      router.push("/rapportini");
    }
  };

  return (
    <>
      <PageHeader
        back={{ href: "/rapportini", label: "Rapportini" }}
        title={`Rapportino ${report.number}`}
        meta={
          <>
            <StatusBadge def={REPORT_STATUS[report.status]} />
            <span className="text-xs text-muted-foreground">
              {formatDateLong(report.date)} · {site ? <Link href={`/cantieri/${site.id}`} className="hover:underline">{site.name}</Link> : "—"} · {userName(db, report.authorId)}
            </span>
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {editable && (
              <>
                <Button asChild variant="outline"><Link href={`/rapportini/${report.id}/modifica`}><Pencil /> Modifica</Link></Button>
                <ConfirmDialog
                  trigger={<Button><Send /> Invia</Button>}
                  title="Inviare il rapportino?"
                  description={
                    report.materials.some((m) => m.source === "magazzino" && !m.movementId)
                      ? "Dopo l'invio non sarà più modificabile. I materiali indicati “dal magazzino” verranno scaricati verso il cantiere."
                      : "Dopo l'invio non sarà più modificabile e verrà notificato al titolare."
                  }
                  confirmLabel="Invia rapportino"
                  onConfirm={onSubmit}
                />
              </>
            )}
            {editable && report.status === "bozza" && (
              <ConfirmDialog
                trigger={<Button variant="ghost" size="icon" aria-label="Elimina bozza"><Trash2 className="text-danger" /></Button>}
                title="Eliminare la bozza?"
                description="La bozza e le sue foto verranno eliminate definitivamente da questo browser."
                confirmLabel="Elimina"
                destructive
                onConfirm={onDelete}
              />
            )}
            {reviewable && report.status === "inviato" && (
              <Button variant="outline" onClick={() => run(takeReportInReview, { id: report.id }, { success: "Rapportino preso in revisione" })}>
                <Eye /> Prendi in revisione
              </Button>
            )}
            {reviewable && <RejectDialog reportId={report.id} number={report.number} />}
            {reviewable && (
              <Button onClick={() => run(approveReport, { id: report.id }, { success: `Rapportino ${report.number} approvato` })}>
                <Check /> Approva
              </Button>
            )}
          </div>
        }
      />

      {report.status === "respinto" && report.rejectionReason && (
        <div className="mb-4 rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger">
          <p className="font-semibold">Respinto da {report.reviewedBy ? userName(db, report.reviewedBy) : "titolare"} il {formatDateTime(report.reviewedAt)}</p>
          <p className="mt-0.5">{report.rejectionReason}</p>
        </div>
      )}
      {report.status === "approvato" && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-success/30 bg-success-soft p-3 text-sm text-success">
          <ClipboardCheck className="size-4" /> Approvato da {report.reviewedBy ? userName(db, report.reviewedBy) : "titolare"} il {formatDateTime(report.reviewedAt)}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="grid grid-cols-1 min-w-0 content-start gap-4 xl:col-span-2">
          <SectionCard title="Dati generali">
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <InfoItem label="Cantiere">{site?.name ?? "—"}</InfoItem>
              <InfoItem label="Data">{formatDate(report.date)}</InfoItem>
              <InfoItem label="Meteo">{WEATHER[report.weather]}{report.temperature !== null ? ` · ${report.temperature} °C` : ""}</InfoItem>
              <InfoItem label="Inviato il">{report.submittedAt ? formatDateTime(report.submittedAt) : "Non ancora inviato"}</InfoItem>
            </dl>
          </SectionCard>

          <SectionCard title="Lavorazioni svolte" contentClassName="p-0">
            {report.works.length === 0 ? (
              <EmptyState compact title="Nessuna lavorazione indicata" />
            ) : (
              <ol className="divide-y">
                {report.works.map((w, i) => {
                  const act = w.activityId ? db.activities.find((a) => a.id === w.activityId) : null;
                  return (
                    <li key={w.id} className="flex gap-3 px-4 py-3">
                      <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm">{w.description || <span className="text-muted-foreground">Descrizione mancante</span>}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {act ? `Attività: ${act.title}` : "Nessuna attività collegata"}
                          {w.quantity !== null ? ` · ${formatNumber(w.quantity, 2)} ${w.unit}` : ""}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </SectionCard>

          <SectionCard title="Materiali utilizzati" contentClassName="p-0">
            {report.materials.length === 0 ? (
              <EmptyState compact title="Nessun materiale indicato" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 font-medium">Prodotto</th>
                      <th className="px-3 py-2 text-right font-medium">Quantità</th>
                      <th className="px-3 py-2 font-medium">Provenienza</th>
                      <th className="px-4 py-2 font-medium">Magazzino</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {report.materials.map((m) => {
                      const p = db.products.find((x) => x.id === m.productId);
                      const mv = m.movementId ? db.movements.find((x) => x.id === m.movementId) : null;
                      const wh = m.warehouseId ? db.warehouses.find((w) => w.id === m.warehouseId) : null;
                      return (
                        <tr key={m.id}>
                          <td className="px-4 py-2">
                            {p?.name ?? "Prodotto rimosso"}
                            {p && <p className="text-xs text-muted-foreground"><Mono>{p.sku}</Mono></p>}
                          </td>
                          <td className="px-3 py-2 text-right font-medium tabular">{p ? formatQty(m.quantity, p.unit) : m.quantity}</td>
                          <td className="px-3 py-2">{m.source === "magazzino" ? "Dal magazzino" : MATERIAL_SOURCE.cantiere}</td>
                          <td className="px-4 py-2 text-xs">
                            {m.source === "cantiere" ? (
                              <span className="text-muted-foreground">Nessun movimento</span>
                            ) : mv ? (
                              <span className="inline-flex items-center gap-1 text-success"><Lock className="size-3" /> Scaricato da {wh?.name} il {formatDate(mv.occurredAt)}</span>
                            ) : (
                              <span className="text-warning">{wh?.name ?? "—"} · scarico all&apos;invio</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          {(report.problems || report.delays || report.notes) && (
            <SectionCard title="Problemi, ritardi e note">
              <dl className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <InfoItem label="Problemi">{report.problems || "—"}</InfoItem>
                <InfoItem label="Ritardi">{report.delays || "—"}</InfoItem>
                <InfoItem label="Note">{report.notes || "—"}</InfoItem>
              </dl>
            </SectionCard>
          )}

          {showIncident && report.incident.occurred && (
            <SectionCard title={<span className="flex items-center gap-2"><ShieldAlert className="size-4 text-danger" /> Infortunio / incidente (riservato)</span>}>
              <p className="text-sm">{report.incident.description || "Nessuna descrizione."}</p>
              <p className="mt-2 text-xs text-muted-foreground">Visibile solo al titolare e all&apos;autore del rapportino.</p>
            </SectionCard>
          )}

          {(report.workEntryIds?.length ?? 0) > 0 && (
            <SectionCard title="Lavori degli operai usati" description="Registrazioni confermate da cui è stato compilato il rapportino" contentClassName="p-0">
              <ul className="divide-y">
                {(report.workEntryIds ?? []).map((wid) => {
                  const w = db.workEntries.find((x) => x.id === wid);
                  if (!w) return null;
                  return (
                    <li key={wid}>
                      <Link href={`/lavori-operai/${w.id}`} className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-muted/40">
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{w.number} · {userName(db, w.authorId)}</span>
                          <span className="block truncate text-xs text-muted-foreground">{w.hours.toLocaleString("it-IT")} h · {w.description}</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </SectionCard>
          )}

          <SectionCard title={`Fotografie (${photos.length})`}>
            <PhotoGallery photos={photos} empty={<EmptyState compact title="Nessuna foto allegata" />} />
          </SectionCard>
        </div>

        <div className="grid grid-cols-1 min-w-0 content-start gap-4">
          <SectionCard title="Personale presente" description={`${report.workers.length} persone · ${formatNumber(hours, 1)} ore`} contentClassName="p-0">
            {report.workers.length === 0 ? (
              <EmptyState compact title="Nessuna persona indicata" />
            ) : (
              <ul className="divide-y">
                {report.workers.map((w) => (
                  <li key={w.employeeId} className="flex justify-between px-4 py-2 text-sm">
                    <span>{employeeName(db, w.employeeId)}</span>
                    <span className="font-medium tabular">{formatNumber(w.hours, 1)} h</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="border-t px-4 py-2 text-[0.7rem] text-muted-foreground">Ore dichiarate nel rapportino: non costituiscono rilevazione presenze certificata.</p>
          </SectionCard>
          <SectionCard title="Storico" contentClassName="p-0">
            {history.length === 0 ? (
              <EmptyState compact title="Nessun evento" />
            ) : (
              <ol className="divide-y">
                {history.map((h) => (
                  <li key={h.id} className="px-4 py-2">
                    <p className="text-sm">{h.summary}</p>
                    <p className="text-xs text-muted-foreground">{formatDateTime(h.at)} · {userName(db, h.userId)}</p>
                  </li>
                ))}
              </ol>
            )}
          </SectionCard>
        </div>
      </div>
    </>
  );
}
