"use client";

import { useMemo, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/shared/form-field";
import { Combobox } from "@/components/shared/combobox";
import { manualMovementSchema, type ManualMovementInput } from "@/lib/validation/schemas";
import { registerManualMovement } from "@/features/inventory/service";
import { buildStockIndex, stockFromIndex } from "@/lib/domain/inventory";
import { useActions, useDb } from "@/store/hooks";
import { useOperationKey } from "@/hooks/use-operation-key";
import { MOVEMENT_TYPE, UNIT } from "@/config/labels";
import { formatQty } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { MovementType } from "@/types/domain";

const NONE = "__none__";

/** Quali campi servono per ogni tipo di movimento. */
const SPEC: Record<MovementType, { from: boolean; to: boolean; site: boolean; supplier: "none" | "optional" | "required"; help: string }> = {
  carico_iniziale: { from: false, to: true, site: false, supplier: "none", help: "Inserimento della giacenza esistente (ad esempio l'inventario di apertura)." },
  acquisto: { from: false, to: true, site: false, supplier: "optional", help: "Carico di merce acquistata. Per gli ordini usa «Registra ricevimento» nella pagina dell'ordine." },
  scarico_cantiere: { from: true, to: false, site: true, supplier: "none", help: "Uscita di materiale dal magazzino verso un cantiere (diminuisce la giacenza)." },
  reso_cantiere: { from: false, to: true, site: true, supplier: "none", help: "Materiale non utilizzato che rientra dal cantiere (aumenta la giacenza)." },
  trasferimento: { from: true, to: true, site: false, supplier: "none", help: "Spostamento tra due magazzini: la giacenza totale non cambia." },
  rettifica: { from: true, to: false, site: false, supplier: "none", help: "Correzione inventariale con causale obbligatoria (rotture, differenze di conteggio…)." },
  reso_fornitore: { from: true, to: false, site: false, supplier: "required", help: "Merce restituita al fornitore (diminuisce la giacenza)." },
};

function defaults(productId: string | null, type: MovementType, mainWh: string | null): ManualMovementInput {
  return {
    type,
    productId: productId ?? "",
    quantity: Number.NaN,
    fromWarehouseId: mainWh,
    toWarehouseId: mainWh,
    siteId: null,
    supplierId: null,
    adjustment: "diminuzione",
    reason: "",
    documentRef: "",
  };
}

/** Registrazione di un movimento manuale di magazzino (titolare). Idempotente tramite chiave di operazione. */
export function MovementDialog({
  trigger,
  defaultProductId = null,
  defaultType = "carico_iniziale",
}: {
  trigger: React.ReactNode;
  defaultProductId?: string | null;
  defaultType?: MovementType;
}) {
  const db = useDb();
  const { run } = useActions();
  const [open, setOpen] = useState(false);
  const [opKey, renewKey] = useOperationKey();
  const mainWh = (db.warehouses.find((w) => w.isMain) ?? db.warehouses[0])?.id ?? null;
  const index = useMemo(() => buildStockIndex(db.movements), [db.movements]);

  const form = useForm<ManualMovementInput>({ resolver: zodResolver(manualMovementSchema), defaultValues: defaults(defaultProductId, defaultType, mainWh) });
  const { register, control, handleSubmit, formState, reset, setError, setValue } = form;
  const e = formState.errors;
  const type = useWatch({ control, name: "type" });
  const productId = useWatch({ control, name: "productId" });
  const fromWh = useWatch({ control, name: "fromWarehouseId" });
  const toWh = useWatch({ control, name: "toWarehouseId" });
  const quantity = useWatch({ control, name: "quantity" });
  const adjustment = useWatch({ control, name: "adjustment" });

  const spec = SPEC[type];
  const isRectify = type === "rettifica";
  const outgoing = spec.from && (!isRectify || adjustment === "diminuzione");
  const product = db.products.find((p) => p.id === productId);
  const sourceWh = isRectify ? fromWh : spec.from ? fromWh : null;
  const available = product && sourceWh ? stockFromIndex(index, product.id, sourceWh) : null;
  const over = outgoing && available !== null && Number.isFinite(quantity) && quantity > available;
  const sites = db.sites.filter((s) => !s.deletedAt && s.status !== "archiviato");

  const onSubmit = handleSubmit((values) => {
    // Normalizza i campi non pertinenti al tipo e verifica quelli obbligatori
    const v: ManualMovementInput = {
      ...values,
      fromWarehouseId: spec.from ? values.fromWarehouseId : null,
      toWarehouseId: spec.to ? values.toWarehouseId : null,
      siteId: spec.site ? values.siteId : null,
      supplierId: spec.supplier !== "none" ? values.supplierId : null,
    };
    let invalid = false;
    if (spec.from && !v.fromWarehouseId) {
      setError("fromWarehouseId", { message: isRectify ? "Seleziona il magazzino" : "Seleziona il magazzino di origine" });
      invalid = true;
    }
    if (spec.to && !v.toWarehouseId) {
      setError("toWarehouseId", { message: "Seleziona il magazzino di destinazione" });
      invalid = true;
    }
    if (type === "trasferimento" && v.fromWarehouseId && v.fromWarehouseId === v.toWarehouseId) {
      setError("toWarehouseId", { message: "Scegli un magazzino di destinazione diverso da quello di origine" });
      invalid = true;
    }
    if (spec.site && !v.siteId) {
      setError("siteId", { message: "Seleziona il cantiere" });
      invalid = true;
    }
    if (spec.supplier === "required" && !v.supplierId) {
      setError("supplierId", { message: "Seleziona il fornitore" });
      invalid = true;
    }
    if (isRectify && v.reason.trim().length < 3) {
      setError("reason", { message: "Indica la causale della rettifica" });
      invalid = true;
    }
    if (invalid) return;
    const res = run(registerManualMovement, { values: v, operationKey: opKey }, {
      success: () => `Movimento registrato (${MOVEMENT_TYPE[type].label}): ${formatQty(v.quantity, product!.unit)} di ${product!.name}`,
    });
    if (res.ok) {
      renewKey();
      setOpen(false);
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          reset(defaults(defaultProductId, defaultType, mainWh));
          renewKey();
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Registra movimento di magazzino</DialogTitle>
          <DialogDescription>{spec.help}</DialogDescription>
        </DialogHeader>
        <form id="movement-form" onSubmit={onSubmit} noValidate className="grid grid-cols-1 gap-4">
          <Field label="Tipo di movimento" required>
            <Controller
              control={control}
              name="type"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={(v) => {
                    field.onChange(v as MovementType);
                    if (v === "trasferimento" && toWh === fromWh) {
                      setValue("toWarehouseId", db.warehouses.find((w) => w.id !== fromWh)?.id ?? null);
                    }
                  }}
                >
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(MOVEMENT_TYPE) as MovementType[]).map((t) => <SelectItem key={t} value={t}>{MOVEMENT_TYPE[t].label}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field label="Prodotto" required error={e.productId?.message}>
            <Controller
              control={control}
              name="productId"
              render={({ field }) => (
                <Combobox
                  value={field.value || null}
                  onChange={field.onChange}
                  placeholder="Cerca per nome o codice"
                  invalid={Boolean(e.productId)}
                  options={db.products
                    .filter((p) => p.active)
                    .map((p) => ({ value: p.id, label: p.name, description: `${p.sku} · totale ${formatQty(stockFromIndex(index, p.id), p.unit)}`, keywords: [p.sku] }))}
                />
              )}
            />
          </Field>

          {isRectify && (
            <Field label="Verso della rettifica" required>
              <Controller
                control={control}
                name="adjustment"
                render={({ field }) => (
                  <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Verso della rettifica">
                    {(["aumento", "diminuzione"] as const).map((a) => (
                      <Button key={a} type="button" role="radio" aria-checked={field.value === a} variant={field.value === a ? "default" : "outline"} onClick={() => field.onChange(a)}>
                        {a === "aumento" ? "Aumento giacenza" : "Diminuzione giacenza"}
                      </Button>
                    ))}
                  </div>
                )}
              />
            </Field>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={`Quantità${product ? ` (${UNIT[product.unit].short})` : ""}`} required error={e.quantity?.message} htmlFor="mv-qty">
              <Input id="mv-qty" type="number" inputMode="decimal" min={0} step="any" {...register("quantity", { valueAsNumber: true })} aria-invalid={Boolean(e.quantity) || over} />
            </Field>
            {spec.from && (
              <Field label={isRectify ? "Magazzino" : "Magazzino di origine"} required error={e.fromWarehouseId?.message}>
                <Controller
                  control={control}
                  name="fromWarehouseId"
                  render={({ field }) => (
                    <Select value={field.value ?? undefined} onValueChange={field.onChange}>
                      <SelectTrigger className="w-full" aria-invalid={Boolean(e.fromWarehouseId)}><SelectValue placeholder="Seleziona il magazzino" /></SelectTrigger>
                      <SelectContent>
                        {db.warehouses.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Field>
            )}
            {spec.to && (
              <Field label="Magazzino di destinazione" required error={e.toWarehouseId?.message}>
                <Controller
                  control={control}
                  name="toWarehouseId"
                  render={({ field }) => (
                    <Select value={field.value ?? undefined} onValueChange={field.onChange}>
                      <SelectTrigger className="w-full" aria-invalid={Boolean(e.toWarehouseId)}><SelectValue placeholder="Seleziona il magazzino" /></SelectTrigger>
                      <SelectContent>
                        {db.warehouses.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Field>
            )}
            {spec.site && (
              <Field label="Cantiere" required error={e.siteId?.message}>
                <Controller
                  control={control}
                  name="siteId"
                  render={({ field }) => (
                    <Select value={field.value ?? undefined} onValueChange={field.onChange}>
                      <SelectTrigger className="w-full" aria-invalid={Boolean(e.siteId)}><SelectValue placeholder="Seleziona il cantiere" /></SelectTrigger>
                      <SelectContent>
                        {sites.map((s) => <SelectItem key={s.id} value={s.id}>{s.code} · {s.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Field>
            )}
            {spec.supplier !== "none" && (
              <Field label="Fornitore" required={spec.supplier === "required"} error={e.supplierId?.message}>
                <Controller
                  control={control}
                  name="supplierId"
                  render={({ field }) => (
                    <Select value={field.value ?? NONE} onValueChange={(v) => field.onChange(v === NONE ? null : v)}>
                      <SelectTrigger className="w-full" aria-invalid={Boolean(e.supplierId)}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {spec.supplier === "optional" && <SelectItem value={NONE}>Non indicato</SelectItem>}
                        {spec.supplier === "required" && <SelectItem value={NONE} disabled>Seleziona il fornitore</SelectItem>}
                        {db.suppliers.filter((s) => s.active).map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Field>
            )}
          </div>

          {product && available !== null && outgoing && (
            <p className={cn("rounded-md px-3 py-2 text-xs", over ? "bg-danger-soft font-medium text-danger" : "bg-muted text-muted-foreground")}>
              Disponibili nel magazzino selezionato: <span className="font-semibold">{formatQty(available, product.unit)}</span>
              {over ? " — la quantità supera la giacenza: riducila per registrare il movimento." : ""}
            </p>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={isRectify ? "Causale" : "Causale / nota"} required={isRectify} error={e.reason?.message} htmlFor="mv-reason" className="sm:col-span-2">
              <Textarea id="mv-reason" rows={2} {...register("reason")} placeholder={isRectify ? "Es. differenza da inventario fisico, materiale danneggiato" : "Facoltativa"} aria-invalid={Boolean(e.reason)} />
            </Field>
            <Field label="Documento di riferimento" htmlFor="mv-doc" hint="Es. numero DDT o verbale">
              <Input id="mv-doc" {...register("documentRef")} />
            </Field>
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" type="button" onClick={() => setOpen(false)}>Annulla</Button>
          <Button type="submit" form="movement-form" disabled={formState.isSubmitting}>Registra movimento</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
