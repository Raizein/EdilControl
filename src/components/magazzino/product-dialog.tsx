"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/shared/form-field";
import { PRODUCT_CATEGORY, PRODUCT_LEGACY_LOCATION_LABEL, UNIT } from "@/config/labels";
import { productSchema, type ProductInput } from "@/lib/validation/schemas";
import { precisionHint, quantityInputProps } from "@/lib/domain/quantity";
import { createProduct, updateProduct } from "@/features/inventory/service";
import { useActions, useDb } from "@/store/hooks";
import type { Product, ProductCategory, Unit } from "@/types/domain";

const NONE = "__none__";

function toInput(p?: Product): ProductInput {
  if (p) {
    return {
      sku: p.sku,
      name: p.name,
      category: p.category,
      description: p.description,
      unit: p.unit,
      minStock: p.minStock,
      unitCost: p.unitCost ?? Number.NaN,
      supplierId: p.supplierId,
      location: p.location,
      active: p.active,
    };
  }
  return {
    sku: "",
    name: "",
    category: "materiali_edili",
    description: "",
    unit: "pz",
    minStock: 0,
    unitCost: Number.NaN,
    supplierId: null,
    location: "",
    active: true,
  };
}

/** Creazione / modifica di un prodotto a catalogo. La giacenza non si modifica qui: si registra un movimento. */
export function ProductDialog({ product, trigger, redirectOnCreate = true }: { product?: Product; trigger: React.ReactNode; redirectOnCreate?: boolean }) {
  const db = useDb();
  const router = useRouter();
  const { runAsync, pending } = useActions();
  const [open, setOpen] = useState(false);
  const hasMovements = product ? db.movements.some((m) => m.productId === product.id) : false;

  const form = useForm<ProductInput>({ resolver: zodResolver(productSchema), defaultValues: toInput(product) });
  const { register, control, handleSubmit, formState, reset } = form;
  const e = formState.errors;
  const unit = useWatch({ control, name: "unit" });

  const onSubmit = handleSubmit(async (values) => {
    if (pending) return;
    if (product) {
      const res = await runAsync(updateProduct, { id: product.id, values }, { success: "Prodotto aggiornato" });
      if (res.ok) setOpen(false);
    } else {
      const res = await runAsync(createProduct, values, { success: `Prodotto ${values.sku.toUpperCase()} creato. Registra un carico per inserire la giacenza.` });
      if (res.ok) {
        setOpen(false);
        if (redirectOnCreate) router.push(`/magazzino/${res.value}`);
      }
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) reset(toInput(product));
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{product ? `Modifica ${product.sku}` : "Nuovo prodotto"}</DialogTitle>
          <DialogDescription>La giacenza non si inserisce qui: si ricava dai movimenti di magazzino (carichi, scarichi, rettifiche).</DialogDescription>
        </DialogHeader>
        <form id="product-form" onSubmit={onSubmit} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Codice articolo" required error={e.sku?.message} htmlFor="p-sku">
            <Input id="p-sku" className="uppercase" {...register("sku")} aria-invalid={Boolean(e.sku)} placeholder="Es. CEM-004" />
          </Field>
          <Field label="Categoria" required>
            <Controller
              control={control}
              name="category"
              render={({ field }) => (
                <Select value={field.value} onValueChange={(v) => field.onChange(v as ProductCategory)}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(PRODUCT_CATEGORY) as ProductCategory[]).map((c) => <SelectItem key={c} value={c}>{PRODUCT_CATEGORY[c]}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field label="Nome" required error={e.name?.message} htmlFor="p-name" className="sm:col-span-2">
            <Input id="p-name" {...register("name")} aria-invalid={Boolean(e.name)} />
          </Field>
          <Field label="Unità di misura" required hint={hasMovements ? "Non modificabile: il prodotto ha già movimenti registrati." : undefined}>
            <Controller
              control={control}
              name="unit"
              render={({ field }) => (
                <Select value={field.value} onValueChange={(v) => field.onChange(v as Unit)} disabled={hasMovements}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(UNIT) as Unit[]).map((u) => <SelectItem key={u} value={u}>{UNIT[u].label} ({UNIT[u].short})</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field label="Fornitore abituale">
            <Controller
              control={control}
              name="supplierId"
              render={({ field }) => (
                <Select value={field.value ?? NONE} onValueChange={(v) => field.onChange(v === NONE ? null : v)}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Nessuno</SelectItem>
                    {db.suppliers.filter((s) => s.active || s.id === product?.supplierId).map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field label="Scorta minima" required error={e.minStock?.message} htmlFor="p-min" hint={`Sotto questa soglia (giacenza totale) scatta l'avviso. ${unit ? `${precisionHint(unit)}.` : ""}`.trim()}>
            <Input id="p-min" type="number" {...quantityInputProps(unit)} min={0} {...register("minStock", { valueAsNumber: true })} aria-invalid={Boolean(e.minStock)} />
          </Field>
          <Field label="Costo unitario (€)" required error={e.unitCost?.message} htmlFor="p-cost" hint="Usato per valorizzare giacenze e consumi.">
            <Input id="p-cost" type="number" inputMode="decimal" min={0} step="0.01" {...register("unitCost", { valueAsNumber: true })} aria-invalid={Boolean(e.unitCost)} />
          </Field>
          <Field label={PRODUCT_LEGACY_LOCATION_LABEL} htmlFor="p-loc" hint="Testo libero storico, es. Scaffale A3, area esterna">
            <Input id="p-loc" {...register("location")} />
          </Field>
          <Field label="Stato">
            <label className="flex h-10 items-center gap-3 text-sm md:h-9">
              <Controller control={control} name="active" render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} />} />
              Prodotto attivo (movimentabile)
            </label>
          </Field>
          <Field label="Descrizione" htmlFor="p-desc" className="sm:col-span-2">
            <Textarea id="p-desc" rows={2} {...register("description")} />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" type="button" onClick={() => setOpen(false)}>Annulla</Button>
          <Button type="submit" form="product-form" disabled={pending}>{pending ? "Invio…" : product ? "Salva modifiche" : "Crea prodotto"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
