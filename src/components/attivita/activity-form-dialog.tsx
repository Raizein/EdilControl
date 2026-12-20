"use client";

import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { useSubmitGuard } from "@/hooks/use-submit-guard";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/shared/form-field";
import { ACTIVITY_CATEGORIES, ACTIVITY_STATUS, PRIORITY } from "@/config/labels";
import { activitySchema, type ActivityInput, EMPTY_NUMBER } from "@/lib/validation/schemas";
import { createActivity, deleteActivity, updateActivity } from "@/features/activities/service";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useActions, useDb, useVisibleSiteIds } from "@/store/hooks";
import { todayISO } from "@/lib/utils/dates";
import type { Activity, ActivityStatus, Priority } from "@/types/domain";
import { assigneeOptions } from "@/lib/domain/people";
import { parseDecimal } from "@/lib/utils/decimal";

const NONE = "__none__";

/** Gruppo di campi del modulo: titoletto sobrio e griglia a due colonne da 640px. */
function FieldGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">{title}</legend>
      <p className="mb-3 border-b pb-2 text-xs font-semibold text-muted-foreground-strong" aria-hidden>
        {title}
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function toInput(a: Activity | undefined, defaultSiteId: string | null | undefined): ActivityInput {
  if (a) {
    return {
      siteId: a.siteId,
      title: a.title,
      category: a.category,
      description: a.description,
      assigneeId: a.assigneeId,
      startDate: a.startDate,
      dueDate: a.dueDate,
      status: a.status,
      priority: a.priority,
      progress: a.progress,
      plannedHours: a.plannedHours,
      actualHours: a.actualHours,
      notes: a.notes,
    };
  }
  return {
    siteId: defaultSiteId ?? "",
    title: "",
    category: ACTIVITY_CATEGORIES[0],
    description: "",
    assigneeId: null,
    startDate: todayISO(),
    dueDate: "",
    status: "da_iniziare",
    priority: "media",
    progress: 0,
    plannedHours: EMPTY_NUMBER,
    actualHours: 0,
    notes: "",
  };
}

