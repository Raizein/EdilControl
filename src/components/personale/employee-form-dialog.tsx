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
import { EMPLOYEE_STATUS, JOB_TITLES } from "@/config/labels";
import { employeeSchema, type EmployeeInput, EMPTY_NUMBER } from "@/lib/validation/schemas";
import { createEmployee, updateEmployee } from "@/features/employees/service";
import { useActions, useDb } from "@/store/hooks";
import { appStore } from "@/store/app-store";
import { useOnline } from "@/hooks/use-online";
import { useOperationKey } from "@/hooks/use-operation-key";
import { useSubmitGuard } from "@/hooks/use-submit-guard";
import { InlineNote } from "@/components/shared/inline-note";
import { WifiOff } from "lucide-react";
import { todayISO } from "@/lib/utils/dates";
import type { Employee, EmployeeStatus } from "@/types/domain";
import { parseDecimal } from "@/lib/utils/decimal";

const NONE = "__none__";

function toInput(e?: Employee): EmployeeInput {
  if (e) {
    return {
      firstName: e.firstName,
      lastName: e.lastName,
      jobTitle: e.jobTitle,
      phone: e.phone,
      email: e.email,
      siteId: e.siteId,
      // Il titolare legge stato e note (employee_private): il valore di ripiego non si presenta in pratica.
      status: e.status ?? "attivo",
      hireDate: e.hireDate,
      skills: [...e.skills],
      hourlyCost: e.hourlyCost ?? EMPTY_NUMBER,
      notes: e.notes ?? "",
    };
  }
  return {
    firstName: "",
    lastName: "",
    jobTitle: JOB_TITLES[1],
    phone: "",
    email: "",
    siteId: null,
    status: "attivo",
    hireDate: todayISO(),
    skills: [],
    hourlyCost: EMPTY_NUMBER,
    notes: "",
  };
}

