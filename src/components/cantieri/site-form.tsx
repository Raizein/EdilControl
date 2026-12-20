"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field, FormSection } from "@/components/shared/form-field";
import { StickyActionBar } from "@/components/shared/sticky-action-bar";
import { SITE_STATUS } from "@/config/labels";
import { siteSchema, type SiteInput } from "@/lib/validation/schemas";
import { createSite, updateSite } from "@/features/sites/service";
import { useActions, useDb } from "@/store/hooks";
import { appStore } from "@/store/app-store";
import { useOnline } from "@/hooks/use-online";
import { useOperationKey } from "@/hooks/use-operation-key";
import { useSubmitGuard } from "@/hooks/use-submit-guard";
import { InlineNote } from "@/components/shared/inline-note";
import { WifiOff } from "lucide-react";
import { todayISO } from "@/lib/utils/dates";
import type { Site, SiteStatus } from "@/types/domain";
import { availabilityOf } from "@/lib/domain/people";
import { parseDecimal, parseDecimalOrNull } from "@/lib/utils/decimal";

const NONE = "__none__";

function suggestCode(codes: string[]): string {
  let max = 0;
  for (const c of codes) {
    const m = /^CNT-(\d+)$/.exec(c);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `CNT-${String(max + 1).padStart(3, "0")}`;
}

/** Form di creazione / modifica cantiere (validazione Zod condivisa con il servizio). */
export function SiteForm({ site }: { site?: Site }) {
  const db = useDb();
  const router = useRouter();
  const { runAsync, pending } = useActions();
  const online = useOnline();
  const offline = appStore.isRemote && !online;
  const [opKey, renewKey] = useOperationKey();
  const guard = useSubmitGuard();

  const activeEmployees = db.employees.filter((e) => availabilityOf(e) !== "non_attivo");
  const foremen = activeEmployees.filter(
    (e) => e.jobTitle === "Capocantiere" || db.users.some((u) => u.employeeId === e.id && u.role === "capocantiere"),
  );

  const defaults = useMemo<SiteInput>(() => {
    if (site) {
      return {
        name: site.name,
        code: site.code,
        client: site.client,
        address: site.address,
        city: site.city,
        description: site.description,
        startDate: site.startDate,
        expectedEndDate: site.expectedEndDate,
        // Non leggibile (null): campo vuoto, la validazione chiede di indicarlo.
        budget: site.budget ?? Number.NaN,
        contractValue: site.contractValue,
        foremanId: site.foremanId,
        workerIds: db.employees.filter((e) => e.siteId === site.id).map((e) => e.id),
        status: site.status,
        progress: site.progress,
        notes: site.notes,
      };
    }
    return {
      name: "",
      code: suggestCode(db.sites.map((s) => s.code)),
      client: "",
      address: "",
      city: "",
      description: "",
      startDate: todayISO(),
      expectedEndDate: "",
      budget: Number.NaN,
      contractValue: null,
      foremanId: null,
      workerIds: [],
      status: "pianificazione",
      progress: 0,
      notes: "",
    };
    // I valori iniziali si calcolano una sola volta all'apertura del form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site?.id]);

  const form = useForm<SiteInput>({ resolver: zodResolver(siteSchema), defaultValues: defaults, mode: "onTouched" });
  const { register, control, handleSubmit, formState } = form;
  const e = formState.errors;

  // In modalità Supabase la scrittura va subito al server (create_site / update_site): niente coda offline.
  // Doppio clic: il secondo invio è ignorato (altrimenti «codice già usato» dopo la creazione).
  const onSubmit = guard.wrap(handleSubmit(async (values) => {
    const duplicate = "Già salvato: nulla è stato registrato due volte.";
    if (site) {
      const res = await runAsync(updateSite, { id: site.id, values, operationKey: opKey }, { success: "Cantiere aggiornato", duplicate });
      if (res.ok) {
        guard.done();
        renewKey();
        router.push(`/cantieri/${site.id}`);
      }
    } else {
      const res = await runAsync(createSite, { ...values, operationKey: opKey }, { success: `Cantiere ${values.code.toUpperCase()} creato`, duplicate });
      if (res.ok) {
        guard.done();
        renewKey();
        router.push(`/cantieri/${res.value}`);
      }
    }
  }));

  return (
    <form onSubmit={onSubmit} noValidate className="grid grid-cols-1 gap-4 pb-20 md:gap-5 md:pb-0">
      <FormSection title="Dati principali" description="Identificazione del cantiere e del committente.">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Field label="Nome cantiere" required error={e.name?.message} htmlFor="name">
            <Input id="name" {...register("name")} aria-invalid={Boolean(e.name)} placeholder="Es. Ristrutturazione Villa Rossi" />
          </Field>
          <Field label="Codice univoco" required error={e.code?.message} htmlFor="code" hint="Lettere, numeri e trattini">
            <Input id="code" {...register("code")} aria-invalid={Boolean(e.code)} className="uppercase" />
          </Field>
          <Field label="Cliente / committente" required error={e.client?.message} htmlFor="client">
            <Input id="client" {...register("client")} aria-invalid={Boolean(e.client)} />
          </Field>
          <Field label="Indirizzo" required error={e.address?.message} htmlFor="address">
            <Input id="address" {...register("address")} aria-invalid={Boolean(e.address)} />
          </Field>
          <Field label="Città" required error={e.city?.message} htmlFor="city">
            <Input id="city" {...register("city")} aria-invalid={Boolean(e.city)} />
          </Field>
        </div>
        <Field label="Descrizione lavori" error={e.description?.message} htmlFor="description">
          <Textarea id="description" rows={3} {...register("description")} />
        </Field>
      </FormSection>

      <FormSection title="Tempi ed economia" description="Il budget è il costo interno preventivato; l'importo contrattuale è il ricavo atteso.">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <Field label="Data inizio" required error={e.startDate?.message} htmlFor="startDate">
            <Input id="startDate" type="date" {...register("startDate")} aria-invalid={Boolean(e.startDate)} />
          </Field>
          <Field label="Fine prevista" required error={e.expectedEndDate?.message} htmlFor="expectedEndDate">
            <Input id="expectedEndDate" type="date" {...register("expectedEndDate")} aria-invalid={Boolean(e.expectedEndDate)} />
          </Field>
          <Field label="Budget preventivato (€)" required error={e.budget?.message} htmlFor="budget">
            <Input id="budget" type="text" inputMode="decimal" min={0} step="100" {...register("budget", { setValueAs: parseDecimal })} aria-invalid={Boolean(e.budget)} />
          </Field>
          <Field label="Importo contrattuale (€)" error={e.contractValue?.message} htmlFor="contractValue" hint="Facoltativo">
            <Input
              id="contractValue"
              type="text"
              inputMode="decimal"
              min={0}
              step="100"
              {...register("contractValue", { setValueAs: parseDecimalOrNull })}
              aria-invalid={Boolean(e.contractValue)}
            />
          </Field>
        </div>
      </FormSection>

      <FormSection title="Squadra" description="Un operaio può essere assegnato a un solo cantiere alla volta: selezionarlo qui lo sposta da quello attuale.">
        <Field htmlFor="site-form-capocantiere-responsabil" label="Capocantiere responsabile" error={e.foremanId?.message}>
          <Controller
            control={control}
            name="foremanId"
            render={({ field }) => (
              <Select value={field.value ?? NONE} onValueChange={(v) => field.onChange(v === NONE ? null : v)}>
                <SelectTrigger id="site-form-capocantiere-responsabil" className="w-full md:w-80"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Non assegnato</SelectItem>
                  {foremen.map((f) => (
                    <SelectItem key={f.id} value={f.id}>{f.firstName} {f.lastName}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </Field>
        <Field label="Personale assegnato">
          <Controller
            control={control}
            name="workerIds"
            render={({ field }) => (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {activeEmployees.map((emp) => {
                  const checked = field.value.includes(emp.id);
                  const elsewhere = emp.siteId && emp.siteId !== site?.id ? db.sites.find((s) => s.id === emp.siteId) : null;
                  return (
                    <label
                      key={emp.id}
                      className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border bg-card px-3 py-2 text-sm transition-colors hover:bg-surface-subtle has-[:checked]:border-navy/40 has-[:checked]:bg-navy-soft/40 motion-reduce:transition-none"
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(c) => field.onChange(c ? [...field.value, emp.id] : field.value.filter((x) => x !== emp.id))}
                      />
                      <span className="min-w-0">
                        <span className="block font-medium">{emp.firstName} {emp.lastName}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {emp.jobTitle}{elsewhere ? ` · ora su ${elsewhere.name}` : ""}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          />
        </Field>
      </FormSection>

      <FormSection title="Stato">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Field htmlFor="site-form-stato" label="Stato" error={e.status?.message}>
            <Controller
              control={control}
              name="status"
              render={({ field }) => (
                <Select value={field.value} onValueChange={(v) => field.onChange(v as SiteStatus)}>
                  <SelectTrigger id="site-form-stato" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(SITE_STATUS) as SiteStatus[]).map((s) => (
                      <SelectItem key={s} value={s}>{SITE_STATUS[s].label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field label="Avanzamento (%)" error={e.progress?.message} htmlFor="progress">
            <Input id="progress" type="number" min={0} max={100} step={1} {...register("progress", { valueAsNumber: true })} aria-invalid={Boolean(e.progress)} />
          </Field>
        </div>
        <Field label="Note interne" htmlFor="notes">
          <Textarea id="notes" rows={2} {...register("notes")} />
        </Field>
      </FormSection>

      {offline && (
        <InlineNote tone="warning" icon={WifiOff} title="Serve la connessione">
          Il cantiere si salva subito sul server e non si mette in coda. Riprova quando torna la rete.
        </InlineNote>
      )}
      <StickyActionBar from="md" className="md:[&>div]:justify-end">
        <Button type="button" variant="outline" className="flex-1 md:flex-none" onClick={() => router.back()}>
          Annulla
        </Button>
        <Button type="submit" className="flex-1 md:flex-none" disabled={formState.isSubmitting || pending || offline}>
          {site ? "Salva modifiche" : "Crea cantiere"}
        </Button>
      </StickyActionBar>
    </form>
  );
}
