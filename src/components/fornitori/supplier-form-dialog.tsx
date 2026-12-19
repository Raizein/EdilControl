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
import { appStore } from "@/store/app-store";
import { useOnline } from "@/hooks/use-online";
import { useOperationKey } from "@/hooks/use-operation-key";
import { useSubmitGuard } from "@/hooks/use-submit-guard";
import { InlineNote } from "@/components/shared/inline-note";
import { WifiOff } from "lucide-react";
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
      code: s.code,
      categories: [...s.categories],
      // Non leggibili (null): campo vuoto; il salvataggio non li invia e restano come sono.
      paymentTerms: s.paymentTerms ?? "",
      iban: s.iban ?? "",
      notes: s.notes,
    };
  }
  return { name: "", contactName: "", phone: "", email: "", address: "", city: "", vatNumber: "", code: "", categories: [], paymentTerms: "", iban: "", notes: "" };
}

/** Creazione / modifica anagrafica fornitore. */
export function SupplierFormDialog({ supplier, trigger }: { supplier?: Supplier; trigger: React.ReactNode }) {
  const router = useRouter();
  const { runAsync, pending } = useActions();
  const online = useOnline();
  const offline = appStore.isRemote && !online;
  const [opKey, renewKey] = useOperationKey();
  // Doppio clic su «Crea…»: il secondo invio è ignorato; si riapre a ogni apertura del dialog.
  const guard = useSubmitGuard();
  const [open, setOpen] = useState(false);
  const form = useForm<SupplierInput>({ resolver: zodResolver(supplierSchema), defaultValues: toInput(supplier) });
  const { register, control, handleSubmit, formState, reset } = form;
  const e = formState.errors;

  // In modalità Supabase la scrittura va subito al server (create_supplier / update_supplier): niente coda offline.
  const onSubmit = guard.wrap(handleSubmit(async (values) => {
    const duplicate = "Già salvato: nulla è stato registrato due volte.";
    if (supplier) {
      const res = await runAsync(updateSupplier, { id: supplier.id, values, operationKey: opKey }, { success: "Fornitore aggiornato", duplicate });
      if (res.ok) {
        guard.done();
        renewKey();
        setOpen(false);
      }
    } else {
      const res = await runAsync(createSupplier, { ...values, operationKey: opKey }, { success: `Fornitore ${values.name.trim()} creato`, duplicate });
      if (res.ok) {
        guard.done();
        renewKey();
        setOpen(false);
        router.push(`/fornitori/${res.value}`);
      }
    }
  }));

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          guard.reset();
          reset(toInput(supplier));
        }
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
          <Field label="Codice" error={e.code?.message} htmlFor="sup-code" hint="Facoltativo, univoco (es. FOR-001).">
            <Input id="sup-code" autoCapitalize="characters" {...register("code")} aria-invalid={Boolean(e.code)} />
          </Field>
          <Field label="Referente" htmlFor="sup-contact">
            <Input id="sup-contact" {...register("contactName")} />
          </Field>
          <Field label="Partita IVA" error={e.vatNumber?.message} htmlFor="sup-vat" hint="11 cifre (IT facoltativo) o partita IVA UE con prefisso. Nella demo solo valori fittizi.">
            <Input id="sup-vat" autoCapitalize="characters" {...register("vatNumber")} aria-invalid={Boolean(e.vatNumber)} />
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
          <Field label="Condizioni di pagamento" error={e.paymentTerms?.message} htmlFor="sup-terms" className="sm:col-span-2" hint="Riservate al titolare. Es. Bonifico 60 gg fine mese.">
            <Input id="sup-terms" {...register("paymentTerms")} aria-invalid={Boolean(e.paymentTerms)} />
          </Field>
          <Field label="IBAN" error={e.iban?.message} htmlFor="sup-iban" className="sm:col-span-2" hint="Riservato al titolare. Nella demo solo IBAN di esempio.">
            <Input id="sup-iban" autoCapitalize="characters" autoComplete="off" spellCheck={false} {...register("iban")} aria-invalid={Boolean(e.iban)} />
          </Field>
          <Field label="Note" className="sm:col-span-2" htmlFor="sup-notes">
            <Textarea id="sup-notes" rows={2} {...register("notes")} />
          </Field>
        </form>
        {offline && (
          <InlineNote tone="warning" icon={WifiOff} title="Serve la connessione">
            Il fornitore si salva subito sul server e non si mette in coda. Riprova quando torna la rete.
          </InlineNote>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button type="submit" form="supplier-form" disabled={formState.isSubmitting || pending || offline}>{supplier ? "Salva modifiche" : "Crea fornitore"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
