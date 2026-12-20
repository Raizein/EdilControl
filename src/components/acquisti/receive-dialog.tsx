"use client";

import { useState } from "react";
import { PackageCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/shared/form-field";
import { toast } from "sonner";
import { receiveOrderWithDdt } from "@/features/ddt/service";
import { romeDate } from "@/features/ddt/format";
import { AttachmentPicker, fileErrorMessage, uploadAttachment } from "@/components/ddt/attachment";
import { defaultWarehouse, orderItemResidual, selectableWarehouses } from "@/lib/domain/inventory";
import { quantityError, quantityInputProps } from "@/lib/domain/quantity";
import { useActions, useAppState, useDb } from "@/store/hooks";
import { useOperationKey } from "@/hooks/use-operation-key";
import { UNIT } from "@/config/labels";
import { formatQty } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { PurchaseOrder } from "@/types/domain";
import { formatDecimalInput, parseDecimal } from "@/lib/utils/decimal";

/**
 * Ricevimento merce (anche parziale): per ogni riga con quantità > 0 viene creato
 * un movimento di "Acquisto" (carico) nel magazzino scelto. Idempotente tramite operationKey.
 * Dalla 0025 si registra insieme il DDT del fornitore: numero e data obbligatori, allegato (PDF o foto) facoltativo.
 */
export function ReceiveOrderDialog({ order }: { order: PurchaseOrder }) {
  const db = useDb();
  const { runAsync, pending } = useActions();
  const { mode } = useAppState();
  const [open, setOpen] = useState(false);
  const [opKey, renewKey] = useOperationKey();
  // Solo magazzini permanenti attivi: la merce acquistata entra in un magazzino fisso.
  const pickable = selectableWarehouses(db);
  const mainWh = defaultWarehouse(db)?.id ?? "";
  const [warehouseId, setWarehouseId] = useState(mainWh);
  const [ddt, setDdt] = useState("");
  const [note, setNote] = useState("");
  const [ddtError, setDdtError] = useState<string | null>(null);
  const [ddtDate, setDdtDate] = useState("");
  const [dateError, setDateError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const today = romeDate(new Date());

  const productOf = (productId: string) => db.products.find((p) => p.id === productId);
  // Stessa regola del servizio: ordinato − ricevuto − chiuso.
  const residualOf = (itemId: string) => orderItemResidual(order.items.find((x) => x.id === itemId)!);
  const precisionOf = (productId: string, q: number) => {
    const p = productOf(productId);
    return p ? quantityError(q, p.unit, { allowZero: true, what: "La quantità ricevuta" }) : null;
  };
  const initialQty = () =>
    Object.fromEntries(order.items.map((it) => [it.id, productOf(it.productId)?.active === false ? "0" : formatDecimalInput(residualOf(it.id))]));
  const [qty, setQty] = useState<Record<string, string>>(initialQty);

  const lines = order.items.map((it) => ({ itemId: it.id, quantity: parseDecimal(qty[it.id] ?? "0") || 0 }));
  const lineCount = lines.filter((l) => l.quantity > 0).length;
  const blocked = order.items.some((it) => {
    const q = lines.find((l) => l.itemId === it.id)?.quantity ?? 0;
    return q < 0 || q > residualOf(it.id) || precisionOf(it.productId, q) !== null || (q > 0 && productOf(it.productId)?.active === false);
  });

  const save = async () => {
    if (pending || uploading) return;
    const noNumber = !ddt.trim();
    const dateMsg = !ddtDate ? "Indica la data del DDT del fornitore." : ddtDate > today ? "La data del DDT non può essere nel futuro." : null;
    setDdtError(noNumber ? "Indica il numero del documento di trasporto." : null);
    setDateError(dateMsg);
    if (noNumber || dateMsg) return;
    let attachmentPath: string | null = null;
    setUploading(true);
    try {
      attachmentPath = await uploadAttachment(mode, db.organization.id, ddtDate, file);
    } catch (e) {
      toast.error(fileErrorMessage(e));
      setUploading(false);
      return;
    }
    setUploading(false);
    const res = await runAsync(receiveOrderWithDdt, { id: order.id, warehouseId, ddtNumber: ddt, ddtDate, attachmentPath, lines, note, operationKey: opKey }, {
      success: (v) => `Merce ricevuta: ${v.movements} ${v.movements === 1 ? "carico registrato" : "carichi registrati"} in magazzino, DDT del fornitore registrato`,
      duplicate: "Ricevimento già registrato: nessun carico duplicato.",
    });
    if (res.ok) {
      renewKey();
      setOpen(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setWarehouseId(mainWh);
          setQty(initialQty());
          setDdt("");
          setDdtDate("");
          setFile(null);
          setNote("");
          setDdtError(null);
          setDateError(null);
          // La chiave resta quella del modulo finché la registrazione non riesce: riaprire dopo un errore di rete
          // non crea un secondo ricevimento se il server l'aveva già registrato.
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        <Button><PackageCheck /> <span className="sm:hidden">Ricevi merce</span><span className="max-sm:hidden">Registra ricevimento</span></Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Ricevimento merce · {order.number}</DialogTitle>
          <DialogDescription>
            Per ogni riga con quantità maggiore di zero viene registrato un carico di tipo «Acquisto» nel magazzino scelto, al prezzo dell&apos;ordine. Puoi registrare anche una consegna parziale.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Numero DDT del fornitore" required error={ddtError ?? undefined} htmlFor="rcv-ddt">
              <Input
                id="rcv-ddt"
                value={ddt}
                maxLength={40}
                onChange={(e) => {
                  setDdt(e.target.value);
                  if (e.target.value.trim()) setDdtError(null);
                }}
                placeholder="Es. 1245/A"
                aria-invalid={Boolean(ddtError)}
              />
            </Field>
            <Field label="Data DDT del fornitore" required error={dateError ?? undefined} htmlFor="rcv-ddt-date">
              <Input
                id="rcv-ddt-date"
                type="date"
                max={today}
                value={ddtDate}
                onChange={(e) => {
                  setDdtDate(e.target.value);
                  if (e.target.value) setDateError(null);
                }}
                aria-invalid={Boolean(dateError)}
              />
            </Field>
            <Field label="Allegato del DDT (facoltativo)" className="sm:col-span-2" hint="PDF o foto: la foto viene ridimensionata.">
              <AttachmentPicker id="rcv-ddt-file" file={file} onChange={setFile} />
            </Field>
            <Field htmlFor="receive-di-magazzino-di-carico" label="Magazzino di carico" required>
              <Select value={warehouseId} onValueChange={setWarehouseId}>
                <SelectTrigger id="receive-di-magazzino-di-carico" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {pickable.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <ul className="grid grid-cols-1 gap-2">
            {order.items.map((it) => {
              const p = productOf(it.productId);
              const residual = residualOf(it.id);
              const q = lines.find((l) => l.itemId === it.id)?.quantity ?? 0;
              const inactive = p?.active === false;
              const tooMuch = q > residual;
              const precision = precisionOf(it.productId, q);
              return (
                <li key={it.id} className={cn("grid grid-cols-[1fr_7rem] items-center gap-3 rounded-md border bg-card px-3 py-2.5", residual <= 0 && "opacity-60")}>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{p?.name ?? "Prodotto non trovato"}</p>
                    <p className={cn("text-xs tabular", tooMuch || precision || (inactive && q > 0) ? "font-medium text-danger" : "text-muted-foreground")} role={precision ? "alert" : undefined}>
                      Ordinati {p ? formatQty(it.quantity, p.unit) : it.quantity} · da ricevere {p ? formatQty(residual, p.unit) : residual}
                      {precision ? ` — ${precision}` : tooMuch ? " — supera la quantità da ricevere" : ""}
                    </p>
                    {inactive && residual > 0 && <p className="text-xs text-warning">Prodotto disattivato: riattivalo dal magazzino per caricarlo.</p>}
                  </div>
                  <div className="relative">
                    <Input
                      type="text"
                      {...quantityInputProps(p?.unit)}
                      min={0}
                      disabled={residual <= 0 || inactive}
                      value={qty[it.id] ?? ""}
                      onChange={(e) => setQty((s) => ({ ...s, [it.id]: e.target.value }))}
                      aria-label={`Quantità ricevuta per ${p?.name ?? "prodotto"}`}
                      aria-invalid={tooMuch || Boolean(precision)}
                      className="pr-12"
                    />
                    {p && <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-muted-foreground">{UNIT[p.unit].short}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
          <Field label="Note" htmlFor="rcv-note">
            <Textarea id="rcv-note" rows={2} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Es. un bancale danneggiato, resto in arrivo" />
          </Field>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button onClick={save} disabled={blocked || lineCount === 0 || !warehouseId || pending || uploading}>
            {uploading ? "Caricamento allegato…" : pending ? "Invio…" : `Registra ${lineCount} ${lineCount === 1 ? "carico" : "carichi"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
