"use client";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { addDays } from "date-fns";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/shared/page-header";
import { Field, FormSection } from "@/components/shared/form-field";
import { StickyActionBar } from "@/components/shared/sticky-action-bar";
import { Combobox } from "@/components/shared/combobox";
import { AccessDenied, NotFoundState } from "@/components/shared/misc";
import { orderFormSchema, type OrderInput } from "@/lib/validation/schemas";
import { quantityInputProps } from "@/lib/domain/quantity";
import { createOrder, updateOrder } from "@/features/procurement/orders";
import { useActions, useDb, usePermission } from "@/store/hooks";
import { useSubmitGuard } from "@/hooks/use-submit-guard";
import { UNIT } from "@/config/labels";
import { toISODate, todayISO } from "@/lib/utils/dates";
import { formatCurrency } from "@/lib/utils/format";
import type { PurchaseOrder } from "@/types/domain";
import { parseDecimal } from "@/lib/utils/decimal";

const NONE = "__none__";

/** Valori di partenza arrivati dal Magazzino («Prepara ordine»): da confermare, mai salvati in automatico. */
interface OrderPrefill {
  productId: string;
  quantity: number | null;
  supplierId: string | null;
  unitPrice: number;
}

function toInput(order?: PurchaseOrder, prefill?: OrderPrefill | null): OrderInput {
  if (!order && prefill) {
    return {
      supplierId: prefill.supplierId ?? "",
      siteId: null,
      orderDate: todayISO(),
      expectedDate: toISODate(addDays(new Date(), 7)),
      items: [{ productId: prefill.productId, quantity: prefill.quantity ?? Number.NaN, unitPrice: prefill.unitPrice }],
      notes: "",
    };
  }
  if (order) {
    return {
      supplierId: order.supplierId,
      siteId: order.siteId,
      orderDate: order.orderDate,
      expectedDate: order.expectedDate,
      items: order.items.map((it) => ({ productId: it.productId, quantity: it.quantity, unitPrice: it.unitPrice })),
      notes: order.notes,
    };
  }
  return {
    supplierId: "",
    siteId: null,
    orderDate: todayISO(),
    expectedDate: toISODate(addDays(new Date(), 7)),
    items: [{ productId: "", quantity: Number.NaN, unitPrice: Number.NaN }],
    notes: "",
  };
}

