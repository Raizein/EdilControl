"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/shared/form-field";
import { PRODUCT_CATEGORY } from "@/config/labels";
import { supplierSchema, type SupplierInput } from "@/lib/validation/schemas";
import { createSupplier, updateSupplier } from "@/features/misc/service";
import { useActions } from "@/store/hooks";
import type { ProductCategory, Supplier } from "@/types/domain";

function toInput(s?: Supplier): SupplierInput {
  if (s) {
    return {
      name: s.name,
      contactName: s.contactName,
      phone: s.phone,
      email: s.email,
      address: s.address,
      city: s.city,
      vatNumber: s.vatNumber,
      categories: [...s.categories],
      notes: s.notes,
    };
  }
  return { name: "", contactName: "", phone: "", email: "", address: "", city: "", vatNumber: "", categories: [], notes: "" };
}

/** Creazione / modifica anagrafica fornitore. */
export function SupplierFormDialog({ supplier, trigger }: { supplier?: Supplier; trigger: React.ReactNode }) {
  const router = useRouter();
  const { run } = useActions();
  const [open, setOpen] = useState(false);
  const form = useForm<SupplierInput>({ resolver: zodResolver(supplierSchema), defaultValues: toInput(supplier) });
  const { register, control, handleSubmit, formState, reset } = form;
  const e = formState.errors;

  const onSubmit = handleSubmit((values) => {
    if (supplier) {
      const res = run(updateSupplier, { id: supplier.id, values }, { success: "Fornitore aggiornato" });
      if (res.ok) setOpen(false);
    } else {
      const res = run(createSupplier, values, { success: `Fornitore ${values.name} creato` });
      if (res.ok) {
        setOpen(false);
        router.push(`/fornitori/${res.value}`);
      }
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) reset(toInput(supplier));
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{supplier ? "Modifica fornitore" : "Nuovo fornitore"}</DialogTitle>
          <DialogDescription>Nella demo usa solo dati di fantasia: nessun dato aziendale reale.</DialogDescription>
        </DialogHeader>
        <form id="supplier-form" onSubmit={onSubmit} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Ragione sociale" required error={e.name?.message} htmlFor="sup-name" className="sm:col-span-2">
            <Input id="sup-name" {...register("name")} aria-invalid={Boolean(e.name)} />
          </Field>
          <Field label="Referente" htmlFor="sup-contact">
            <Input id="sup-contact" {...register("contactName")} />
          </Field>
          <Field label="Partita IVA" htmlFor="sup-vat" hint="Nella demo: valore dimostrativo, chiaramente fittizio.">
            <Input id="sup-vat" {...register("vatNumber")} placeholder="IT00000000000 (fittizia)" />
          </Field>
          <Field label="Telefono" htmlFor="sup-phone">
            <Input id="sup-phone" type="tel" inputMode="tel" {...register("phone")} />
          </Field>
          <Field label="Email" error={e.email?.message} htmlFor="sup-email">
            <Input id="sup-email" type="email" inputMode="email" {...register("email")} aria-invalid={Boolean(e.email)} />
          </Field>
          <Field label="Indirizzo" htmlFor="sup-address">
            <Input id="sup-address" {...register("address")} />
          </Field>
          <Field label="Città" htmlFor="sup-city">
            <Input id="sup-city" {...register("city")} />
          </Field>
          <Field label="Categorie merceologiche" className="sm:col-span-2">
            <Controller
              control={control}
              name="categories"
              render={({ field }) => (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {(Object.keys(PRODUCT_CATEGORY) as ProductCategory[]).map((c) => {
                    const checked = field.value.includes(c);
                    return (
                      <label key={c} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border bg-card px-2.5 text-sm has-[[aria-checked=true]]:border-navy/40 has-[[aria-checked=true]]:bg-navy-soft/40 md:min-h-9">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(v) => field.onChange(v ? [...field.value, c] : field.value.filter((x) => x !== c))}
                        />
                        {PRODUCT_CATEGORY[c]}
                      </label>
                    );
                  })}
                </div>
              )}
            />
          </Field>
          <Field label="Note" className="sm:col-span-2" htmlFor="sup-notes">
            <Textarea id="sup-notes" rows={2} {...register("notes")} />
          </Field>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button type="submit" form="supplier-form">{supplier ? "Salva modifiche" : "Crea fornitore"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
