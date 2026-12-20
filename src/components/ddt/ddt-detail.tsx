"use client";

import { useState } from "react";
import Link from "next/link";
import { Ban, Printer, ReceiptText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard, InfoItem } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { Field } from "@/components/shared/form-field";
import { AccessDenied, Mono, NotFoundState } from "@/components/shared/misc";
import { AddAttachmentDialog, OpenAttachmentButton } from "./attachment";
import { ReturnDialog } from "./return-dialog";
import { DdtForm } from "./ddt-form";
import { OperationDdtDraft } from "./operation-ddt";
import { jobRefText } from "./form-fields";
import { statusDef } from "./ddt-list";
import { DDT_CREDIT_NOTE, DDT_RETURN_REASON, ddtKindLabel, ddtList, formatDdtNumber, formatDdtRef, formatDocDate, returnedByLine, TAX_ID_LABEL, unitLabel } from "@/features/ddt/format";
import { cancelDdt, setDdtCreditNote } from "@/features/ddt/service";
import { userName } from "@/lib/domain/core";
import { operationLabel } from "@/config/labels";
import { useActions, useAppState, useDb, usePermission } from "@/store/hooks";
import { useOperationKey } from "@/hooks/use-operation-key";
import { useOnline } from "@/hooks/use-online";
import { formatCurrency, formatDateTime } from "@/lib/utils/format";
import type { DdtDocument } from "@/types/domain";
import { parseDecimal } from "@/lib/utils/decimal";

export function DdtDetail({ id }: { id: string }) {
  const db = useDb();
  const can = usePermission();
  if (!can("ddt.manage")) return <AccessDenied />;
  const d = ddtList(db).find((x) => x.id === id);
  if (!d) return <NotFoundState what="DDT" gender="m" backHref="/ddt" backLabel="Torna ai DDT" />;
  if (d.status === "bozza" && d.kind === "generico") return <DdtForm key={d.updatedAt} draft={d} />;
  if (d.status === "bozza" && d.kind === "operazione") return <OperationDdtDraft key={d.updatedAt} d={d} />;
  return <IssuedDdt d={d} />;
}

