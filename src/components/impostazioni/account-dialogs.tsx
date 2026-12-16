"use client";

import { useState } from "react";
import { ShieldAlert, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/shared/form-field";
import { InlineNote } from "@/components/shared/inline-note";
import { ACCOUNT_ROLES, linkAccount, setProfileActive, setProfileRole } from "@/features/employees/accounts";
import { availabilityOf } from "@/lib/domain/people";
import { ROLE_LABELS } from "@/config/labels";
import { useActions, useDb } from "@/store/hooks";
import { appStore } from "@/store/app-store";
import { useOnline } from "@/hooks/use-online";
import { useOperationKey } from "@/hooks/use-operation-key";
import type { AppRole, DemoUser } from "@/types/domain";

const DUPLICATE = "Già registrato: nulla è stato registrato due volte.";

function useRemoteForm() {
  const { runAsync, pending } = useActions();
  const online = useOnline();
  const offline = appStore.isRemote && !online;
  const [opKey, renewKey] = useOperationKey();
  return { runAsync, pending, offline, opKey, renewKey };
}

function OfflineNote({ what }: { what: string }) {
  return (
    <InlineNote tone="warning" icon={WifiOff} title="Serve la connessione">
      {what} va subito al server e non si mette in coda. Riprova quando torna la rete.
    </InlineNote>
  );
}

function AdminConfirm({ checked, onChange, id }: { checked: boolean; onChange: (v: boolean) => void; id: string }) {
  return (
    <div className="rounded-md border border-warning/30 bg-warning-soft px-3 py-2.5 text-xs text-warning">
      <p className="flex gap-2 font-medium">
        <ShieldAlert className="mt-px size-3.5 shrink-0" aria-hidden />
        Il titolare vede tutti i dati, compresi costi e importi, e gestisce gli account.
      </p>
      <label htmlFor={id} className="mt-2 flex min-h-11 cursor-pointer items-center gap-2 text-foreground">
        <Checkbox id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} />
        Confermo: questa persona diventa titolare
      </label>
    </div>
  );
}

/**
 * «Collega account»: una persona del personale + l'e-mail di un account già creato in Supabase → Authentication.
 * Nessuna password dall'app.
 */
export function LinkAccountDialog({ trigger }: { trigger: React.ReactNode }) {
  const db = useDb();
  const { runAsync, pending, offline, opKey, renewKey } = useRemoteForm();
  const [open, setOpen] = useState(false);
  const [employeeId, setEmployeeId] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AppRole>("operaio");
  const [confirm, setConfirm] = useState(false);
  const linked = new Set(db.users.map((u) => u.employeeId).filter(Boolean));
  const people = db.employees
    .filter((e) => !linked.has(e.id) && availabilityOf(e) !== "non_attivo")
    .sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`));

  const pickEmployee = (id: string) => {
    setEmployeeId(id);
    const emp = db.employees.find((e) => e.id === id);
    if (emp?.email && !email) setEmail(emp.email);
  };
  const save = async () => {
    const res = await runAsync(linkAccount, { employeeId, email, role, confirmAdmin: role === "admin" && confirm, operationKey: opKey }, {
      success: `Account collegato (${ROLE_LABELS[role]})`,
      duplicate: DUPLICATE,
    });
    if (res.ok) {
      renewKey();
      setOpen(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setEmployeeId("");
          setEmail("");
          setRole("operaio");
          setConfirm(false);
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Collega account</DialogTitle>
          <DialogDescription>
            Crea prima l&apos;utente in Supabase → Authentication (con la sua password, che l&apos;app non vede), poi collegalo qui alla persona.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4">
          {offline && <OfflineNote what="Il collegamento" />}
          <Field label="Persona" htmlFor="acc-employee" hint={people.length === 0 ? "Tutte le persone attive hanno già un account." : undefined}>
            <Select value={employeeId} onValueChange={pickEmployee}>
              <SelectTrigger id="acc-employee" className="w-full"><SelectValue placeholder="Scegli dal personale" /></SelectTrigger>
              <SelectContent>
                {people.map((e) => (
                  <SelectItem key={e.id} value={e.id}>{e.lastName} {e.firstName} · {e.jobTitle}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="E-mail dell'account" htmlFor="acc-email" hint="La stessa usata in Authentication; maiuscole e minuscole non contano.">
            <Input id="acc-email" type="email" inputMode="email" autoComplete="off" value={email} onChange={(ev) => setEmail(ev.target.value)} />
          </Field>
          <Field label="Ruolo" htmlFor="acc-role">
            <Select value={role} onValueChange={(v) => { setRole(v as AppRole); setConfirm(false); }}>
              <SelectTrigger id="acc-role" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {ACCOUNT_ROLES.map((r) => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          {role === "admin" && <AdminConfirm id="acc-confirm" checked={confirm} onChange={setConfirm} />}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button onClick={save} disabled={pending || offline || !employeeId || !email.trim() || (role === "admin" && !confirm)}>Collega</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Cambio di ruolo e disattivazione/riattivazione di un account (mai il proprio). */
export function AccountManageDialog({ user, trigger }: { user: DemoUser; trigger: React.ReactNode }) {
  const role$ = useRemoteForm();
  const active$ = useRemoteForm();
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<AppRole>(user.role);
  const [confirm, setConfirm] = useState(false);
  const active = user.active !== false;
  const offline = role$.offline;
  const pending = role$.pending || active$.pending;

  const saveRole = async () => {
    const res = await role$.runAsync(setProfileRole, { profileId: user.id, role, confirmAdmin: role === "admin" && confirm, operationKey: role$.opKey }, {
      success: `Ruolo di ${user.fullName}: ${ROLE_LABELS[role]}`,
      duplicate: DUPLICATE,
    });
    if (res.ok) {
      role$.renewKey();
      setOpen(false);
    }
  };
  const toggleActive = async () => {
    const res = await active$.runAsync(setProfileActive, { profileId: user.id, active: !active, operationKey: active$.opKey }, {
      success: active ? `Account di ${user.fullName} disattivato` : `Account di ${user.fullName} riattivato`,
      duplicate: DUPLICATE,
    });
    if (res.ok) {
      active$.renewKey();
      setOpen(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setRole(user.role);
          setConfirm(false);
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Account di {user.fullName}</DialogTitle>
          <DialogDescription>{user.email}. Resta sempre almeno un titolare attivo; il tuo account lo gestisce un altro titolare.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4">
          {offline && <OfflineNote what="La modifica" />}
          <Field label="Ruolo" htmlFor={`role-${user.id}`}>
            <Select value={role} onValueChange={(v) => { setRole(v as AppRole); setConfirm(false); }}>
              <SelectTrigger id={`role-${user.id}`} className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {ACCOUNT_ROLES.map((r) => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          {role === "admin" && user.role !== "admin" && <AdminConfirm id={`confirm-${user.id}`} checked={confirm} onChange={setConfirm} />}
          <Button onClick={saveRole} disabled={pending || offline || role === user.role || (role === "admin" && !confirm)}>Salva ruolo</Button>
          <div className="border-t pt-4">
            <p className="text-sm font-medium">{active ? "Disattiva l'account" : "Riattiva l'account"}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {active ? "La persona non entra più; profilo e storico restano. L'account in Authentication non viene toccato." : "La persona torna a entrare con il suo ruolo."}
            </p>
            <Button variant="outline" className="mt-2 w-full" onClick={toggleActive} disabled={pending || offline}>
              {active ? "Disattiva" : "Riattiva"}
            </Button>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Chiudi</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
