"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Printer, Undo2, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/shared/form-field";
import { InlineNote } from "@/components/shared/inline-note";
import { Mono } from "@/components/shared/misc";
import { cancelAssignment, cancelledBy, lastOpenAssignment } from "@/features/equipment/assignments";
import { useActions, useDb, usePermission } from "@/store/hooks";
import { appStore } from "@/store/app-store";
import { useOnline } from "@/hooks/use-online";
import { useOperationKey } from "@/hooks/use-operation-key";
import { formatDateTime } from "@/lib/utils/format";
import type { AssignmentLogEntry } from "@/types/domain";

/** Cosa cambia in una riga: solo i campi diversi dal valore precedente. */
export function assignmentChanges(r: AssignmentLogEntry): { label: string; before: string; after: string }[] {
  const all = [
    { label: "Responsabile", before: r.prevResponsibleLabel, after: r.responsibleLabel, changed: r.prevResponsibleId !== r.responsibleId },
    { label: "Mezzo", before: r.prevVehicleLabel, after: r.vehicleLabel, changed: r.prevVehicleId !== r.vehicleId },
    { label: "Commessa", before: r.prevSiteLabel, after: r.siteLabel, changed: r.prevSiteId !== r.siteId },
  ];
  return all.filter((c) => c.changed);
}

function CancelDialog({ row }: { row: AssignmentLogEntry }) {
  const { runAsync, pending } = useActions();
  const online = useOnline();
  const offline = appStore.isRemote && !online;
  const [opKey, renewKey] = useOperationKey();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");

  const save = async () => {
    const res = await runAsync(
      cancelAssignment,
      { id: row.id, note: note.trim(), operationKey: opKey },
      { success: (v) => `${row.number} annullata con ${v.number}`, duplicate: "Già annullata: nulla è stato registrato due volte." },
    );
    if (res.ok) {
      renewKey();
      setOpen(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setNote("");
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Annulla l'assegnazione ${row.number}`}>
          <Undo2 /> Annulla
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Annulla {row.number}</DialogTitle>
          <DialogDescription>
            La riga resta nel registro. Si aggiunge un annullamento con un nuovo numero e il mezzo torna com&apos;era prima.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          {offline && (
            <InlineNote tone="warning" icon={WifiOff} title="Serve la connessione">
              L&apos;annullamento va subito al server e non si mette in coda. Riprova quando torna la rete.
            </InlineNote>
          )}
          <Field label="Motivo" required htmlFor={`ann-${row.id}`}>
            <Textarea id={`ann-${row.id}`} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Es. responsabile sbagliato" />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Chiudi</Button>
          <Button onClick={save} disabled={offline || pending || !note.trim()}>
            {pending ? "Invio…" : "Conferma annullamento"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Righe del registro, dalla più recente. «Annulla» solo sull'ultima assegnazione ancora valida del mezzo. */
export function AssignmentLogList({ rows, showEquipment = false }: { rows: AssignmentLogEntry[]; showEquipment?: boolean }) {
  const db = useDb();
  const can = usePermission();
  const cancelled = cancelledBy(db.assignmentLog);
  const byId = new Map(db.assignmentLog.map((r) => [r.id, r]));
  const canAssign = can("equipment.assign");
  const sorted = [...rows].sort((a, b) => b.seq - a.seq);

  return (
    <ol className="divide-y">
      {sorted.map((r) => {
        const cancelRow = cancelled.get(r.id);
        const target = r.cancelsId ? byId.get(r.cancelsId) : undefined;
        const cancellable = canAssign && r.kind === "assegnazione" && !cancelRow && lastOpenAssignment(db, r.equipmentId)?.id === r.id;
        const changes = assignmentChanges(r);
        return (
          <li key={r.id} className="px-4 py-3 md:px-5" data-testid="assignment-row">
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
              <p className="min-w-0 text-sm font-medium text-foreground">
                <Mono>{r.number}</Mono>
                {r.kind === "annullamento" && <span className="ml-2 text-xs font-normal text-warning">Annullamento{target ? ` di ${target.number}` : ""}</span>}
                {cancelRow && <span className="ml-2 text-xs font-normal text-muted-foreground">Annullata da {cancelRow.number}</span>}
              </p>
              <p className="shrink-0 text-xs text-muted-foreground-strong tabular">{formatDateTime(r.createdAt)}</p>
            </div>
            {showEquipment && (
              <p className="mt-0.5 text-sm">
                <Link href={`/attrezzature/${r.equipmentId}`} className="text-navy underline-offset-4 hover:underline">{r.equipmentLabel}</Link>
              </p>
            )}
            <dl className={`mt-1 grid gap-0.5 text-xs ${cancelRow ? "text-muted-foreground" : ""}`}>
              {changes.map((c) => (
                <div key={c.label} className="flex flex-wrap items-center gap-1">
                  <dt className="text-muted-foreground">{c.label}:</dt>
                  <dd className="flex flex-wrap items-center gap-1">
                    <span className="text-muted-foreground">{c.before || "—"}</span>
                    <ArrowRight className="size-3 shrink-0" aria-label="diventa" />
                    <span className="font-medium">{c.after || "—"}</span>
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Registrata da {r.createdByLabel || "—"}
              {r.note ? ` · ${r.note}` : ""}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button asChild variant="ghost" size="sm">
                <Link href={`/attrezzature/assegnazioni/${r.id}/stampa`}>
                  <Printer /> Foglio
                </Link>
              </Button>
              {cancellable && <CancelDialog row={r} />}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