/** Creazione / modifica completa di un'attività (titolare e capocantiere). */
export function ActivityFormDialog({
  activity,
  defaultSiteId,
  trigger,
}: {
  activity?: Activity;
  defaultSiteId?: string | null;
  trigger: React.ReactNode;
}) {
  const db = useDb();
  const visible = useVisibleSiteIds();
  const { run } = useActions();
  const [open, setOpen] = useState(false);

  const sites = db.sites.filter((s) => !s.deletedAt && s.status !== "archiviato" && (!visible || visible.has(s.id)));
  const form = useForm<ActivityInput>({ resolver: zodResolver(activitySchema), defaultValues: toInput(activity, defaultSiteId) });
  const { register, control, handleSubmit, formState, reset } = form;
  const e = formState.errors;
  const siteId = useWatch({ control, name: "siteId" });
  // Solo chi lavora nel cantiere dell'attività o ne è il capocantiere: gli altri non la vedrebbero (0010).
  // In modifica l'assegnatario attuale resta selezionabile anche se non rispetta più la regola.
  const eligible = assigneeOptions(db, siteId);
  const current = activity?.assigneeId && activity.siteId === siteId ? db.employees.find((emp) => emp.id === activity.assigneeId) : undefined;
  const employees = current && !eligible.some((emp) => emp.id === current.id) ? [current, ...eligible] : eligible;
  // Doppio clic su «Crea attività»: il secondo invio è ignorato (altrimenti due attività uguali).
  const guard = useSubmitGuard();

  const onSubmit = guard.wrap(handleSubmit((values) => {
    const res = activity
      ? run(updateActivity, { id: activity.id, values }, { success: "Attività aggiornata" })
      : run(createActivity, values, { success: "Attività creata" });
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
          reset(toInput(activity, defaultSiteId));
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{activity ? "Modifica attività" : "Nuova attività"}</DialogTitle>
          <DialogDescription>Collega l&apos;attività a un cantiere e, se possibile, a un responsabile.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="grid grid-cols-1 gap-6" id="activity-form">
          <FieldGroup title="Attività">
            <Field label="Titolo" required error={e.title?.message} htmlFor="act-title" className="sm:col-span-2">
              <Input id="act-title" {...register("title")} aria-invalid={Boolean(e.title)} placeholder="Es. Posa massetto primo piano" />
            </Field>
            <Field htmlFor="activity-f-cantiere" label="Cantiere" required error={e.siteId?.message}>
              <Controller
                control={control}
                name="siteId"
                render={({ field }) => (
                  <Select value={field.value ?? ""} onValueChange={field.onChange}>
                    <SelectTrigger id="activity-f-cantiere" className="w-full" aria-invalid={Boolean(e.siteId)}><SelectValue placeholder="Seleziona il cantiere" /></SelectTrigger>
                    <SelectContent>
                      {sites.map((s) => <SelectItem key={s.id} value={s.id}>{s.code} · {s.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
            <Field htmlFor="activity-f-categoria" label="Categoria" required error={e.category?.message}>
              <Controller
                control={control}
                name="category"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="activity-f-categoria" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ACTIVITY_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
            <Field htmlFor="activity-f-responsabile" label="Responsabile" error={e.assigneeId?.message}>
              <Controller
                control={control}
                name="assigneeId"
                render={({ field }) => (
                  <Select value={field.value ?? NONE} onValueChange={(v) => field.onChange(v === NONE ? null : v)}>
                    <SelectTrigger id="activity-f-responsabile" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Non assegnata</SelectItem>
                      {employees.map((emp) => (
                        <SelectItem key={emp.id} value={emp.id}>
                          {emp.firstName} {emp.lastName} · {emp.jobTitle}{emp.siteId === siteId ? "" : " (capocantiere)"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
            <Field htmlFor="activity-f-priorita" label="Priorità">
              <Controller
                control={control}
                name="priority"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={(v) => field.onChange(v as Priority)}>
                    <SelectTrigger id="activity-f-priorita" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {(Object.keys(PRIORITY) as Priority[]).map((p) => <SelectItem key={p} value={p}>{PRIORITY[p].label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
          </FieldGroup>
          <FieldGroup title="Tempi e avanzamento">
            <Field label="Data inizio" required error={e.startDate?.message} htmlFor="act-start">
              <Input id="act-start" type="date" {...register("startDate")} aria-invalid={Boolean(e.startDate)} />
            </Field>
            <Field label="Scadenza" required error={e.dueDate?.message} htmlFor="act-due">
              <Input id="act-due" type="date" {...register("dueDate")} aria-invalid={Boolean(e.dueDate)} />
            </Field>
            <Field htmlFor="activity-f-stato" label="Stato">
              <Controller
                control={control}
                name="status"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={(v) => field.onChange(v as ActivityStatus)}>
                    <SelectTrigger id="activity-f-stato" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {(Object.keys(ACTIVITY_STATUS) as ActivityStatus[]).map((s) => <SelectItem key={s} value={s}>{ACTIVITY_STATUS[s].label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
            <Field label="Avanzamento (%)" error={e.progress?.message} htmlFor="act-progress">
              <Input id="act-progress" type="number" min={0} max={100} {...register("progress", { valueAsNumber: true })} aria-invalid={Boolean(e.progress)} />
            </Field>
            <Field label="Ore previste" required error={e.plannedHours?.message} htmlFor="act-ph">
              <Input id="act-ph" type="text" min={0} step="0.5" inputMode="decimal" {...register("plannedHours", { setValueAs: parseDecimal })} aria-invalid={Boolean(e.plannedHours)} />
            </Field>
            <Field label="Ore lavorate" error={e.actualHours?.message} htmlFor="act-ah">
              <Input id="act-ah" type="text" min={0} step="0.5" inputMode="decimal" {...register("actualHours", { setValueAs: parseDecimal })} aria-invalid={Boolean(e.actualHours)} />
            </Field>
          </FieldGroup>
          <FieldGroup title="Dettagli">
            <Field label="Descrizione" htmlFor="act-desc" className="sm:col-span-2">
              <Textarea id="act-desc" rows={2} {...register("description")} />
            </Field>
            <Field label="Note" htmlFor="act-notes" className="sm:col-span-2">
              <Textarea id="act-notes" rows={2} {...register("notes")} />
            </Field>
          </FieldGroup>
        </form>
        <DialogFooter>
          {activity && (
            <ConfirmDialog
              trigger={<Button variant="ghost" type="button" className="text-danger hover:text-danger sm:mr-auto">Elimina</Button>}
              title="Eliminare l'attività?"
              description="L'attività verrà eliminata. Se compare in un rapportino non si può eliminare: impostala come completata."
              confirmLabel="Elimina"
              destructive
              onConfirm={() => {
                const res = run(deleteActivity, { id: activity.id }, { success: "Attività eliminata" });
                if (res.ok) setOpen(false);
                return res.ok;
              }}
            />
          )}
          <Button variant="outline" type="button" onClick={() => setOpen(false)}>Annulla</Button>
          <Button type="submit" form="activity-form">{activity ? "Salva modifiche" : "Crea attività"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
