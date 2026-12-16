"use client";

import { useState } from "react";
import { AlertTriangle, ArrowRight, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/shared/form-field";
import { InlineNote } from "@/components/shared/inline-note";
import { employeeLabel, equipmentLabel, isVehicleCategory, registerAssignment, siteLabel } from "@/features/equipment/assignments";
import { useActions, useCurrentUser, useDb } from "@/store/hooks";
import { appStore } from "@/store/app-store";
import { useOnline } from "@/hooks/use-online";
import { useOperationKey } from "@/hooks/use-operation-key";
import { visibleSiteIds } from "@/lib/permissions";
import { availabilityOf } from "@/lib/domain/people";
import type { Equipment } from "@/types/domain";

const NONE = "__none__";
const pick = (v: string) => (v === NONE ? null : v);

/**
 * Nuova assegnazione: responsabile, commessa e (solo per le attrezzature) il mezzo su cui viaggiano.
 * Ogni conferma diventa una riga numerata ASS-AAAA-NNN del registro; si invia solo online.
 */
export function EquipmentAssignDialog({ equipment, trigger }: { equipment: Equipment; trigger: React.ReactNode }) {
  const db = useDb();
  const user = useCurrentUser();
  const { runAsync, pending } = useActions();
  const online = useOnline();
  const offline = appStore.isRemote && !online;
  const [opKey, renewKey] = useOperationKey();
  const [open, setOpen] = useState(false);
  const [siteId, setSiteId] = useState<string>(equipment.siteId ?? NONE);
  const [responsibleId, setResponsibleId] = useState<string>(equipment.responsibleId ?? NONE);
  const [vehicleId, setVehicleId] = useState<string>(equipment.vehicleId ?? NONE);
  const [note, setNote] = useState("");

  const isMezzo = isVehicleCategory(equipment.category);
  const visible = user ? visibleSiteIds(db, user) : new Set<string>();
  const sites = db.sites.filter(
    (s) => !s.deletedAt && s.status !== "completato" && s.status !== "archiviato" && (visible === null || visible.has(s.id)),
  );
  const employees = db.employees.filter((e) => availabilityOf(e) !== "non_attivo");
  const vehicles = db.equipment.filter((e) => e.category === "veicoli" && e.active && e.id !== equipment.id && e.status !== "fuori_servizio");
  const unavailable = equipment.status === "manutenzione" || equipment.status === "fuori_servizio";
  // Il capocantiere non toglie dalla commessa: «Deposito» è solo del titolare.
  const canDepot = user?.role === "admin";

  const next = { responsibleId: pick(responsibleId), vehicleId: isMezzo ? null : pick(vehicleId), siteId: pick(siteId) };
  const changed =
    next.responsibleId !== equipment.responsibleId || next.vehicleId !== equipment.vehicleId || next.siteId !== equipment.siteId;

  const rows: { label: string; before: string; after: string }[] = [
    { label: "Responsabile", before: employeeLabel(db, equipment.responsibleId), after: employeeLabel(db, next.responsibleId) },
    ...(isMezzo ? [] : [{ label: "Mezzo", before: equipmentLabel(db, equipment.vehicleId), after: equipmentLabel(db, next.vehicleId) }]),
    { label: "Commessa", before: siteLabel(db, equipment.siteId), after: siteLabel(db, next.siteId) },
  ];

  const reset = () => {
    setSiteId(equipment.siteId ?? NONE);
    setResponsibleId(equipment.responsibleId ?? NONE);
    setVehicleId(equipment.vehicleId ?? NONE);
    setNote("");
  };

  const pickSite = (v: string) => {
    setSiteId(v);
    if (v === NONE) return;
    // Suggerisce come responsabile il capocantiere della commessa
    const foreman = db.sites.find((s) => s.id === v)?.foremanId;
    if (foreman && responsibleId === NONE) setResponsibleId(foreman);
  };

  const save = async () => {
    const res = await runAsync(
      registerAssignment,
      { equipmentId: equipment.id, ...next, note: note.trim(), operationKey: opKey },
      {
        success: (v) => `Assegnazione ${v.number} registrata`,
        duplicate: "Già registrata: nulla è stato registrato due volte.",
      },
    );
    if (res.ok) {
      renewKey();
      setOpen(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) reset();
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Nuova assegnazione</DialogTitle>
          <DialogDescription>
            {equipment.code} · {equipment.name}. Resta nel registro con un numero ASS: non si cancella, si annulla.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4">
          {offline && (
            <InlineNote tone="warning" icon={WifiOff} title="Serve la connessione">
              L&apos;assegnazione va subito al server e non si mette in coda. Riprova quando torna la rete.
            </InlineNote>
          )}
          {unavailable && (
            <p className="flex gap-2 rounded-md border border-warning/30 bg-warning-soft px-3 py-2.5 text-xs text-warning">
              <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
              È in manutenzione o fuori servizio: non si assegna a un&apos;altra commessa finché non torna disponibile.
            </p>
          )}
          <Field label="Commessa" htmlFor="eqa-site">
            <Select value={siteId} onValueChange={pickSite}>
              <SelectTrigger id="eqa-site" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {canDepot && <SelectItem value={NONE}>Deposito (nessuna commessa)</SelectItem>}
                {sites.map((s) => (
                  <SelectItem key={s.id} value={s.id} disabled={unavailable && s.id !== equipment.siteId}>{s.code} · {s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Responsabile" htmlFor="eqa-responsible">
            <Select value={responsibleId} onValueChange={setResponsibleId}>
              <SelectTrigger id="eqa-responsible" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Nessuno</SelectItem>
                {employees.map((e) => (
                  <SelectItem key={e.id} value={e.id}>{e.firstName} {e.lastName} · {e.jobTitle}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {!isMezzo && (
            <Field label="Mezzo" htmlFor="eqa-vehicle" hint="Il furgone su cui viaggia l'attrezzatura. Facoltativo.">
              <Select value={vehicleId} onValueChange={setVehicleId}>
                <SelectTrigger id="eqa-vehicle" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Nessun mezzo</SelectItem>
                  {vehicles.map((v) => (
                    <SelectItem key={v.id} value={v.id}>{equipmentLabel(db, v.id)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          <Field label="Note" htmlFor="eqa-note" hint="Facoltative, es. trasporto con bilico il 12/03.">
            <Textarea id="eqa-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </Field>
          <section aria-label="Prima e dopo" className="rounded-md border px-3 py-2 text-xs">
            <dl className="grid gap-1.5">
              {rows.map((r) => (
                <div key={r.label}>
                  <dt className="text-muted-foreground">{r.label}</dt>
                  <dd className="flex flex-wrap items-center gap-1 text-foreground">
                    <span className={r.before === r.after ? undefined : "text-muted-foreground line-through"}>{r.before || "—"}</span>
                    {r.before !== r.after && (
                      <>
                        <ArrowRight className="size-3 shrink-0" aria-label="diventa" />
                        <span className="font-medium">{r.after || "—"}</span>
                      </>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Chiudi</Button>
          <Button onClick={save} disabled={offline || pending || !changed}>
            {pending ? "Invio…" : "Registra assegnazione"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
