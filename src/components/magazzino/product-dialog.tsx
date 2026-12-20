"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/shared/form-field";
import { PRODUCT_CATEGORY, PRODUCT_LEGACY_LOCATION_LABEL, UNIT } from "@/config/labels";
import { CascadeSelect, SelectWithCreate } from "@/components/shared/cascade-select";
import { createProductCategory, findCategory, mainCategories, subcategoriesOf } from "@/features/inventory/categories";
import { LOCATION_SEPARATOR, MAX_LOCATION_DEPTH, locationsOf, productLocationChain } from "@/features/inventory/locations";
import { createLocation, setProductLocation } from "@/features/inventory/warehouses";
import { isPermanentWarehouse } from "@/lib/domain/inventory";
import { toast } from "sonner";
import { productSchema, type ProductInput, EMPTY_NUMBER } from "@/lib/validation/schemas";
import { precisionHint, quantityInputProps } from "@/lib/domain/quantity";
import { createProduct, updateProduct } from "@/features/inventory/service";
import { useActions, useDb, usePermission } from "@/store/hooks";
import type { DemoDatabase, ID, Product, Unit } from "@/types/domain";
import { parseDecimal } from "@/lib/utils/decimal";

const NONE = "__none__";

function toInput(p?: Product): ProductInput {
  if (p) {
    return {
      sku: p.sku,
      name: p.name,
      category: p.category,
      categoryId: p.categoryId,
      subcategoryId: p.subcategoryId,
      description: p.description,
      unit: p.unit,
      minStock: p.minStock,
      unitCost: p.unitCost ?? EMPTY_NUMBER,
      supplierId: p.supplierId,
      location: p.location,
      active: p.active,
    };
  }
  return {
    sku: "",
    name: "",
    // Classificazione storica: i nuovi articoli usano categoria e sottocategoria.
    category: "varie",
    categoryId: null,
    subcategoryId: null,
    description: "",
    unit: "pz",
    minStock: 0,
    unitCost: EMPTY_NUMBER,
    supplierId: null,
    location: "",
    active: true,
  };
}

/**
 * Voci proposte nel menu più quella già assegnata, se nel frattempo è stata disattivata (Impostazioni › Magazzino):
 * resta leggibile e salvabile così com'è, ma non si propone per altre scelte.
 */
function withCurrent<T extends { id: ID; name: string; active: boolean }>(options: T[], all: T[], current: ID | null): { id: ID; name: string }[] {
  const cur = current ? all.find((x) => x.id === current) : undefined;
  if (!cur || cur.active || options.some((o) => o.id === cur.id)) return options;
  return [...options, { id: cur.id, name: `${cur.name} (disattivata)` }];
}

/** Ubicazione scelta per magazzino: la catena dei livelli dal primo (vuota = nessuna). Fino a 6 livelli (0023). */
type LocationChoice = ID[];

function initialLocations(db: DemoDatabase, productId: ID | undefined): Record<ID, LocationChoice> {
  const out: Record<ID, LocationChoice> = {};
  for (const w of db.warehouses.filter((x) => x.active && isPermanentWarehouse(x))) {
    out[w.id] = productId ? productLocationChain(db, productId, w.id).map((l) => l.id) : [];
  }
  return out;
}

const levelLabel = (i: number) => (i === 0 ? "Ubicazione" : `Livello ${i + 1}`);

