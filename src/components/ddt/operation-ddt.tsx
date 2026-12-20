"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, FileText, Save, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field, FormSection } from "@/components/shared/form-field";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { StickyActionBar } from "@/components/shared/sticky-action-bar";
import { Mono } from "@/components/shared/misc";
import { PartyBox, TransportFields } from "./form-fields";
import { AttachmentPicker, fileErrorMessage, uploadAttachment } from "./attachment";
import { formatDdtNumber, romeDate, unitLabel } from "@/features/ddt/format";
import { partiesError, type DdtFormFields } from "@/features/ddt/service";
import {
  CLIENT_RETURN_REASON,
  LATE_DDT_WARNING,
  activeDdtOfOperation,
  ddtShownForOperation,
  issueOperationDdt,
  operationDdtDefaults,
  operationLikeOf,
  registerOperationClientDdt,
  saveOperationDdt,
  siteClientParty,
  siteJobRef,
  type ClientDdtFields,
  type OperationDdtInfo,
  type OperationDdtLineInput,
} from "@/features/ddt/operations";
import { useActions, useAppState, useDb, usePermission } from "@/store/hooks";
import { useOperationKey } from "@/hooks/use-operation-key";
import { useOnline } from "@/hooks/use-online";
import { uuid } from "@/lib/utils/id";
import type { DdtDocument, DemoDatabase, ID, StockOperation } from "@/types/domain";
import { formatDecimalInput, parseDecimal } from "@/lib/utils/decimal";

const NONE = "__nessuno__";

/** Stato del modulo «Genera DDT»: campi del DDT, righe scelte con le quantità, emissione e DDT del cliente. */
export interface OpDdtState {
  form: DdtFormFields;
  include: Record<ID, boolean>;
  qty: Record<ID, string>;
  issueNow: boolean;
  confirmLate: boolean;
  client: { number: string; date: string; file: File | null };
}

export function initialOpDdtState(info: OperationDdtInfo, draft?: DdtDocument): OpDdtState {
  const fromDraft = draft ? new Map(draft.draftLines.map((l) => [l.productId ?? "", l.quantity])) : null;
  return {
    form: draft
      ? {
          sender: draft.sender, recipient: draft.recipient, causale: draft.causale, transportBy: draft.transportBy, carrier: draft.carrier,
          goodsAppearance: draft.goodsAppearance, packages: draft.packages, weightKg: draft.weightKg, port: draft.port,
          transportStartDate: draft.transportStartDate, transportStartTime: draft.transportStartTime, notes: draft.notes, siteId: draft.siteId, jobRef: draft.jobRef,
        }
      : {
          sender: info.sender, recipient: info.recipient, causale: info.causale, transportBy: info.transportBy, carrier: info.carrier,
          goodsAppearance: "", packages: null, weightKg: null, port: "", transportStartDate: info.operationDate || null, transportStartTime: null,
          notes: "", siteId: info.siteId, jobRef: info.jobRef,
        },
    include: Object.fromEntries(info.lines.map((l) => [l.productId, fromDraft ? fromDraft.has(l.productId) : true])),
    qty: Object.fromEntries(info.lines.map((l) => [l.productId, formatDecimalInput(fromDraft?.get(l.productId) ?? l.quantity)])),
    issueNow: false,
    confirmLate: false,
    client: { number: "", date: "", file: null },
  };
}

/** Righe scelte (solo quelle spuntate, quantità > 0). */
export function opDdtLines(info: OperationDdtInfo, s: OpDdtState): OperationDdtLineInput[] {
  return info.lines
    .filter((l) => s.include[l.productId])
    .map((l) => ({ productId: l.productId, quantity: parseDecimal(s.qty[l.productId] ?? "") }));
}

type Errors = { sender?: string; recipient?: string; causale?: string; lines?: string; number?: string; date?: string; late?: string };

