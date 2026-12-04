import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Contenitore standard delle sezioni: bordo sottile, intestazione compatta con titolo,
 * una riga di contesto e (facoltativo) il collegamento all'elenco completo.
 */
export function SectionCard({
  title,
  description,
  action,
  viewAll,
  children,
  className,
  contentClassName,
  id,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  /** Collegamento all'elenco completo ("Vedi tutto"), mostrato a destra del titolo. */
  viewAll?: { href: string; label?: string };
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
  id?: string;
}) {
  const headingId = id ? `${id}-titolo` : undefined;
  return (
    <section id={id} aria-labelledby={headingId} className={cn("min-w-0 rounded-lg border bg-card shadow-xs", className)}>
      {(title || action || viewAll) && (
        <header className="flex min-h-13 items-center justify-between gap-3 border-b px-4 py-3 md:px-5">
          <div className="min-w-0">
            {title && (
              <h2 id={headingId} className="text-[0.9375rem] leading-6 font-semibold text-navy">
                {title}
              </h2>
            )}
            {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
          </div>
          {(action || viewAll) && (
            <div className="-my-1 flex shrink-0 items-center gap-1">
              {action}
              {viewAll && <ViewAllLink href={viewAll.href} label={viewAll.label} />}
            </div>
          )}
        </header>
      )}
      <div className={cn("p-4 md:p-5", contentClassName)}>{children}</div>
    </section>
  );
}

/** "Vedi tutto →": area di tocco 40px su smartphone, compatto da tablet. */
export function ViewAllLink({ href, label = "Vedi tutto", className }: { href: string; label?: string; className?: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex min-h-10 items-center gap-0.5 rounded-md px-2 text-[0.8125rem] font-medium whitespace-nowrap text-muted-foreground-strong outline-none hover:bg-muted hover:text-navy focus-visible:ring-2 focus-visible:ring-ring md:min-h-8",
        className,
      )}
    >
      {label}
      <ChevronRight className="size-4" aria-hidden />
    </Link>
  );
}

/** Coppia etichetta/valore per le schede di dettaglio. */
export function InfoItem({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium break-words text-foreground">{children || "—"}</dd>
    </div>
  );
}
