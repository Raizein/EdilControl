"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, ClipboardCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Combobox } from "@/components/shared/combobox";
import { InlineNote } from "@/components/shared/inline-note";
import { useActions, useDb, useOutbox } from "@/store/hooks";
import { useOperationKey } from "@/hooks/use-operation-key";
import { countDirection, countLineError, pendingForWarehouse, reasonsFor, registerStockCount, residualLines } from "@/features/inventory/temporary";
import { employeeName, roundQty } from "@/lib/domain/core";
import { quantityInputProps } from "@/lib/domain/quantity";
import type { StockIndex } from "@/lib/domain/inventory";
import { ADJUSTMENT_REASON, UNIT } from "@/config/labels";
import { formatQty } from "@/lib/utils/format";
import type { AdjustmentReason, ID, Warehouse } from "@/types/domain";
import { cn } from "@/lib/utils";

interface Row {
  productId: ID;
  expected: number;
  counted: number | null;
  reason: AdjustmentReason | null;
}

type Step = "edit" | "review" | "done";

/**
 * Conta di fine giornata (titolare o responsabile del magazzino): per ogni articolo quanti ne sono rimasti; dove
 * la quantità è diversa dalla giacenza il motivo è obbligatorio. In modalità Supabase passa dalla coda offline
 * (`stock.count`): il server rifiuta la conta se nel frattempo la giacenza è cambiata.
 */
