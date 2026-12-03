import Link from "next/link";
import { Clock, Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import type { Tone } from "@/config/labels";
import { isAuthEnabled } from "@/config/env";

const BAR_TONE: Record<Tone, string> = {
  neutral: "bg-slate-400",
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  amber: "bg-amber",
  navy: "bg-navy",
};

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
      <div className={cn("h-full rounded-full transition-[width]", BAR_TONE[tone])} style={{ width: `${v}%` }} />
    </div>
  );
}

export function AccessDenied({ message }: { message?: string }) {
  return (
    <div className="mx-auto mt-10 max-w-md rounded-lg border bg-card p-6 text-center">
      <span className="mx-auto flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Lock className="size-5" />
      </span>
      <h1 className="mt-3 text-base font-semibold text-navy">Sezione non disponibile per questo ruolo</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {message ??
          (isAuthEnabled
            ? "Il tuo ruolo non ha i permessi per accedere a questa sezione."
            : "Il ruolo simulato non ha i permessi per accedere a questa sezione. Cambia ruolo dal selettore in alto per esplorarla.")}
      </p>
      <Button asChild variant="outline" className="mt-4">
        <Link href="/dashboard">Torna alla dashboard</Link>
      </Button>
    </div>
  );
}

export function NotFoundState({ what, backHref, backLabel }: { what: string; backHref: string; backLabel: string }) {
  return (
    <div className="mx-auto mt-10 max-w-md rounded-lg border bg-card p-6 text-center">
      <h1 className="text-base font-semibold text-navy">{what} non {what.endsWith("a") ? "trovata" : "trovato"}</h1>
      <p className="mt-1 text-sm text-muted-foreground">Il record potrebbe essere stato eliminato o non essere accessibile con il ruolo attuale.</p>
      <Button asChild variant="outline" className="mt-4">
        <Link href={backHref}>{backLabel}</Link>
      </Button>
    </div>
  );
}

/** Indicazione esplicita di funzionalità pianificata (non attiva). */
export function PlannedBadge({ className, label = "Pianificato" }: { className?: string; label?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded border border-dashed border-slate-300 px-1.5 py-0.5 text-xs font-medium text-muted-foreground", className)}>
      <Clock className="size-3" aria-hidden />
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
  return <span className={cn("rounded bg-amber-soft px-1.5 py-0.5 text-[0.65rem] font-semibold tracking-wide text-[#94600f] uppercase", className)}>Demo</span>;
}

export function Mono({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("font-mono text-[0.8rem] text-muted-foreground", className)}>{children}</span>;
}
