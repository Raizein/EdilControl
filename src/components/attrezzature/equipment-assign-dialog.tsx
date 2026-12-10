"use client";

import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/shared/form-field";
import { assignEquipment } from "@/features/misc/service";
import { useActions, useDb } from "@/store/hooks";
import type { Equipment } from "@/types/domain";
import { availabilityOf } from "@/lib/domain/people";

const NONE = "__none__";

/** Assegnazione / trasferimento tra cantieri, con storico. */
export function EquipmentAssignDialog({ equipment, trigger }: { equipment: Equipment; trigger: React.ReactNode }) {
  const db = useDb();
  const { run } = useActions();
  const [open, setOpen] = useState(false);
  const [siteId, setSiteId] = useState<string>(equipment.siteId ?? NONE);
  const [responsibleId, setResponsibleId] = useState<string>(equipment.responsibleId ?? NONE);
  const [note, setNote] = useState("");

  const sites = db.sites.filter((s) => !s.deletedAt && s.status !== "completato" && s.status !== "archiviato");
  const employees = db.employees.filter((e) => availabilityOf(e) !== "non_attivo");
  const unavailable = equipment.status === "manutenzione" || equipment.status === "fuori_servizio";
  const current = db.sites.find((s) => s.id === equipment.siteId);

  const pickSite = (v: string) => {
    setSiteId(v);
    if (v === NONE) return;
    // Suggerisce come responsabile il capocantiere del cantiere di destinazione
    const foreman = db.sites.find((s) => s.id === v)?.foremanId;
    if (foreman && responsibleId === NONE) setResponsibleId(foreman);
  };

  const save = () => {
    const target = siteId === NONE ? null : siteId;
    const res = run(
      assignEquipment,
      { id: equipment.id, siteId: target, responsibleId: target && responsibleId !== NONE ? responsibleId : null, note: note.trim() },
      { success: target ? `${equipment.code}: ora è in ${db.sites.find((s) => s.id === target)?.name}` : `${equipment.code}: rientro in deposito registrato` },
    );
    if (res.ok) setOpen(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setSiteId(equipment.siteId ?? NONE);
          setResponsibleId(equipment.responsibleId ?? NONE);
          setNote("");
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Assegna / trasferisci</DialogTitle>
          <DialogDescription>
            {equipment.code} · {equipment.name} · attualmente {current ? `su ${current.name}` : "in deposito"}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4">
          {unavailable && (
            <p className="flex gap-2 rounded-md border border-warning/30 bg-warning-soft px-3 py-2.5 text-xs text-warning">
              <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
              L&apos;attrezzatura è in manutenzione o fuori servizio: può solo rientrare in deposito finché non torna disponibile.
            </p>
          )}
          <Field label="Destinazione" htmlFor="eqa-site">
            <Select value={siteId} onValueChange={pickSite}>
              <SelectTrigger id="eqa-site" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Deposito (nessun cantiere)</SelectItem>
                {sites.map((s) => (
                  <SelectItem key={s.id} value={s.id} disabled={unavailable}>{s.code} · {s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {siteId !== NONE && (
            <Field label="Responsabile in cantiere" htmlFor="eqa-responsible">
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
          )}
          <Field label="Nota" hint="Facoltativa, es. trasporto con bilico il 12/03.">
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button onClick={save}>Conferma</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
