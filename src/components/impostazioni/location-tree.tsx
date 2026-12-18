"use client";

import { useMemo, useState } from "react";
import { ArrowRightLeft, Pencil, Plus, Power, PowerOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatusBadge } from "@/components/shared/status-badge";
import { InlineNote } from "@/components/shared/inline-note";
import { Field } from "@/components/shared/form-field";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { MoreActions } from "@/components/shared/more-actions";
import { NameDialog } from "@/components/impostazioni/name-dialog";
import { DeleteLocationDialog } from "@/components/impostazioni/delete-location-dialog";
import { ChevronToggle, TreeControls, useTreeOpen } from "@/components/impostazioni/tree-collapse";
import {
  LOCATION_SEPARATOR,
  MAX_LOCATION_DEPTH,
  locationBranch,
  locationDepth,
  locationHeight,
  locationNodePath,
  locationOptions,
  locationTree,
  type LocationTreeNode,
} from "@/features/inventory/locations";
import {
  activeSublocations,
  createLocation,
  moveLocation,
  reactivationPlan,
  renameLocation,
  setLocationActive,
} from "@/features/inventory/warehouses";
import { useActions, useDb } from "@/store/hooks";
import { uuid } from "@/lib/utils/id";
import type { Warehouse, WarehouseLocation } from "@/types/domain";
import { cn } from "@/lib/utils";

const TOP = "__top__";
/** Dopo un'eliminazione la riga non c'è più: il focus passa all'elenco, così la tastiera non si perde. */
const TREE_ID = "albero-ubicazioni";
const focusTree = () => requestAnimationFrame(() => document.getElementById(TREE_ID)?.focus());

/**
 * Albero delle ubicazioni di un magazzino (0023): fino a 6 livelli, con percorso completo. Per ogni voce:
 * aggiungi un livello sotto, rinomina, «Sposta sotto…», disattiva/riattiva ed elimina (solo titolare; la pagina
 * è già riservata a chi ha `warehouses.manage`).
 */