/** Controlli prima di salvare o emettere (stessi messaggi del server). */
export function opDdtErrors(info: OperationDdtInfo, s: OpDdtState, issuing: boolean): Errors {
  const e: Errors = {};
  if (info.direction === "entrata") {
    if (!s.client.number.trim()) e.number = "Indica il numero del DDT del cliente.";
    if (!s.client.date) e.date = "Indica la data del DDT del cliente.";
    else if (s.client.date > romeDate(new Date())) e.date = "La data non può essere nel futuro.";
    if (!s.form.sender.name.trim()) e.sender = "Indica il cliente (mittente del DDT).";
    return e;
  }
  const lines = opDdtLines(info, s);
  if (lines.length === 0) e.lines = "Scegli almeno un articolo.";
  for (const l of lines) {
    const ref = info.lines.find((x) => x.productId === l.productId)!;
    if (!(l.quantity > 0)) e.lines = `${ref.description}: indica una quantità maggiore di zero.`;
    else if (l.quantity > ref.quantity) e.lines = `${ref.description}: al massimo ${String(ref.quantity).replace(".", ",")} ${unitLabel(ref.unit)} (quantità dell'operazione).`;
  }
  if (issuing) {
    const pe = partiesError(s.form);
    if (pe?.includes("mittente")) e.sender = pe;
    if (pe?.includes("destinatario")) e.recipient = pe;
    if (!s.form.causale.trim()) e.causale = "Indica la causale del trasporto.";
    if (info.late && !s.confirmLate) e.late = "Conferma di generare il DDT dopo la partenza della merce.";
  }
  return e;
}

/** Dati del DDT del cliente per le azioni. */
export function clientFields(s: OpDdtState, attachmentPath: string | null): ClientDdtFields {
  return { ddtNumber: s.client.number, ddtDate: s.client.date, attachmentPath, sender: s.form.sender, siteId: s.form.siteId, jobRef: s.form.jobRef, notes: s.form.notes };
}

