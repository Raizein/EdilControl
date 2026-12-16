"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { InlineNote } from "@/components/shared/inline-note";
import { Field } from "@/components/shared/form-field";
import type { ActionResult } from "@/lib/domain/core";

/** Finestra con un solo campo «Nome» (crea o rinomina una voce di ubicazioni e categorie). */
export function NameDialog({
  trigger,
  title,
  description,
  initial,
  max,
  submitLabel,
  offline,
  onSubmit,
}: {
  trigger: React.ReactNode;
  title: string;
  description: string;
  initial: string;
  max: number;
  submitLabel: string;
  offline: boolean;
  onSubmit: (name: string) => Promise<ActionResult<unknown>>;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      const res = await onSubmit(name);
      if (res.ok) setOpen(false);
      else setError(res.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setName(initial);
          setError(null);
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="break-words">{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {error && <InlineNote tone="danger" alert title="Non salvato">{error}</InlineNote>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="grid gap-4"
        >
          <Field label="Nome" htmlFor="nd-name" required>
            <Input id="nd-name" value={name} maxLength={max} onChange={(e) => setName(e.target.value)} autoComplete="off" autoFocus />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>Annulla</Button>
            <Button type="submit" disabled={busy || offline || !name.trim() || name.trim() === initial}>{busy ? "Salvataggio…" : submitLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
