"use client";

import { useId, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field, fieldMessageId } from "@/components/shared/form-field";
import { InlineNote } from "@/components/shared/inline-note";
import { Mono } from "@/components/shared/misc";
import { StatusBadge } from "@/components/shared/status-badge";
import { LOCATION_SEPARATOR, locationBranch, locationOptions, type LocationTreeNode } from "@/features/inventory/locations";
import { deleteLocation, locationDeletePreview, type LocationDeletePreview } from "@/features/inventory/warehouses";
import {
  articlesText,
  branchWarning,
  deleteButtonLabel,
  linkedArticlesLabel,
  stockedArticlesLabel,
  subLocationsText,
} from "@/features/inventory/delete-location-copy";
import { useActions, useDb } from "@/store/hooks";
import { uuid } from "@/lib/utils/id";
import { formatQty } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { Warehouse } from "@/types/domain";

/** Fotografia presa all'apertura: quello che l'utente vede è anche quello che il server ricontrolla. */
interface Snapshot {
  preview: LocationDeletePreview;
  targets: { id: string; path: string }[];
}

const newKey = () => `ubicazione:elimina:${uuid()}`;

/**
 * Eliminazione guidata di un'ubicazione (Impostazioni → Magazzino → Ubicazioni), in 3 passi:
 * 1. cosa si elimina, 2. cosa comporta, 3. dove spostare gli articoli collegati (solo se ce ne sono).
 *
 * Spostamento ed eliminazione sono un'unica operazione (una transazione sul server). Il riepilogo mostrato
 * (sotto-ubicazioni e articoli) viaggia con la richiesta: se nel frattempo è cambiato, il server rifiuta.
 *
 * STANDBY: «Scollega gli articoli» non è più offerto qui; resta `articles: "unlink"` in `deleteLocation`
 * (src/features/inventory/warehouses.ts), nello schema, nel payload (src/store/remote-commands.ts) e nella RPC
 * `delete_location` (supabase/migrations/…0023 e …0033).
 */
