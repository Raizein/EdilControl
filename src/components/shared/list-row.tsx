import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** Elenco di righe separate da un filetto (dentro SectionCard con `contentClassName="p-0"`). */
export function ListGroup({ children, className, label }: { children: React.ReactNode; className?: string; label?: string }) {
  return (
    <ul className={cn("divide-y", className)} aria-label={label}>
      {children}
    </ul>
  );
}

/**
 * Riga di elenco: titolo, una riga di contesto, elemento a destra (stato, quantità).
 * Con `href` tutta la riga è cliccabile (area ≥ 56px) e mostra la freccia di apertura.
 * `leading` è facoltativo: usalo per uno stato (icona colorata), non come decorazione.
 */
export function ListRow({
  href,
  title,
  meta,
  leading,
  trailing,
  className,
  metaClassName,
  children,
}: {
  href?: string;
  title: React.ReactNode;
  meta?: React.ReactNode;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  className?: string;
  metaClassName?: string;
  /** Contenuto aggiuntivo sotto il titolo (es. barra di avanzamento). */
  children?: React.ReactNode;
}) {
  const inner = (
    <>
      {leading && <span className="flex shrink-0 items-center self-start pt-0.5">{leading}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-foreground">{title}</span>
        {meta && <span className={cn("mt-0.5 block truncate text-xs text-muted-foreground", metaClassName)}>{meta}</span>}
        {children}
      </span>
      {trailing && <span className="flex shrink-0 items-center gap-2">{trailing}</span>}
      {href && <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" aria-hidden />}
    </>
  );
  const base = "flex min-h-14 items-center gap-3 px-4 py-2.5 md:px-5";
  return (
    <li className={className}>
      {href ? (
        <Link
          href={href}
          className={cn(
            base,
            "outline-none hover:bg-muted/40 focus-visible:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring active:bg-muted/60",
          )}
        >
          {inner}
        </Link>
      ) : (
        <div className={base}>{inner}</div>
      )}
    </li>
  );
}
