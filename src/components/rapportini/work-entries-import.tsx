"use client";

import Link from "next/link";
import { ClipboardCheck, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormSection } from "@/components/shared/form-field";
import { materialLabels } from "@/components/lavori-operai/work-entry-card";
import { importableWorkEntries } from "@/features/worker/service";
import { userName } from "@/lib/domain/core";
import { useDb } from "@/store/hooks";
import { formatDateTime } from "@/lib/utils/format";
import type { WorkEntry } from "@/types/domain";

/**
 * Pannello del rapportino con i lavori confermati degli operai del cantiere.
 * "Inserisci" copia lavorazione, ore, materiali, note e foto nel rapportino e collega la
 * registrazione: non può essere usata in un altro rapportino. Nessun movimento di magazzino
 * finché il rapportino non viene inviato.
 */
export function WorkEntriesImport({
  siteId,
  reportId,
  linkedIds,
  notice,
  disabled,
  onImport,
  onRemove,
}: {
  siteId: string;
  reportId?: string;
  linkedIds: string[];
  notice: string | null;
  disabled?: boolean;
  onImport: (entries: WorkEntry[]) => void;
  onRemove: (id: string) => void;
}) {
  const db = useDb();
  if (!siteId) return null;
  const linked = linkedIds.map((id) => db.workEntries.find((w) => w.id === id)).filter((w): w is WorkEntry => Boolean(w));
  const available = importableWorkEntries(db, siteId, reportId).filter((w) => !linkedIds.includes(w.id));
  const pending = db.workEntries.filter((w) => w.siteId === siteId && w.status === "da_verificare").length;
  if (!linked.length && !available.length && !pending) return null;

  const row = (w: WorkEntry, inserted: boolean) => {
    const activity = db.activities.find((a) => a.id === w.activityId);
    const mats = materialLabels(db, w);
    return (
      <li key={w.id} className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">
            {userName(db, w.authorId)} · {activity?.title ?? "Attività"}
          </p>
          <p className="text-xs text-muted-foreground">
            {w.number} · {formatDateTime(w.createdAt)} · {w.hours.toLocaleString("it-IT")} h{w.photoIds.length ? ` · ${w.photoIds.length} foto` : ""}
          </p>
          <p className="mt-0.5 line-clamp-2 text-sm">{w.description}</p>
          {mats.length > 0 && <p className="mt-0.5 text-xs text-muted-foreground">Materiali: {mats.join(", ")}</p>}
        </div>
        {inserted ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => onRemove(w.id)} disabled={disabled} aria-label={`Togli ${w.number} dal rapportino`}>
            <X /> Togli
          </Button>
        ) : (
          <Button type="button" variant="outline" size="sm" onClick={() => onImport([w])} disabled={disabled} aria-label={`Inserisci ${w.number} nel rapportino`}>
            <Plus /> Inserisci
          </Button>
        )}
      </li>
    );
  };

  return (
    <FormSection
      title="Lavori confermati degli operai"
      description="Inserisci nel rapportino i lavori che hai verificato: lavorazione, ore, materiali, note e foto. I materiali vengono scaricati dal magazzino solo all'invio del rapportino, una volta sola."
    >
      {linked.length > 0 && (
        <div>
          <p className="flex items-center gap-1.5 text-xs font-semibold text-success">
            <ClipboardCheck className="size-3.5" aria-hidden /> Inseriti in questo rapportino ({linked.length})
          </p>
          <ul className="mt-1 divide-y rounded-md border">{linked.map((w) => row(w, true))}</ul>
        </div>
      )}
      {available.length > 0 && (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-muted-foreground-strong">Da inserire ({available.length})</p>
            {available.length > 1 && (
              <Button type="button" variant="outline" size="sm" onClick={() => onImport(available)} disabled={disabled}>
                <Plus /> Inserisci tutti
              </Button>
            )}
          </div>
          <ul className="mt-1 divide-y rounded-md border">{available.map((w) => row(w, false))}</ul>
        </div>
      )}
      {pending > 0 && (
        <p className="text-xs text-muted-foreground">
          {pending === 1 ? "1 lavoro" : `${pending} lavori`} del cantiere ancora da verificare:{" "}
          <Link href={`/lavori-operai?cantiere=${siteId}`} className="font-medium text-navy underline underline-offset-2">
            apri i lavori degli operai
          </Link>
          .
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-md bg-info-soft px-3 py-2 text-sm text-info">
          {notice}
        </p>
      )}
    </FormSection>
  );
}
