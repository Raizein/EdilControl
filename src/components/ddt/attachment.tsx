"use client";

import { useRef, useState } from "react";
import { FileText, Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/shared/form-field";
import { DdtFileError, attachmentPath, openFile, prepareAttachment, uploadFile } from "@/features/ddt/files";
import { registerIncomingDdt, setDdtAttachment } from "@/features/ddt/service";
import { romeDate } from "@/features/ddt/format";
import { useActions, useAppState, useDb } from "@/store/hooks";
import { useOperationKey } from "@/hooks/use-operation-key";
import { useOnline } from "@/hooks/use-online";
import type { DdtDocument } from "@/types/domain";

/** Scelta del file (PDF o foto) senza caricarlo: si carica al momento della registrazione. */
export function AttachmentPicker({ file, onChange, id }: { file: File | null; onChange: (f: File | null) => void; id: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex min-w-0 items-center gap-2">
      <input
        ref={input}
        id={id}
        type="file"
        accept="application/pdf,image/*"
        className="sr-only"
        onChange={(e) => onChange(e.target.files?.[0] ?? null)}
      />
      <Button type="button" variant="outline" onClick={() => input.current?.click()} className="shrink-0">
        <Paperclip /> {file ? "Cambia file" : "Allega PDF o foto"}
      </Button>
      {file && (
        <>
          <span className="min-w-0 truncate text-sm text-muted-foreground">{file.name}</span>
          <Button type="button" variant="ghost" size="icon" aria-label="Togli il file" onClick={() => { onChange(null); if (input.current) input.current.value = ""; }}>
            <X />
          </Button>
        </>
      )}
    </div>
  );
}

/** Carica il file scelto e restituisce il percorso; null se nessun file; lancia con un messaggio se non riesce. */
export async function uploadAttachment(mode: "local" | "supabase", orgId: string, ddtDate: string, file: File | null): Promise<string | null> {
  if (!file) return null;
  const { blob, ext } = await prepareAttachment(file);
  const path = attachmentPath(orgId, ddtDate, ext);
  await uploadFile(mode, path, blob);
  return path;
}

export function fileErrorMessage(e: unknown): string {
  return e instanceof DdtFileError || e instanceof Error ? e.message : "Caricamento del file non riuscito.";
}

/** Pulsante per vedere l'allegato (URL a scadenza breve). */
export function OpenAttachmentButton({ path, label = "Vedi allegato" }: { path: string; label?: string }) {
  const { mode } = useAppState();
  return (
    <Button
      type="button"
      variant="outline"
      onClick={async () => {
        if (!(await openFile(mode, path))) toast.error("Allegato non disponibile: riprova tra poco.");
      }}
    >
      <FileText /> {label}
    </Button>
  );
}

/** Allegato aggiunto dopo al DDT del fornitore (una volta sola). */
export function AddAttachmentDialog({ ddt }: { ddt: DdtDocument }) {
  const db = useDb();
  const { mode } = useAppState();
  const online = useOnline();
  const { runAsync, pending } = useActions();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [opKey, renewKey] = useOperationKey();
  const blockedOffline = mode === "supabase" && !online;
  const save = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const path = await uploadAttachment(mode, db.organization.id, ddt.docDate ?? romeDate(new Date()), file);
      const res = await runAsync(setDdtAttachment, { id: ddt.id, attachmentPath: path!, operationKey: opKey }, { success: "Allegato aggiunto" });
      if (res.ok) {
        renewKey();
        setOpen(false);
      }
    } catch (e) {
      toast.error(fileErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (o) setFile(null); setOpen(o); }}>
      <DialogTrigger asChild>
        <Button variant="outline"><Paperclip /> Allega il DDT del fornitore</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Allega il DDT del fornitore</DialogTitle>
          <DialogDescription>PDF o foto (ridimensionata). Una volta allegato non si sostituisce.</DialogDescription>
        </DialogHeader>
        <AttachmentPicker id="ddt-attach-later" file={file} onChange={setFile} />
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button onClick={save} disabled={!file || busy || pending || blockedOffline}>{busy || pending ? "Invio…" : "Allega"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** «DDT non registrato»: numero e data del DDT del fornitore per un ricevimento già registrato. */
export function RegisterIncomingDialog({ deliveryId, label = "Registra DDT" }: { deliveryId: string; label?: string }) {
  const db = useDb();
  const { mode } = useAppState();
  const online = useOnline();
  const { runAsync, pending } = useActions();
  const [open, setOpen] = useState(false);
  const [number, setNumber] = useState("");
  const [date, setDate] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ number?: string; date?: string }>({});
  const [opKey, renewKey] = useOperationKey();
  const blockedOffline = mode === "supabase" && !online;
  const today = romeDate(new Date());
  const save = async () => {
    const e: typeof error = {};
    if (!number.trim()) e.number = "Indica il numero del DDT del fornitore.";
    if (!date) e.date = "Indica la data del DDT del fornitore.";
    else if (date > today) e.date = "La data non può essere nel futuro.";
    setError(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const path = await uploadAttachment(mode, db.organization.id, date, file);
      const res = await runAsync(registerIncomingDdt, { deliveryId, ddtNumber: number, ddtDate: date, attachmentPath: path, operationKey: opKey }, { success: "DDT del fornitore registrato" });
      if (res.ok) {
        renewKey();
        setOpen(false);
      }
    } catch (err) {
      toast.error(fileErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (o) { setNumber(""); setDate(""); setFile(null); setError({}); } setOpen(o); }}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">{label}</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>DDT del fornitore</DialogTitle>
          <DialogDescription>Numero e data come scritti sul documento del fornitore. Il carico in magazzino resta quello già registrato.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Numero DDT" required htmlFor="inc-number" error={error.number}>
            <Input id="inc-number" value={number} maxLength={40} onChange={(e) => setNumber(e.target.value)} placeholder="Es. 1245/A" />
          </Field>
          <Field label="Data DDT" required htmlFor="inc-date" error={error.date}>
            <Input id="inc-date" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Allegato (facoltativo)" className="sm:col-span-2">
            <AttachmentPicker id="inc-file" file={file} onChange={setFile} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button onClick={save} disabled={busy || pending || blockedOffline}>{busy || pending ? "Invio…" : "Registra"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
