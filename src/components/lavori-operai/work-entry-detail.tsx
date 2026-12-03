"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ClipboardList, Info, MessageSquareWarning, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { PhotoGallery } from "@/components/shared/photos";
import { Field } from "@/components/shared/form-field";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { NotFoundState } from "@/components/shared/misc";
import { WORK_ENTRY_REVIEW_ACTION, WORK_ENTRY_STATUS, WORKER_ENTRY_STATE } from "@/config/labels";
import { confirmWorkEntry, markWorkEntryViewed, requestWorkEntryCorrection, visibleWorkEntries, workerEntryState } from "@/features/worker/service";
import { buildStockIndex, stockFromIndex } from "@/lib/domain/inventory";
import { userName } from "@/lib/domain/core";
import { useActions, useCurrentUser, useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { formatDate, formatDateTime, formatQty } from "@/lib/utils/format";
import type { PhotoRecord, WorkEntry } from "@/types/domain";

function CorrectionDialog({ entry }: { entry: WorkEntry }) {
  const db = useDb();
  const { run } = useActions();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | undefined>();

  const save = () => {
    if (reason.trim().length < 5) {
      setError("Spiega cosa va corretto (almeno 5 caratteri).");
      return;
    }
    const res = run(requestWorkEntryCorrection, { id: entry.id, reason }, { success: "Correzione richiesta all'operaio" });
    if (res.ok) setOpen(false);
    else setError(res.error);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setReason("");
          setError(undefined);
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="lg">
          <Undo2 /> Richiedi correzione
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Richiedi una correzione</DialogTitle>
          <DialogDescription>
            {entry.number} · {userName(db, entry.authorId)}. L&apos;operaio vede il motivo e può correggere e inviare di nuovo.
          </DialogDescription>
        </DialogHeader>
        <Field label="Cosa va corretto?" required error={error} hint="Almeno 5 caratteri. Esempio: «Le ore erano 4, non 6».">
          <Textarea rows={4} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Annulla
          </Button>
          <Button onClick={save}>Invia richiesta</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Dettaglio di una registrazione dell'operaio: testo, ore, materiali, tutte le foto, note,
 * storico della verifica e azioni (conferma, correzione, uso nel rapportino).
 */
export function WorkEntryDetail({ id }: { id: string }) {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const siteIds = useVisibleSiteIds();
  const { run } = useActions();
  const entry = useMemo(() => visibleWorkEntries(db, user, siteIds).find((w) => w.id === id) ?? null, [db, user, siteIds, id]);
  const reviewer = Boolean(entry) && user.role !== "operaio" && can("reports.create");

  // Prima apertura da parte di chi verifica: l'operaio vede "In verifica"
  const needsView = reviewer && entry?.status === "da_verificare" && !entry.viewedAt;
  useEffect(() => {
    if (needsView) run(markWorkEntryViewed, { id }, { silent: true });
  }, [needsView, id, run]);

  const stock = useMemo(() => buildStockIndex(db.movements), [db.movements]);

  if (!entry) return <NotFoundState what="Registrazione" backHref="/lavori-operai" backLabel="Torna ai lavori" />;

  const site = db.sites.find((s) => s.id === entry.siteId);
  const activity = db.activities.find((a) => a.id === entry.activityId);
  const warehouse = db.warehouses.find((w) => w.id === entry.warehouseId);
  const report = entry.reportId ? db.dailyReports.find((r) => r.id === entry.reportId) : null;
  const photos = entry.photoIds.map((pid) => db.photos.find((p) => p.id === pid)).filter((p): p is PhotoRecord => Boolean(p));
  const state = workerEntryState(entry);
  const isAuthor = entry.authorId === user.id;

  const confirm = () => run(confirmWorkEntry, { id: entry.id }, { success: "Lavoro confermato: ora puoi usarlo nel rapportino" }).ok;

  return (
    <>
      <PageHeader
        back={{ href: "/lavori-operai", label: user.role === "operaio" ? "I miei lavori registrati" : "Lavori degli operai" }}
        eyebrow={site?.name}
        title={`Lavoro ${entry.number}`}
        description={activity?.title}
        meta={user.role === "operaio" ? <StatusBadge def={WORKER_ENTRY_STATE[state]} /> : <StatusBadge def={WORK_ENTRY_STATUS[entry.status]} />}
      />

      {entry.status === "da_correggere" && (
        <div className="mb-4 rounded-lg border border-danger/25 bg-danger-soft p-4 text-sm">
          <p className="font-semibold text-danger">Correzione richiesta</p>
          <p className="mt-0.5">{entry.correctionReason}</p>
          {isAuthor && (
            <Button asChild className="mt-3">
              <Link href={`/lavoro?modifica=${entry.id}`}>Correggi e invia di nuovo</Link>
            </Button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="grid min-w-0 grid-cols-1 gap-4 lg:col-span-2">
          <SectionCard title="Cosa è stato fatto">
            <p className="text-sm whitespace-pre-line">{entry.description}</p>
            {entry.notes && (
              <div className="mt-4 rounded-md border border-warning/25 bg-warning-soft px-3 py-2 text-sm">
                <p className="flex items-center gap-1 text-xs font-semibold text-warning">
                  <MessageSquareWarning className="size-3.5" aria-hidden /> Note e problemi segnalati
                </p>
                <p className="mt-0.5 whitespace-pre-line">{entry.notes}</p>
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="Materiali dichiarati"
            description={entry.materials.length ? `Presi da: ${warehouse?.name ?? "magazzino non indicato"}` : undefined}
            contentClassName="p-0"
          >
            {entry.materials.length === 0 ? (
              <p className="px-4 py-4 text-sm text-muted-foreground">Nessun materiale dichiarato.</p>
            ) : (
              <table className="w-full text-sm">
                <caption className="sr-only">Materiali dichiarati dall&apos;operaio</caption>
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground-strong">
                    <th scope="col" className="px-4 py-2 font-medium">Materiale</th>
                    <th scope="col" className="px-4 py-2 text-right font-medium">Quantità</th>
                    {reviewer && <th scope="col" className="hidden px-4 py-2 text-right font-medium sm:table-cell">In magazzino ora</th>}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {entry.materials.map((m) => {
                    const p = db.products.find((x) => x.id === m.productId);
                    const available = entry.warehouseId ? stockFromIndex(stock, m.productId, entry.warehouseId) : null;
                    return (
                      <tr key={m.id}>
                        <td className="px-4 py-2.5">
                          <span className="font-medium">{p?.name ?? "Prodotto non trovato"}</span>
                          {p && <span className="block text-xs text-muted-foreground">{p.sku}</span>}
                        </td>
                        <td className="tabular px-4 py-2.5 text-right">{p ? formatQty(m.quantity, p.unit) : m.quantity}</td>
                        {reviewer && (
                          <td className={`tabular hidden px-4 py-2.5 text-right sm:table-cell ${available !== null && available < m.quantity ? "font-medium text-danger" : ""}`}>
                            {p && available !== null ? formatQty(available, p.unit) : "—"}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            <p className="flex items-start gap-2 border-t px-4 py-3 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              Dichiarazione dell&apos;operaio: il magazzino viene scaricato solo all&apos;invio del rapportino che usa questa registrazione.
            </p>
          </SectionCard>

          <SectionCard title={`Fotografie (${photos.length})`}>
            <PhotoGallery photos={photos} empty={<p className="text-sm text-muted-foreground">Nessuna foto allegata.</p>} />
          </SectionCard>
        </div>

        <div className="grid min-w-0 content-start grid-cols-1 gap-4">
          {reviewer && (
            <SectionCard title="Verifica">
              {entry.status === "da_verificare" && (
                <div className="grid gap-2">
                  <ConfirmDialog
                    trigger={
                      <Button size="lg">
                        <CheckCircle2 /> Conferma lavoro
                      </Button>
                    }
                    title={`Confermare il lavoro ${entry.number}?`}
                    description="La registrazione diventa utilizzabile nel rapportino giornaliero. Non vengono registrati movimenti di magazzino né ore: avverrà con l'invio del rapportino."
                    confirmLabel="Conferma"
                    onConfirm={confirm}
                  />
                  <CorrectionDialog entry={entry} />
                </div>
              )}
              {entry.status === "verificato" && !report && (
                <div className="grid gap-2">
                  <p className="text-sm">Confermato. Puoi usarlo per compilare il rapportino del cantiere.</p>
                  <Button asChild size="lg">
                    <Link href={`/rapportini/nuovo?cantiere=${entry.siteId}&lavori=${entry.id}`}>
                      <ClipboardList /> Usa nel rapportino
                    </Link>
                  </Button>
                  <CorrectionDialog entry={entry} />
                </div>
              )}
              {report && (
                <p className="text-sm">
                  Usato nel rapportino{" "}
                  <Link href={`/rapportini/${report.id}`} className="font-medium text-navy underline underline-offset-2">
                    {report.number}
                  </Link>
                  . Per modificarlo, toglilo prima dal rapportino.
                </p>
              )}
              {entry.status === "da_correggere" && <p className="text-sm text-muted-foreground">In attesa della correzione dell&apos;operaio.</p>}
            </SectionCard>
          )}

          {!reviewer && report && (
            <SectionCard title="Rapportino">
              <p className="text-sm">Il lavoro è stato inserito nel rapportino {report.number} del {formatDate(report.date)}.</p>
            </SectionCard>
          )}

          <SectionCard title="Riepilogo">
            <dl className="grid grid-cols-1 gap-3 text-sm">
              {[
                ["Operaio", userName(db, entry.authorId)],
                ["Cantiere", site?.name ?? "—"],
                ["Attività", activity?.title ?? "—"],
                ["Inviato il", formatDateTime(entry.createdAt)],
                ["Ore dichiarate", `${entry.hours.toLocaleString("it-IT")} h`],
                ["Avanzamento", `${entry.progressBefore}% → ${entry.progressAfter}%`],
                ["Materiali", entry.materials.length ? `${entry.materials.length}` : "Nessuno"],
              ].map(([k, v]) => (
                <div key={k} className="flex items-start justify-between gap-3">
                  <dt className="text-muted-foreground-strong">{k}</dt>
                  <dd className="text-right font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          </SectionCard>

          <SectionCard title="Storico della verifica">
            <ol className="grid gap-3">
              {[...entry.reviews].reverse().map((r, i) => (
                <li key={`${r.at}-${i}`} className="border-l-2 border-muted pl-3">
                  <p className="text-sm font-medium">
                    {WORK_ENTRY_REVIEW_ACTION[r.action]}
                    {r.action === "usata_nel_rapportino" || r.action === "scollegata_dal_rapportino" ? ` ${r.note}` : ""}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {userName(db, r.userId)} · <time dateTime={r.at}>{formatDateTime(r.at)}</time>
                  </p>
                  {r.note && r.action !== "usata_nel_rapportino" && r.action !== "scollegata_dal_rapportino" && <p className="mt-0.5 text-sm">{r.note}</p>}
                </li>
              ))}
            </ol>
          </SectionCard>
        </div>
      </div>
    </>
  );
}
