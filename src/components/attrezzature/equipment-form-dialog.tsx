"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/shared/form-field";
import { EQUIPMENT_CATEGORY, EQUIPMENT_STATUS } from "@/config/labels";
import { equipmentSchema, type EquipmentInput, EMPTY_NUMBER } from "@/lib/validation/schemas";
import { createEquipment, updateEquipment } from "@/features/misc/service";
import { useActions, useDb } from "@/store/hooks";
import { appStore } from "@/store/app-store";
import { useOnline } from "@/hooks/use-online";
import { useOperationKey } from "@/hooks/use-operation-key";
import { useSubmitGuard } from "@/hooks/use-submit-guard";
import { InlineNote } from "@/components/shared/inline-note";
import { WifiOff } from "lucide-react";
import { todayISO } from "@/lib/utils/dates";
import type { Equipment, EquipmentCategory, EquipmentStatus } from "@/types/domain";

import { parseDecimal } from "@/lib/utils/decimal";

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
      dailyCost: eq.dailyCost ?? EMPTY_NUMBER,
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
    dailyCost: EMPTY_NUMBER,
    notes: "",
  };
}

/** Creazione / modifica di un mezzo o attrezzatura. Responsabile, commessa e mezzo si cambiano con «Nuova assegnazione». */
export function EquipmentFormDialog({ equipment, trigger }: { equipment?: Equipment; trigger: React.ReactNode }) {
  const db = useDb();
  const router = useRouter();
  const { runAsync, pending } = useActions();
  const online = useOnline();
  const offline = appStore.isRemote && !online;
  const [opKey, renewKey] = useOperationKey();
  // Doppio clic su «Crea…»: il secondo invio è ignorato; si riapre a ogni apertura del dialog.
  const guard = useSubmitGuard();
  const [open, setOpen] = useState(false);
  const codes = db.equipment.map((e) => e.code);
  const form = useForm<EquipmentInput>({ resolver: zodResolver(equipmentSchema), defaultValues: toInput(equipment, codes) });
  const { register, control, handleSubmit, formState, reset } = form;
  const e = formState.errors;

  // In modalità Supabase la scrittura va subito al server (create_equipment / update_equipment): niente coda offline.
  const onSubmit = guard.wrap(handleSubmit(async (values) => {
    const duplicate = "Già salvato: nulla è stato registrato due volte.";
    if (equipment) {
      // Stato "in uso" coerente solo con un cantiere assegnato
      if (values.status === "in_uso" && !equipment.siteId) {
        form.setError("status", { message: "Per impostarla «In uso» assegnala a un cantiere con «Nuova assegnazione»." });
        return;
      }
      if (values.status === "disponibile" && equipment.siteId) {
        form.setError("status", { message: "È assegnata a un cantiere: per renderla disponibile falla rientrare in deposito con «Nuova assegnazione»." });
        return;
      }
      const res = await runAsync(updateEquipment, { id: equipment.id, values, operationKey: opKey }, { success: "Attrezzatura aggiornata", duplicate });
      if (res.ok) {
        guard.done();
        renewKey();
        setOpen(false);
      }
    } else {
      // Nasce in deposito: commessa e responsabile si danno poi con «Nuova assegnazione» (registro ASS).
      const payload: EquipmentInput = { ...values, status: values.status === "in_uso" ? "disponibile" : values.status, siteId: null, responsibleId: null };
      const res = await runAsync(createEquipment, { ...payload, operationKey: opKey }, { success: `${values.code.toUpperCase()} aggiunto a Mezzi e attrezzature`, duplicate });
      if (res.ok) {
        guard.done();
        renewKey();
        setOpen(false);
        router.push(`/attrezzature/${res.value}`);
      }
    }
  }));

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          guard.reset();
          reset(toInput(equipment, codes));
        }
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
          <Field label="Stato" htmlFor="eq-status" error={e.status?.message} hint={!equipment ? "Nasce in deposito: commessa e responsabile si danno con «Nuova assegnazione»." : undefined}>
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
            <Input id="eq-cost" type="text" inputMode="decimal" min={0} step="1" {...register("dailyCost", { setValueAs: parseDecimal })} aria-invalid={Boolean(e.dailyCost)} />
          </Field>
          <Field label="Note" className="sm:col-span-2" htmlFor="eq-notes">
            <Textarea id="eq-notes" rows={2} {...register("notes")} />
          </Field>
        </form>
        {offline && (
          <InlineNote tone="warning" icon={WifiOff} title="Serve la connessione">
            La scheda si salva subito sul server e non si mette in coda. Riprova quando torna la rete.
          </InlineNote>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button type="submit" form="equipment-form" disabled={formState.isSubmitting || pending || offline}>{equipment ? "Salva modifiche" : "Aggiungi mezzo"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