export function CountDialog({ warehouse, index }: { warehouse: Warehouse; index: StockIndex }) {
  const db = useDb();
  const outbox = useOutbox();
  const { runAsync, pending } = useActions();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("edit");
  const [rows, setRows] = useState<Row[]>([]);
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ number: string; differences: number } | null>(null);
  const [countKey, renewKey] = useOperationKey();
  const doneRef = useRef<HTMLHeadingElement>(null);
  const queued = pendingForWarehouse(outbox.entries, warehouse.id);
  const residuals = useMemo(() => residualLines(db, index, warehouse.id), [db, index, warehouse.id]);
  const productOf = (id: ID) => db.products.find((p) => p.id === id);

  useEffect(() => {
    if (step === "done") doneRef.current?.focus();
  }, [step]);

  const start = () => {
    setStep("edit");
    setShowErrors(false);
    setError(null);
    setResult(null);
    setRows(residuals.map((r) => ({ productId: r.productId, expected: r.quantity, counted: null, reason: null })));
    renewKey();
  };

  const update = (id: ID, patch: Partial<Row>) =>
    setRows((rs) =>
      rs.map((r) => {
        if (r.productId !== id) return r;
        const next = { ...r, ...patch };
        // Il motivo resta solo se compatibile con il verso della differenza.
        const dir = next.counted === null ? null : countDirection(next.expected, next.counted);
        if (next.reason && !reasonsFor(dir).includes(next.reason)) next.reason = dir === "aumento" ? "eccedenza" : null;
        if (dir === "aumento" && !next.reason) next.reason = "eccedenza";
        return next;
      }),
    );

  const errors = rows.map((r) => countLineError(r));
  const invalid = errors.some(Boolean);
  const diffs = rows.filter((r) => r.counted !== null && roundQty(r.counted - r.expected) !== 0);

  const review = () => {
    setShowErrors(true);
    if (rows.length === 0) return setError("Non c'è niente da contare: aggiungi gli articoli trovati.");
    if (invalid) return setError("Completa le righe segnate.");
    setError(null);
    setStep("review");
  };

  const confirm = async () => {
    if (pending) return;
    const res = await runAsync(
      registerStockCount,
      {
        values: { warehouseId: warehouse.id, lines: rows.map((r) => ({ productId: r.productId, expected: r.expected, counted: r.counted ?? 0, reason: r.reason })) },
        countKey,
      },
      { success: (r) => `Conta ${r.number} registrata: ${r.differences === 0 ? "nessuna differenza" : `${r.differences} ${r.differences === 1 ? "differenza rettificata" : "differenze rettificate"}`}` },
    );
    if (res.ok && res.queued) {
      setOpen(false);
    } else if (res.ok) {
      setResult({ number: res.value.number, differences: res.value.differences });
      setStep("done");
    } else {
      setError(res.error);
      setStep("edit");
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) start();
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline"><ClipboardCheck /> Conta di fine giornata</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto overflow-x-hidden sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Conta di {warehouse.name}</DialogTitle>
          <DialogDescription>
            {step === "review" ? "Controlla e conferma: le differenze diventano rettifiche a carico del responsabile." : "Scrivi quanti pezzi ci sono davvero. Se il numero è diverso, indica il motivo."}
          </DialogDescription>
        </DialogHeader>

        {step === "done" && result ? (
          <div className="space-y-4">
            <InlineNote tone="success" icon={CheckCircle2} title={<span ref={doneRef} tabIndex={-1}>Conta {result.number} registrata</span>}>
              {result.differences === 0 ? "Nessuna differenza: la giacenza è confermata." : `${result.differences} ${result.differences === 1 ? "differenza rettificata" : "differenze rettificate"}.`}
            </InlineNote>
            <DialogFooter><Button onClick={() => setOpen(false)}>Chiudi</Button></DialogFooter>
          </div>
        ) : step === "review" ? (
          <div className="min-w-0 space-y-4">
            <p className="text-sm">Responsabile: <strong>{employeeName(db, warehouse.responsibleEmployeeId)}</strong></p>
            <p className="text-sm">{rows.length} {rows.length === 1 ? "articolo contato" : "articoli contati"}, {diffs.length === 0 ? "nessuna differenza." : `${diffs.length} con differenze:`}</p>
            {diffs.length > 0 && (
              <ul className="divide-y rounded-md border text-sm">
                {diffs.map((r) => {
                  const p = productOf(r.productId)!;
                  const d = roundQty((r.counted ?? 0) - r.expected);
                  return (
                    <li key={r.productId} className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-2">
                      <span className="min-w-0 font-medium break-words">{p.name}</span>
                      <span className="tabular">
                        <span className={cn("font-semibold", d < 0 ? "text-danger" : "text-foreground")}>{d > 0 ? "+" : ""}{formatQty(d, p.unit)}</span>
                        {" · "}{r.reason ? ADJUSTMENT_REASON[r.reason].label : ""}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setStep("edit")} disabled={pending}>Modifica</Button>
              <Button onClick={() => void confirm()} disabled={pending}>{pending ? "Invio…" : "Conferma la conta"}</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="min-w-0 space-y-4">
            {queued > 0 && (
              <InlineNote tone="warning" title="Ci sono operazioni non ancora inviate">
                {queued === 1 ? "Un'operazione" : `${queued} operazioni`} su questo magazzino {queued === 1 ? "è" : "sono"} ancora in coda: sincronizza prima di contare, altrimenti la conta verrà rifiutata.
              </InlineNote>
            )}
            {error && <InlineNote tone="danger" alert title="Da sistemare">{error}</InlineNote>}
            <ul className="divide-y divide-border rounded-md border" aria-label="Articoli da contare">
              {rows.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">Giacenza vuota. Se hai trovato del materiale, aggiungilo qui sotto.</li>}
              {rows.map((r, i) => {
                const p = productOf(r.productId);
                if (!p) return null;
                const dir = r.counted === null ? null : countDirection(r.expected, r.counted);
                const err = showErrors ? errors[i] : null;
                const qid = `ct-q-${r.productId}`;
                const rid = `ct-r-${r.productId}`;
                return (
                  <li key={r.productId} className="space-y-2 px-3 py-2.5">
                    <div className="flex min-w-0 items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium break-words">{p.name}</p>
                        <p className="text-xs text-muted-foreground tabular">Giacenza {formatQty(r.expected, p.unit)}</p>
                      </div>
                      {r.expected === 0 && (
                        <Button type="button" variant="ghost" size="icon" aria-label={`Togli ${p.name}`} onClick={() => setRows((rs) => rs.filter((x) => x.productId !== r.productId))}>
                          <Trash2 className="size-4" aria-hidden />
                        </Button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label htmlFor={qid} className="text-sm">Contati</label>
                      <Input
                        id={qid}
                        type="number"
                        min={0}
                        {...quantityInputProps(p.unit)}
                        value={r.counted ?? ""}
                        onChange={(e) => update(r.productId, { counted: e.target.value === "" ? null : Number(e.target.value) })}
                        aria-invalid={Boolean(err) || undefined}
                        className="w-24"
                      />
                      <span className="text-xs text-muted-foreground">{UNIT[p.unit].short}</span>
                      <Button type="button" variant="ghost" size="sm" onClick={() => update(r.productId, { counted: r.expected, reason: null })}>Tutti presenti</Button>
                      {dir && r.counted !== null && (
                        <span className={cn("text-sm font-semibold tabular", dir === "diminuzione" ? "text-danger" : "text-navy")} role="status">
                          {dir === "aumento" ? "+" : ""}{formatQty(roundQty(r.counted - r.expected), p.unit)}
                        </span>
                      )}
                    </div>
                    {dir && (
                      <div className="flex flex-wrap items-center gap-2">
                        <label htmlFor={rid} className="text-sm">Motivo</label>
                        <Select value={r.reason ?? ""} onValueChange={(v) => update(r.productId, { reason: v as AdjustmentReason })}>
                          <SelectTrigger id={rid} className="w-44" aria-invalid={Boolean(err) || undefined}><SelectValue placeholder="Scegli il motivo" /></SelectTrigger>
                          <SelectContent>
                            {reasonsFor(dir).map((k) => <SelectItem key={k} value={k}>{ADJUSTMENT_REASON[k].label}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    {err && <p className="text-xs font-medium text-danger">{err}</p>}
                  </li>
                );
              })}
            </ul>
            <Combobox
              ariaLabel="Articolo trovato in più"
              value={null}
              onChange={(id) => setRows((rs) => (rs.some((r) => r.productId === id) ? rs : [...rs, { productId: id, expected: 0, counted: null, reason: null }]))}
              options={db.products.filter((p) => p.active && !rows.some((r) => r.productId === p.id)).map((p) => ({ value: p.id, label: `${p.sku} · ${p.name}`, keywords: [p.sku, p.name] }))}
              placeholder="+ Articolo trovato in più"
              searchPlaceholder="Cerca per codice o nome…"
              className="w-full"
            />
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
              <Button onClick={review}>Controlla</Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
