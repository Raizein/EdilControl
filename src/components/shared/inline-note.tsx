import type { LucideIcon } from "lucide-react";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Tone } from "@/config/labels";
import { TONE_CLASSES, TONE_TEXT } from "./status-badge";

/**
 * Avviso in pagina (spiegazioni, esiti, correzioni richieste). Tono tenue, icona + testo:
 * mai solo colore. `alert` lo annuncia ai lettori di schermo (errori ed esiti importanti).
 */
export function InlineNote({
  tone = "info",
  title,
  children,
  icon: Icon = Info,
  action,
  alert,
  className,
}: {
  tone?: Tone;
  title?: React.ReactNode;
  children?: React.ReactNode;
  icon?: LucideIcon;
  action?: React.ReactNode;
  alert?: boolean;
  className?: string;
}) {
  return (
    <div
      role={alert ? "alert" : undefined}
      className={cn("flex gap-3 rounded-lg px-4 py-3 text-sm ring-1 ring-inset", TONE_CLASSES[tone], "text-foreground", className)}
    >
      <Icon className={cn("mt-0.5 size-4 shrink-0", TONE_TEXT[tone])} aria-hidden />
      <div className="min-w-0 flex-1">
        {title && <p className={cn("font-semibold", TONE_TEXT[tone])}>{title}</p>}
        {children && <div className={cn(title && "mt-0.5", "text-foreground/90")}>{children}</div>}
        {action && <div className="mt-2.5 flex flex-wrap gap-2">{action}</div>}
      </div>
    </div>
  );
}
