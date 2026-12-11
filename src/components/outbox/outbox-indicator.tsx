"use client";

import Link from "next/link";
import { CircleAlert, CloudUpload, KeyRound, LoaderCircle } from "lucide-react";
import { useOutbox } from "@/store/hooks";
import { cn } from "@/lib/utils";

export const OUTBOX_PATH = "/invii-in-attesa";

const pill = "inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/**
 * Intestazione: operazioni sul dispositivo non ancora confermate dal server.
 * Gialla «N in attesa di invio», rossa «N rifiutate» (e «richiede attenzione»), «Accedi di nuovo» se la sessione
 * è scaduta. Tutte portano alla pagina di dettaglio. Niente se la coda è vuota.
 */
export function OutboxIndicator() {
  const s = useOutbox();
  if (s.pending === 0 && s.rejected === 0 && !s.authRequired) return null;
  const red = s.rejected + s.attention;
  return (
    <div className="flex items-center gap-1" role="status" aria-live="polite">
      {s.authRequired && (
        <Link href={OUTBOX_PATH} className={cn(pill, "bg-danger-soft text-danger ring-danger/20")}>
          <KeyRound className="size-3.5" aria-hidden />
          <span className="hidden sm:inline">Accedi di nuovo per inviare</span>
          <span className="sm:hidden">Accedi</span>
        </Link>
      )}
      {s.pending - s.attention > 0 && (
        <Link href={OUTBOX_PATH} className={cn(pill, "bg-amber-soft text-amber-ink ring-amber/30")} aria-label={`${s.pending - s.attention} in attesa di invio`}>
          {s.sending ? <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> : <CloudUpload className="size-3.5" aria-hidden />}
          <span className="tabular">{s.pending - s.attention}</span>
          <span className="hidden sm:inline">in attesa di invio</span>
        </Link>
      )}
      {red > 0 && (
        <Link href={OUTBOX_PATH} className={cn(pill, "bg-danger-soft text-danger ring-danger/20")} aria-label={`${s.rejected} rifiutate${s.attention ? `, ${s.attention} da controllare` : ""}`}>
          <CircleAlert className="size-3.5" aria-hidden />
          <span className="tabular">{red}</span>
          <span className="hidden sm:inline">{s.rejected > 0 ? (s.rejected === 1 ? "rifiutata" : "rifiutate") : "da controllare"}</span>
        </Link>
      )}
    </div>
  );
}
