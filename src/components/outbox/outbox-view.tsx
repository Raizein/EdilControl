"use client";

import { useState } from "react";
import Link from "next/link";
import { CircleAlert, CloudUpload, HardDrive, KeyRound, LoaderCircle, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { InlineNote } from "@/components/shared/inline-note";
import { StatusBadge } from "@/components/shared/status-badge";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { ConsumptionDialog } from "@/components/quick-actions/consumption-dialog";
import { MovementDialog } from "@/components/magazzino/movement-dialog";
import { OperationDialog } from "@/components/magazzino/operation-dialog";
import { appStore } from "@/store/app-store";
import { useOutbox } from "@/store/hooks";
import { LOGIN_PATH } from "@/lib/auth/paths";
import { formatDateTime } from "@/lib/utils/format";
import type { OutboxEntry } from "@/store/outbox/types";
import { isBlocked } from "@/store/outbox/outbox";
import type { ConsumptionInput, ManualMovementInput, StockOperationInput } from "@/lib/validation/schemas";
import { cn } from "@/lib/utils";

/** Etichetta di una voce: mai «registrata» finché il server non conferma. */
export function outboxBadge(e: OutboxEntry, blocked = false) {
  if (e.status === "rifiutata") return <StatusBadge tone="danger" label="Rifiutata" />;
  if (e.status === "attenzione") return <StatusBadge tone="danger" label="Richiede attenzione" />;
  return <StatusBadge tone="amber" label={blocked ? "In attesa della correzione" : "In attesa di invio"} />;
}


const CANCEL_TEXT: Record<string, string> = {
  "stock.consumption": "Il consumo non verrà registrato: il materiale risulterà ancora in magazzino. Annulla solo se il materiale non è stato davvero usato o se lo registri in un altro modo.",
  "stock.manual": "Il movimento non verrà registrato e le giacenze non cambieranno.",
  "stock.operation": "L'operazione non verrà registrata e le giacenze non cambieranno.",
  "reports.save": "Le modifiche al rapportino non verranno salvate.",
  "reports.submit": "Il rapportino non verrà inviato: resta in bozza.",
};

/** Correzione di una voce rifiutata: riapre il modulo d'origine con i dati e la chiave della voce. */
function CorrectAction({ entry }: { entry: OutboxEntry }) {
  const [open, setOpen] = useState(false);
  if (entry.lastErrorCode === "EC_CHIAVE") return null;
  const label = "Correggi e rinvia";
  if (entry.action === "stock.consumption") {
    const input = entry.input as { values: ConsumptionInput; operationKey: string };
    return (
      <>
        <Button size="sm" onClick={() => setOpen(true)}>{label}</Button>
        <ConsumptionDialog correction={{ values: input.values, operationKey: entry.operationKey }} open={open} onOpenChange={setOpen} />
      </>
    );
  }
  if (entry.action === "stock.manual") {
    const input = entry.input as { values: ManualMovementInput; operationKey: string };
    return (
      <>
        <Button size="sm" onClick={() => setOpen(true)}>{label}</Button>
        <MovementDialog correction={{ values: input.values, operationKey: entry.operationKey }} open={open} onOpenChange={setOpen} />
      </>
    );
  }
  if (entry.action === "stock.operation") {
    const input = entry.input as { values: StockOperationInput; operationKey: string };
    return (
      <>
        <Button size="sm" onClick={() => setOpen(true)}>{label}</Button>
        <OperationDialog correction={{ values: input.values, operationKey: entry.operationKey }} open={open} onOpenChange={setOpen} />
      </>
    );
  }
  if (entry.action === "reports.save") {
    return (
      <Button size="sm" asChild>
        <Link href={`/rapportini/nuovo?coda=${encodeURIComponent(entry.operationKey)}`}>{label}</Link>
      </Button>
    );
  }
  if (entry.action === "reports.submit" && entry.group) {
    return (
      <Button size="sm" asChild>
        <Link href={`/rapportini/${entry.group}`}>Apri il rapportino</Link>
      </Button>
    );
  }
  return null;
}

function EntryRow({ entry, blocked }: { entry: OutboxEntry; blocked: boolean }) {
  const red = entry.status !== "in_attesa";
  return (
    <li className={cn("rounded-lg border bg-card p-3 md:p-4", red && "border-l-[3px] border-l-danger")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-navy">{entry.summary}</p>
          <p className="mt-0.5 text-xs text-muted-foreground-strong">
            Registrata sul dispositivo il {formatDateTime(entry.clientRecordedAt)}
            {entry.attempts > 0 && ` · ${entry.attempts} ${entry.attempts === 1 ? "tentativo" : "tentativi"}`}
            {entry.lastAttemptAt && ` · ultimo alle ${formatDateTime(entry.lastAttemptAt)}`}
          </p>
        </div>
        {outboxBadge(entry, blocked)}
      </div>
      {entry.lastError && (
        <p role={red ? "alert" : undefined} className={cn("mt-2 text-sm", red ? "font-medium text-danger" : "text-muted-foreground-strong")}>
          {entry.lastError}
          {entry.lastErrorCode === "EC_CHIAVE" && " Controlla i movimenti: l'operazione potrebbe essere già stata registrata in un altro modo."}
        </p>
      )}
      {blocked && entry.status === "in_attesa" && (
        <p className="mt-2 text-sm text-muted-foreground-strong">Parte dopo la correzione dell&apos;operazione rifiutata dello stesso rapportino.</p>
      )}
      {red && (
        <div className="mt-3 flex flex-wrap gap-2">
          {entry.status === "rifiutata" && <CorrectAction entry={entry} />}
          <ConfirmDialog
            trigger={<Button size="sm" variant="outline">Annulla</Button>}
            title="Annullare questa operazione?"
            description={CANCEL_TEXT[entry.action] ?? "L'operazione non verrà registrata."}
            confirmLabel="Annulla l'operazione"
            cancelLabel="Tienila"
            destructive
            onConfirm={async () => {
              await appStore.cancelOutboxEntry(entry.operationKey);
            }}
          />
        </div>
      )}
    </li>
  );
}

/** Pagina «Invii in attesa»: rifiutate in alto (in rosso), poi le voci in attesa con tentativi ed errori. */
export function OutboxView() {
  const s = useOutbox();
  const red = s.entries.filter((e) => e.status !== "in_attesa");
  const waiting = s.entries.filter((e) => e.status === "in_attesa");
  const [retrying, setRetrying] = useState(false);

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader
        title="Invii in attesa"
        description="Operazioni salvate su questo dispositivo e non ancora confermate dal server. Non risultano registrate finché non arrivano."
        actions={
          waiting.length + s.attention > 0 ? (
            <Button
              variant="outline"
              disabled={retrying || s.sending}
              onClick={async () => {
                setRetrying(true);
                await appStore.retryOutbox();
                setRetrying(false);
              }}
            >
              {retrying || s.sending ? <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden /> : <RotateCw aria-hidden />}
              {retrying || s.sending ? "Invio…" : "Riprova ora"}
            </Button>
          ) : undefined
        }
      />
      <div className="grid gap-4">
        {s.authRequired && (
          <InlineNote
            tone="danger"
            icon={KeyRound}
            title="Sessione scaduta"
            alert
            action={
              <Button size="sm" asChild>
                <a href={`${LOGIN_PATH}?next=${encodeURIComponent("/invii-in-attesa")}`}>Accedi di nuovo</a>
              </Button>
            }
          >
            Le operazioni restano su questo dispositivo e partono dopo il nuovo accesso con il tuo utente.
          </InlineNote>
        )}
        {s.persistDenied && (
          <InlineNote tone="warning" icon={HardDrive} title="Archiviazione non garantita">
            Il browser non ha concesso l&apos;archiviazione permanente: se lo spazio sul telefono si esaurisce potrebbe cancellare le operazioni in attesa. Torna dove c&apos;è campo appena puoi, oppure installa l&apos;app sulla schermata Home.
          </InlineNote>
        )}
        {s.storageError && (
          <InlineNote tone="danger" icon={CircleAlert} title="Archivio del dispositivo non disponibile" alert>
            {s.storageError}. Le nuove operazioni si registrano solo con la connessione attiva.
          </InlineNote>
        )}

        {s.entries.length === 0 ? (
          <InlineNote tone="success" icon={CloudUpload} title="Tutto inviato">
            Non ci sono operazioni in attesa su questo dispositivo.
          </InlineNote>
        ) : (
          <>
            {red.length > 0 && (
              <section aria-labelledby="coda-rifiutate">
                <h2 id="coda-rifiutate" className="mb-2 text-sm font-semibold text-danger">
                  Da correggere ({red.length})
                </h2>
                <p className="mb-2 text-sm text-muted-foreground-strong">
                  Il server non le ha registrate. Restano qui finché non le correggi o le annulli: non vengono mai scartate da sole.
                </p>
                <ul className="grid gap-2">
                  {red.map((e) => <EntryRow key={e.operationKey} entry={e} blocked={false} />)}
                </ul>
              </section>
            )}
            {waiting.length > 0 && (
              <section aria-labelledby="coda-attesa">
                <h2 id="coda-attesa" className="mb-2 text-sm font-semibold text-amber-ink">
                  In attesa di invio ({waiting.length})
                </h2>
                <p className="mb-2 text-sm text-muted-foreground-strong">Partono da sole appena c&apos;è campo, nell&apos;ordine in cui le hai registrate.</p>
                <ul className="grid gap-2">
                  {waiting.map((e) => <EntryRow key={e.operationKey} entry={e} blocked={isBlocked(s.entries, e)} />)}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
