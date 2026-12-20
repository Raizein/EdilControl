"use client";

import { useState } from "react";
import { ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Mono } from "@/components/shared/misc";
import { SearchInput } from "@/components/shared/filters";
import { siteProducts } from "@/features/ddt/operations";
import { unitLabel } from "@/features/ddt/format";
import { useDb } from "@/store/hooks";
import type { DdtDraftLine, ID } from "@/types/domain";
import { formatDecimalInput, parseDecimal } from "@/lib/utils/decimal";

const fmt = (n: number) => String(n).replace(".", ",");

/**
 * «Articoli della commessa»: articoli richiesti o consegnati al cantiere scelto. L'utente spunta le righe e indica
 * le quantità; le righe si aggiungono al DDT (che resta modificabile). Non muove il magazzino.
 */
export function SiteProductsDialog({ siteId, onAdd }: { siteId: ID; onAdd: (lines: DdtDraftLine[]) => void }) {
  const db = useDb();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Record<ID, string>>({});
  const site = db.sites.find((s) => s.id === siteId);
  const rows = siteProducts(db, siteId, q);
  const add = () => {
    const lines = rows
      .filter((r) => picked[r.productId] !== undefined)
      .map((r) => ({ productId: r.productId, code: r.code, description: r.description, quantity: parseDecimal(picked[r.productId] ?? ""), unit: unitLabel(r.unit) }))
      .filter((l) => l.quantity > 0);
    onAdd(lines);
    setOpen(false);
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (o) { setPicked({}); setQ(""); } setOpen(o); }}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline"><ListChecks /> Articoli della commessa</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Articoli della commessa</DialogTitle>
          <DialogDescription>
            Richiesti o consegnati a {site ? `${site.code} · ${site.name}` : "questo cantiere"}. Spunta le righe e indica le quantità da riportare nel DDT.
          </DialogDescription>
        </DialogHeader>
        <SearchInput value={q} onChange={setQ} placeholder="Cerca articolo" />
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nessun articolo richiesto o consegnato a questo cantiere{q ? " con questa ricerca" : ""}.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-2">
            {rows.map((r) => {
              const on = picked[r.productId] !== undefined;
              return (
                <li key={r.productId} className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 rounded-md border p-3 sm:grid-cols-[auto_1fr_7rem]">
                  <Checkbox
                    id={`sp-${r.productId}`}
                    checked={on}
                    onCheckedChange={(v) =>
                      setPicked((p) => {
                        const next = { ...p };
                        if (v === true) next[r.productId] = formatDecimalInput(r.delivered || r.requested || null);
                        else delete next[r.productId];
                        return next;
                      })
                    }
                  />
                  <Label htmlFor={`sp-${r.productId}`} className="min-w-0 font-normal">
                    <span className="block truncate text-sm font-medium">{r.description}</span>
                    <span className="block text-xs text-muted-foreground">
                      <Mono>{r.code}</Mono> · richiesti {fmt(r.requested)} · consegnati {fmt(r.delivered)} {unitLabel(r.unit)}
                    </span>
                  </Label>
                  <Input
                    className="col-start-2 sm:col-start-3"
                    type="text"
                    inputMode="decimal"
                    min={0}
                    step="0.001"
                    aria-label={`Quantità di ${r.description}`}
                    disabled={!on}
                    value={picked[r.productId] ?? ""}
                    onChange={(e) => setPicked((p) => ({ ...p, [r.productId]: e.target.value }))}
                  />
                </li>
              );
            })}
          </ul>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button type="button" onClick={add} disabled={Object.keys(picked).length === 0}>Aggiungi al DDT</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
