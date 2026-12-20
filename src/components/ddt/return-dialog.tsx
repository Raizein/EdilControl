"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field, FormSection } from "@/components/shared/form-field";
import { PartyBox, TransportFields, emptyForm } from "./form-fields";
import { DDT_RETURN_REASON, emptyParty, formatDdtNumber, taxIdFrom, returnableOf, unitLabel } from "@/features/ddt/format";
import { partiesError, returnToSupplier, type DdtFormFields } from "@/features/ddt/service";
import { useActions, useAppState, useDb } from "@/store/hooks";
import { useOperationKey } from "@/hooks/use-operation-key";
import { useOnline } from "@/hooks/use-online";
import { cn } from "@/lib/utils";
import type { DdtDocument, DdtReturnReason, DemoDatabase } from "@/types/domain";
import { parseDecimal } from "@/lib/utils/decimal";

/** Destinatario proposto: il fornitore dell'ordine (anagrafica), altrimenti il mittente del DDT di arrivo. */
function supplierParty(db: DemoDatabase, original: DdtDocument) {
  const s = original.supplierId ? db.suppliers.find((x) => x.id === original.supplierId) : undefined;
  if (!s) return { ...emptyParty(), ...original.sender };
  return { name: s.name, address: [s.address, s.city].map((x) => x?.trim()).filter(Boolean).join(", "), vat: taxIdFrom(s.vatNumber), place: "" };
}

/**
 * Reso al fornitore (solo online): scarica la giacenza ed emette il DDT in uscita numerato, collegato al DDT di
 * arrivo, in un'unica operazione sul server. Per riga si restituisce al massimo il ricevuto meno il già reso.
 */
