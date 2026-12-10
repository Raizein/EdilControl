import type { LucideIcon } from "lucide-react";
import { Inbox } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Stato di pagina o sezione (vuoto, accesso negato, non trovato, errore): icona sobria,
 * titolo che dice cosa succede, frase che dice cosa fare, al massimo un'azione.
 * `tone="danger"` per gli errori: il messaggio è annunciato (`role="alert"`).
 */
export function StateCard({
  icon: Icon = Inbox,
  title,
  description,
  action,
  tone = "neutral",
  as: Heading = "h2",
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  tone?: "neutral" | "danger";
  as?: "h1" | "h2" | "h3" | "p";
  className?: string;
}) {
  return (
    <div
      role={tone === "danger" ? "alert" : undefined}
      className={cn(
        "mx-auto mt-6 max-w-md rounded-lg border bg-card shadow-xs px-6 py-8 text-center md:mt-10",
        tone === "danger" && "border-danger/30",
        className,
      )}
    >
      <span
        className={cn(
          "mx-auto flex size-11 items-center justify-center rounded-lg",
          tone === "danger" ? "bg-danger-soft text-danger" : "bg-muted text-muted-foreground",
        )}
      >
        <Icon className="size-5" aria-hidden />
      </span>
      <Heading className="mt-3 text-base font-semibold text-navy">{title}</Heading>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}