export function LocationTree({ warehouse, offline }: { warehouse: Warehouse; offline: boolean }) {
  const db = useDb();
  const { runAsync } = useActions();
  const tree = useMemo(() => locationTree(db, warehouse.id), [db, warehouse.id]);
  const expandableIds = useMemo(() => {
    const ids: string[] = [];
    const walk = (n: LocationTreeNode) => {
      if (n.children.length > 0) ids.push(n.location.id);
      n.children.forEach(walk);
    };
    tree.forEach(walk);
    return ids;
  }, [tree]);
  const openState = useTreeOpen(expandableIds);

  return (
    <>
      {tree.length > 0 && <TreeControls onOpenAll={openState.openAll} onCloseAll={openState.closeAll} />}
      <div id={TREE_ID} tabIndex={-1} role="group" aria-label={`Ubicazioni di ${warehouse.name}`} className="outline-none">
        {tree.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">Nessuna ubicazione in {warehouse.name}.</p>
        ) : (
          <ul className="divide-y">
            {tree.map((n) => (
              <li key={n.location.id} className="px-4 py-3">
                <Branch node={n} parent={null} warehouse={warehouse} offline={offline} openState={openState} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="border-t px-4 py-3">
        <NameDialog
          trigger={<Button size="sm" variant="outline" disabled={offline}><Plus /> Nuova ubicazione</Button>}
          title="Nuova ubicazione"
          description="Primo livello del magazzino (es. «Scaffale 1»). Il nome deve essere diverso dalle altre ubicazioni dello stesso livello (massimo 40 caratteri)."
          initial=""
          max={40}
          submitLabel="Crea"
          offline={offline}
          onSubmit={(name) => runAsync(createLocation, { warehouseId: warehouse.id, parentId: null, name }, { success: `Ubicazione «${name.trim()}» creata` })}
        />
      </div>
    </>
  );
}

type OpenState = ReturnType<typeof useTreeOpen>;

function Branch({ node, parent, warehouse, offline, openState }: { node: LocationTreeNode; parent: WarehouseLocation | null; warehouse: Warehouse; offline: boolean; openState: OpenState }) {
  const open = openState.isOpen(node.location.id);
  return (
    <div className="min-w-0">
      <NodeRow node={node} parent={parent} warehouse={warehouse} offline={offline} open={open} onToggle={() => openState.toggle(node.location.id)} />
      {node.children.length > 0 && open && (
        <ul className="mt-2 min-w-0 space-y-2 border-l-2 pl-2.5 sm:pl-3">
          {node.children.map((c) => (
            <li key={c.location.id} className="min-w-0">
              <Branch node={c} parent={node.location} warehouse={warehouse} offline={offline} openState={openState} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function NodeRow({ node, parent, warehouse, offline, open, onToggle }: { node: LocationTreeNode; parent: WarehouseLocation | null; warehouse: Warehouse; offline: boolean; open: boolean; onToggle: () => void }) {
  const db = useDb();
  const { runAsync } = useActions();
  const l = node.location;
  const blockedByParent = !l.active && parent !== null && !parent.active;
  const canAddLevel = l.active && node.depth < MAX_LOCATION_DEPTH;
  const activeBelow = l.active ? activeSublocations(db, l.id) : [];

  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", !l.active && "text-muted-foreground")}>
      <div className="flex min-w-0 items-start gap-2">
        <ChevronToggle expandable={node.children.length > 0} open={open} onToggle={onToggle} name={l.name} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <p className={cn("min-w-0 break-words", node.depth === 1 ? "font-medium" : "text-sm")}>{l.name}</p>
            <span className="text-xs text-muted-foreground">livello {node.depth}</span>
            {!l.active && <StatusBadge label="Disattivata" tone="neutral" />}
          </div>
          {node.depth > 1 && <p className="break-words text-xs text-muted-foreground">{node.path}</p>}
        </div>
        <MoreActions label={`Azioni per l'ubicazione «${node.path}»`}>
          {l.active && (
            <NameDialog
              trigger={<DropdownMenuItem disabled={offline} onSelect={(e) => e.preventDefault()}><Pencil aria-hidden /> Rinomina</DropdownMenuItem>}
              title={`Rinomina «${l.name}»`}
              description="Gli articoli che la usano mostrano subito il nuovo nome; il nome deve essere diverso dalle altre voci dello stesso livello."
              initial={l.name}
              max={40}
              submitLabel="Salva"
              offline={offline}
              onSubmit={(name) => runAsync(renameLocation, { id: l.id, name }, { success: (v) => (v.changed ? `Ubicazione rinominata: ${name.trim()}` : "Nessuna modifica") })}
            />
          )}
          {l.active && <MoveDialog node={node} warehouse={warehouse} offline={offline} />}
          {l.active ? (
            <ConfirmDialog
              trigger={<DropdownMenuItem disabled={offline} onSelect={(e) => e.preventDefault()}><PowerOff aria-hidden /> Disattiva</DropdownMenuItem>}
              title={`Disattivare «${node.path}»?`}
              description={
                <span className="block space-y-2">
                  <span className="block">Non sarà più proposta per i nuovi articoli; dove è già usata resta visibile. Potrai riattivarla.</span>
                  {activeBelow.length > 0 && (
                    <span className="block font-medium text-foreground">
                      Si disattivano anche {activeBelow.length === 1 ? "1 sotto-ubicazione" : `${activeBelow.length} sotto-ubicazioni`} del ramo; riattivando «{l.name}» tornano attive insieme a lei.
                    </span>
                  )}
                </span>
              }
              confirmLabel={activeBelow.length ? `Disattiva (${activeBelow.length + 1})` : "Disattiva"}
              destructive
              onConfirm={async () => (await runAsync(setLocationActive, { id: l.id, active: false }, { success: (v) => (v.children.length ? `Ubicazione disattivata, con ${v.children.length} sotto-ubicazioni` : "Ubicazione disattivata") })).ok}
            />
          ) : (
            <ReactivateDialog location={l} offline={offline || blockedByParent} />
          )}
          <DropdownMenuSeparator />
          <DeleteLocationDialog node={node} warehouse={warehouse} offline={offline} onDeleted={focusTree} />
        </MoreActions>
      </div>
      {canAddLevel && (
        <div>
          <NameDialog
            trigger={<Button size="sm" variant="outline" disabled={offline}><Plus /> Livello sotto</Button>}
            title={`Nuovo livello in «${node.path}»`}
            description={`Livello ${node.depth + 1} di ${MAX_LOCATION_DEPTH}. Il nome deve essere diverso dalle altre voci sotto «${l.name}» (massimo 40 caratteri).`}
            initial=""
            max={40}
            submitLabel="Crea"
            offline={offline}
            onSubmit={(name) => runAsync(createLocation, { warehouseId: warehouse.id, parentId: l.id, name }, { success: `Ubicazione «${node.path}${LOCATION_SEPARATOR}${name.trim()}» creata` })}
          />
        </div>
      )}
      {blockedByParent && <p className="text-xs">Per riattivarla riattiva prima «{parent?.name}».</p>}
    </div>
  );
}

/** Riattivazione: le sotto-ubicazioni spente insieme tornano attive; per le altre, spente prima, si chiede conferma. */
function ReactivateDialog({ location, offline }: { location: WarehouseLocation; offline: boolean }) {
  const db = useDb();
  const { runAsync } = useActions();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const plan = reactivationPlan(db, location.id);
  const path = locationNodePath(db, location.id) ?? location.name;

  const run = async (all: boolean) => {
    setBusy(true);
    try {
      const res = await runAsync(setLocationActive, { id: location.id, active: true }, { success: "Ubicazione riattivata" });
      if (!res.ok) return;
      if (all) {
        // Dall'alto verso il basso: ogni voce ha il padre già attivo quando si riattiva.
        const others = [...plan.others].sort((a, b) => locationDepth(db, a.id) - locationDepth(db, b.id));
        for (const o of others) {
          const r = await runAsync(setLocationActive, { id: o.id, active: true }, {});
          if (!r.ok) break;
        }
      }
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  if (plan.others.length === 0) {
    return (
      <DropdownMenuItem disabled={offline} onSelect={() => void run(false)}>
        <Power aria-hidden /> Riattiva{plan.together.length ? ` (con ${plan.together.length} sotto-ubicazioni)` : ""}
      </DropdownMenuItem>
    );
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <DropdownMenuItem disabled={offline} onSelect={(e) => e.preventDefault()}><Power aria-hidden /> Riattiva…</DropdownMenuItem>
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="break-words">Riattivare «{path}»?</DialogTitle>
          <DialogDescription>
            {plan.together.length > 0
              ? `Con lei tornano attive le ${plan.together.length} sotto-ubicazioni disattivate insieme. `
              : ""}
            {plan.others.length === 1 ? "1 sotto-ubicazione era stata disattivata in un altro momento" : `${plan.others.length} sotto-ubicazioni erano state disattivate in un altro momento`}: restano spente, a meno che tu non scelga di riattivare tutto il ramo.
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-40 list-disc space-y-0.5 overflow-y-auto pl-5 text-sm">
          {plan.others.map((o) => <li key={o.id} className="break-words">{locationNodePath(db, o.id)}</li>)}
        </ul>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>Annulla</Button>
          <Button variant="outline" onClick={() => void run(false)} disabled={busy || offline}>Solo quelle spente insieme</Button>
          <Button onClick={() => void run(true)} disabled={busy || offline}>Riattiva tutto il ramo</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** «Sposta sotto…»: nuova posizione del ramo nello stesso magazzino (niente cicli, al massimo 6 livelli). */
function MoveDialog({ node, warehouse, offline }: { node: LocationTreeNode; warehouse: Warehouse; offline: boolean }) {
  const db = useDb();
  const { runAsync } = useActions();
  const l = node.location;
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<string>("");
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const height = locationHeight(db, l.id);
  const branch = new Set(locationBranch(db, l.id).map((b) => b.location.id));
  const options = locationOptions(db, warehouse.id, branch).filter((o) => o.depth + 1 + height <= MAX_LOCATION_DEPTH);
  const parentId = target === TOP ? null : target || undefined;
  const newPath = parentId === undefined ? null : parentId === null ? l.name : `${locationNodePath(db, parentId)}${LOCATION_SEPARATOR}${l.name}`;
  const same = parentId !== undefined && (l.parentId ?? null) === parentId;

  const submit = async () => {
    if (parentId === undefined) return;
    setBusy(true);
    try {
      const res = await runAsync(moveLocation, { id: l.id, parentId, operationKey: key }, { success: (v) => (v.changed ? `Spostata: ${v.newPath}` : "Nessuna modifica") });
      if (res.ok) setOpen(false);
      else setError(res.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setTarget("");
          setError(null);
          setKey(`ubicazione:sposta:${uuid()}`);
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        <DropdownMenuItem disabled={offline} onSelect={(e) => e.preventDefault()}><ArrowRightLeft aria-hidden /> Sposta sotto…</DropdownMenuItem>
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="break-words">Sposta «{node.path}»</DialogTitle>
          <DialogDescription>
            Si sposta con tutto il suo ramo{height > 0 ? ` (${locationBranch(db, l.id).length - 1} sotto-ubicazioni)` : ""}, dentro {warehouse.name}. Gli articoli restano collegati: cambia solo il percorso.
          </DialogDescription>
        </DialogHeader>
        {error && <InlineNote tone="danger" alert title="Non spostata">{error}</InlineNote>}
        <Field label="Sposta sotto" htmlFor="mv-target" required hint={`Al massimo ${MAX_LOCATION_DEPTH} livelli: non compaiono le destinazioni troppo in basso né le voci del ramo stesso.`}>
          <Select value={target} onValueChange={setTarget}>
            <SelectTrigger id="mv-target" className="w-full"><SelectValue placeholder="Scegli la destinazione" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={TOP}>Primo livello di {warehouse.name}</SelectItem>
              {options.map((o) => <SelectItem key={o.id} value={o.id}>{o.path}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        {newPath && (
          <p className="break-words text-sm">
            Nuovo percorso: <span className="font-medium">{warehouse.name}{LOCATION_SEPARATOR}{newPath}</span>
            {same && <span className="block text-xs text-muted-foreground">È già lì: nessuna modifica.</span>}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>Annulla</Button>
          <Button onClick={() => void submit()} disabled={busy || offline || parentId === undefined || same}>{busy ? "Sposto…" : "Sposta"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
