"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/shared/form-field";
import { EQUIPMENT_CATEGORY, EQUIPMENT_STATUS } from "@/config/labels";
import { equipmentSchema, type EquipmentInput } from "@/lib/validation/schemas";
import { createEquipment, updateEquipment } from "@/features/misc/service";
import { useActions, useDb } from "@/store/hooks";
import { todayISO } from "@/lib/utils/dates";
import type { Equipment, EquipmentCategory, EquipmentStatus } from "@/types/domain";
import { availabilityOf } from "@/lib/domain/people";

const NONE = "__none__";

function suggestCode(codes: string[]): string {
  let max = 0;
  for (const c of codes) {
    const m = /^ATT-(\d+)$/.exec(c);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `ATT-${String(max + 1).padStart(3, "0")}`;
}

function toInput(eq: Equipment | undefined, codes: string[]): EquipmentInput {
  if (eq) {
    return {
      code: eq.code,
      name: eq.name,
      category: eq.category,
      status: eq.status,
      siteId: eq.siteId,
      responsibleId: eq.responsibleId,
      purchaseDate: eq.purchaseDate,
      nextMaintenance: eq.nextMaintenance,
      // Non leggibile (null): campo vuoto, la validazione chiede di indicarlo.
      dailyCost: eq.dailyCost ?? Number.NaN,
      notes: eq.notes,
    };
  }
  return {
    code: suggestCode(codes),
    name: "",
    category: "macchinari",
    status: "disponibile",
    siteId: null,
    responsibleId: null,
    purchaseDate: todayISO(),
    nextMaintenance: null,
    dailyCost: Number.NaN,
    notes: "",
  };
}

/** Creazione / modifica di un mezzo o attrezzatura. L'assegnazione si cambia con "Assegna / trasferisci". */
export function EquipmentFormDialog({ equipment, trigger }: { equipment?: Equipment; trigger: React.ReactNode }) {
  const db = useDb();
  const router = useRouter();
  const { run } = useActions();
  const [open, setOpen] = useState(false);
  const codes = db.equipment.map((e) => e.code);
  const form = useForm<EquipmentInput>({ resolver: zodResolver(equipmentSchema), defaultValues: toInput(equipment, codes) });
  const { register, control, handleSubmit, formState, reset } = form;
  const e = formState.errors;
  const sites = db.sites.filter((s) => !s.deletedAt && s.status !== "completato" && s.status !== "archiviato");
  const employees = db.employees.filter((x) => availabilityOf(x) !== "non_attivo");
  const siteId = useWatch({ control, name: "siteId" });

  const onSubmit = handleSubmit((values) => {
    if (equipment) {
      // Stato "in uso" coerente solo con un cantiere assegnato
      if (values.status === "in_uso" && !equipment.siteId) {
        form.setError("status", { message: "Per impostarla «In uso» assegnala a un cantiere con «Assegna / trasferisci»." });
        return;
      }
      if (values.status === "disponibile" && equipment.siteId) {
        form.setError("status", { message: "È assegnata a un cantiere: per renderla disponibile falla rientrare in deposito con «Assegna / trasferisci»." });
        return;
      }
      const res = run(updateEquipment, { id: equipment.id, values }, { success: "Attrezzatura aggiornata" });
      if (res.ok) setOpen(false);
    } else {
      const payload: EquipmentInput = { ...values, status: values.siteId ? "in_uso" : values.status === "in_uso" ? "disponibile" : values.status, responsibleId: values.siteId ? values.responsibleId : null };
      const res = run(createEquipment, payload, { success: `${values.code.toUpperCase()} aggiunto a Mezzi e attrezzature` });
      if (res.ok) {
        setOpen(false);
        router.push(`/attrezzature/${res.value}`);
      }
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) reset(toInput(equipment, codes));
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{equipment ? `Modifica ${equipment.code}` : "Nuovo mezzo o attrezzatura"}</DialogTitle>
          <DialogDescription>Le scadenze di manutenzione sono promemoria interni: non sostituiscono le verifiche periodiche previste.</DialogDescription>
        </DialogHeader>
        <form id="equipment-form" onSubmit={onSubmit} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Codice inventario" required error={e.code?.message} htmlFor="eq-code">
            <Input id="eq-code" className="uppercase" {...register("code")} aria-invalid={Boolean(e.code)} />
          </Field>
          <Field label="Nome / modello" required error={e.name?.message} htmlFor="eq-name">
            <Input id="eq-name" {...register("name")} aria-invalid={Boolean(e.name)} placeholder="Es. Miniescavatore 1,8 t" />
          </Field>
          <Field label="Categoria" htmlFor="eq-category">
            <Controller
              control={control}
              name="category"
              render={({ field }) => (
                <Select value={field.value} onValueChange={(v) => field.onChange(v as EquipmentCategory)}>
                  <SelectTrigger id="eq-category" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(EQUIPMENT_CATEGORY) as EquipmentCategory[]).map((c) => <SelectItem key={c} value={c}>{EQUIPMENT_CATEGORY[c]}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field label="Stato" htmlFor="eq-status" error={e.status?.message} hint={!equipment ? "Con un cantiere iniziale lo stato diventa «In uso»." : undefined}>
            <Controller
              control={control}
              name="status"
              render={({ field }) => (
                <Select value={field.value} onValueChange={(v) => field.onChange(v as EquipmentStatus)}>
                  <SelectTrigger id="eq-status" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(EQUIPMENT_STATUS) as EquipmentStatus[]).map((s) => <SelectItem key={s} value={s}>{EQUIPMENT_STATUS[s].label}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field label="Data di acquisto" required error={e.purchaseDate?.message} htmlFor="eq-purchase">
            <Input id="eq-purchase" type="date" {...register("purchaseDate")} aria-invalid={Boolean(e.purchaseDate)} />
          </Field>
          <Field label="Prossima manutenzione" error={e.nextMaintenance?.message} htmlFor="eq-maint" hint="Facoltativa">
            <Input id="eq-maint" type="date" {...register("nextMaintenance", { setValueAs: (v) => (v ? v : null) })} />
          </Field>
          <Field label="Costo giornaliero indicativo (€)" required error={e.dailyCost?.message} htmlFor="eq-cost" hint="Stima interna per il controllo costi.">
            <Input id="eq-cost" type="number" inputMode="decimal" min={0} step="1" {...register("dailyCost", { valueAsNumber: true })} aria-invalid={Boolean(e.dailyCost)} />
          </Field>
          {!equipment && (
            <>
              <Field label="Cantiere iniziale" hint="Facoltativo" htmlFor="eq-site">
                <Controller
                  control={control}
                  name="siteId"
                  render={({ field }) => (
                    <Select value={field.value ?? NONE} onValueChange={(v) => field.onChange(v === NONE ? null : v)}>
                      <SelectTrigger id="eq-site" className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>In deposito (nessun cantiere)</SelectItem>
                        {sites.map((s) => <SelectItem key={s.id} value={s.id}>{s.code} · {s.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Field>
              {siteId && (
                <Field label="Responsabile" htmlFor="eq-responsible">
                  <Controller
                    control={control}
                    name="responsibleId"
                    render={({ field }) => (
                      <Select value={field.value ?? NONE} onValueChange={(v) => field.onChange(v === NONE ? null : v)}>
                        <SelectTrigger id="eq-responsible" className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Nessuno</SelectItem>
                          {employees.map((x) => <SelectItem key={x.id} value={x.id}>{x.firstName} {x.lastName} · {x.jobTitle}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </Field>
              )}
            </>
          )}
          <Field label="Note" className="sm:col-span-2" htmlFor="eq-notes">
            <Textarea id="eq-notes" rows={2} {...register("notes")} />
          </Field>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button type="submit" form="equipment-form">{equipment ? "Salva modifiche" : "Aggiungi mezzo"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
