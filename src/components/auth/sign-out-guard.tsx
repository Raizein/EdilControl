"use client";

import { useState, type FormEvent } from "react";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { appStore } from "@/store/app-store";
import { signOut } from "@/lib/auth/actions";

/**
 * Uscita dall'account con operazioni non ancora inviate: chiede conferma. La coda NON si cancella:
 * resta sul dispositivo e parte al prossimo accesso con lo stesso utente.
 *
 * Uso: `<form action={signOut} onSubmit={guard.onSubmit}>` e `{guard.dialog}` fuori da menu che si chiudono.
 */
export function useSignOutGuard() {
  const [open, setOpen] = useState(false);
  const s = appStore.getOutboxState();
  const count = s.pending + s.rejected;

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    const st = appStore.getOutboxState();
    if (st.pending + st.rejected === 0) return;
    e.preventDefault();
    setOpen(true);
  };

  const dialog = (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      title="Ci sono operazioni non ancora inviate"
      description={
        <>
          {count === 1 ? "1 operazione non ancora inviata resta" : `${count} operazioni non ancora inviate restano`} su questo dispositivo e{" "}
          {count === 1 ? "partirà" : "partiranno"} al prossimo accesso con il tuo utente. Finché non arrivano al server non risultano registrate.
        </>
      }
      confirmLabel="Esci comunque"
      cancelLabel="Resta"
      // Il modulo può non esistere più (menu chiuso): si chiama direttamente l'azione di uscita.
      onConfirm={async () => {
        await signOut();
      }}
    />
  );

  return { onSubmit, dialog };
}