function OrderForm({ order, prefill }: { order?: PurchaseOrder; prefill?: OrderPrefill | null }) {
  const db = useDb();
  const router = useRouter();
  const { run } = useActions();
  const [defaults] = useState(() => toInput(order, prefill));
  // Lo schema del modulo conosce l'unità dell'articolo scelto: precisione controllata come nel servizio.
  const resolver = useMemo(() => zodResolver(orderFormSchema((id) => db.products.find((p) => p.id === id)?.unit)), [db.products]);
  const form = useForm<OrderInput>({ resolver, defaultValues: defaults, mode: "onTouched" });
  const { register, control, handleSubmit, formState, setValue, getValues } = form;
  const e = formState.errors;
  const items = useFieldArray({ control, name: "items" });
  const watched = useWatch({ control, name: "items" });
  const supplierId = useWatch({ control, name: "supplierId" });
  const guard = useSubmitGuard();

  const suppliers = db.suppliers.filter((s) => s.active || s.id === order?.supplierId);
  const sites = db.sites.filter((s) => !s.deletedAt && s.status !== "archiviato" && s.status !== "completato");
  const productOptions = db.products
    .filter((p) => p.active)
    .sort((a, b) => Number(b.supplierId === supplierId) - Number(a.supplierId === supplierId) || a.name.localeCompare(b.name))
    .map((p) => ({ value: p.id, label: p.name, description: `${p.sku} · ${formatCurrency(p.unitCost)}/${UNIT[p.unit].short}${p.supplierId === supplierId ? " · fornitore abituale" : ""}`, keywords: [p.sku] }));
  const total = (watched ?? []).reduce((s, it) => s + (Number.isFinite(it.quantity) && Number.isFinite(it.unitPrice) ? it.quantity * it.unitPrice : 0), 0);

  // Doppio clic: il secondo invio è ignorato (altrimenti due ordini uguali).
  const onSubmit = guard.wrap(handleSubmit((values) => {
    if (order) {
      const res = run(updateOrder, { id: order.id, values }, { success: "Ordine aggiornato" });
      if (res.ok) {
        guard.done();
        router.push(`/acquisti/${order.id}`);
      }
    } else {
      const res = run(createOrder, values, { success: "Ordine creato in bozza" });
      if (res.ok) {
        guard.done();
        router.push(`/acquisti/${res.value}`);
      }
    }
  }));

  return (
    <form onSubmit={onSubmit} noValidate className="grid grid-cols-1 gap-4 pb-28 lg:pb-4">
      <FormSection title="Dati dell'ordine" description="L'ordine resta in bozza finché non lo segni come inviato. La demo non invia nulla al fornitore.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field htmlFor="order-form-fornitore" label="Fornitore" required error={e.supplierId?.message} className="sm:col-span-2">
            <Controller
              control={control}
              name="supplierId"
              render={({ field }) => (
                <Select value={field.value ?? ""} onValueChange={field.onChange}>
                  <SelectTrigger id="order-form-fornitore" className="w-full" aria-invalid={Boolean(e.supplierId)}><SelectValue placeholder="Seleziona il fornitore" /></SelectTrigger>
                  <SelectContent>
                    {suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field htmlFor="order-form-cantiere-di-destinazione" label="Cantiere di destinazione" hint="Facoltativo: la merce viene comunque caricata in magazzino.">
            <Controller
              control={control}
              name="siteId"
              render={({ field }) => (
                <Select value={field.value ?? NONE} onValueChange={(v) => field.onChange(v === NONE ? null : v)}>
                  <SelectTrigger id="order-form-cantiere-di-destinazione" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Scorta di magazzino</SelectItem>
                    {sites.map((s) => <SelectItem key={s.id} value={s.id}>{s.code} · {s.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Data ordine" required error={e.orderDate?.message} htmlFor="o-date">
              <Input id="o-date" type="date" {...register("orderDate")} aria-invalid={Boolean(e.orderDate)} />
            </Field>
            <Field label="Consegna prevista" required error={e.expectedDate?.message} htmlFor="o-exp">
              <Input id="o-exp" type="date" {...register("expectedDate")} aria-invalid={Boolean(e.expectedDate)} />
            </Field>
          </div>
        </div>
      </FormSection>

      <FormSection title="Righe ordine" description="Prezzi IVA esclusa, importi dimostrativi. I prodotti abituali del fornitore scelto compaiono per primi.">
        <ul className="grid grid-cols-1 gap-3">
          {items.fields.map((f, i) => {
            const product = db.products.find((p) => p.id === watched?.[i]?.productId);
            const line = watched?.[i];
            const amount = line && Number.isFinite(line.quantity) && Number.isFinite(line.unitPrice) ? line.quantity * line.unitPrice : 0;
            return (
              <li key={f.id} className="grid grid-cols-1 gap-3 rounded-md border bg-surface-subtle/60 p-3">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <Controller
                      control={control}
                      name={`items.${i}.productId`}
                      render={({ field }) => (
                        <Combobox
                          ariaLabel={`Prodotto della riga ${i + 1}`}
                          value={field.value || null}
                          onChange={(v) => {
                            field.onChange(v);
                            const p = db.products.find((x) => x.id === v);
                            if (p && !Number.isFinite(getValues(`items.${i}.unitPrice`))) setValue(`items.${i}.unitPrice`, p.unitCost ?? Number.NaN, { shouldValidate: true });
                          }}
                          options={productOptions}
                          placeholder="Cerca prodotto…"
                          invalid={Boolean(e.items?.[i]?.productId)}
                        />
                      )}
                    />
                    {e.items?.[i]?.productId && <p className="mt-1 text-xs text-danger">{e.items[i]?.productId?.message}</p>}
                  </div>
                  <Button type="button" variant="ghost" size="icon" onClick={() => items.remove(i)} disabled={items.fields.length === 1} aria-label="Rimuovi riga">
                    <Trash2 className="text-muted-foreground" />
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-[8rem_9rem_1fr]">
                  <div>
                    <div className="relative">
                      <Input type="text" {...quantityInputProps(product?.unit)} min={0} aria-label="Quantità" className="pr-12" {...register(`items.${i}.quantity`, { setValueAs: parseDecimal })} aria-invalid={Boolean(e.items?.[i]?.quantity)} />
                      {product && <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-muted-foreground">{UNIT[product.unit].short}</span>}
                    </div>
                    {e.items?.[i]?.quantity && <p className="mt-1 text-xs text-danger">{e.items[i]?.quantity?.message}</p>}
                  </div>
                  <div>
                    <div className="relative">
                      <Input type="text" inputMode="decimal" min={0} step="0.01" aria-label="Prezzo unitario" className="pr-8" {...register(`items.${i}.unitPrice`, { setValueAs: parseDecimal })} aria-invalid={Boolean(e.items?.[i]?.unitPrice)} />
                      <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-muted-foreground">€</span>
                    </div>
                    {e.items?.[i]?.unitPrice && <p className="mt-1 text-xs text-danger">{e.items[i]?.unitPrice?.message}</p>}
                  </div>
                  <p className="col-span-2 self-center text-right text-sm font-medium text-foreground tabular sm:col-span-1">
                    <span className="mr-1.5 text-xs font-normal text-muted-foreground sm:sr-only">Importo riga</span>
                    {formatCurrency(amount)}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
        {e.items?.message && <p className="text-xs font-medium text-danger" role="alert">{e.items.message}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <Button type="button" variant="outline" onClick={() => items.append({ productId: "", quantity: Number.NaN, unitPrice: Number.NaN })}><Plus /> Aggiungi riga</Button>
          <p className="text-sm text-muted-foreground">
            Totale ordine <span className="ml-1 text-base font-semibold text-navy tabular">{formatCurrency(total)}</span>
          </p>
        </div>
      </FormSection>

      <FormSection title="Note">
        <Textarea rows={3} {...register("notes")} aria-label="Note" placeholder="Es. consegna con gru, scarico a cura del fornitore" />
      </FormSection>

      <StickyActionBar className="lg:[&>div]:justify-end">
        <Button type="button" variant="outline" size="lg" className="flex-1 lg:flex-none" onClick={() => router.back()}>Annulla</Button>
        <Button type="submit" size="lg" className="flex-[2] lg:flex-none" disabled={formState.isSubmitting}>{order ? "Salva modifiche" : "Crea ordine in bozza"}</Button>
      </StickyActionBar>
    </form>
  );
}

export function NewOrderView() {
  const db = useDb();
  const can = usePermission();
  const params = useSearchParams();
  if (!can("orders.manage")) return <AccessDenied message="Gli ordini sono gestiti dal titolare." />;
  // `?prodotto=&quantita=` dal Magazzino: articolo, fornitore abituale, prezzo di listino e quantità proposta.
  const product = db.products.find((p) => p.id === params.get("prodotto") && p.active);
  const qty = Number(params.get("quantita"));
  const supplierId = product?.supplierId && db.suppliers.some((s) => s.id === product.supplierId && s.active) ? product.supplierId : null;
  const prefill: OrderPrefill | null = product ? { productId: product.id, quantity: qty > 0 ? qty : null, supplierId, unitPrice: product.unitCost ?? Number.NaN } : null;
  return (
    <>
      <PageHeader
        back={product ? { href: `/magazzino/${product.id}`, label: product.name } : { href: "/acquisti", label: "Acquisti e ordini" }}
        title="Nuovo ordine al fornitore"
        description={product ? "Precompilato dal Magazzino: controlla fornitore, quantità e prezzo. L'ordine si salva in bozza." : "I campi con * sono obbligatori."}
      />
      <OrderForm prefill={prefill} />
    </>
  );
}

export function EditOrderView({ id }: { id: string }) {
  const db = useDb();
  const can = usePermission();
  const order = db.purchaseOrders.find((o) => o.id === id);
  if (!can("orders.manage")) return <AccessDenied message="Gli ordini sono gestiti dal titolare." />;
  if (!order) return <NotFoundState what="Ordine" backHref="/acquisti" backLabel="Torna agli ordini" />;
  if (order.status !== "bozza") return <AccessDenied title="Ordine non più modificabile" message="Si possono modificare solo gli ordini in bozza." />;
  return (
    <>
      <PageHeader back={{ href: `/acquisti/${order.id}`, label: order.number }} title={`Modifica ${order.number}`} />
      <OrderForm key={order.id} order={order} />
    </>
  );
}