export function DeleteLocationDialog({
  node,
  warehouse,
  offline,
  onDeleted,
}: {
  node: LocationTreeNode;
  warehouse: Warehouse;
  offline: boolean;
  /** Dopo l'eliminazione la riga non c'è più: la pagina decide dove portare il focus. */
  onDeleted?: () => void;
}) {
  const db = useDb();
  const { runAsync } = useActions();
  const l = node.location;
  const [open, setOpen] = useState(false);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [target, setTarget] = useState("");
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const deleted = useRef(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const targetId = "del-loc-target";

  const openDialog = () => {
    const preview = locationDeletePreview(db, l.id);
    const branch = new Set(locationBranch(db, l.id).map((b) => b.location.id));
    setSnap({ preview, targets: locationOptions(db, warehouse.id, branch).map((o) => ({ id: o.id, path: o.path })) });
    setTarget("");
    setError(null);
    setKey(newKey());
    deleted.current = false;
  };

  const preview = snap?.preview ?? null;
  const n = preview?.sublocations ?? 0;
  const articles = preview?.articles.length ?? 0;
  const needsTarget = articles > 0;
  const targets = snap?.targets ?? [];
  const noTargets = needsTarget && targets.length === 0;
  const validTarget = targets.some((t) => t.id === target);
  const ready = Boolean(preview) && !offline && (!needsTarget || validTarget);
  const hint = offline
    ? "Senza connessione non puoi eliminare."
    : noTargets
      ? `Non c'è nessuna ubicazione valida dove spostare gli articoli: crea o riattiva un'altra ubicazione in ${warehouse.name}, fuori da ${l.name} e dalle sue sotto-ubicazioni.`
      : needsTarget && !validTarget
        ? "Seleziona una destinazione per continuare."
        : null;

  const submit = async () => {
    if (submitting.current || !ready || !preview) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await runAsync(
        deleteLocation,
        { id: l.id, operationKey: key, confirmBranch: n > 0, articles: needsTarget ? "move" : null, targetId: needsTarget ? target : null, expectedSublocations: n, expectedArticles: articles },
        {
          success: (v) =>
            `Ubicazione «${v.path}» eliminata${v.deleted > 1 ? ` con ${subLocationsText(v.deleted - 1)}` : ""}${v.articles ? `; ${articlesText(v.articles)} spostat${v.articles === 1 ? "o" : "i"}` : ""}`,
        },
      );
      if (res.ok) {
        deleted.current = true;
        setOpen(false);
        onDeleted?.();
      } else {
        setError(res.error);
        // L'errore va annunciato e visto anche con il contenuto lungo: lo porto in vista.
        requestAnimationFrame(() => errorRef.current?.scrollIntoView({ block: "nearest" }));
      }
    } catch {
      setError("Non è stato possibile completare l'eliminazione. Controlla la connessione e riprova: la destinazione scelta è rimasta.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o && busy) return; // durante il salvataggio non si chiude (niente invii doppi o esiti persi)
        if (o) openDialog();
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        <DropdownMenuItem variant="destructive" disabled={offline} onSelect={(e) => e.preventDefault()}><Trash2 aria-hidden /> Elimina…</DropdownMenuItem>
      </DialogTrigger>
      <DialogContent
        className="sm:max-w-xl"
        aria-busy={busy}
        onOpenAutoFocus={(e) => {
          // Azione distruttiva: il focus parte da «Annulla», non da un pulsante che cancella.
          e.preventDefault();
          cancelRef.current?.focus();
        }}
        onCloseAutoFocus={(e) => {
          // Eliminata: la riga del menu non esiste più, il focus lo decide la pagina (onDeleted).
          if (deleted.current) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Vuoi eliminare questa ubicazione?</DialogTitle>
          <DialogDescription>
            {needsTarget ? "Controlla cosa verrà eliminato e scegli dove spostare gli articoli." : "Controlla cosa verrà eliminato prima di confermare."}
          </DialogDescription>
        </DialogHeader>

        {error && (
          <div ref={errorRef}>
            <InlineNote tone="danger" alert title="Ubicazione non eliminata">{error}</InlineNote>
          </div>
        )}

        {preview && (
          <div className="grid min-w-0 gap-5">
            <Step number={1} title="Cosa stai eliminando">
              <div className="grid min-w-0 gap-3 rounded-lg border bg-surface-subtle px-4 py-3">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Ubicazione</p>
                    <p className="break-words text-base font-semibold text-navy">{l.name}</p>
                  </div>
                  <StatusBadge label={`Livello ${preview.level}`} tone="neutral" dot={false} />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Percorso completo</p>
                  <p className="break-words">{preview.fullPath.join(LOCATION_SEPARATOR)}</p>
                </div>
              </div>
              <BranchWarning preview={preview} selectedName={l.name} />
            </Step>

            <Step number={2} title="Cosa comporta">
              <ul className={cn("grid min-w-0 grid-cols-2 gap-2", n > 0 ? "sm:grid-cols-4" : "sm:grid-cols-3")}>
                <Tile value={1} label="ubicazione selezionata" />
                {n > 0 && <Tile value={n} label={n === 1 ? "sotto-ubicazione" : "sotto-ubicazioni"} />}
                <Tile value={articles} label={linkedArticlesLabel(articles)} />
                <Tile value={preview.articlesWithStock} label={stockedArticlesLabel(preview.articlesWithStock)} />
              </ul>
            </Step>

            {needsTarget && (
              <Step number={3} title="Sposta gli articoli">
                <p className="text-muted-foreground">
                  Prima di eliminare {l.name}, devi scegliere una nuova ubicazione per {articles} {linkedArticlesLabel(articles)}. Le giacenze non cambiano.
                </p>
                <Disclosure label={articles === 1 ? "Visualizza 1 articolo" : `Visualizza i ${articles} articoli`} openLabel="Nascondi gli articoli">
                  <ul className="max-h-48 space-y-2 overflow-y-auto rounded-lg border px-3 py-2">
                    {preview.articles.map((a) => (
                      <li key={a.productId} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                        <Mono className="text-xs">{a.sku}</Mono>
                        <span className="min-w-0 break-words">{a.name}</span>
                        {a.stock !== 0 && <StatusBadge label={`Giacenza ${formatQty(a.stock, a.unit)}`} tone="warning" dot={false} />}
                        <span className="w-full break-words text-xs text-muted-foreground">{a.path}</span>
                      </li>
                    ))}
                  </ul>
                </Disclosure>
                <Field
                  label="Nuova ubicazione"
                  htmlFor={targetId}
                  required
                  hint={noTargets ? undefined : `Scegli un'ubicazione diversa da ${l.name}${n > 0 ? " e dalle sue sotto-ubicazioni" : ""}.`}
                >
                  <Select
                    value={target}
                    onValueChange={(v) => {
                      setTarget(v);
                      setKey(newKey()); // contenuto diverso = operazione diversa; lo stesso tentativo ripetuto resta lo stesso
                    }}
                    disabled={busy || noTargets}
                  >
                    <SelectTrigger id={targetId} className="w-full" aria-describedby={fieldMessageId(targetId)}>
                      <SelectValue placeholder="Seleziona un'ubicazione" />
                    </SelectTrigger>
                    <SelectContent>
                      {targets.map((t) => <SelectItem key={t.id} value={t.id}>{t.path}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
              </Step>
            )}
          </div>
        )}

        <DialogFooter>
          <div className="flex w-full min-w-0 flex-col gap-2 sm:items-end">
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button ref={cancelRef} variant="outline" onClick={() => setOpen(false)} disabled={busy} className="min-h-11 sm:min-h-0">Annulla</Button>
              <Button
                variant="destructive"
                onClick={() => void submit()}
                disabled={busy || !ready}
                aria-describedby={hint ? "del-loc-hint" : undefined}
                className="min-h-11 whitespace-normal sm:min-h-0"
              >
                {busy ? "Elimino…" : deleteButtonLabel(n)}
              </Button>
            </div>
            {hint && <p id="del-loc-hint" className="order-first text-xs text-muted-foreground sm:order-none sm:text-right">{hint}</p>}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Step({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  return (
    <section className="grid min-w-0 gap-2.5" aria-labelledby={`del-loc-step-${number}`}>
      <h3 id={`del-loc-step-${number}`} className="flex items-center gap-2 text-sm font-semibold text-navy">
        <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground-strong">{number}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}

function Tile({ value, label }: { value: number; label: string }) {
  return (
    <li className="min-w-0 rounded-lg border bg-card px-3 py-2.5">
      <span className="block text-xl leading-7 font-semibold tracking-tight text-navy tabular">{value}</span>
      <span className="block break-words text-xs font-medium text-muted-foreground-strong">{label}</span>
    </li>
  );
}

/** Avviso sulle sotto-ubicazioni (nomi se al massimo 3, altrimenti il numero) con la gerarchia espandibile. */
function BranchWarning({ preview, selectedName }: { preview: LocationDeletePreview; selectedName: string }) {
  const warning = branchWarning(preview.descendants.map((d) => d.name), selectedName);
  if (!warning) return null;
  return (
    <div className="grid min-w-0 gap-2">
      <InlineNote tone="warning" icon={AlertTriangle} title={warning.title}>{warning.detail}</InlineNote>
      <Disclosure label="Visualizza la gerarchia" openLabel="Nascondi la gerarchia">
        <ul className="max-h-48 space-y-1 overflow-y-auto rounded-lg border px-3 py-2">
          <li className="break-words font-medium">{selectedName}</li>
          {preview.descendants.map((d) => (
            <li key={d.id} className="break-words" style={{ paddingInlineStart: `${d.rel * 1.25}rem` }}>
              <span aria-hidden className="text-muted-foreground">└ </span>
              {d.name}
              <span className="sr-only"> (livello {d.rel} sotto {selectedName})</span>
            </li>
          ))}
        </ul>
      </Disclosure>
    </div>
  );
}

/** Pulsante «Visualizza…» che apre e chiude un elenco (tastiera: Invio o Spazio, stato letto dal lettore di schermo). */
function Disclosure({ label, openLabel, children }: { label: string; openLabel: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  return (
    <div className="grid min-w-0 gap-2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panel}
        className="flex min-h-11 w-fit items-center gap-1 rounded-md text-sm font-medium text-navy outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8"
      >
        {open ? openLabel : label}
        <ChevronDown aria-hidden className={cn("size-4 transition-transform", open && "rotate-180")} />
      </button>
      <div id={panel} hidden={!open}>{open && children}</div>
    </div>
  );
}
