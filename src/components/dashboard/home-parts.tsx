import { useId } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { CheckCircle2, ChevronRight } from "lucide-react";
import type { Activity, ISODate } from "@/types/domain";
import type { LabelDef } from "@/config/labels";
import { isPastDate } from "@/lib/utils/dates";
import { cn } from "@/lib/utils";

/**
 * Elementi condivisi dalle tre home (titolare, capocantiere, operaio).
 * Nessun calcolo nuovo: solo come presentare dati e stati già presenti nel gestionale.
 */

export function greeting(now: Date): string {
  const h = now.getHours();
  return h < 13 ? "Buongiorno" : h < 18 ? "Buon pomeriggio" : "Buonasera";
}

export function firstName(fullName: string): string {
  return fullName.split(" ")[0] ?? fullName;
}

/** «1 attività» / «3 attività», «1 richiesta» / «2 richieste». */
export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * Collocazione nel tempo di un'attività non completata, secondo il glossario:
 * - `in_ritardo`: scadenza superata e lavoro non completato;
 * - `oggi`: già iniziata (o in corso) e con scadenza da oggi in poi;
 * - `in_programma`: inizio previsto nei prossimi giorni.
 * Lo stato «Bloccata» è un'informazione in più, non un tempo: si mostra con il proprio badge.
 */
export type ActivityTiming = "in_ritardo" | "oggi" | "in_programma";

export function activityTiming(a: Pick<Activity, "status" | "startDate" | "dueDate">, today: ISODate, now: Date): ActivityTiming {
  if (isPastDate(a.dueDate, now)) return "in_ritardo";
  if (a.status === "in_corso" || a.startDate <= today) return "oggi";
  return "in_programma";
}

export const TIMING: Record<ActivityTiming, LabelDef> = {
  in_ritardo: { label: "In ritardo", tone: "danger" },
  oggi: { label: "Oggi", tone: "info" },
  in_programma: { label: "In programma", tone: "neutral" },
};

/** Testo secondario della home: 13 px su telefono (si legge in cantiere), 12 px da tablet. */
export const SECONDARY = "text-[0.8125rem] leading-5 text-muted-foreground-strong sm:text-xs sm:leading-4 sm:text-muted-foreground";

/**
 * Anteprime: quante righe per gruppo su telefono e da tablet in su. Il resto si apre
 * dall'elenco completo con {@link PreviewMore}, sempre visibile quando qualcosa è nascosto.
 */
export const PREVIEW = { phone: 2, wide: 3 } as const;

/** Classe per la riga `i` di un'anteprima: oltre il limite del telefono si nasconde solo lì. */
export function previewRowClass(i: number, phone: number = PREVIEW.phone): string | undefined {
  return i >= phone ? "max-sm:hidden" : undefined;
}

/**
 * Titolo di un gruppo dentro un riquadro (es. «In ritardo» con il numero accanto).
 * Il colore accompagna sempre il testo, mai da solo.
 */
export function GroupHeading({
  children,
  count,
  tone = "neutral",
  action,
  id,
}: {
  children: React.ReactNode;
  count?: number;
  tone?: "neutral" | "danger" | "warning" | "info";
  action?: React.ReactNode;
  id?: string;
}) {
  return (
    <div className="flex min-h-10 items-center justify-between gap-2 border-b bg-surface-subtle px-4 py-2 md:px-5">
      <h3
        id={id}
        className={cn(
          "flex items-center gap-2 text-[0.8125rem] leading-5 font-semibold",
          tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : tone === "info" ? "text-info" : "text-navy",
        )}
      >
        {children}
        {count !== undefined && <span className="sr-only">: </span>}
        {count !== undefined && (
          <span className="tabular inline-flex min-w-6 justify-center rounded-full border bg-card px-1.5 text-xs leading-5 font-semibold text-foreground">{count}</span>
        )}
      </h3>
      {action}
    </div>
  );
}

/** Collegamento all'elenco completo in fondo a un gruppo. */
export function MoreLink({ href, label, className }: { href: string; label: string; className?: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "flex min-h-12 items-center justify-between gap-2 border-t px-4 text-sm font-medium text-navy outline-none hover:bg-muted/40 focus-visible:bg-muted/60 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring md:px-5 sm:min-h-11 sm:text-[0.8125rem]",
        className,
      )}
    >
      <span className="underline decoration-navy/30 underline-offset-4">{label}</span>
      <ChevronRight className="size-4 shrink-0" aria-hidden />
    </Link>
  );
}

/**
 * «Tutte le … (n)» per un gruppo in anteprima: compare su telefono quando il gruppo supera
 * le righe del telefono, da tablet in su quando supera quelle larghe.
 */
