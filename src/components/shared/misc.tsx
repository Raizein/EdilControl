import Link from "next/link";
import { Clock, FileQuestion, Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import type { Tone } from "@/config/labels";
import { isAuthEnabled } from "@/config/env";
import { TONE_DOT } from "./status-badge";
import { StateCard } from "./state-card";

/** Barra di avanzamento sottile con tono semantico. */
export function ProgressBar({ value, tone = "navy", className, label }: { value: number; tone?: Tone; className?: string; label?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}
      role="progressbar"
      aria-valuenow={Math.round(v)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
    >
      <div className={cn("h-full rounded-full transition-[width] motion-reduce:transition-none", TONE_DOT[tone])} style={{ width: `${v}%` }} />
    </div>
  );
}

/** `title`: per i blocchi che non dipendono dal ruolo (documento già inviato, ordine non più in bozza…). */
export function AccessDenied({ message, title = "Sezione non disponibile per questo ruolo" }: { message?: string; title?: string }) {
  return (
    <StateCard
      as="h1"
      icon={Lock}
      title={title}
      description={
        message ??
        (isAuthEnabled
          ? "Il tuo ruolo non ha accesso a questa sezione. Se ti serve, chiedi al titolare."
          : "Il ruolo simulato non ha accesso a questa sezione. Per vederla, cambia ruolo dal menu in alto a destra.")
      }
      action={
        <Button asChild variant="outline">
          <Link href="/dashboard">Torna alla home</Link>
        </Button>
      }
    />
  );
}

/**
 * Elemento non trovato. `gender` concorda il participio ("Attività non trovata", "Cantiere non trovato");
 * se manca si deduce dalla desinenza del nome.
 */
export function NotFoundState({ what, gender, backHref, backLabel }: { what: string; gender?: "f" | "m"; backHref: string; backLabel: string }) {
  const feminine = (gender ?? (/(a|à|ione)$/i.test(what) ? "f" : "m")) === "f";
  return (
    <StateCard
      as="h1"
      icon={FileQuestion}
      title={`${what} non ${feminine ? "trovata" : "trovato"}`}
      description={`Potrebbe essere ${feminine ? "stata eliminata" : "stato eliminato"} oppure non essere visibile con il tuo ruolo.`}
      action={
        <Button asChild variant="outline">
          <Link href={backHref}>{backLabel}</Link>
        </Button>
      }
    />
  );
}

/** Indicazione esplicita di funzionalità pianificata (non attiva). */
export function PlannedBadge({ className, label = "In arrivo" }: { className?: string; label?: string }) {
  return (
    <span className={cn("inline-flex h-6 items-center gap-1 rounded border border-dashed border-input px-2 text-xs font-medium text-muted-foreground", className)}>
      <Clock className="size-3.5" aria-hidden />
      {label}
    </span>
  );
}

export function PlannedNotice({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-lg border border-dashed bg-muted/30 p-4", className)}>
      <div className="flex items-center gap-2">
        <PlannedBadge />
        <p className="text-sm font-semibold text-navy">{title}</p>
      </div>
      <div className="mt-1.5 text-sm text-muted-foreground">{children}</div>
    </div>
  );
}

/** Piccola etichetta "dimostrativo" per dati inventati. */
export function DemoTag({ className }: { className?: string }) {
  return <span className={cn("rounded bg-amber-soft px-1.5 py-0.5 text-xs font-semibold tracking-wide text-amber-ink uppercase", className)}>Demo</span>;
}

/** Codici (cantiere, documento, codice articolo): monospazio discreto, mai l'informazione principale. */
export function Mono({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("font-mono text-[0.8125rem] text-muted-foreground", className)}>{children}</span>;
}
