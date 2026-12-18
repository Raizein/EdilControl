"use client";

import { useState } from "react";
import { Lock, UserRoundCog, UsersRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field } from "@/components/shared/form-field";
import { Combobox } from "@/components/shared/combobox";
import { InlineNote } from "@/components/shared/inline-note";
import { addWarehouseMember, closeWarehouse, removeWarehouseMember, setWarehouseResponsible } from "@/features/inventory/warehouses";
import { residualLines } from "@/features/inventory/temporary";
import { availabilityOf } from "@/lib/domain/people";
import { employeeName } from "@/lib/domain/core";
import type { StockIndex } from "@/lib/domain/inventory";
import { useActions, useDb } from "@/store/hooks";
import { formatQty } from "@/lib/utils/format";
import type { Warehouse } from "@/types/domain";

/** Cambio responsabile (titolare): non sposta merce, resta nello storico (audit). */
export function ResponsibleDialog({ warehouse }: { warehouse: Warehouse }) {
  const db = useDb();
  const { runAsync, pending } = useActions();
  const [open, setOpen] = useState(false);
  const [employeeId, setEmployeeId] = useState<string | null>(warehouse.responsibleEmployeeId);
  const [error, setError] = useState<string | null>(null);
  const people = db.employees
    .filter((e) => availabilityOf(e) !== "non_attivo")
    .map((e) => ({ value: e.id, label: `${e.firstName} ${e.lastName}`, description: e.jobTitle }))
    .sort((a, b) => a.label.localeCompare(b.label, "it"));

  const submit = async () => {
    const res = await runAsync(setWarehouseResponsible, { id: warehouse.id, employeeId }, { success: `Responsabile di ${warehouse.name} aggiornato` });
    if (res.ok) setOpen(false);
    else setError(res.error);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setEmployeeId(warehouse.responsibleEmployeeId);
          setError(null);
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline"><UserRoundCog /> Cambia responsabile</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cambia responsabile</DialogTitle>
          <DialogDescription>
            Ora: {employeeName(db, warehouse.responsibleEmployeeId)}. La merce non si sposta: da adesso il materiale di {warehouse.name} è a carico della nuova persona. Il cambio resta nello storico.
          </DialogDescription>
        </DialogHeader>
        {error && <InlineNote tone="danger" alert title="Non salvato">{error}</InlineNote>}
        <Field label="Nuovo responsabile" htmlFor="rs-emp" required>
          <Combobox id="rs-emp" value={employeeId} onChange={setEmployeeId} options={people} placeholder="Scegli la persona" />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Annulla</Button>
          <Button onClick={() => void submit()} disabled={pending || !employeeId || employeeId === warehouse.responsibleEmployeeId}>{pending ? "Salvataggio…" : "Salva"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Chiusura (titolare): solo a giacenza zero. Se è rimasto materiale lo elenca e propone il rientro di tutto.
 */
export function CloseWarehouseDialog({ warehouse, index, onReturnAll }: { warehouse: Warehouse; index: StockIndex; onReturnAll: () => void }) {
  const db = useDb();
  const { runAsync, pending } = useActions();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = residualLines(db, index, warehouse.id);

  const submit = async () => {
    const res = await runAsync(closeWarehouse, { id: warehouse.id }, { success: `${warehouse.name} chiuso` });
    if (res.ok) setOpen(false);
    else setError(res.error);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setError(null);
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline"><Lock /> Chiudi</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Chiudi {warehouse.name}</DialogTitle>
          <DialogDescription>Un magazzino si chiude solo quando è vuoto. Lo storico resta consultabile.</DialogDescription>
        </DialogHeader>
        {error && <InlineNote tone="danger" alert title="Non chiuso">{error}</InlineNote>}
        {left.length > 0 ? (
          <>
            <InlineNote tone="warning" title={`Contiene ancora ${left.length} ${left.length === 1 ? "articolo" : "articoli"}`}>
              Riporta il materiale in un magazzino fisso con un rientro (o registra una conta con le differenze), poi chiudi.
            </InlineNote>
            <ul className="divide-y rounded-md border text-sm">
              {left.map((l) => {
                const p = db.products.find((x) => x.id === l.productId);
                return (
                  <li key={l.productId} className="flex justify-between gap-3 px-3 py-1.5">
                    <span className="min-w-0 break-words">{p?.name ?? "Articolo"}</span>
                    <span className="tabular shrink-0 font-medium">{p ? formatQty(l.quantity, p.unit) : l.quantity}</span>
                  </li>
                );
              })}
            </ul>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
              <Button
                onClick={() => {
                  setOpen(false);
                  onReturnAll();
                }}
              >
                Fai il rientro di tutto
              </Button>
            </DialogFooter>
          </>
        ) : (
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Annulla</Button>
            <Button onClick={() => void submit()} disabled={pending}>{pending ? "Chiusura…" : "Chiudi il magazzino"}</Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Membri di un furgone o di una squadra (0030): persone che ci lavorano oltre al responsabile e possono scaricarne
 * il materiale. Li modifica il titolare, o il capocantiere se il magazzino sta su un suo cantiere.
 */
export function MembersDialog({ warehouse }: { warehouse: Warehouse }) {
  const db = useDb();
  const { runAsync, pending } = useActions();
  const [open, setOpen] = useState(false);
  const [employeeId, setEmployeeId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const members = warehouse.memberEmployeeIds ?? [];
  const people = db.employees
    .filter((e) => availabilityOf(e) !== "non_attivo" && e.id !== warehouse.responsibleEmployeeId && !members.includes(e.id))
    .map((e) => ({ value: e.id, label: `${e.firstName} ${e.lastName}`, description: e.jobTitle }))
    .sort((a, b) => a.label.localeCompare(b.label, "it"));

  const add = async () => {
    if (!employeeId) return;
    setError(null);
    const res = await runAsync(addWarehouseMember, { id: warehouse.id, employeeId }, { success: `${employeeName(db, employeeId)} aggiunto a ${warehouse.name}` });
    if (res.ok) setEmployeeId(null);
    else setError(res.error);
  };
  const remove = async (id: string) => {
    setError(null);
    const res = await runAsync(removeWarehouseMember, { id: warehouse.id, employeeId: id }, { success: `${employeeName(db, id)} tolto da ${warehouse.name}` });
    if (!res.ok) setError(res.error);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (o) { setEmployeeId(null); setError(null); } setOpen(o); }}>
      <DialogTrigger asChild>
        <Button variant="outline"><UsersRound /> Membri</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Membri di {warehouse.name}</DialogTitle>
          <DialogDescription>
            Chi lavora su {warehouse.name} oltre al responsabile ({employeeName(db, warehouse.responsibleEmployeeId)}). I membri vedono questo magazzino e ne scaricano il materiale nei rapportini.
          </DialogDescription>
        </DialogHeader>
        {error && <InlineNote tone="danger" alert title="Non salvato">{error}</InlineNote>}
        {members.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nessun membro.</p>
        ) : (
          <ul className="divide-y rounded-md border" aria-label={`Membri di ${warehouse.name}`}>
            {members.map((id) => (
              <li key={id} className="flex min-h-11 items-center justify-between gap-2 px-3 py-1.5 text-sm">
                <span>{employeeName(db, id)}</span>
                <Button variant="ghost" size="sm" onClick={() => void remove(id)} disabled={pending} aria-label={`Togli ${employeeName(db, id)}`}>
                  <X /> Togli
                </Button>
              </li>
            ))}
          </ul>
        )}
        <Field label="Aggiungi una persona" htmlFor="mb-emp">
          <Combobox id="mb-emp" value={employeeId} onChange={setEmployeeId} options={people} placeholder="Scegli la persona" />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Chiudi</Button>
          <Button onClick={() => void add()} disabled={pending || !employeeId}>{pending ? "Salvataggio…" : "Aggiungi"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
