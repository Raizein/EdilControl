"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { addDays } from "date-fns";
import { Check, ShoppingCart, Truck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/shared/form-field";
import { approveRequest, createOrderFromRequest, deliverRequest, rejectRequest } from "@/features/procurement/requests";
import { buildStockIndex, stockFromIndex } from "@/lib/domain/inventory";
import { roundQty } from "@/lib/domain/core";
import { useActions, useDb } from "@/store/hooks";
import { useOperationKey } from "@/hooks/use-operation-key";
import { UNIT } from "@/config/labels";
import { toISODate, todayISO } from "@/lib/utils/dates";
import { formatQty } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { MaterialRequest } from "@/types/domain";

/** Approvazione con quantità per riga. NON genera movimenti di magazzino. */
export function ApproveRequestDialog({ request, trigger }: { request: MaterialRequest; trigger?: React.ReactNode }) {
  const db = useDb();
  const { run } = useActions();
  const [open, setOpen] = useState(false);
  const initial = () => Object.fromEntries(request.items.map((it) => [it.id, String(it.quantityRequested)]));
  const [qty, setQty] = useState<Record<string, string>>(initial);

  const save = () => {
    const quantities = Object.fromEntries(Object.entries(qty).map(([k, v]) => [k, v.trim() === "" ? Number.NaN : Number(v.replace(",", "."))]));
    const res = run(approveRequest, { id: request.id, quantities }, { success: `Richiesta ${request.number} approvata. Nessun materiale è stato ancora scaricato.` });
    if (res.ok) setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (o) setQty(initial()); setOpen(o); }}>
      <DialogTrigger asChild>
        {trigger ?? <Button><Check /> Approva</Button>}
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Approva richiesta {request.number}</DialogTitle>
          <DialogDescription>
            Puoi ridurre le quantità. L&apos;approvazione <strong>non scarica il magazzino</strong>: la giacenza diminuisce solo quando registri la consegna al cantiere.
          </DialogDescription>
        </DialogHeader>
        <ul className="grid grid-cols-1 gap-2">
          {request.items.map((it) => {
            const p = db.products.find((x) => x.id === it.productId);
            return (
              <li key={it.id} className="grid grid-cols-[1fr_7rem] items-center gap-3 rounded-md border p-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{p?.name}</p>
                  <p className="text-xs text-muted-foreground">Richiesti {p ? formatQty(it.quantityRequested, p.unit) : it.quantityRequested}</p>
                </div>
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={it.quantityRequested}
                  step="any"
                  value={qty[it.id] ?? ""}
                  onChange={(e) => setQty((q) => ({ ...q, [it.id]: e.target.value }))}
                  aria-label={`Quantità approvata per ${p?.name ?? "prodotto"}`}
                />
              </li>
            );
          })}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button onClick={save}>Approva richiesta</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RejectRequestDialog({ request, trigger }: { request: MaterialRequest; trigger?: React.ReactNode }) {
  const { run } = useActions();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const save = () => {
    const res = run(rejectRequest, { id: request.id, reason }, { success: `Richiesta ${request.number} rifiutata` });
    if (res.ok) setOpen(false);
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (o) setReason(""); setOpen(o); }}>
      <DialogTrigger asChild>
        {trigger ?? <Button variant="outline" className="text-danger hover:text-danger"><X /> Rifiuta</Button>}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Rifiuta richiesta {request.number}</DialogTitle>
          <DialogDescription>Il richiedente riceverà la motivazione.</DialogDescription>
        </DialogHeader>
        <Field label="Motivazione" required hint="Scrivi almeno 5 caratteri.">
          <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Es. materiale già presente in cantiere, usare le rimanenze." />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button variant="destructive" onClick={save}>Rifiuta</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Registra la consegna effettiva (anche parziale): genera uno scarico verso il cantiere per riga. */
export function DeliverRequestDialog({ request, trigger }: { request: MaterialRequest; trigger?: React.ReactNode }) {
  const db = useDb();
  const { run } = useActions();
  const [open, setOpen] = useState(false);
  const [opKey, renewKey] = useOperationKey();
  const index = useMemo(() => buildStockIndex(db.movements), [db.movements]);
  const mainWh = (db.warehouses.find((w) => w.isMain) ?? db.warehouses[0])?.id ?? "";
  const [warehouseId, setWarehouseId] = useState(mainWh);
  const [note, setNote] = useState("");
  const residualOf = (itemId: string) => {
    const it = request.items.find((x) => x.id === itemId)!;
    return roundQty((it.quantityApproved ?? 0) - it.quantityDelivered);
  };
  const initialQty = (wh: string) =>
    Object.fromEntries(
      request.items.map((it) => {
        const residual = residualOf(it.id);
        const available = stockFromIndex(index, it.productId, wh);
        return [it.id, residual > 0 ? String(Math.max(0, Math.min(residual, available))) : "0"];
      }),
    );
  const [qty, setQty] = useState<Record<string, string>>(() => initialQty(mainWh));

  const lines = request.items.map((it) => ({ itemId: it.id, quantity: Number((qty[it.id] ?? "0").replace(",", ".")) || 0 }));
  const blocked = request.items.some((it) => {
    const q = lines.find((l) => l.itemId === it.id)?.quantity ?? 0;
    return q > stockFromIndex(index, it.productId, warehouseId) || q > residualOf(it.id);
  });

  const save = () => {
    const res = run(deliverRequest, { id: request.id, warehouseId, lines, note, operationKey: opKey }, {
      success: (v) => `Consegna registrata: ${v.movements} ${v.movements === 1 ? "scarico" : "scarichi"} verso il cantiere`,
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
          setQty(initialQty(mainWh));
          setNote("");
          renewKey();
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? <Button><Truck /> Registra consegna</Button>}
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Registra consegna al cantiere</DialogTitle>
          <DialogDescription>
            Per ogni riga con quantità maggiore di zero viene registrato uno «Scarico per cantiere» dal magazzino scelto. Puoi consegnare anche solo una parte.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4">
          <Field label="Magazzino di prelievo" required>
            <Select value={warehouseId} onValueChange={(v) => { setWarehouseId(v); setQty(initialQty(v)); }}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {db.warehouses.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <ul className="grid grid-cols-1 gap-2">
            {request.items.map((it) => {
              const p = db.products.find((x) => x.id === it.productId);
              const residual = residualOf(it.id);
              const available = stockFromIndex(index, it.productId, warehouseId);
              const q = lines.find((l) => l.itemId === it.id)?.quantity ?? 0;
              const over = q > available;
              const tooMuch = q > residual;
              return (
                <li key={it.id} className={cn("grid grid-cols-[1fr_7rem] items-center gap-3 rounded-md border p-2.5", residual <= 0 && "opacity-60")}>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{p?.name}</p>
                    <p className={cn("text-xs", over || tooMuch ? "font-medium text-danger" : "text-muted-foreground")}>
                      Da consegnare {p ? formatQty(residual, p.unit) : residual} · in magazzino {p ? formatQty(available, p.unit) : available}
                      {over ? " — giacenza insufficiente" : tooMuch ? " — supera la quantità approvata da consegnare" : ""}
                    </p>
                  </div>
                  <div className="relative">
                    <Input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      disabled={residual <= 0}
                      value={qty[it.id] ?? ""}
                      onChange={(e) => setQty((s) => ({ ...s, [it.id]: e.target.value }))}
                      aria-label={`Quantità consegnata per ${p?.name ?? "prodotto"}`}
                      aria-invalid={over || tooMuch}
                      className="pr-12"
                    />
                    {p && <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-muted-foreground">{UNIT[p.unit].short}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
          <Field label="Nota" hint="Facoltativa: es. consegnato a mano al capocantiere.">
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button onClick={save} disabled={blocked || lines.every((l) => l.quantity <= 0)}>Conferma consegna</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Crea un ordine al fornitore (bozza) per le quantità approvate e non ancora consegnate. */
export function OrderFromRequestDialog({ request, trigger }: { request: MaterialRequest; trigger?: React.ReactNode }) {
  const db = useDb();
  const router = useRouter();
  const { run } = useActions();
  const [open, setOpen] = useState(false);
  const suppliers = db.suppliers.filter((s) => s.active);
  const suggested = () => {
    const fromProduct = request.items.map((it) => db.products.find((p) => p.id === it.productId)?.supplierId).find((id) => id && suppliers.some((s) => s.id === id));
    return fromProduct ?? suppliers[0]?.id ?? "";
  };
  const [supplierId, setSupplierId] = useState(suggested);
  const [expectedDate, setExpectedDate] = useState(() => toISODate(addDays(new Date(), 7)));

  const save = () => {
    const res = run(createOrderFromRequest, { id: request.id, supplierId, expectedDate }, { success: "Ordine creato in bozza: verificalo prima di segnarlo come inviato" });
    if (res.ok) {
      setOpen(false);
      router.push(`/acquisti/${res.value}`);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setSupplierId(suggested());
          setExpectedDate(toISODate(addDays(new Date(), 7)));
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? <Button variant="outline"><ShoppingCart /> Crea ordine al fornitore</Button>}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ordine al fornitore</DialogTitle>
          <DialogDescription>Viene creato un ordine in bozza con le quantità residue approvate. Nessun ordine viene inviato realmente.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4">
          <Field label="Fornitore" required>
            <Select value={supplierId || undefined} onValueChange={setSupplierId}>
              <SelectTrigger className="w-full"><SelectValue placeholder="Seleziona il fornitore" /></SelectTrigger>
              <SelectContent>
                {suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Consegna prevista" required>
            <Input type="date" min={todayISO()} value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button onClick={save} disabled={!supplierId || !expectedDate}>Crea ordine</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
