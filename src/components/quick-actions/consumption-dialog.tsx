"use client";

import { useMemo, useState } from "react";
import { useForm, useWatch, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { PackageMinus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/shared/form-field";
import { Combobox } from "@/components/shared/combobox";
import { consumptionSchema, type ConsumptionInput } from "@/lib/validation/schemas";
import { registerConsumption } from "@/features/inventory/service";
import { buildStockIndex, stockFromIndex } from "@/lib/domain/inventory";
import { useActions, useDb, useVisibleSiteIds } from "@/store/hooks";
import { useOperationKey } from "@/hooks/use-operation-key";
import { formatQty } from "@/lib/utils/format";
import { UNIT } from "@/config/labels";

/**
 * Registrazione rapida del materiale utilizzato in cantiere (pensata per smartphone).
 * Genera uno "Scarico per cantiere" con chiave di idempotenza.
 */
export function ConsumptionDialog({
  defaultSiteId,
  defaultProductId,
  trigger,
}: {
  defaultSiteId?: string | null;
  defaultProductId?: string | null;
  trigger?: React.ReactNode;
}) {
  const db = useDb();
  const siteIds = useVisibleSiteIds();
  const { run } = useActions();
  const [open, setOpen] = useState(false);
  const [opKey, renewKey] = useOperationKey();

  const sites = db.sites.filter((s) => !s.deletedAt && (s.status === "attivo" || s.status === "in_ritardo" || s.status === "sospeso") && (siteIds === null || siteIds.has(s.id)));
  const mainWh = db.warehouses.find((w) => w.isMain) ?? db.warehouses[0];
  const index = useMemo(() => buildStockIndex(db.movements), [db.movements]);

  const form = useForm<ConsumptionInput>({
    resolver: zodResolver(consumptionSchema),
    defaultValues: { siteId: defaultSiteId ?? sites[0]?.id ?? "", warehouseId: mainWh.id, productId: defaultProductId ?? "", quantity: NaN, note: "" },
  });
  const { register, handleSubmit, control, formState, reset } = form;
  const productId = useWatch({ control, name: "productId" });
  const warehouseId = useWatch({ control, name: "warehouseId" });
  const product = db.products.find((p) => p.id === productId);
  const available = product ? stockFromIndex(index, product.id, warehouseId) : null;

  const onSubmit = handleSubmit((values) => {
    const res = run(registerConsumption, { values, operationKey: opKey }, {
      success: () => `Consumo registrato: ${formatQty(values.quantity, product!.unit)} di ${product!.name}. In magazzino restano ${formatQty((available ?? 0) - values.quantity, product!.unit)}.`,
    });
    if (res.ok) {
      renewKey();
      reset({ ...values, productId: defaultProductId ?? "", quantity: NaN, note: "" });
      setOpen(false);
    }
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline">
            <PackageMinus /> Registra consumo
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Registra consumo di materiale</DialogTitle>
          <DialogDescription>Indica il materiale preso dal magazzino e usato in cantiere: la giacenza viene scaricata subito.</DialogDescription>
        </DialogHeader>
        {sites.length === 0 ? (
          <p className="text-sm text-muted-foreground">Non hai un cantiere aperto assegnato. Chiedi al capocantiere.</p>
        ) : (
          <form id="consumption-form" onSubmit={onSubmit} className="grid grid-cols-1 gap-4" noValidate>
            <Field label="Cantiere" required error={formState.errors.siteId?.message}>
              <Controller
                control={control}
                name="siteId"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger className="w-full"><SelectValue placeholder="Seleziona il cantiere" /></SelectTrigger>
                    <SelectContent position="popper">
                      {sites.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
            <Field label="Materiale" required error={formState.errors.productId?.message}>
              <Controller
                control={control}
                name="productId"
                render={({ field }) => (
                  <Combobox
                    value={field.value}
                    onChange={field.onChange}
                    placeholder="Scrivi il nome, es. cemento"
                    invalid={Boolean(formState.errors.productId)}
                    options={db.products.filter((p) => p.active).map((p) => ({
                      value: p.id,
                      label: p.name,
                      description: `${p.sku} · disponibili ${formatQty(stockFromIndex(index, p.id, warehouseId), p.unit)}`,
                      keywords: [p.sku],
                    }))}
                  />
                )}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={`Quantità${product ? ` (${UNIT[product.unit].short})` : ""}`} required error={formState.errors.quantity?.message}>
                <Input type="number" inputMode="decimal" step="any" min={0} {...register("quantity", { valueAsNumber: true })} aria-invalid={Boolean(formState.errors.quantity)} />
              </Field>
              <Field label="Preso da" required>
                <Controller
                  control={control}
                  name="warehouseId"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent position="popper">
                        {db.warehouses.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Field>
            </div>
            {product && available !== null && (
              <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
                In magazzino ce ne sono: <span className="font-semibold text-foreground">{formatQty(available, product.unit)}</span>
              </p>
            )}
            <Field label="Nota (facoltativa)" hint="Es. per quale lavoro o in quale stanza.">
              <Textarea rows={2} {...register("note")} />
            </Field>
          </form>
        )}
        <DialogFooter>
          <Button variant="outline" type="button" onClick={() => setOpen(false)}>Annulla</Button>
          <Button type="submit" form="consumption-form" disabled={sites.length === 0 || formState.isSubmitting}>Registra consumo</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