/** Creazione / modifica anagrafica dipendente (solo titolare). */
export function EmployeeFormDialog({ employee, trigger }: { employee?: Employee; trigger: React.ReactNode }) {
  const db = useDb();
  const router = useRouter();
  const { runAsync, pending } = useActions();
  const online = useOnline();
  const offline = appStore.isRemote && !online;
  const [opKey, renewKey] = useOperationKey();
  // Doppio clic su «Crea…»: il secondo invio è ignorato; si riapre a ogni apertura del dialog.
  const guard = useSubmitGuard();
  const [open, setOpen] = useState(false);
  const [skillsText, setSkillsText] = useState("");

  const form = useForm<EmployeeInput>({ resolver: zodResolver(employeeSchema), defaultValues: toInput(employee) });
  const { register, control, handleSubmit, formState, reset } = form;
  const e = formState.errors;
  const sites = db.sites.filter((s) => !s.deletedAt && s.status !== "completato" && s.status !== "archiviato");
  const titles = [...new Set<string>([...JOB_TITLES, ...(employee ? [employee.jobTitle] : [])])];

  const onSubmit = guard.wrap(handleSubmit(async (values) => {
    const skills = skillsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const payload = { ...values, skills, siteId: employee ? employee.siteId : values.siteId };
    const duplicate = "Già salvato: nulla è stato registrato due volte.";
    if (employee) {
      const res = await runAsync(updateEmployee, { id: employee.id, values: payload, operationKey: opKey }, { success: "Dati del dipendente aggiornati", duplicate });
      if (res.ok) {
        guard.done();
        renewKey();
        setOpen(false);
      }
    } else {
      const res = await runAsync(createEmployee, { ...payload, operationKey: opKey }, { success: `${values.firstName} ${values.lastName} aggiunto al personale`, duplicate });
      if (res.ok) {
        guard.done();
        renewKey();
        setOpen(false);
        router.push(`/personale/${res.value}`);
      }
    }
  }));

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          guard.reset();
          reset(toInput(employee));
          setSkillsText((employee?.skills ?? []).join(", "));
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{employee ? "Modifica dipendente" : "Nuovo dipendente"}</DialogTitle>
          <DialogDescription>Anagrafica operativa. La demo non gestisce paghe, contratti né rilevazione presenze.</DialogDescription>
        </DialogHeader>
        <form id="employee-form" onSubmit={onSubmit} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Nome" required error={e.firstName?.message} htmlFor="emp-first">
            <Input id="emp-first" {...register("firstName")} aria-invalid={Boolean(e.firstName)} />
          </Field>
          <Field label="Cognome" required error={e.lastName?.message} htmlFor="emp-last">
            <Input id="emp-last" {...register("lastName")} aria-invalid={Boolean(e.lastName)} />
          </Field>
          <Field label="Mansione" required error={e.jobTitle?.message} htmlFor="emp-title">
            <Controller
              control={control}
              name="jobTitle"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="emp-title" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {titles.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field label="Stato" error={e.status?.message} htmlFor="emp-status">
            <Controller
              control={control}
              name="status"
              render={({ field }) => (
                <Select value={field.value} onValueChange={(v) => field.onChange(v as EmployeeStatus)}>
                  <SelectTrigger id="emp-status" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(EMPLOYEE_STATUS) as EmployeeStatus[]).map((s) => <SelectItem key={s} value={s}>{EMPLOYEE_STATUS[s].label}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field label="Telefono" error={e.phone?.message} htmlFor="emp-phone">
            <Input id="emp-phone" type="tel" inputMode="tel" {...register("phone")} />
          </Field>
          <Field label="Email" error={e.email?.message} htmlFor="emp-email">
            <Input id="emp-email" type="email" inputMode="email" {...register("email")} aria-invalid={Boolean(e.email)} />
          </Field>
          <Field label="Data di assunzione" required error={e.hireDate?.message} htmlFor="emp-hire">
            <Input id="emp-hire" type="date" {...register("hireDate")} aria-invalid={Boolean(e.hireDate)} />
          </Field>
          <Field label="Costo orario indicativo (€)" required error={e.hourlyCost?.message} htmlFor="emp-cost" hint="Stima interna usata solo per stimare la manodopera di cantiere.">
            <Input id="emp-cost" type="text" inputMode="decimal" min={0} step="0.5" {...register("hourlyCost", { setValueAs: parseDecimal })} aria-invalid={Boolean(e.hourlyCost)} />
          </Field>
          {!employee && (
            <Field label="Cantiere iniziale" htmlFor="emp-site" className="sm:col-span-2" hint="Facoltativo. In seguito usa «Assegna / trasferisci» per tenere lo storico.">
              <Controller
                control={control}
                name="siteId"
                render={({ field }) => (
                  <Select value={field.value ?? NONE} onValueChange={(v) => field.onChange(v === NONE ? null : v)}>
                    <SelectTrigger id="emp-site" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Nessun cantiere</SelectItem>
                      {sites.map((s) => <SelectItem key={s.id} value={s.id}>{s.code} · {s.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
          )}
          <Field label="Competenze" className="sm:col-span-2" hint="Separate da virgola, es. Muratura, Intonaci, Ponteggi" htmlFor="emp-skills">
            <Input id="emp-skills" value={skillsText} onChange={(ev) => setSkillsText(ev.target.value)} />
          </Field>
          <Field label="Note" className="sm:col-span-2" htmlFor="emp-notes">
            <Textarea id="emp-notes" rows={2} {...register("notes")} />
          </Field>
        </form>
        {offline && (
          <InlineNote tone="warning" icon={WifiOff} title="Serve la connessione">
            La scheda si salva subito sul server e non si mette in coda. Riprova quando torna la rete.
          </InlineNote>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button type="submit" form="employee-form" disabled={formState.isSubmitting || pending || offline}>{employee ? "Salva modifiche" : "Crea dipendente"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
