"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { RadioCard, RadioGroup } from "@/components/ui/radio-group";
import { Field } from "@/components/shared/form-field";
import { Combobox } from "@/components/shared/combobox";
import { InlineNote } from "@/components/shared/inline-note";
import { createWarehouse } from "@/features/inventory/warehouses";
import { availabilityOf } from "@/lib/domain/people";
import { useActions, useDb } from "@/store/hooks";
import { WAREHOUSE_KIND } from "@/config/labels";
import type { DemoDatabase, WarehouseKind } from "@/types/domain";

type TempKind = Extract<WarehouseKind, "furgone" | "squadra" | "cantiere">;
const KINDS: TempKind[] = ["furgone", "squadra", "cantiere"];

/** Primo codice libero con il prefisso: FUR-01, FUR-02… */
function nextCode(db: DemoDatabase, prefix: string): string {
  for (let n = 1; ; n++) {
    const code = `${prefix}-${String(n).padStart(2, "0")}`;
    if (!db.warehouses.some((w) => w.code.toUpperCase() === code)) return code;
  }
}

const normalizePlate = (v: string) => v.replace(/\s+/g, "").toUpperCase();

/**
 * Nuovo magazzino temporaneo (solo titolare): furgone da un mezzo della categoria Veicoli con targa, squadra,
 * magazzino di cantiere. Il responsabile è sempre obbligatorio. Nessun movimento: la merce arriva con l'affidamento.
 */