export function PreviewMore({ href, label, count, phone = PREVIEW.phone, wide = PREVIEW.wide }: { href: string; label: string; count: number; phone?: number; wide?: number }) {
  if (count <= phone) return null;
  return <MoreLink href={href} label={`${label} (${count})`} className={count <= wide ? "sm:hidden" : undefined} />;
}

/** Riga «tutto in regola» dentro un riquadro: un'icona di conferma e una frase. */
export function AllClear({ title, hint, icon: Icon = CheckCircle2 }: { title: string; hint?: string; icon?: LucideIcon }) {
  return (
    <div className="flex items-start gap-3 px-4 py-4 md:px-5">
      <Icon className="mt-0.5 size-5 shrink-0 text-success" aria-hidden />
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{title}</p>
        {hint && <p className={cn("mt-0.5", SECONDARY)}>{hint}</p>}
      </div>
    </div>
  );
}

/**
 * Riga di elenco della home. Come `ListRow`, ma pensata per il telefono:
 * titolo e contesto vanno a capo per intero invece di essere tagliati, così codici, date,
 * nomi di cantiere e prodotti restano sempre leggibili; il contesto è a 13 px.
 */
export function HomeRow({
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
  children?: React.ReactNode;
}) {
  const inner = (
    <>
      {leading && <span className="flex shrink-0 items-center self-start pt-0.5">{leading}</span>}
      <span className="min-w-0 flex-1">
        <span className="block text-sm leading-5 font-medium break-words text-foreground">{title}</span>
        {meta && <span className={cn("mt-0.5 block break-words", SECONDARY, metaClassName)}>{meta}</span>}
        {children}
      </span>
      {trailing && <span className="flex shrink-0 items-center gap-2 self-start pt-0.5">{trailing}</span>}
      {href && <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
    </>
  );
  const base = "flex min-h-14 items-center gap-3 px-4 py-3 md:px-5";
  return (
    <li className={className}>
      {href ? (
        <Link
          href={href}
          className={cn(base, "outline-none hover:bg-muted/40 focus-visible:bg-muted/60 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring active:bg-muted/60")}
        >
          {inner}
        </Link>
      ) : (
        <div className={base}>{inner}</div>
      )}
    </li>
  );
}

/** Prefisso letto solo dagli screen reader prima di un badge («Priorità», «Gravità»): «Alta» da solo non dice di cosa. */
export function SrPrefix({ children }: { children: React.ReactNode }) {
  return <span className="sr-only">{children} </span>;
}

/** Un codice (RIC-…, RAP-…) o una data che non deve mai spezzarsi a metà. */
export function Code({ children }: { children: React.ReactNode }) {
  return <span className="tabular whitespace-nowrap">{children}</span>;
}

/**
 * Riquadro della home: come `SectionCard`, con testo di contesto leggibile su telefono e
 * collegamento all'elenco completo dal nome esplicito (non solo «Tutte»).
 */
export function HomeCard({
  id,
  title,
  description,
  viewAll,
  children,
  className,
  bodyClassName = "p-0 divide-y",
  descriptionOnPhone = true,
}: {
  id?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Di base senza margini, con un filetto tra i gruppi. */
  bodyClassName?: string;
  /** `false` per le descrizioni che spiegano soltanto: su telefono si risparmia una riga. */
  descriptionOnPhone?: boolean;
  viewAll?: { href: string; label: string; srLabel?: string };
  children: React.ReactNode;
  className?: string;
}) {
  const autoId = useId();
  const headingId = id ? `${id}-titolo` : `${autoId}-titolo`;
  return (
    <section id={id} aria-labelledby={headingId} className={cn("min-w-0 rounded-lg border bg-card shadow-xs", className)}>
      <header className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-3 md:px-5">
        <div className="min-w-0">
          <h2 id={headingId} className="text-base leading-6 font-semibold text-navy sm:text-[0.9375rem]">
            {title}
          </h2>
          {description && <p className={cn("mt-0.5", SECONDARY, !descriptionOnPhone && "max-sm:hidden")}>{description}</p>}
        </div>
        {viewAll && (
          <Link
            href={viewAll.href}
            className="-mr-2 -mt-1 inline-flex min-h-11 shrink-0 items-center gap-0.5 rounded-md px-2 text-[0.8125rem] font-medium whitespace-nowrap text-navy outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9"
          >
            {viewAll.label}
            {viewAll.srLabel && <span className="sr-only">, {viewAll.srLabel}</span>}
            <ChevronRight className="size-4" aria-hidden />
          </Link>
        )}
      </header>
      <div className={cn("border-t", bodyClassName)}>{children}</div>
    </section>
  );
}
