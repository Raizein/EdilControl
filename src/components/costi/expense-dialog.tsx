"use client";

import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { useSubmitGuard } from "@/hooks/use-submit-guard";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/shared/form-field";
import { EXPENSE_CATEGORY, EXPENSE_NATURE } from "@/config/labels";
import { expenseSchema, type ExpenseInput, EMPTY_NUMBER } from "@/lib/validation/schemas";
import { createExpense } from "@/features/misc/service";
import { useActions, useDb } from "@/store/hooks";
import { todayISO } from "@/lib/utils/dates";
import type { ExpenseCategory, ExpenseNature } from "@/types/domain";
import { parseDecimal } from "@/lib/utils/decimal";

const NONE = "__none__";

function emptyValues(siteId: string | null | undefined): ExpenseInput {
  return {
    siteId: siteId ?? "",
    category: "fornitori",
    nature: "registrato",
    description: "",
    amount: EMPTY_NUMBER,
    date: todayISO(),
    supplierId: null,
    documentRef: "",
  };
}

/** Registrazione di una spesa di cantiere (documentata o stimata). */
export function ExpenseDialog({ defaultSiteId, trigger }: { defaultSiteId?: string | null; trigger: React.ReactNode }) {
  const db = useDb();
  const { run } = useActions();
  const [open, setOpen] = useState(false);
  const sites = db.sites.filter((s) => !s.deletedAt && s.status !== "archiviato");
  const suppliers = db.suppliers.filter((s) => s.active);

  const form = useForm<ExpenseInput>({ resolver: zodResolver(expenseSchema), defaultValues: emptyValues(defaultSiteId) });
  const { register, control, handleSubmit, formState, reset } = form;
  const e = formState.errors;
  const nature = useWatch({ control, name: "nature" });
  // Doppio clic su «Registra spesa»: il secondo invio è ignorato (altrimenti due spese uguali).
  const guard = useSubmitGuard();

  const onSubmit = guard.wrap(handleSubmit((values) => {
    const res = run(createExpense, values, { success: values.nature === "stimato" ? "Spesa stimata registrata" : "Spesa registrata" });
    if (res.ok) {
      guard.done();
      setOpen(false);
    }
  }));

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          guard.reset();
          reset(emptyValues(defaultSiteId));
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Nuova spesa</DialogTitle>
          <DialogDescription>
            I materiali di magazzino non vanno inseriti qui: il loro costo deriva dagli scarichi ai cantieri.
          </DialogDescription>
        </DialogHeader>
        <form id="expense-form" onSubmit={onSubmit} noValidate className="grid grid-cols-1 gap-4">
          <Field label="Cantiere" required error={e.siteId?.message} htmlFor="exp-site">
            <Controller
              control={control}
              name="siteId"
              render={({ field }) => (
                <Select value={field.value ?? ""} onValueChange={field.onChange}>
                  <SelectTrigger id="exp-site" className="w-full" aria-invalid={Boolean(e.siteId)}><SelectValue placeholder="Seleziona il cantiere" /></SelectTrigger>
                  <SelectContent position="popper">
                    {sites.map((s) => <SelectItem key={s.id} value={s.id}>{s.code} · {s.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field label="Natura del costo" hint={nature === "stimato" ? "Stima interna non ancora documentata: viene esclusa dai costi registrati." : "Costo con documento (fattura, DDT, contratto)."}>
            <Controller
              control={control}
              name="nature"
              render={({ field }) => (
                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Natura del costo">
                  {(Object.keys(EXPENSE_NATURE) as ExpenseNature[]).map((n) => (
                    <Button key={n} type="button" role="radio" aria-checked={field.value === n} variant={field.value === n ? "default" : "outline"} onClick={() => field.onChange(n)}>
                      {EXPENSE_NATURE[n].label}
                    </Button>
                  ))}
                </div>
              )}
            />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Categoria" required htmlFor="exp-category">
              <Controller
                control={control}
                name="category"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={(v) => field.onChange(v as ExpenseCategory)}>
                    <SelectTrigger id="exp-category" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent position="popper">
                      {(Object.keys(EXPENSE_CATEGORY) as ExpenseCategory[]).map((c) => <SelectItem key={c} value={c}>{EXPENSE_CATEGORY[c]}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
            <Field label="Data" required error={e.date?.message} htmlFor="exp-date">
              <Input id="exp-date" type="date" {...register("date")} aria-invalid={Boolean(e.date)} />
            </Field>
          </div>
          <Field label="Descrizione" required error={e.description?.message} htmlFor="exp-desc">
            <Input id="exp-desc" {...register("description")} aria-invalid={Boolean(e.description)} placeholder="Es. Noleggio piattaforma aerea 3 giorni" />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Importo (€)" required error={e.amount?.message} htmlFor="exp-amount">
              <Input id="exp-amount" type="text" inputMode="decimal" step="0.01" min={0} {...register("amount", { setValueAs: parseDecimal })} aria-invalid={Boolean(e.amount)} />
            </Field>
            <Field label="Riferimento documento" error={e.documentRef?.message} htmlFor="exp-doc" hint={nature === "registrato" ? "Es. numero fattura" : "Facoltativo"}>
              <Input id="exp-doc" {...register("documentRef")} maxLength={60} />
            </Field>
          </div>
          <Field label="Fornitore" hint="Facoltativo" htmlFor="exp-supplier">
            <Controller
              control={control}
              name="supplierId"
              render={({ field }) => (
                <Select value={field.value ?? NONE} onValueChange={(v) => field.onChange(v === NONE ? null : v)}>
                  <SelectTrigger id="exp-supplier" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent position="popper">
                    <SelectItem value={NONE}>Nessun fornitore</SelectItem>
                    {suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button type="submit" form="expense-form">Registra spesa</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