function IssuedDdt({ d }: { d: DdtDocument }) {
  const db = useDb();
  const original = d.originalDdtId ? ddtList(db).find((x) => x.id === d.originalDdtId) : undefined;
  const returns = ddtList(db).filter((x) => x.originalDdtId === d.id && x.kind === "reso_fornitore");
  const order = d.purchaseOrderId ? db.purchaseOrders.find((o) => o.id === d.purchaseOrderId) : undefined;
  const op = d.operationId ? db.stockOperations.find((o) => o.id === d.operationId) : undefined;
  const cancelOp = d.cancelOperationId ? db.stockOperations.find((o) => o.id === d.cancelOperationId) : undefined;
  const returned = d.direction === "entrata" ? returnedByLine(db, d.id) : null;
  const isIn = d.direction === "entrata";
  const job = jobRefText(db, d.siteId, d.jobRef);

  return (
    <>
      <PageHeader
        back={{ href: "/ddt", label: "DDT" }}
        eyebrow={ddtKindLabel(d)}
        title={isIn ? `${d.supplierId ? "DDT del fornitore" : "DDT del cliente"} n. ${formatDdtNumber(d)}` : `DDT ${formatDdtNumber(d)}`}
        meta={
          <>
            <StatusBadge def={statusDef(d)} />
            {d.creditNote && <StatusBadge def={DDT_CREDIT_NOTE[d.creditNote.status]} />}
            {!isIn && <span className="text-muted-foreground">Rif. <Mono>{formatDdtRef(d)}</Mono></span>}
          </>
        }
        actions={
          <>
            {!isIn && (
              <Button asChild variant="outline">
                <Link href={`/ddt/${d.id}/stampa`}><Printer /> Stampa / PDF</Link>
              </Button>
            )}
            {isIn && d.attachmentPath && <OpenAttachmentButton path={d.attachmentPath} />}
            {isIn && !d.attachmentPath && d.status === "emesso" && <AddAttachmentDialog ddt={d} />}
            {isIn && d.status === "emesso" && d.supplierId && <ReturnDialog original={d} />}
            {d.status !== "annullato" && <CancelDialog d={d} />}
          </>
        }
      />

      {d.status === "annullato" && (
        <div className="mb-4 rounded-md border border-danger/40 bg-danger/5 px-3 py-2.5 text-sm" role="note">
          <p className="font-medium text-danger">Annullato il {formatDateTime(d.cancelledAt)} da {userName(db, d.cancelledBy)}</p>
          <p className="text-foreground">Motivo: {d.cancelReason}</p>
          {cancelOp && <p className="text-muted-foreground">Merce rientrata in magazzino con l&apos;operazione <Mono>{cancelOp.number}</Mono> (rettifica registrata).</p>}
        </div>
      )}

      {d.kind === "operazione" && op && d.status === "emesso" && (
        <div className="mb-4 rounded-md border border-info/40 bg-info/5 px-3 py-2.5 text-sm" role="note">
          Il magazzino è già stato aggiornato dall&apos;operazione <Mono>{op.number}</Mono>: questo DDT non muove merce.
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard title="Mittente / Luogo di carico">
          <dl className="grid grid-cols-1 gap-3">
            <InfoItem label="Ragione sociale">{d.sender.name}</InfoItem>
            <InfoItem label="Indirizzo">{d.sender.address}</InfoItem>
            {d.sender.vat && <InfoItem label={TAX_ID_LABEL}>{d.sender.vat}</InfoItem>}
            {d.sender.place && <InfoItem label="Luogo di carico">{d.sender.place}</InfoItem>}
          </dl>
        </SectionCard>
        <SectionCard title="Destinatario">
          <dl className="grid grid-cols-1 gap-3">
            <InfoItem label="Ragione sociale">{d.recipient.name}</InfoItem>
            <InfoItem label="Indirizzo">{d.recipient.address}</InfoItem>
            {d.recipient.vat && <InfoItem label={TAX_ID_LABEL}>{d.recipient.vat}</InfoItem>}
            {d.recipient.place && <InfoItem label="Luogo di destinazione">{d.recipient.place}</InfoItem>}
          </dl>
        </SectionCard>
      </div>

      <SectionCard title={`Beni (${d.lines.length})`} className="mt-4" contentClassName="p-0">
        <ul className="divide-y">
          {d.lines.map((l) => {
            const back = returned?.get(l.id) ?? 0;
            return (
              <li key={l.id} className="flex items-start justify-between gap-3 px-4 py-3 md:px-5">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{l.description}</p>
                  <p className="text-xs text-muted-foreground">{l.code ? <Mono>{l.code}</Mono> : "Senza codice"}{back > 0 ? ` · già reso ${String(back).replace(".", ",")}` : ""}</p>
                </div>
                <p className="shrink-0 text-sm font-medium tabular">{String(l.quantity).replace(".", ",")} {unitLabel(l.unit)}</p>
              </li>
            );
          })}
        </ul>
      </SectionCard>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard title="Trasporto">
          <dl className="grid grid-cols-2 gap-3">
            <InfoItem label="Causale">{d.causale}</InfoItem>
            {d.returnReason && <InfoItem label="Motivo del reso">{d.returnReason === "altro" ? d.returnReasonText : `${DDT_RETURN_REASON[d.returnReason]}${d.returnReasonText ? ` – ${d.returnReasonText}` : ""}`}</InfoItem>}
            <InfoItem label="Aspetto dei beni">{d.goodsAppearance}</InfoItem>
            <InfoItem label="Colli">{d.packages === null ? "" : String(d.packages)}</InfoItem>
            <InfoItem label="Peso (kg)">{d.weightKg === null ? "" : String(d.weightKg).replace(".", ",")}</InfoItem>
            <InfoItem label="Porto">{d.port}</InfoItem>
            <InfoItem label="Trasporto a cura di">{d.transportBy}</InfoItem>
            <InfoItem label="Vettore">{d.carrier}</InfoItem>
            <InfoItem label="Inizio trasporto">{[formatDocDate(d.transportStartDate), d.transportStartTime].filter((x) => x && x !== "—").join(" ")}</InfoItem>
          </dl>
        </SectionCard>
        <SectionCard title="Collegamenti e note">
          <dl className="grid grid-cols-1 gap-3">
            {original && (
              <InfoItem label="DDT di arrivo">
                <Link href={`/ddt/${original.id}`} className="text-navy underline">n. {formatDdtNumber(original)}</Link>
              </InfoItem>
            )}
            {order && (
              <InfoItem label="Ordine">
                <Link href={`/acquisti/${order.id}`} className="text-navy underline">{order.number}</Link>
              </InfoItem>
            )}
            {op && (
              <InfoItem label="Operazione di magazzino">
                <Link href={`/magazzino?tab=movimenti&cerca=${encodeURIComponent(op.number)}`} className="text-navy underline">{op.number}</Link>
                {" "}({d.kind === "reso_fornitore" ? "scarico del reso" : operationLabel(op).toLowerCase()})
              </InfoItem>
            )}
            {returns.length > 0 && (
              <InfoItem label="Resi al fornitore">
                <span className="flex flex-wrap gap-x-3">
                  {returns.map((r) => (
                    <Link key={r.id} href={`/ddt/${r.id}`} className={r.status === "annullato" ? "text-muted-foreground line-through" : "text-navy underline"}>
                      {formatDdtNumber(r)}
                    </Link>
                  ))}
                </span>
              </InfoItem>
            )}
            {job && <InfoItem label="Rif. commessa">{job}</InfoItem>}
            {d.notes && <InfoItem label="Note"><span className="whitespace-pre-line">{d.notes}</span></InfoItem>}
            <InfoItem label={isIn ? "Registrato" : "Emesso"}>{`${formatDateTime(d.issuedAt)} · ${userName(db, d.issuedBy)}`}</InfoItem>
          </dl>
        </SectionCard>
      </div>

      {d.creditNote && <CreditNoteCard d={d} />}
    </>
  );
}

function CancelDialog({ d }: { d: DdtDocument }) {
  const { runAsync, pending } = useActions();
  const { mode } = useAppState();
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [opKey, renewKey] = useOperationKey();
  const isReturn = d.kind === "reso_fornitore" && d.status === "emesso";
  const submit = async () => {
    if (reason.trim().length < 3) {
      setError("Scrivi il motivo dell'annullamento.");
      return;
    }
    const res = await runAsync(cancelDdt, { id: d.id, reason, operationKey: opKey }, { success: "DDT annullato", duplicate: "DDT già annullato" });
    if (res.ok) {
      renewKey();
      setOpen(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (o) { setReason(""); setError(null); } setOpen(o); }}>
      <DialogTrigger asChild>
        <Button variant="outline" className="text-danger"><Ban /> Annulla DDT</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Annullare il DDT?</DialogTitle>
          <DialogDescription asChild>
            <div className="grid gap-2 text-sm text-muted-foreground">
              <p>Il DDT non si cancella: resta nell&apos;elenco come «Annullato»{d.number !== null ? ` e tiene il numero ${formatDdtRef(d)}` : ""}.</p>
              {isReturn && (
                <p className="text-foreground">
                  <strong>Reso: annullare vuol dire che la merce non è partita.</strong> Le quantità rientrano nel magazzino con una rettifica registrata e la nota di credito diventa «non dovuta». Se la merce è partita, non annullare.
                </p>
              )}
              {d.direction === "entrata" && <p>Il carico in magazzino del ricevimento resta registrato; potrai registrare di nuovo il DDT corretto.</p>}
            </div>
          </DialogDescription>
        </DialogHeader>
        <Field label="Motivo" required htmlFor="ddt-cancel-reason" error={error ?? undefined}>
          <Textarea id="ddt-cancel-reason" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Indietro</Button>
          <Button variant="destructive" onClick={submit} disabled={pending || (mode === "supabase" && !online)}>{pending ? "Invio…" : "Annulla DDT"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CreditNoteCard({ d }: { d: DdtDocument }) {
  const cn = d.creditNote!;
  return (
    <SectionCard
      title="Nota di credito"
      className="mt-4"
      action={cn.status === "attesa" && d.status === "emesso" ? <CreditNoteDialog d={d} /> : undefined}
    >
      <dl className="grid grid-cols-2 gap-3">
        <InfoItem label="Stato"><StatusBadge def={DDT_CREDIT_NOTE[cn.status]} /></InfoItem>
        {cn.number && <InfoItem label="Numero">{cn.number}</InfoItem>}
        {cn.date && <InfoItem label="Data">{formatDocDate(cn.date)}</InfoItem>}
        {cn.amount !== null && <InfoItem label="Importo">{formatCurrency(cn.amount)}</InfoItem>}
        {cn.note && <InfoItem label="Note" className="col-span-2">{cn.note}</InfoItem>}
      </dl>
    </SectionCard>
  );
}

function CreditNoteDialog({ d }: { d: DdtDocument }) {
  const { runAsync, pending } = useActions();
  const [open, setOpen] = useState(false);
  const [number, setNumber] = useState("");
  const [date, setDate] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [opKey, renewKey] = useOperationKey();
  const submit = async (status: "ricevuta" | "non_dovuta") => {
    const res = await runAsync(
      setDdtCreditNote,
      { ddtId: d.id, status, number, date, amount: amount.trim() ? parseDecimal(amount) : null, note, operationKey: opKey },
      { success: status === "ricevuta" ? "Nota di credito registrata" : "Nota di credito segnata come non dovuta" },
    );
    if (res.ok) {
      renewKey();
      setOpen(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm"><ReceiptText /> Aggiorna</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Nota di credito del reso</DialogTitle>
          <DialogDescription>Una volta segnata come ricevuta o non dovuta non cambia più.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Numero" htmlFor="cn-number"><Input id="cn-number" value={number} maxLength={40} onChange={(e) => setNumber(e.target.value)} /></Field>
          <Field label="Data" htmlFor="cn-date"><Input id="cn-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Importo (€)" htmlFor="cn-amount"><Input id="cn-amount" type="text" inputMode="decimal" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Note" htmlFor="cn-note" className="sm:col-span-2"><Textarea id="cn-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => submit("non_dovuta")} disabled={pending}>Non dovuta</Button>
          <Button onClick={() => submit("ricevuta")} disabled={pending || !number.trim() || !date}>Ricevuta</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
