"use client";

import { useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/shared/form-field";
import { PhotoPicker, type PickedPhoto } from "@/components/shared/photos";
import { issueSchema, type IssueInput } from "@/lib/validation/schemas";
import { createIssue } from "@/features/misc/service";
import { blobRepository } from "@/repositories/local/indexeddb-blob-repository";
import { useActions, useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { ISSUE_SEVERITY } from "@/config/labels";

/** Invio di una segnalazione dal cantiere (problema, pericolo, blocco) con foto. */
export function IssueDialog({ defaultSiteId, trigger }: { defaultSiteId?: string | null; trigger?: React.ReactNode }) {
  const db = useDb();
  const siteIds = useVisibleSiteIds();
  const can = usePermission();
  const { run } = useActions();
  const [open, setOpen] = useState(false);
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const sites = db.sites.filter((s) => !s.deletedAt && s.status !== "archiviato" && (siteIds === null || siteIds.has(s.id)));

  const form = useForm<IssueInput>({
    resolver: zodResolver(issueSchema),
    defaultValues: { siteId: defaultSiteId ?? sites[0]?.id ?? "", title: "", description: "", severity: "media", photoIds: [] },
  });
  const { register, handleSubmit, control, formState, reset } = form;

  const discard = async () => {
    await Promise.all(photos.filter((p) => p.isNew).map((p) => blobRepository.delete(p.id).catch(() => undefined)));
    setPhotos([]);
    reset();
  };

  const onSubmit = handleSubmit((values) => {
    const res = run(createIssue, { values: { ...values, photoIds: photos.map((p) => p.id) }, photos }, { success: "Segnalazione inviata al titolare e al capocantiere" });
    if (res.ok) {
      setPhotos([]);
      reset();
      setOpen(false);
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) void discard();
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline">
            <TriangleAlert /> Segnala un problema
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Segnala un problema</DialogTitle>
          <DialogDescription>Il capocantiere e il titolare lo ricevono subito. Per un&apos;emergenza chiama direttamente il responsabile.</DialogDescription>
        </DialogHeader>
        <form id="issue-form" onSubmit={onSubmit} className="grid grid-cols-1 gap-4" noValidate>
          {sites.length !== 1 && (
          <Field htmlFor="issue-dial-cantiere" label="Cantiere" required error={formState.errors.siteId?.message}>
            <Controller
              control={control}
              name="siteId"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="issue-dial-cantiere" className="w-full"><SelectValue placeholder="Seleziona il cantiere" /></SelectTrigger>
                  <SelectContent position="popper">
                    {sites.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          )}
          <Field label="Che problema c'è?" required error={formState.errors.title?.message}>
            <Input placeholder="Es. infiltrazione, materiale rotto, manca corrente" {...register("title")} aria-invalid={Boolean(formState.errors.title)} />
          </Field>
          <Field label="Quanto è urgente?">
            <Controller
              control={control}
              name="severity"
              render={({ field }) => (
                <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Urgenza">
                  {(Object.keys(ISSUE_SEVERITY) as IssueInput["severity"][]).map((k) => (
                    <Button key={k} type="button" role="radio" aria-checked={field.value === k} variant={field.value === k ? "default" : "outline"} onClick={() => field.onChange(k)}>
                      {ISSUE_SEVERITY[k].label}
                    </Button>
                  ))}
                </div>
              )}
            />
          </Field>
          <Field label="Dettagli (facoltativi)" error={formState.errors.description?.message}>
            <Textarea rows={3} placeholder="Dove si trova, cosa hai visto" {...register("description")} />
          </Field>
          {can("photos.upload") && (
            <Field label="Fotografie">
              <PhotoPicker value={photos} onChange={setPhotos} max={6} />
            </Field>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" type="button" onClick={() => { void discard(); setOpen(false); }}>Annulla</Button>
          <Button type="submit" form="issue-form">Invia segnalazione</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