/** Creazione / modifica di un prodotto a catalogo. La giacenza non si modifica qui: si registra un movimento. */
export function ProductDialog({ product, trigger, redirectOnCreate = true }: { product?: Product; trigger: React.ReactNode; redirectOnCreate?: boolean }) {
  const db = useDb();
  const router = useRouter();
  const { runAsync, pending } = useActions();
  const can = usePermission();
  const manageLocations = can("warehouses.manage");
  const [open, setOpen] = useState(false);
  const [locations, setLocations] = useState<Record<ID, LocationChoice>>(() => initialLocations(db, product?.id));
  const permanent = useMemo(() => db.warehouses.filter((w) => w.active && isPermanentWarehouse(w)), [db.warehouses]);
  const hasMovements = product ? db.movements.some((m) => m.productId === product.id) : false;

  const form = useForm<ProductInput>({ resolver: zodResolver(productSchema), defaultValues: toInput(product) });
  const { register, control, handleSubmit, formState, reset } = form;
  const e = formState.errors;
  const unit = useWatch({ control, name: "unit" });
  const categoryId = useWatch({ control, name: "categoryId" }) ?? null;
  const subcategoryId = useWatch({ control, name: "subcategoryId" }) ?? null;

  const newCategory = async (parentId: ID | null, name: string) => {
    const existing = findCategory(db, parentId, name);
    if (existing && !existing.active) {
      toast.error(`«${existing.name}» esiste già ma è disattivata: riattivala da Impostazioni › Magazzino.`);
      return null;
    }
    const res = await runAsync(createProductCategory, { parentId, name }, { success: parentId ? `Sottocategoria «${name}» pronta` : `Categoria «${name}» pronta` });
    return res.ok ? res.value : null;
  };
  const newLocation = async (warehouseId: ID, parentId: ID | null, name: string) => {
    const res = await runAsync(createLocation, { warehouseId, parentId, name }, { success: `Ubicazione «${name}» creata` });
    return res.ok ? res.value : null;
  };

  /** Salva le ubicazioni cambiate, magazzino per magazzino: il prodotto resta salvato anche se una fallisce. */
  const saveLocations = async (productId: ID) => {
    if (!manageLocations) return;
    const before = initialLocations(db, product?.id);
    const failed: string[] = [];
    for (const w of permanent) {
      const now = locations[w.id] ?? [];
      const prev = before[w.id] ?? [];
      const target = now.at(-1) ?? null;
      if (target === (prev.at(-1) ?? null)) continue;
      const res = await runAsync(setProductLocation, { productId, warehouseId: w.id, locationId: target }, {});
      if (!res.ok) failed.push(w.name);
    }
    if (failed.length) toast.error(`Ubicazione non aggiornata in: ${failed.join(", ")}. Riprova dalla scheda dell'articolo.`);
  };

  const onSubmit = handleSubmit(async (values) => {
    if (pending) return;
    if (product) {
      const res = await runAsync(updateProduct, { id: product.id, values }, { success: "Prodotto aggiornato" });
      if (res.ok) {
        await saveLocations(product.id);
        setOpen(false);
      }
    } else {
      const res = await runAsync(createProduct, values, { success: `Prodotto ${values.sku.toUpperCase()} creato. Registra un carico per inserire la giacenza.` });
      if (res.ok) {
        await saveLocations(res.value);
        setOpen(false);
        if (redirectOnCreate) router.push(`/magazzino/${res.value}`);
      }
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          reset(toInput(product));
          setLocations(initialLocations(db, product?.id));
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{product ? `Modifica ${product.sku}` : "Nuovo prodotto"}</DialogTitle>
          <DialogDescription>La giacenza non si inserisce qui: si ricava dai movimenti di magazzino (carichi, scarichi, rettifiche).</DialogDescription>
        </DialogHeader>
        <form id="product-form" onSubmit={onSubmit} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Codice articolo" required error={e.sku?.message} htmlFor="p-sku">
            <Input id="p-sku" className="uppercase" {...register("sku")} aria-invalid={Boolean(e.sku)} placeholder="Es. CEM-004" />
          </Field>
          <Field label="Nome" required error={e.name?.message} htmlFor="p-name" className="sm:col-span-2">
            <Input id="p-name" {...register("name")} aria-invalid={Boolean(e.name)} />
          </Field>
          <div className="sm:col-span-2">
            <CascadeSelect
              first={{
                label: "Categoria",
                value: categoryId,
                options: withCurrent(mainCategories(db), db.productCategories, categoryId),
                onChange: (id) => {
                  form.setValue("categoryId", id, { shouldDirty: true });
                  form.setValue("subcategoryId", null, { shouldDirty: true });
                },
                onCreate: (name) => newCategory(null, name),
                emptyLabel: "Senza categoria",
                maxLength: 80,
                busy: pending,
              }}
              second={{
                label: "Sottocategoria",
                value: subcategoryId,
                options: withCurrent(subcategoriesOf(db, categoryId), db.productCategories, subcategoryId),
                onChange: (id) => form.setValue("subcategoryId", id, { shouldDirty: true }),
                onCreate: categoryId ? (name) => newCategory(categoryId, name) : undefined,
                emptyLabel: "Nessuna",
                disabledHint: "Scegli prima la categoria",
                maxLength: 80,
                busy: pending,
              }}
            />
            {product && !product.categoryId && (
              <p className="mt-1 text-xs text-muted-foreground">Classificazione precedente: {PRODUCT_CATEGORY[product.category]}</p>
            )}
          </div>
          <Field htmlFor="product-di-unita-di-misura" label="Unità di misura" required hint={hasMovements ? "Non modificabile: il prodotto ha già movimenti registrati." : undefined}>
            <Controller
              control={control}
              name="unit"
              render={({ field }) => (
                <Select value={field.value} onValueChange={(v) => field.onChange(v as Unit)} disabled={hasMovements}>
                  <SelectTrigger id="product-di-unita-di-misura" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(UNIT) as Unit[]).map((u) => <SelectItem key={u} value={u}>{UNIT[u].label} ({UNIT[u].short})</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field htmlFor="product-di-fornitore-abituale" label="Fornitore abituale">
            <Controller
              control={control}
              name="supplierId"
              render={({ field }) => (
                <Select value={field.value ?? NONE} onValueChange={(v) => field.onChange(v === NONE ? null : v)}>
                  <SelectTrigger id="product-di-fornitore-abituale" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Nessuno</SelectItem>
                    {db.suppliers.filter((s) => s.active || s.id === product?.supplierId).map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field label="Scorta minima" required error={e.minStock?.message} htmlFor="p-min" hint={`Sotto questa soglia (giacenza nei magazzini fissi) scatta l'avviso. ${unit ? `${precisionHint(unit)}.` : ""}`.trim()}>
            <Input id="p-min" type="text" {...quantityInputProps(unit)} min={0} {...register("minStock", { setValueAs: parseDecimal })} aria-invalid={Boolean(e.minStock)} />
          </Field>
          <Field label="Costo unitario (€)" required error={e.unitCost?.message} htmlFor="p-cost" hint="Usato per valorizzare giacenze e consumi.">
            <Input id="p-cost" type="text" inputMode="decimal" min={0} step="0.01" {...register("unitCost", { setValueAs: parseDecimal })} aria-invalid={Boolean(e.unitCost)} />
          </Field>
          {product?.location ? (
            <Field label={PRODUCT_LEGACY_LOCATION_LABEL} htmlFor="p-loc" hint="Testo libero storico: usa «Dove si trova» qui sotto">
              <Input id="p-loc" {...register("location")} />
            </Field>
          ) : null}
          <Field label="Stato">
            <label className="flex h-10 items-center gap-3 text-sm md:h-9">
              <Controller control={control} name="active" render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} />} />
              Prodotto attivo (movimentabile)
            </label>
          </Field>
          <Field label="Descrizione" htmlFor="p-desc" className="sm:col-span-2">
            <Textarea id="p-desc" rows={2} {...register("description")} />
          </Field>
          {manageLocations && permanent.length > 0 && (
            <fieldset className="min-w-0 space-y-3 sm:col-span-2">
              <legend className="text-sm font-semibold text-navy">Dove si trova</legend>
              {permanent.map((w) => {
                const chain = locations[w.id] ?? [];
                const set = (next: LocationChoice) => setLocations((prev) => ({ ...prev, [w.id]: next }));
                // Un menu per livello: il successivo compare quando il precedente è scelto (al massimo 6).
                const levels = Math.min(chain.length + 1, MAX_LOCATION_DEPTH);
                const path = chain.map((id) => db.locations.find((l) => l.id === id)?.name ?? "?").join(LOCATION_SEPARATOR);
                return (
                  <div key={w.id} className="min-w-0 rounded-md border border-border p-3">
                    <p className="mb-2 text-sm font-medium text-foreground">{w.name}</p>
                    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                      {Array.from({ length: levels }, (_, i) => {
                        const parentId = i === 0 ? null : chain[i - 1];
                        return (
                          <SelectWithCreate
                            key={`${w.id}-${i}-${parentId ?? "root"}`}
                            label={levelLabel(i)}
                            value={chain[i] ?? null}
                            options={withCurrent(locationsOf(db, w.id, parentId), db.locations, chain[i] ?? null)}
                            onChange={(id) => set(id ? [...chain.slice(0, i), id] : chain.slice(0, i))}
                            onCreate={(name) => newLocation(w.id, parentId, name)}
                            emptyLabel={i === 0 ? "Nessuna" : "Nessun livello in più"}
                            maxLength={40}
                            busy={pending}
                          />
                        );
                      })}
                    </div>
                    {chain.length > 0 && (
                      <p className="mt-2 break-words text-xs text-muted-foreground">
                        Percorso: {w.name}{LOCATION_SEPARATOR}{path}
                      </p>
                    )}
                  </div>
                );
              })}
            </fieldset>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" type="button" onClick={() => setOpen(false)}>Annulla</Button>
          <Button type="submit" form="product-form" disabled={pending}>{pending ? "Invio…" : product ? "Salva modifiche" : "Crea prodotto"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
