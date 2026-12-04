"use client";

import { useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/shared/form-field";
import { DOCUMENT_CATEGORY, DOCUMENT_STATUS } from "@/config/labels";
import { documentSchema, type DocumentInput } from "@/lib/validation/schemas";
import { createDocument, updateDocument } from "@/features/misc/service";
import { blobRepository } from "@/repositories/local/indexeddb-blob-repository";
import { useActions, useDb } from "@/store/hooks";
import { todayISO } from "@/lib/utils/dates";
import { formatBytes } from "@/lib/utils/format";
import { uuid } from "@/lib/utils/id";
import { cn } from "@/lib/utils";
import { ACCEPTED_DOCUMENTS, validateDocumentFile } from "./document-files";
import type { DocumentCategory, DocumentRecord, DocumentStatus } from "@/types/domain";

const NONE = "__none__";

function toInput(doc: DocumentRecord | undefined, siteId: string | null): DocumentInput {
  if (doc) {
    return { name: doc.name, category: doc.category, siteId: doc.siteId, date: doc.date, status: doc.status, expiryDate: doc.expiryDate, notes: doc.notes };
  }
  return { name: "", category: "altro", siteId, date: todayISO(), status: "valido", expiryDate: null, notes: "" };
}

/**
 * Caricamento di un nuovo documento (file in IndexedDB, metadati nel database demo)
 * oppure modifica dei soli metadati di un documento esistente.
 */
export function DocumentFormDialog({
  document,
  defaultSiteId = null,
  trigger,
  onCreated,
}: {
  document?: DocumentRecord;
  defaultSiteId?: string | null;
  trigger: React.ReactNode;
  onCreated?: (id: string) => void;
}) {
  const db = useDb();
  const { run } = useActions();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const form = useForm<DocumentInput>({ resolver: zodResolver(documentSchema), defaultValues: toInput(document, defaultSiteId) });
  const { register, control, handleSubmit, formState, reset, getValues, setValue } = form;
  const e = formState.errors;
  const sites = db.sites.filter((s) => !s.deletedAt);

  const pickFile = (f: File | null) => {
    setFile(f);
    setFileError(f ? validateDocumentFile(f) : null);
    if (f && !getValues("name")) setValue("name", f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim(), { shouldValidate: true });
  };

  const onSubmit = handleSubmit(async (values) => {
    if (document) {
      const res = run(updateDocument, { id: document.id, values }, { success: "Documento aggiornato" });
      if (res.ok) setOpen(false);
      return;
    }
    if (!file) {
      setFileError("Seleziona il file da caricare.");
      return;
    }
    const problem = validateDocumentFile(file);
    if (problem) {
      setFileError(problem);
      return;
    }
    setBusy(true);
    const id = uuid();
    try {
      await blobRepository.put(id, file);
    } catch (err) {
      setBusy(false);
      setFileError(err instanceof Error ? err.message : "Impossibile salvare il file in questo browser.");
      return;
    }
    const res = run(
      createDocument,
      { values, file: { id, fileName: file.name, mimeType: file.type, sizeBytes: file.size } },
      { success: `Documento “${values.name}” caricato` },
    );
    if (!res.ok) await blobRepository.delete(id).catch(() => undefined);
    setBusy(false);
    if (res.ok) {
      setOpen(false);
      onCreated?.(res.value);
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (busy) return;
        if (o) {
          reset(toInput(document, defaultSiteId));
          setFile(null);
          setFileError(null);
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{document ? "Modifica documento" : "Carica documento"}</DialogTitle>
          <DialogDescription>
            {document
              ? document.fileName
              : "Nella demo il file resta salvato solo in questo browser (IndexedDB). In produzione verrà archiviato in uno storage privato."}
          </DialogDescription>
        </DialogHeader>
        <form id="document-form" onSubmit={onSubmit} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {!document && (
            <Field label="File" required error={fileError ?? undefined} className="sm:col-span-2" hint="PDF, immagini, Office/OpenDocument, TXT o CSV · massimo 10 MB">
              <input
                ref={inputRef}
                type="file"
                accept={ACCEPTED_DOCUMENTS}
                className="sr-only"
                onChange={(ev) => pickFile(ev.target.files?.[0] ?? null)}
                aria-label="Seleziona file"
              />
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className={cn(
                  "flex min-h-16 w-full items-center gap-3 rounded-md border border-dashed bg-card px-3 py-3 text-left text-sm outline-none transition-colors hover:border-navy/50 hover:bg-surface-subtle focus-visible:ring-3 focus-visible:ring-ring/70 motion-reduce:transition-none",
                  fileError ? "border-destructive" : "border-input",
                )}
              >
                <FileUp className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                {file ? (
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{file.name}</span>
                    <span className="block text-xs text-muted-foreground">{formatBytes(file.size)} · tocca per cambiare</span>
                  </span>
                ) : (
                  <span className="text-muted-foreground">Seleziona un file dal dispositivo</span>
                )}
              </button>
            </Field>
          )}
          <Field label="Nome del documento" required error={e.name?.message} className="sm:col-span-2" htmlFor="doc-name">
            <Input id="doc-name" {...register("name")} aria-invalid={Boolean(e.name)} />
          </Field>
          <Field label="Categoria" htmlFor="doc-category">
            <Controller
              control={control}
              name="category"
              render={({ field }) => (
                <Select value={field.value} onValueChange={(v) => field.onChange(v as DocumentCategory)}>
                  <SelectTrigger id="doc-category" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(DOCUMENT_CATEGORY) as DocumentCategory[]).map((c) => <SelectItem key={c} value={c}>{DOCUMENT_CATEGORY[c]}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field label="Cantiere" htmlFor="doc-site">
            <Controller
              control={control}
              name="siteId"
              render={({ field }) => (
                <Select value={field.value ?? NONE} onValueChange={(v) => field.onChange(v === NONE ? null : v)}>
                  <SelectTrigger id="doc-site" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Documento aziendale (nessun cantiere)</SelectItem>
                    {sites.map((s) => <SelectItem key={s.id} value={s.id}>{s.code} · {s.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field label="Data del documento" required error={e.date?.message} htmlFor="doc-date">
            <Input id="doc-date" type="date" {...register("date")} aria-invalid={Boolean(e.date)} />
          </Field>
          <Field label="Scadenza" error={e.expiryDate?.message} htmlFor="doc-expiry" hint="Facoltativa: genera un promemoria 30 giorni prima.">
            <Input id="doc-expiry" type="date" {...register("expiryDate", { setValueAs: (v) => (v ? v : null) })} />
          </Field>
          <Field label="Stato" htmlFor="doc-status">
            <Controller
              control={control}
              name="status"
              render={({ field }) => (
                <Select value={field.value} onValueChange={(v) => field.onChange(v as DocumentStatus)}>
                  <SelectTrigger id="doc-status" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(DOCUMENT_STATUS) as DocumentStatus[]).map((s) => <SelectItem key={s} value={s}>{DOCUMENT_STATUS[s].label}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field label="Note" className="sm:col-span-2" htmlFor="doc-notes">
            <Textarea id="doc-notes" rows={2} {...register("notes")} />
          </Field>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>Annulla</Button>
          <Button type="submit" form="document-form" busy={busy}>{document ? "Salva" : busy ? "Caricamento…" : "Carica documento"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