export function NewTemporaryDialog() {
  const db = useDb();
  const router = useRouter();
  const { runAsync, pending } = useActions();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<TempKind>("furgone");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [plate, setPlate] = useState("");
  const [equipmentId, setEquipmentId] = useState<string | null>(null);
  const [siteId, setSiteId] = useState<string | null>(null);
  const [responsibleId, setResponsibleId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const freeVehicles = db.equipment.filter((e) => e.category === "veicoli" && e.active && !db.warehouses.some((w) => w.active && w.equipmentId === e.id));
  const openSites = db.sites.filter((s) => !s.deletedAt && s.status !== "archiviato");
  const sitesWithoutWarehouse = openSites.filter((s) => !db.warehouses.some((w) => w.active && w.kind === "cantiere" && w.siteId === s.id));
  const people = db.employees
    .filter((e) => availabilityOf(e) !== "non_attivo")
    .map((e) => ({ value: e.id, label: `${e.firstName} ${e.lastName}`, description: e.jobTitle }))
    .sort((a, b) => a.label.localeCompare(b.label, "it"));

  const reset = (k: TempKind) => {
    setKind(k);
    setName("");
    setPlate("");
    setEquipmentId(null);
    setSiteId(null);
    setResponsibleId(null);
    setError(null);
    setCode(nextCode(db, k === "furgone" ? "FUR" : k === "squadra" ? "SQ" : "CANT"));
  };

  const chooseSite = (id: string) => {
    setSiteId(id);
    if (kind === "cantiere") {
      const s = db.sites.find((x) => x.id === id);
      if (s) {
        setName(`Magazzino ${s.name}`.slice(0, 80));
        setCode(`CANT-${s.code}`.slice(0, 20));
        // Proposto il capocantiere del cantiere, modificabile.
        if (s.foremanId) setResponsibleId(s.foremanId);
      }
    }
  };

  const chooseVehicle = (id: string) => {
    setEquipmentId(id);
    const eq = db.equipment.find((e) => e.id === id);
    if (eq && !name) setName(eq.name);
  };

  const submit = async () => {
    setError(null);
    const cleanPlate = normalizePlate(plate);
    const finalName = name.trim() || (kind === "furgone" && cleanPlate ? `Furgone ${cleanPlate}` : "");
    const res = await runAsync(
      createWarehouse,
      {
        name: finalName,
        code: code.trim().toUpperCase(),
        address: "",
        kind,
        responsibleEmployeeId: responsibleId,
        plate: kind === "furgone" ? cleanPlate || null : null,
        siteId: kind === "furgone" ? null : siteId,
        equipmentId: kind === "furgone" ? equipmentId : null,
      },
      { success: `${WAREHOUSE_KIND[kind].label} creato` },
    );
    if (res.ok) {
      setOpen(false);
      router.push(`/magazzino/furgoni/${res.value}`);
    } else {
      setError(res.error);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) reset("furgone");
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        <Button><Plus /> Nuovo</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Nuovo magazzino temporaneo</DialogTitle>
          <DialogDescription>Il responsabile risponde del materiale affidato finché non viene usato, riportato o rettificato.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {error && <InlineNote tone="danger" alert title="Non creato">{error}</InlineNote>}
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Tipo</legend>
            <RadioGroup value={kind} onValueChange={(v) => reset(v as TempKind)} className="sm:grid-cols-3" aria-label="Tipo di magazzino">
              {KINDS.map((k) => (
                <RadioCard key={k} value={k}>{k === "cantiere" ? "Cantiere" : WAREHOUSE_KIND[k].label}</RadioCard>
              ))}
            </RadioGroup>
          </fieldset>

          {kind === "furgone" && (
            <>
              <Field label="Mezzo (categoria Veicoli)" htmlFor="tw-eq" required hint={freeVehicles.length === 0 ? undefined : "Solo i veicoli non già collegati a un furgone aperto."}>
                {freeVehicles.length > 0 ? (
                  <Combobox id="tw-eq" value={equipmentId} onChange={chooseVehicle} options={freeVehicles.map((e) => ({ value: e.id, label: `${e.code} · ${e.name}`, keywords: [e.code, e.name] }))} placeholder="Scegli il veicolo" />
                ) : (
                  <p id="tw-eq" className="text-sm text-muted-foreground-strong">
                    Nessun veicolo libero. <Link className="font-medium text-navy underline" href="/attrezzature">Aggiungi un veicolo in Mezzi</Link>, poi torna qui.
                  </p>
                )}
              </Field>
              <Field label="Targa" htmlFor="tw-plate" required hint="Lettere e numeri, senza spazi (es. AB123CD).">
                <Input id="tw-plate" value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} maxLength={12} autoCapitalize="characters" className="font-mono" />
              </Field>
            </>
          )}

          {kind === "cantiere" && (
            <Field label="Cantiere" htmlFor="tw-site" required hint="Un solo magazzino aperto per cantiere. Si crea anche da solo al primo affidamento.">
              <Combobox id="tw-site" value={siteId} onChange={chooseSite} options={sitesWithoutWarehouse.map((s) => ({ value: s.id, label: s.name, keywords: [s.code] }))} placeholder="Scegli il cantiere" emptyText="Tutti i cantieri hanno già un magazzino" />
            </Field>
          )}
          {kind === "squadra" && (
            <Field label="Cantiere (facoltativo)" htmlFor="tw-site-opt" hint="Se la squadra lavora su un cantiere, il capocantiere di quel cantiere la vede.">
              <Combobox id="tw-site-opt" value={siteId} onChange={setSiteId} options={openSites.map((s) => ({ value: s.id, label: s.name, keywords: [s.code] }))} placeholder="Nessun cantiere" />
            </Field>
          )}

          <Field label="Responsabile" htmlFor="tw-resp" required>
            <Combobox id="tw-resp" value={responsibleId} onChange={setResponsibleId} options={people} placeholder="Scegli la persona" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_9rem]">
            <Field label="Nome" htmlFor="tw-name" required={kind !== "furgone"} hint={kind === "furgone" ? "Vuoto: «Furgone» e la targa." : undefined}>
              <Input id="tw-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={kind === "squadra" ? "Es. Squadra intonaci" : undefined} />
            </Field>
            <Field label="Codice" htmlFor="tw-code" required>
              <Input id="tw-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={20} className="font-mono" />
            </Field>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Annulla</Button>
          <Button onClick={() => void submit()} disabled={pending}>{pending ? "Creazione…" : "Crea"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