/** Campi del modulo «Genera DDT». */
export function OpDdtFields({
  db,
  info,
  state,
  onChange,
  errors,
  idPrefix,
  newOperation,
}: {
  db: DemoDatabase;
  info: OperationDdtInfo;
  state: OpDdtState;
  onChange: (s: OpDdtState) => void;
  errors: Errors;
  idPrefix: string;
  /** Operazione non ancora registrata (modulo operazione): opzione «Emetti subito», niente avviso di ritardo. */
  newOperation?: boolean;
}) {
  const sites = db.sites.filter((s) => !s.deletedAt).sort((a, b) => a.code.localeCompare(b.code));
  const set = (p: Partial<OpDdtState>) => onChange({ ...state, ...p });
  // Cantiere scelto: per il reso al cliente compila il destinatario (committente), per il carico cliente il mittente.
  const patchForm = (p: Partial<DdtFormFields>) => {
    let form = { ...state.form, ...p };
    if (p.siteId !== undefined && p.siteId) {
      const site = db.sites.find((x) => x.id === p.siteId);
      if (info.causale === CLIENT_RETURN_REASON && !state.form.recipient.name.trim()) form = { ...form, recipient: siteClientParty(site) };
      if (info.direction === "entrata" && !state.form.sender.name.trim()) form = { ...form, sender: { ...siteClientParty(site), place: "" } };
      if (!state.form.jobRef.trim()) form = { ...form, jobRef: siteJobRef(site) };
    }
    set({ form });
  };

  if (info.direction === "entrata") {
    return (
      <div className="grid min-w-0 grid-cols-1 gap-5">
        <FormSection title="DDT del cliente" description="Numero e data come scritti sul documento del cliente. Il carico in magazzino è quello dell'operazione.">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Numero DDT del cliente" required htmlFor={`${idPrefix}-num`} error={errors.number}>
              <Input id={`${idPrefix}-num`} value={state.client.number} maxLength={40} onChange={(e) => set({ client: { ...state.client, number: e.target.value } })} />
            </Field>
            <Field label="Data DDT del cliente" required htmlFor={`${idPrefix}-date`} error={errors.date}>
              <Input id={`${idPrefix}-date`} type="date" max={romeDate(new Date())} value={state.client.date} onChange={(e) => set({ client: { ...state.client, date: e.target.value } })} />
            </Field>
            <Field label="Allegato (facoltativo)" className="sm:col-span-2">
              <AttachmentPicker id={`${idPrefix}-file`} file={state.client.file} onChange={(file) => set({ client: { ...state.client, file } })} />
            </Field>
            <Field htmlFor="operation--cantiere-rif-commessa" label="Cantiere (rif. commessa)" className="sm:col-span-2" hint="Scegliendolo si propone il committente come mittente.">
              <Select value={state.form.siteId ?? NONE} onValueChange={(v) => patchForm({ siteId: v === NONE ? null : v })}>
                <SelectTrigger id="operation--cantiere-rif-commessa" className="w-full" aria-label="Cantiere della commessa"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Nessun cantiere</SelectItem>
                  {sites.map((s) => <SelectItem key={s.id} value={s.id}>{s.code} · {s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          </div>
        </FormSection>
        <PartyBox role="mittente" idPrefix={`${idPrefix}-client`} title="Cliente (mittente)" description="Chi ha consegnato la merce: puoi cambiare tutto."
          value={state.form.sender} onChange={(sender) => set({ form: { ...state.form, sender } })} error={errors.sender} />
        <Field label="Note" htmlFor={`${idPrefix}-notes`}>
          <Textarea id={`${idPrefix}-notes`} rows={2} maxLength={1000} value={state.form.notes} onChange={(e) => set({ form: { ...state.form, notes: e.target.value } })} />
        </Field>
      </div>
    );
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-5">
      <FormSection title="Beni trasportati" description="Righe dall'operazione: puoi togliere un articolo o ridurre la quantità, non superarla.">
        {errors.lines && <p className="text-xs font-medium text-danger" role="alert">{errors.lines}</p>}
        <ul className="grid grid-cols-1 gap-2">
          {info.lines.map((l) => (
            <li key={l.productId} className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 rounded-md border bg-card p-3 sm:grid-cols-[auto_1fr_8rem]">
              <Checkbox
                id={`${idPrefix}-inc-${l.productId}`}
                checked={state.include[l.productId] ?? false}
                onCheckedChange={(v) => set({ include: { ...state.include, [l.productId]: v === true } })}
                aria-label={`Includi ${l.description}`}
              />
              <Label htmlFor={`${idPrefix}-inc-${l.productId}`} className="min-w-0 font-normal">
                <span className="block truncate text-sm font-medium">{l.description}</span>
                <span className="block text-xs text-muted-foreground">{l.code ? <Mono>{l.code}</Mono> : "Senza codice"} · massimo {String(l.quantity).replace(".", ",")} {unitLabel(l.unit)}</span>
              </Label>
              <Input
                className="col-start-2 sm:col-start-3"
                type="text"
                inputMode="decimal"
                min={0}
                max={l.quantity}
                step="0.001"
                aria-label={`Quantità di ${l.description}`}
                disabled={!state.include[l.productId]}
                value={state.qty[l.productId] ?? ""}
                onChange={(e) => set({ qty: { ...state.qty, [l.productId]: e.target.value } })}
              />
            </li>
          ))}
        </ul>
      </FormSection>
      <PartyBox role="mittente" idPrefix={`${idPrefix}-sender`} value={state.form.sender} onChange={(sender) => set({ form: { ...state.form, sender } })} error={errors.sender} />
      <PartyBox role="destinatario" idPrefix={`${idPrefix}-recipient`} value={state.form.recipient} onChange={(recipient) => set({ form: { ...state.form, recipient } })} error={errors.recipient}
        description={info.causale === CLIENT_RETURN_REASON ? "Il committente: scegli il cantiere qui sotto per compilarlo." : null} />
      <TransportFields db={db} idPrefix={idPrefix} value={state.form} onChange={patchForm} />
      {errors.causale && <p className="-mt-3 text-xs font-medium text-danger" role="alert">{errors.causale}</p>}
      {newOperation ? (
        <div className="flex items-start gap-2 rounded-md border p-2.5">
          <Checkbox id={`${idPrefix}-issue`} checked={state.issueNow} onCheckedChange={(v) => set({ issueNow: v === true })} className="mt-0.5" />
          <Label htmlFor={`${idPrefix}-issue`} className="text-sm leading-snug font-normal">
            <strong>Emetti subito</strong> (numero e data di oggi). Altrimenti resta in bozza e la emetti dopo dai DDT.
          </Label>
        </div>
      ) : (
        info.late && (
          <div className="grid gap-2 rounded-md border border-warning/40 bg-warning/10 p-3" role="note">
            <p className="flex items-start gap-2 text-sm"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden /><strong>{LATE_DDT_WARNING}</strong></p>
            <p className="text-xs text-muted-foreground">L&apos;operazione è del {info.operationDate.split("-").reverse().join("/")}: il DDT avrà la data di oggi. La conferma resta nel registro delle attività.</p>
            <div className="flex items-start gap-2">
              <Checkbox id={`${idPrefix}-late`} checked={state.confirmLate} onCheckedChange={(v) => set({ confirmLate: v === true })} className="mt-0.5" />
              <Label htmlFor={`${idPrefix}-late`} className="text-sm leading-snug font-normal">Confermo: genero il DDT dopo la partenza della merce.</Label>
            </div>
            {errors.late && <p className="text-xs font-medium text-danger" role="alert">{errors.late}</p>}
          </div>
        )
      )}
    </div>
  );
}

/**
 * «Genera DDT» per un'operazione già registrata (registro movimenti, fine del modulo operazione).
 * Se l'operazione ha già un DDT attivo mostra il collegamento. Solo titolare, solo online.
 */
export function GenerateDdtButton({ operation, size = "sm" }: { operation: StockOperation; size?: "sm" | "default" }) {
  const db = useDb();
  const can = usePermission();
  if (!can("ddt.manage")) return null;
  const active = activeDdtOfOperation(db, operation.id);
  if (active) {
    return (
      <Button asChild variant="ghost" size={size}>
        <Link href={`/ddt/${active.id}`}><FileText /> {active.status === "bozza" ? "DDT in bozza" : active.direction === "entrata" ? `DDT del cliente n. ${active.supplierNumber}` : `DDT ${formatDdtNumber(active)}`}</Link>
      </Button>
    );
  }
  const like = operationLikeOf(db, operation);
  // Solo operazioni con una parte esterna (reso a fornitore, carico cliente, «Reso al cliente»): vedi ddtShownForOperation.
  if (!ddtShownForOperation(like)) return null;
  const info = operationDdtDefaults(db, like, new Date());
  if (!info.eligible) return null;
  return <GenerateDdtDialog operation={operation} info={info} size={size} />;
}

function GenerateDdtDialog({ operation, info, size }: { operation: StockOperation; info: OperationDdtInfo; size: "sm" | "default" }) {
  const db = useDb();
  const router = useRouter();
  const { mode } = useAppState();
  const online = useOnline();
  const { runAsync, pending } = useActions();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<OpDdtState>(() => initialOpDdtState(info));
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [draftId, setDraftId] = useState(() => uuid());
  const [saveKey, renewSave] = useOperationKey();
  const [issueKey, renewIssue] = useOperationKey();
  const blockedOffline = mode === "supabase" && !online;
  const isIn = info.direction === "entrata";

  const save = async (issue: boolean) => {
    const e = opDdtErrors(info, state, issue);
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    setBusy(true);
    try {
      if (isIn) {
        const path = await uploadAttachment(mode, db.organization.id, state.client.date, state.client.file);
        const res = await runAsync(registerOperationClientDdt, { ...clientFields(state, path), operationId: operation.id, operationKey: saveKey }, { success: "DDT del cliente registrato" });
        if (!res.ok) return;
        renewSave();
        setOpen(false);
        router.push(`/ddt/${res.value.id}`);
        return;
      }
      const saved = await runAsync(saveOperationDdt, { id: draftId, operationId: operation.id, ...state.form, lines: opDdtLines(info, state), operationKey: saveKey },
        { success: issue ? undefined : "Bozza di DDT salvata", duplicate: issue ? undefined : "Bozza già salvata" });
      if (!saved.ok) return;
      renewSave();
      if (issue) {
        const res = await runAsync(issueOperationDdt, { id: draftId, confirmLate: state.confirmLate, operationKey: issueKey }, { success: (v) => `DDT ${v.number} emesso`, duplicate: "DDT già emesso" });
        if (!res.ok) return;
        renewIssue();
      }
      setOpen(false);
      router.push(`/ddt/${draftId}`);
    } catch (err) {
      toast.error(fileErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setState(initialOpDdtState(info));
          setErrors({});
          setDraftId(uuid());
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size={size}><FileText /> {isIn ? "Registra DDT del cliente" : "Genera DDT"}</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isIn ? "DDT del cliente" : "Genera DDT"} · <Mono>{operation.number}</Mono></DialogTitle>
          <DialogDescription>
            {isIn
              ? "Registra il documento con cui il cliente ha consegnato la merce."
              : "Dati già presi dall'operazione, tutti modificabili. Il DDT non muove di nuovo il magazzino: lo scarico c'è già."}
          </DialogDescription>
        </DialogHeader>
        <OpDdtFields db={db} info={info} state={state} onChange={setState} errors={errors} idPrefix={`gd-${operation.id.slice(0, 8)}`} />
        {blockedOffline && <p className="text-sm font-medium text-warning" role="status">Sei offline: il DDT si genera solo con la connessione.</p>}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          {isIn ? (
            <Button onClick={() => save(false)} disabled={busy || pending || blockedOffline}>{busy || pending ? "Invio…" : "Registra"}</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => save(false)} disabled={busy || pending || blockedOffline}><Save /> Salva bozza</Button>
              <Button onClick={() => save(true)} disabled={busy || pending || blockedOffline}><Send /> Emetti DDT</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Bozza di un DDT da operazione (/ddt/[id]): modifica dei campi e delle quantità, poi emissione. */
export function OperationDdtDraft({ d }: { d: DdtDocument }) {
  const db = useDb();
  const router = useRouter();
  const { mode } = useAppState();
  const online = useOnline();
  const { runAsync, pending } = useActions();
  const op = db.stockOperations.find((o) => o.id === d.operationId);
  const info = useMemo(() => (op ? operationDdtDefaults(db, operationLikeOf(db, op), new Date()) : null), [db, op]);
  const [state, setState] = useState<OpDdtState | null>(() => (info ? initialOpDdtState(info, d) : null));
  const [errors, setErrors] = useState<Errors>({});
  const [saveKey, renewSave] = useOperationKey();
  const [issueKey, renewIssue] = useOperationKey();
  if (!op || !info || !state) return <p className="text-sm text-muted-foreground">Operazione di magazzino non trovata.</p>;
  const blockedOffline = mode === "supabase" && !online;

  const save = async (issue: boolean) => {
    const e = opDdtErrors(info, state, issue);
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    const saved = await runAsync(saveOperationDdt, { id: d.id, operationId: op.id, ...state.form, lines: opDdtLines(info, state), operationKey: saveKey },
      { success: issue ? undefined : "Bozza salvata", duplicate: issue ? undefined : "Bozza già salvata" });
    if (!saved.ok) return;
    renewSave();
    if (!issue) return;
    const res = await runAsync(issueOperationDdt, { id: d.id, confirmLate: state.confirmLate, operationKey: issueKey }, { success: (v) => `DDT ${v.number} emesso`, duplicate: "DDT già emesso" });
    if (res.ok) {
      renewIssue();
      router.refresh();
    }
  };

  return (
    <>
      <PageHeader
        back={{ href: "/ddt", label: "DDT" }}
        eyebrow="Da operazione di magazzino"
        title="Bozza di DDT"
        description={`Generato dall'operazione ${op.number}. Il numero e la data si assegnano all'emissione; il magazzino è già stato aggiornato dall'operazione.`}
      />
      <SectionCard contentClassName="p-4 pb-28 md:p-5 lg:pb-5">
        <OpDdtFields db={db} info={info} state={state} onChange={setState} errors={errors} idPrefix="opd" />
      </SectionCard>
      {blockedOffline && <p className="mt-3 text-sm font-medium text-warning" role="status">Sei offline: il DDT si salva e si emette solo con la connessione.</p>}
      <StickyActionBar className="lg:mt-4">
        <Button variant="outline" className="flex-1 lg:flex-none" onClick={() => save(false)} disabled={pending || blockedOffline}><Save /> Salva bozza</Button>
        <Button className="flex-1 lg:flex-none" onClick={() => save(true)} disabled={pending || blockedOffline}><Send /> Emetti DDT</Button>
      </StickyActionBar>
    </>
  );
}

/**
 * Sezione «DDT» del modulo operazione (operazione non ancora registrata): «Genera DDT…» apre la finestra con i
 * dati proposti; confermata, l'operazione e il DDT si registrano insieme. Solo titolare e online.
 */
export function NewOperationDdtSection({
  info,
  value,
  onChange,
  disabledReason,
}: {
  info: OperationDdtInfo | null;
  value: OpDdtState | null;
  onChange: (v: OpDdtState | null) => void;
  /** Perché non si può generare ora (offline, articoli mancanti…). */
  disabledReason: string | null;
}) {
  const db = useDb();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<OpDdtState | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  if (!info) return null;
  const isIn = info.direction === "entrata";
  const confirm = () => {
    if (!draft) return;
    const e = opDdtErrors(info, draft, !isIn && draft.issueNow);
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    onChange(draft);
    setOpen(false);
  };
  return (
    <section className="grid gap-2 rounded-md border border-dashed p-3" aria-labelledby="op-ddt-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 id="op-ddt-title" className="text-sm font-semibold">Documento di trasporto</h3>
          <p className="text-xs text-muted-foreground">
            {value
              ? isIn
                ? `DDT del cliente n. ${value.client.number} del ${value.client.date.split("-").reverse().join("/")} · ${value.form.sender.name}`
                : `${value.form.causale || "DDT"} → ${value.form.recipient.name || "destinatario da indicare"} · ${value.issueNow ? "emesso subito" : "in bozza"}`
              : isIn
                ? "Registra insieme al carico il DDT con cui il cliente ha consegnato la merce."
                : "Genera il DDT con i dati dell'operazione: si registra insieme all'operazione."}
          </p>
          {disabledReason && !value && <p className="text-xs text-warning">{disabledReason}</p>}
        </div>
        <div className="flex gap-2">
          {value && <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>Togli</Button>}
          <Dialog
            open={open}
            onOpenChange={(o) => {
              if (o) {
                const base = value ?? initialOpDdtState(info);
                // Le righe seguono sempre gli articoli del modulo: nuove righe incluse, quantità aggiornate se non toccate.
                setDraft({
                  ...base,
                  include: Object.fromEntries(info.lines.map((l) => [l.productId, base.include[l.productId] ?? true])),
                  qty: Object.fromEntries(info.lines.map((l) => [l.productId, value?.qty[l.productId] ?? formatDecimalInput(l.quantity)])),
                });
                setErrors({});
              }
              setOpen(o);
            }}
          >
            <DialogTrigger asChild>
              <Button type="button" variant="outline" size="sm" disabled={Boolean(disabledReason)}>
                <FileText /> {value ? "Modifica DDT" : isIn ? "DDT del cliente…" : "Genera DDT…"}
              </Button>
            </DialogTrigger>
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
              <DialogHeader>
                <DialogTitle>{isIn ? "DDT del cliente" : "Genera DDT"}</DialogTitle>
                <DialogDescription>
                  {isIn ? "Numero, data e cliente del documento ricevuto." : "Dati presi dall'operazione, tutti modificabili. Si registra insieme all'operazione, senza muovere di nuovo il magazzino."}
                </DialogDescription>
              </DialogHeader>
              {draft && <OpDdtFields db={db} info={info} state={draft} onChange={setDraft} errors={errors} idPrefix="nod" newOperation />}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
                <Button type="button" onClick={confirm}>Usa questi dati</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>
    </section>
  );
}
