"use client";

import Link from "next/link";
import { ArrowRight, Clock, MessageSquareWarning, Package } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/shared/status-badge";
import { PhotoThumb } from "@/components/shared/photos";
import { WORK_ENTRY_STATUS, WORKER_ENTRY_STATE } from "@/config/labels";
import { workerEntryState } from "@/features/worker/service";
import { formatDateTime, formatQty, initials } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { DemoDatabase, WorkEntry } from "@/types/domain";

/** Materiali dichiarati in forma leggibile ("4 sacchi Cemento Portland"). */
export function materialLabels(db: DemoDatabase, entry: WorkEntry): string[] {
  return entry.materials.map((m) => {
    const p = db.products.find((x) => x.id === m.productId);
    return p ? `${formatQty(m.quantity, p.unit)} ${p.name}` : `${m.quantity} (prodotto non trovato)`;
  });
}

/**
 * Card di una registrazione: chi, dove, quando, cosa, ore, materiali, foto e note.
 * `perspective` decide quale stato mostrare: quello di verifica (staff) o quello visto dall'operaio.
 */
export function WorkEntryCard({ db, entry, perspective }: { db: DemoDatabase; entry: WorkEntry; perspective: "staff" | "operaio" }) {
  const author = db.users.find((u) => u.id === entry.authorId);
  const site = db.sites.find((s) => s.id === entry.siteId);
  const activity = db.activities.find((a) => a.id === entry.activityId);
  const report = entry.reportId ? db.dailyReports.find((r) => r.id === entry.reportId) : null;
  const photos = entry.photoIds.map((id) => db.photos.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => Boolean(p));
  const materials = materialLabels(db, entry);
  const unseen = perspective === "staff" && entry.status === "da_verificare" && !entry.viewedAt;
  const href = `/lavori-operai/${entry.id}`;
  const workerState = workerEntryState(entry);

  return (
    <article className={cn("flex min-w-0 flex-col rounded-lg border bg-card shadow-xs", unseen && "border-amber/70")} aria-labelledby={`lav-${entry.id}`}>
      <div className="flex items-start gap-3 border-b p-4">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-navy-soft text-xs font-semibold text-navy" aria-hidden>
          {initials(author?.fullName ?? "?")}
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={`lav-${entry.id}`} className="truncate text-[0.9375rem] leading-6 font-semibold text-navy">
            {perspective === "staff" ? author?.fullName ?? "Operaio" : activity?.title ?? "Attività"}
          </h3>
          <p className="truncate text-xs text-muted-foreground">
            {site?.name ?? "Cantiere"}
            {perspective === "staff" && activity ? ` · ${activity.title}` : ""}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground tabular">
            <time dateTime={entry.createdAt}>{formatDateTime(entry.createdAt)}</time> · {entry.number}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {perspective === "staff" ? <StatusBadge def={WORK_ENTRY_STATUS[entry.status]} /> : <StatusBadge def={WORKER_ENTRY_STATE[workerState]} />}
          {unseen && <span className="text-xs font-semibold tracking-wide text-amber-ink uppercase">Nuovo</span>}
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <p className="line-clamp-3 text-sm">{entry.description}</p>

        <dl className="grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-md bg-surface-subtle px-3 py-2 ring-1 ring-border/70 ring-inset">
            <dt className="flex items-center gap-1 text-xs text-muted-foreground-strong">
              <Clock className="size-3" aria-hidden /> Ore dichiarate
            </dt>
            <dd className="tabular font-semibold text-navy">{entry.hours.toLocaleString("it-IT")} h</dd>
          </div>
          <div className="rounded-md bg-surface-subtle px-3 py-2 ring-1 ring-border/70 ring-inset">
            <dt className="text-xs text-muted-foreground-strong">Avanzamento</dt>
            <dd className="tabular font-semibold text-navy">
              {entry.progressBefore}% → {entry.progressAfter}%
            </dd>
          </div>
        </dl>

        <div>
          <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground-strong">
            <Package className="size-3" aria-hidden /> Materiali
          </p>
          {materials.length ? (
            <ul className="mt-1 text-sm">
              {materials.slice(0, 3).map((m, i) => (
                <li key={i} className="truncate">
                  {m}
                </li>
              ))}
              {materials.length > 3 && <li className="text-xs text-muted-foreground">e altri {materials.length - 3}</li>}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">Nessun materiale</p>
          )}
        </div>

        {photos.length > 0 && (
          <div>
            <p className="text-xs font-medium text-muted-foreground-strong">Foto ({photos.length})</p>
            <div className="mt-1 grid grid-cols-4 gap-1.5">
              {photos.slice(0, 4).map((p, i) => (
                <div key={p.id} className="relative">
                  <PhotoThumb photo={{ ...p, caption: "" }} />
                  {i === 3 && photos.length > 4 && (
                    <span className="absolute inset-0 flex items-center justify-center rounded-md bg-navy/65 text-sm font-semibold text-white">+{photos.length - 4}</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {entry.notes && (
          <div className="rounded-md border border-warning/25 bg-warning-soft px-3 py-2 text-sm">
            <p className="flex items-center gap-1 text-xs font-semibold text-warning">
              <MessageSquareWarning className="size-3.5" aria-hidden /> Note e problemi
            </p>
            <p className="mt-0.5 line-clamp-3">{entry.notes}</p>
          </div>
        )}

        {entry.status === "da_correggere" && entry.correctionReason && (
          <div className="rounded-md border border-danger/25 bg-danger-soft px-3 py-2 text-sm">
            <p className="text-xs font-semibold text-danger">Correzione richiesta</p>
            <p className="mt-0.5 line-clamp-3">{entry.correctionReason}</p>
          </div>
        )}

        {report && (
          <p className="text-xs text-muted-foreground">
            Usato nel rapportino{" "}
            <Link href={`/rapportini/${report.id}`} className="font-medium text-navy underline underline-offset-2">
              {report.number}
            </Link>
          </p>
        )}
      </div>

      <div className="grid gap-2 border-t p-3 md:p-4">
        {perspective === "operaio" && entry.status === "da_correggere" ? (
          <div className="grid grid-cols-2 gap-2">
            <Button asChild variant="outline">
              <Link href={href}>Dettagli</Link>
            </Button>
            <Button asChild>
              <Link href={`/lavoro?modifica=${entry.id}`}>Correggi</Link>
            </Button>
          </div>
        ) : (
          <Button asChild variant={perspective === "staff" && entry.status === "da_verificare" ? "default" : "outline"}>
            <Link href={href} aria-label={`${perspective === "staff" && entry.status === "da_verificare" ? "Apri e verifica" : "Apri"} ${entry.number}`}>
              {perspective === "staff" && entry.status === "da_verificare" ? "Apri e verifica" : "Apri"} <ArrowRight />
            </Link>
          </Button>
        )}
      </div>
    </article>
  );
}