export function ReturnDialog({ original, trigger }: { original: DdtDocument; trigger?: React.ReactNode }) {
  const db = useDb();
  const router = useRouter();
  const { mode } = useAppState();
  const online = useOnline();
  const { runAsync, pending } = useActions();
  const [open, setOpen] = useState(false);
  const [opKey, renewKey] = useOperationKey();
  const [form, setForm] = useState<DdtFormFields>(() => emptyForm(db, { recipient: supplierParty(db, original), causale: "Reso a fornitore" }));
  const [qty, setQty] = useState<Record<string, string>>({});
  const [reason, setReason] = useState<DdtReturnReason | "">("");
  const [reasonText, setReasonText] = useState("");
  const [errors, setErrors] = useState<{ reason?: string; parties?: string; lines?: string }>({});
  const blockedOffline = mode === "supabase" && !online;

  const lines = original.lines.map((l) => ({ line: l, max: returnableOf(db, original, l), q: parseDecimal(qty[l.id] ?? "") || 0 }));
  const anyReturnable = lines.some((l) => l.max > 0 && l.line.productId);
  const picked = lines.filter((l) => l.q > 0);
  const over = lines.some((l) => l.q > l.max || l.q < 0);

  const reset = () => {
    setForm(emptyForm(db, { recipient: supplierParty(db, original), causale: "Reso a fornitore" }));
    setQty({});
    setReason("");
    setReasonText("");
    setErrors({});
  };

  const submit = async () => {
    const e: typeof errors = {};
    if (!reason) e.reason = "Scegli il motivo del reso.";
    else if (reason === "altro" && reasonText.trim().length < 3) e.reason = "Descrivi il motivo del reso.";
    const pe = partiesError(form);
    if (pe) e.parties = pe;
    if (picked.length === 0) e.lines = "Indica almeno una quantità da restituire.";
    else if (over) e.lines = "Una quantità supera il massimo restituibile.";
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    const res = await runAsync(
      returnToSupplier,
      {
        ...form,
        originalDdtId: original.id,
        lines: picked.map((l) => ({ originalLineId: l.line.id, quantity: l.q })),
        returnReason: reason,
        returnReasonText: reasonText,
        operationKey: opKey,
      },
      { success: (v) => `Reso registrato: DDT ${v.number} emesso, giacenza scaricata`, duplicate: "Reso già registrato" },
    );
    if (res.ok) {
      renewKey();
      setOpen(false);
      if (res.value.id) router.push(`/ddt/${res.value.id}`);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) reset();
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline" disabled={!anyReturnable}>
            <Undo2 /> Restituisci al fornitore
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Restituisci al fornitore</DialogTitle>
          <DialogDescription>
            Riferimento automatico al DDT di arrivo n. {formatDdtNumber(original)}. Si scarica la giacenza dal magazzino del ricevimento e si emette il DDT di reso numerato. Solo con la connessione.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-6">
          <FormSection title="Righe da restituire">
            {errors.lines && <p className="text-xs font-medium text-danger" role="alert">{errors.lines}</p>}
            <ul className="grid grid-cols-1 gap-2">
              {lines.map(({ line, max, q }) => (
                <li key={line.id} className={cn("grid grid-cols-[1fr_7rem] items-center gap-3 rounded-md border bg-card px-3 py-2.5", (max <= 0 || !line.productId) && "opacity-60")}>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{line.code ? `${line.code} · ` : ""}{line.description}</p>
                    <p className={cn("text-xs tabular", q > max ? "font-medium text-danger" : "text-muted-foreground")}>
                      Ricevuti {String(line.quantity).replace(".", ",")} {unitLabel(line.unit)} · restituibili {String(max).replace(".", ",")}
                      {q > max ? " — supera il massimo" : ""}
                    </p>
                  </div>
                  <Input
                    type="text"
                    inputMode="decimal"
                    min={0}
                    max={max}
                    step="0.001"
                    disabled={max <= 0 || !line.productId}
                    value={qty[line.id] ?? ""}
                    onChange={(e) => setQty((s) => ({ ...s, [line.id]: e.target.value }))}
                    aria-label={`Quantità da restituire per ${line.description}`}
                    aria-invalid={q > max || undefined}
                  />
                </li>
              ))}
            </ul>
          </FormSection>
          <FormSection title="Causale e motivo">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field htmlFor="return-dia-motivo-del-reso" label="Motivo del reso" required error={errors.reason}>
                <Select value={reason} onValueChange={(v) => setReason(v as DdtReturnReason)}>
                  <SelectTrigger id="return-dia-motivo-del-reso" className="w-full" aria-label="Motivo del reso"><SelectValue placeholder="Scegli il motivo" /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(DDT_RETURN_REASON) as DdtReturnReason[]).map((r) => <SelectItem key={r} value={r}>{DDT_RETURN_REASON[r]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              <Field label={reason === "altro" ? "Descrivi il motivo" : "Dettagli (facoltativo)"} required={reason === "altro"} htmlFor="ret-reason-text">
                <Input id="ret-reason-text" value={reasonText} maxLength={300} onChange={(e) => setReasonText(e.target.value)} />
              </Field>
            </div>
          </FormSection>
          {errors.parties && <p className="text-xs font-medium text-danger" role="alert">{errors.parties}</p>}
          <PartyBox role="mittente" idPrefix="ret-sender" value={form.sender} onChange={(sender) => setForm((f) => ({ ...f, sender }))} />
          <PartyBox role="destinatario" idPrefix="ret-recipient" value={form.recipient} onChange={(recipient) => setForm((f) => ({ ...f, recipient }))} />
          <TransportFields db={db} idPrefix="ret" value={form} onChange={(p) => setForm((f) => ({ ...f, ...p }))} fixedCausale="Reso a fornitore" />
        </div>
        <DialogFooter>
          {blockedOffline && <p className="text-xs font-medium text-warning sm:mr-auto" role="status">Sei offline: il reso si registra solo con la connessione.</p>}
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button onClick={submit} disabled={pending || blockedOffline || !anyReturnable}>
            {pending ? "Invio…" : "Registra reso ed emetti DDT"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
