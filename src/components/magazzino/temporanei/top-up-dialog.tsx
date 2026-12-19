"use client";

import { useMemo, useState } from "react";
import { PackagePlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/shared/form-field";
import { Combobox } from "@/components/shared/combobox";
import { InlineNote } from "@/components/shared/inline-note";
import { useDb } from "@/store/hooks";
import { defaultWarehouse, selectableWarehouses, stockFromIndex, type StockIndex } from "@/lib/domain/inventory";
import { residualLines, topUpPlan } from "@/features/inventory/temporary";
import { quantityError, quantityInputProps } from "@/lib/domain/quantity";
import { formatQty } from "@/lib/utils/format";
import { UNIT } from "@/config/labels";
import type { StockOperationInput } from "@/lib/validation/schemas";
import type { ID, Warehouse } from "@/types/domain";
import { cn } from "@/lib/utils";
import { OperationDialog } from "../operation-dialog";
import { operationPreset } from "./presets";

/**
 * Rabbocco «porta a»: per ogni articolo il residuo attuale e quanti il magazzino deve averne; la differenza diventa
 * un unico affidamento (residuo 3, obiettivo 10 → affida 7) che si controlla e conferma nel riepilogo dell'operazione.
 */
export function TopUpDialog({ warehouse, index }: { warehouse: Warehouse; index: StockIndex }) {
  const db = useDb();
  const [open, setOpen] = useState(false);
  const [fromId, setFromId] = useState<ID | null>(null);
  const [targets, setTargets] = useState<Record<ID, number>>({});
  const [extra, setExtra] = useState<ID[]>([]);
  const [preset, setPreset] = useState<StockOperationInput | null>(null);
  const [error, setError] = useState<string | null>(null);

  const residuals = useMemo(() => residualLines(db, index, warehouse.id).filter((r) => r.quantity > 0), [db, index, warehouse.id]);
  const productIds = [...residuals.map((r) => r.productId), ...extra.filter((id) => !residuals.some((r) => r.productId === id))];
  const permanents = selectableWarehouses(db);
  const plan = topUpPlan(
    residuals,
    productIds.filter((id) => Number.isFinite(targets[id])).map((id) => ({ productId: id, target: targets[id] })),
  );
  const productOf = (id: ID) => db.products.find((p) => p.id === id);

  const start = () => {
    setFromId(defaultWarehouse(db)?.id ?? null);
    setTargets({});
    setExtra([]);
    setError(null);
  };

  const next = () => {
    if (!fromId) return setError("Scegli il magazzino da cui prendere il materiale.");
    if (plan.lines.length === 0) return setError("Nessun articolo da affidare: indica per almeno un articolo una quantità obiettivo superiore al residuo.");
    for (const l of plan.lines) {
      const p = productOf(l.productId);
      const err = p ? quantityError(l.quantity, p.unit) : null;
      if (p && err) return setError(`${p.name}: ${err.toLocaleLowerCase("it-IT")}`);
      const available = stockFromIndex(index, l.productId, fromId);
      if (p && available < l.quantity) return setError(`${p.name}: servono ${formatQty(l.quantity, p.unit)}, in magazzino ce ne sono ${formatQty(available, p.unit)}.`);
    }
    setError(null);
    setPreset(
      operationPreset({
        kind: "affidamento",
        fromWarehouseId: fromId,
        toWarehouseId: warehouse.id,
        note: "Rabbocco",
        lines: plan.lines,
      }),
    );
    setOpen(false);
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (o) start();
          setOpen(o);
        }}
      >
        <DialogTrigger asChild>
          <Button variant="outline"><PackagePlus /> Rabbocca</Button>
        </DialogTrigger>
        <DialogContent className="max-h-[92dvh] overflow-y-auto overflow-x-hidden sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Rabbocca {warehouse.name}</DialogTitle>
            <DialogDescription>Indica quanti ne deve avere: viene affidata solo la differenza con il residuo, in una sola operazione.</DialogDescription>
          </DialogHeader>
          <div className="min-w-0 space-y-4">
            {error && <InlineNote tone="danger" alert title="Da sistemare">{error}</InlineNote>}
            <Field label="Prendi da" htmlFor="tu-from" required>
              <Select value={fromId ?? undefined} onValueChange={setFromId}>
                <SelectTrigger id="tu-from" className="w-full"><SelectValue placeholder="Scegli il magazzino" /></SelectTrigger>
                <SelectContent>{permanents.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <ul className="divide-y divide-border rounded-md border" aria-label="Articoli da rabboccare">
              {productIds.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">Il magazzino è vuoto: aggiungi gli articoli che deve avere.</li>}
              {productIds.map((id) => {
                const p = productOf(id);
                if (!p) return null;
                const row = plan.rows.find((r) => r.productId === id);
                const residual = residuals.find((r) => r.productId === id)?.quantity ?? 0;
                const tid = `tu-t-${id}`;
                return (
                  <li key={id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium break-words">{p.name}</p>
                      <p className="text-xs text-muted-foreground tabular">Residuo {formatQty(residual, p.unit)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <label htmlFor={tid} className="text-xs text-muted-foreground">Deve avere</label>
                      <Input
                        id={tid}
                        type="number"
                        min={0}
                        {...quantityInputProps(p.unit)}
                        value={Number.isFinite(targets[id]) ? targets[id] : ""}
                        onChange={(e) => setTargets((t) => ({ ...t, [id]: e.target.value === "" ? Number.NaN : Number(e.target.value) }))}
                        className="w-24"
                      />
                      <span className="text-xs text-muted-foreground">{UNIT[p.unit].short}</span>
                      {extra.includes(id) && (
                        <Button type="button" variant="ghost" size="icon" aria-label={`Togli ${p.name}`} onClick={() => setExtra((x) => x.filter((e) => e !== id))}>
                          <Trash2 className="size-4" aria-hidden />
                        </Button>
                      )}
                    </div>
                    {row && (
                      <p className={cn("col-span-2 text-xs tabular", row.excess > 0 ? "text-warning" : "font-medium text-navy")} role="status">
                        {row.toAssign > 0
                          ? `Si affidano ${formatQty(row.toAssign, p.unit)}`
                          : row.excess > 0
                            ? `Ne ha già ${formatQty(row.excess, p.unit)} in più: nessun affidamento (per toglierli usa il rientro)`
                            : "Già alla quantità indicata"}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
            <Combobox
              ariaLabel="Aggiungi articolo"
              value={null}
              onChange={(id) => setExtra((x) => (productIds.includes(id) ? x : [...x, id]))}
              options={db.products.filter((p) => p.active && !productIds.includes(p.id)).map((p) => ({ value: p.id, label: `${p.sku} · ${p.name}`, keywords: [p.sku, p.name] }))}
              placeholder="+ Aggiungi articolo"
              searchPlaceholder="Cerca per codice o nome…"
              className="w-full"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
            <Button onClick={next}>Controlla l&apos;affidamento ({plan.lines.length})</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {preset && (
        <OperationDialog
          title="Rabbocco: affidamento"
          preset={{ values: preset, review: true }}
          open={preset !== null}
          onOpenChange={(o) => {
            if (!o) setPreset(null);
          }}
        />
      )}
    </>
  );
}
