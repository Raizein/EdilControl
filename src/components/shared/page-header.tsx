import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Testata di pagina: contesto (eyebrow o "indietro"), titolo, una riga di descrizione,
 * metadati (stato, codice) e azioni.
 *
 * Azioni: passale come figli diretti (Fragment, non un `<div>`), al massimo un'azione primaria e
 * una secondaria visibili; il resto va in `<MoreActions>` (⋯). Su smartphone le azioni stanno sotto
 * il titolo e si dividono la larghezza, tranne il pulsante ⋯ che resta quadrato.
 */
export function PageHeader({
  title,
  description,
  actions,
  back,
  meta,
  eyebrow,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
  meta?: React.ReactNode;
  /** Contesto sopra il titolo (es. area del menu o codice cantiere). */
  eyebrow?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-5 flex flex-col gap-3.5 md:mb-6 md:flex-row md:items-end md:justify-between md:gap-6", className)}>
      <div className="min-w-0">
        {back && (
          <Link
            href={back.href}
            className="-ml-1.5 mb-1 inline-flex min-h-10 items-center gap-1 rounded-md px-1.5 text-[0.8125rem] font-medium text-muted-foreground-strong outline-none hover:text-navy focus-visible:ring-2 focus-visible:ring-ring md:min-h-8"
          >
            <ChevronLeft className="size-4" aria-hidden />
            {back.label}
          </Link>
        )}
        {eyebrow && <p className="eyebrow mb-1.5 text-muted-foreground-strong">{eyebrow}</p>}
        <h1 className="text-[1.375rem] leading-7 font-semibold tracking-[-0.015em] text-balance text-navy md:text-[1.625rem] md:leading-8">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-sm text-pretty text-muted-foreground md:mt-1.5">{description}</p>}
        {meta && <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">{meta}</div>}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 max-sm:[&>*:not([data-more-actions])]:flex-1 md:max-w-[70%] md:shrink-0 md:justify-end">{actions}</div>
      )}
    </div>
  );
}
