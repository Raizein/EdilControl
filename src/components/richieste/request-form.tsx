"use client";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { addDays } from "date-fns";
import { Plus, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/shared/page-header";
import { StickyActionBar } from "@/components/shared/sticky-action-bar";
import { Field, FormSection } from "@/components/shared/form-field";
import { Combobox } from "@/components/shared/combobox";
import { AccessDenied, NotFoundState } from "@/components/shared/misc";
import { requestFormSchema, type RequestInput } from "@/lib/validation/schemas";
import { quantityInputProps } from "@/lib/domain/quantity";
import { createRequest, updateRequest } from "@/features/procurement/requests";
import { stockFromIndex, stockIndexOf } from "@/lib/domain/inventory";
import { useActions, useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { useSubmitGuard } from "@/hooks/use-submit-guard";
import { PRIORITY, UNIT } from "@/config/labels";
import { toISODate, todayISO } from "@/lib/utils/dates";
import { formatQty } from "@/lib/utils/format";
import type { Priority } from "@/types/domain";
import { parseDecimal } from "@/lib/utils/decimal";

/**
 * Nuova richiesta materiali (capocantiere / titolare), oppure modifica di una richiesta
 * ancora in attesa quando `requestId` è indicato. Non sposta materiale: lo farà la consegna.
 */
export function NewRequestView({ requestId }: { requestId?: string } = {}) {
  const db = useDb();
  const editing = requestId ? db.materialRequests.find((r) => r.id === requestId) ?? null : null;
  const can = usePermission();
  // Il titolare vede la giacenza totale; il capocantiere solo quella dei propri magazzini (il resto non gli arriva dal database).
  const ownStockOnly = !can("requests.approve");
  const stockWord = ownStockOnly ? "nei tuoi magazzini" : "in magazzino";
  const visible = useVisibleSiteIds();
  const router = useRouter();
  const params = useSearchParams();
  const { run } = useActions();
  const index = useMemo(() => stockIndexOf({ movements: db.movements, stockLevels: db.stockLevels }), [db.movements, db.stockLevels]);

  const sites = db.sites.filter((s) => !s.deletedAt && ["pianificazione", "attivo", "in_ritardo", "sospeso"].includes(s.status) && (!visible || visible.has(s.id)));
  const requested = params.get("cantiere");
  // Dal Magazzino («Richiedi materiale»): articolo e quantità proposta precompilati, da confermare.
  const requestedProduct = params.get("prodotto");
  const prefillProduct = requestedProduct && db.products.some((p) => p.id === requestedProduct && p.active) ? requestedProduct : "";
  const prefillQty = Number(params.get("quantita"));
  const [defaults] = useState<RequestInput>(() => editing ? {
    siteId: editing.siteId,
    neededBy: editing.neededBy,
    priority: editing.priority,
    items: editing.items.map((it) => ({ productId: it.productId, quantityRequested: it.quantityRequested, note: it.note })),
    notes: editing.notes,
  } : ({
    siteId: requested && sites.some((s) => s.id === requested) ? requested : sites[0]?.id ?? "",
    neededBy: toISODate(addDays(new Date(), 3)),
    priority: "media",
    items: [{ productId: prefillProduct, quantityRequested: prefillProduct && prefillQty > 0 ? prefillQty : Number.NaN, note: "" }],
    notes: "",
  }));

  // Lo schema del modulo conosce l'unità dell'articolo scelto: precisione controllata come nel servizio.
  const resolver = useMemo(() => zodResolver(requestFormSchema((id) => db.products.find((p) => p.id === id)?.unit)), [db.products]);
  const form = useForm<RequestInput>({ resolver, defaultValues: defaults, mode: "onTouched" });
  const { register, control, handleSubmit, formState } = form;
  const e = formState.errors;
  const items = useFieldArray({ control, name: "items" });
  const watched = useWatch({ control, name: "items" });
  const guard = useSubmitGuard();

  if (requestId && !editing) return <NotFoundState what="Richiesta" backHref="/richieste" backLabel="Torna alle richieste" />;
  if (editing && editing.status !== "in_attesa") return <AccessDenied title="Richiesta non più modificabile" message="Si possono modificare solo le richieste in attesa di approvazione." />;
  if (!can("requests.create")) return <AccessDenied message="Le richieste materiali sono create da capocantiere e titolare." />;

  const productOptions = db.products
    .filter((p) => p.active)
    .map((p) => ({ value: p.id, label: p.name, description: `${p.sku} · ${stockWord} ${formatQty(stockFromIndex(index, p.id), p.unit)}`, keywords: [p.sku] }));

  // Doppio clic: il secondo invio è ignorato (altrimenti due richieste uguali).
  const onSubmit = guard.wrap(handleSubmit((values) => {
    if (editing) {
      const res = run(updateRequest, { id: editing.id, values }, { success: "Richiesta aggiornata" });
      if (res.ok) {
        guard.done();
        router.push(`/richieste/${editing.id}`);
      }
      return;
    }
    const res = run(createRequest, values, { success: "Richiesta inviata al titolare" });
    if (res.ok) {
      guard.done();
      router.push(`/richieste/${res.value}`);
    }
  }));

  return (
    <>
      <PageHeader
        back={editing ? { href: `/richieste/${editing.id}`, label: `Richiesta ${editing.number}` } : { href: "/richieste", label: "Richieste materiali" }}
        title={editing ? `Modifica richiesta ${editing.number}` : "Nuova richiesta materiali"}
        description={editing ? "Modificabile finché è in attesa di approvazione. Il cantiere resta invariato." : "Il titolare riceve una notifica. Il materiale viene scaricato solo alla consegna effettiva."}
      />
      <form onSubmit={onSubmit} noValidate className="grid grid-cols-1 gap-4 pb-28 lg:pb-4">
        <FormSection title="Dati della richiesta">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field htmlFor="request-fo-cantiere" label="Cantiere" required error={e.siteId?.message} className="sm:col-span-2">
              <Controller
                control={control}
                name="siteId"
                render={({ field }) => (
                  <Select value={field.value ?? ""} onValueChange={field.onChange} disabled={Boolean(editing)}>
                    <SelectTrigger id="request-fo-cantiere" className="w-full" aria-invalid={Boolean(e.siteId)}><SelectValue placeholder="Seleziona il cantiere" /></SelectTrigger>
                    <SelectContent>
                      {sites.map((s) => <SelectItem key={s.id} value={s.id}>{s.code} · {s.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
            <Field label="Serve entro il" required error={e.neededBy?.message} htmlFor="rq-needed">
              <Input id="rq-needed" type="date" min={todayISO()} {...register("neededBy")} aria-invalid={Boolean(e.neededBy)} />
            </Field>
            <Field htmlFor="request-fo-priorita" label="Priorità">
              <Controller
                control={control}
                name="priority"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={(v) => field.onChange(v as Priority)}>
                    <SelectTrigger id="request-fo-priorita" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {(["bassa", "media", "alta", "urgente"] as Priority[]).map((p) => <SelectItem key={p} value={p}>{PRIORITY[p].label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
          </div>
        </FormSection>

        <FormSection title="Materiali richiesti">
          <ul className="grid grid-cols-1 gap-3">
            {items.fields.map((f, i) => {
              const product = db.products.find((p) => p.id === watched?.[i]?.productId);
              return (
                <li key={f.id} className="grid grid-cols-1 gap-2 rounded-md border bg-surface-subtle p-3">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <Controller
                        control={control}
                        name={`items.${i}.productId`}
                        render={({ field }) => (
                          <Combobox ariaLabel={`Prodotto ${i + 1}`} value={field.value || null} onChange={field.onChange} options={productOptions} placeholder="Cerca prodotto…" invalid={Boolean(e.items?.[i]?.productId)} />
                        )}
                      />
                      {e.items?.[i]?.productId && <p className="mt-1 text-xs text-danger">{e.items[i]?.productId?.message}</p>}
                    </div>
                    <Button type="button" variant="ghost" size="icon" onClick={() => items.remove(i)} disabled={items.fields.length === 1} aria-label="Rimuovi prodotto">
                      <Trash2 className="text-muted-foreground" />
                    </Button>
                  </div>
                  <div className="grid grid-cols-[8rem_1fr] gap-2">
                    <div>
                      <div className="relative">
                        <Input type="text" {...quantityInputProps(product?.unit)} min={0} aria-label="Quantità" className="pr-12" {...register(`items.${i}.quantityRequested`, { setValueAs: parseDecimal })} aria-invalid={Boolean(e.items?.[i]?.quantityRequested)} />
                        {product && <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-muted-foreground">{UNIT[product.unit].short}</span>}
                      </div>
                      {e.items?.[i]?.quantityRequested && <p className="mt-1 text-xs text-danger">{e.items[i]?.quantityRequested?.message}</p>}
                    </div>
                    <Input placeholder="Nota (facoltativa, es. lavorazione)" aria-label="Nota" maxLength={200} {...register(`items.${i}.note`)} />
                  </div>
                  {product && (
                    <p className="text-xs text-muted-foreground">{ownStockOnly ? "Nei tuoi magazzini" : "Giacenza totale attuale"}: {formatQty(stockFromIndex(index, product.id), product.unit)}</p>
                  )}
                </li>
              );
            })}
          </ul>
          {e.items?.message && <p className="text-xs font-medium text-danger" role="alert">{e.items.message}</p>}
          <div>
            <Button type="button" variant="outline" onClick={() => items.append({ productId: "", quantityRequested: Number.NaN, note: "" })}><Plus /> Aggiungi prodotto</Button>
          </div>
        </FormSection>

        <FormSection title="Note">
          <Textarea rows={3} {...register("notes")} aria-label="Note" placeholder="Es. consegna in cantiere entro le 8, accesso dal cancello laterale" />
        </FormSection>

        <StickyActionBar className="lg:[&>div]:justify-end">
          <Button type="button" variant="outline" size="lg" className="flex-1 lg:flex-none" onClick={() => router.back()}>Annulla</Button>
          <Button type="submit" size="lg" className="flex-1 lg:flex-none" disabled={formState.isSubmitting || sites.length === 0}><Send /> {editing ? "Salva modifiche" : "Invia richiesta"}</Button>
        </StickyActionBar>
      </form>
    </>
  );
}
