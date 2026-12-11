"use client";

import Link from "next/link";
import { CloudUpload } from "lucide-react";
import { useOutbox } from "@/store/hooks";
import { formatDateTime } from "@/lib/utils/format";
import type { OutboxArea } from "@/store/outbox/types";
import { isBlocked } from "@/store/outbox/outbox";
import { outboxBadge } from "./outbox-view";
import { OUTBOX_PATH } from "./outbox-indicator";

/**
 * Operazioni in coda mostrate A PARTE sopra un elenco (movimenti, rapportini): non fanno parte dei dati
 * registrati (giacenze ed elenchi restano quelli confermati dal server) e hanno l'etichetta
 * «In attesa di invio» o «Rifiutata».
 */
export function PendingOperations({ area, className }: { area: OutboxArea; className?: string }) {
  const s = useOutbox();
  const entries = s.entries.filter((e) => e.area === area);
  if (entries.length === 0) return null;
  return (
    <section aria-labelledby={`coda-${area}`} className={className}>
      <div className="rounded-lg border border-l-[3px] border-l-amber bg-card">
        <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
          <h2 id={`coda-${area}`} className="flex items-center gap-1.5 text-sm font-semibold text-navy">
            <CloudUpload className="size-4 text-amber-ink" aria-hidden />
            Non ancora inviate ({entries.length})
          </h2>
          <Link href={OUTBOX_PATH} className="text-[0.8125rem] font-medium text-navy underline-offset-2 hover:underline">
            Dettagli
          </Link>
        </div>
        <ul className="divide-y">
          {entries.map((e) => (
            <li key={e.operationKey} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium">{e.summary}</p>
                <p className="text-xs text-muted-foreground-strong">
                  {formatDateTime(e.clientRecordedAt)}
                  {e.status !== "in_attesa" && e.lastError ? ` · ${e.lastError}` : ""}
                </p>
              </div>
              {outboxBadge(e, isBlocked(s.entries, e))}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
