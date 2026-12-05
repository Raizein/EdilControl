"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/shared/form-field";
import { assignEmployee } from "@/features/employees/service";
import { useActions, useDb } from "@/store/hooks";
import type { Employee } from "@/types/domain";

const NONE = "__none__";

/** Assegnazione / trasferimento del dipendente: chiude l'assegnazione precedente nello storico. */
export function EmployeeAssignDialog({ employee, trigger }: { employee: Employee; trigger: React.ReactNode }) {
  const db = useDb();
  const { run } = useActions();
  const [open, setOpen] = useState(false);
  const [siteId, setSiteId] = useState<string>(employee.siteId ?? NONE);
  const [note, setNote] = useState("");
  const sites = db.sites.filter((s) => !s.deletedAt && s.status !== "completato" && s.status !== "archiviato");
  const current = db.sites.find((s) => s.id === employee.siteId);

  const save = () => {
    const target = siteId === NONE ? null : siteId;
    const targetName = target ? db.sites.find((s) => s.id === target)?.name : null;
    const res = run(
      assignEmployee,
      { employeeId: employee.id, siteId: target, note },
      { success: targetName ? `${employee.firstName} ${employee.lastName}: assegnazione a ${targetName} registrata` : `${employee.firstName} ${employee.lastName}: assegnazione al cantiere chiusa` },
    );
    if (res.ok) setOpen(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setSiteId(employee.siteId ?? NONE);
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
            {employee.firstName} {employee.lastName} · attualmente {current ? `su ${current.name}` : "non assegnato"}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4">
          <Field label="Nuovo cantiere" htmlFor="assign-site">
            <Select value={siteId} onValueChange={setSiteId}>
              <SelectTrigger id="assign-site" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Nessun cantiere (disponibile)</SelectItem>
                {sites.map((s) => (
                  <SelectItem key={s.id} value={s.id}>{s.code} · {s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Nota" hint="Facoltativa, es. motivo del trasferimento.">
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button onClick={save} disabled={(siteId === NONE ? null : siteId) === employee.siteId}>Conferma</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
