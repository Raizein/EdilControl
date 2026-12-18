"use client";

import { useCallback, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Stato aperto/chiuso di un albero (solo visivo): all'inizio è tutto chiuso. */
export function useTreeOpen(expandableIds: string[]) {
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = useCallback((id: string) => {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const openAll = useCallback(() => setOpen(new Set(expandableIds)), [expandableIds]);
  const closeAll = useCallback(() => setOpen(new Set()), []);
  return { isOpen: (id: string) => open.has(id), toggle, openAll, closeAll };
}

/** Riga di comandi «Apri tutto» / «Chiudi tutto», su una sola riga. */
export function TreeControls({ onOpenAll, onCloseAll }: { onOpenAll: () => void; onCloseAll: () => void }) {
  return (
    <div className="flex flex-nowrap items-center gap-2 border-b px-4 py-2">
      <Button size="sm" variant="outline" onClick={onOpenAll}>Apri tutto</Button>
      <Button size="sm" variant="outline" onClick={onCloseAll}>Chiudi tutto</Button>
    </div>
  );
}

/** Freccia per aprire/chiudere una voce; senza figli lascia solo lo spazio per allineare i nomi. */
export function ChevronToggle({ expandable, open, onToggle, name }: { expandable: boolean; open: boolean; onToggle: () => void; name: string }) {
  if (!expandable) return <span className="size-8 shrink-0" aria-hidden />;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-label={`${open ? "Chiudi" : "Apri"} «${name}»`}
      className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <ChevronRight className={cn("size-4 transition-transform", open && "rotate-90")} aria-hidden />
    </button>
  );
}
