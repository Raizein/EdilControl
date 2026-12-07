"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/shared/form-field";
import { SectionCard } from "@/components/shared/section-card";
import { useOperationKey } from "@/hooks/use-operation-key";
import { userName } from "@/lib/domain/core";
import { useDb } from "@/store/hooks";
import { formatDateTime, formatQty } from "@/lib/utils/format";
import type { ResidualClosure } from "@/types/domain";

export interface ResidualLine {
  id: string;
  name: string;
  /** Residuo da chiudere, già formattato con l'unità (es. "40 sacchi"). */
  residual: string;
  /** Avanzamento già registrato, già formattato (es. "consegnati 80 di 120 sacchi"). */
  progress: string;
}

/**
 * Chiusura esplicita del residuo di una richiesta o di un ordine consegnati in parte.
 * L'utente sceglie le righe e scrive il motivo; quantità registrate e storico restano invariati.
 * `onConfirm` restituisce `true` se l'operazione è andata a buon fine (il dialog si chiude solo allora).
 */
export function CloseResidualDialog({
  trigger,
  title,
  description,
  lines,
  note,
  onConfirm,
}: {
  trigger: React.ReactNode;
  title: string;
  description: React.ReactNode;
  lines: ResidualLine[];
  /** Avviso aggiuntivo (es. ordine al fornitore collegato ancora aperto). */
  note?: React.ReactNode;
  onConfirm: (input: { itemIds: string[]; reason: string; operationKey: string }) => boolean;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [opKey, renewKey] = useOperationKey();

  const reasonError = tried && reason.trim().length < 5 ? "Scrivi il motivo della chiusura (almeno 5 caratteri)." : undefined;
  const selectionError = tried && selected.length === 0 ? "Seleziona almeno una riga." : undefined;

  const save = () => {
    setTried(true);
    if (reason.trim().length < 5 || selected.length === 0) return;
    if (onConfirm({ itemIds: selected, reason, operationKey: opKey })) {
      renewKey();
      setOpen(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setSelected(lines.map((l) => l.id));
          setReason("");
          setTried(false);
          renewKey();
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4">
          <fieldset className="grid grid-cols-1 gap-2" aria-describedby={selectionError ? "close-residual-lines-msg" : undefined}>
            <legend className="mb-1.5 text-[0.8125rem] font-medium">
              Righe da chiudere<span className="text-danger" aria-hidden> *</span>
            </legend>
            {lines.map((l) => (
              <label
                key={l.id}
                className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border bg-card px-3 py-2.5 has-[[aria-checked=true]]:border-navy/40 has-[[aria-checked=true]]:bg-navy-soft/40"
              >
                <Checkbox
                  className="mt-0.5"
                  checked={selected.includes(l.id)}
                  onCheckedChange={(v) => setSelected((s) => (v ? [...s, l.id] : s.filter((x) => x !== l.id)))}
                  aria-invalid={Boolean(selectionError) || undefined}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{l.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    Residuo da chiudere <strong className="font-semibold text-foreground tabular">{l.residual}</strong> · {l.progress}
                  </span>
                </span>
              </label>
            ))}
            {selectionError && (
              <p id="close-residual-lines-msg" className="text-xs font-medium text-danger" role="alert">
                {selectionError}
              </p>
            )}
          </fieldset>
          <Field label="Motivo" required error={reasonError} hint="Resta nello storico. Es. il cantiere non ne ha più bisogno, il fornitore non consegnerà il resto.">
            <Textarea rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {note}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Annulla
          </Button>
          <Button onClick={save}>Chiudi residuo</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Residui chiusi: chi, quando, perché e quanto per riga. Nessun movimento di magazzino collegato. */
export function ClosuresCard({ closures, items }: { closures: ResidualClosure[]; items: { id: string; productId: string }[] }) {
  const db = useDb();
  return (
    <SectionCard title={`Residui chiusi (${closures.length})`} contentClassName="p-0">
      <ul className="divide-y">
        {[...closures].reverse().map((c) => (
          <li key={c.id} className="px-4 py-3 md:px-5">
            <p className="text-sm font-medium">
              {formatDateTime(c.date)} · {userName(db, c.userId)}
            </p>
            <p className="text-xs text-muted-foreground">Motivo: {c.reason}</p>
            <ul className="mt-2 grid grid-cols-1 gap-1 border-l-2 pl-3">
              {c.lines.map((l) => {
                const it = items.find((x) => x.id === l.itemId);
                const p = db.products.find((x) => x.id === it?.productId);
                return (
                  <li key={l.itemId} className="flex justify-between gap-3 text-xs">
                    <span className="min-w-0 truncate">{p?.name}</span>
                    <span className="shrink-0 font-medium tabular">{p ? formatQty(l.quantity, p.unit) : l.quantity} · non più attesi</span>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
