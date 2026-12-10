"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/shared/form-field";
import { resolveIssue } from "@/features/misc/service";
import { useActions } from "@/store/hooks";
import type { SiteIssue } from "@/types/domain";

export function IssueResolveDialog({ issue, trigger }: { issue: SiteIssue; trigger: React.ReactNode }) {
  const { run } = useActions();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");

  const save = () => {
    const res = run(resolveIssue, { id: issue.id, note }, { success: "Segnalazione risolta" });
    if (res.ok) setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (o) setNote(""); setOpen(o); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Segna come risolta</DialogTitle>
          <DialogDescription>{issue.title}</DialogDescription>
        </DialogHeader>
        <Field label="Come è stata risolta?" required hint="Scrivi almeno 3 caratteri.">
          <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Es. Sostituito il tubo danneggiato, area messa in sicurezza." />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button onClick={save}>Segna come risolta</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
