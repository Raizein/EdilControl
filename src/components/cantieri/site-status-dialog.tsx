"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field } from "@/components/shared/form-field";
import { SITE_STATUS } from "@/config/labels";
import { updateSiteStatus } from "@/features/sites/service";
import { useActions, useCurrentUser } from "@/store/hooks";
import { appStore } from "@/store/app-store";
import { useOnline } from "@/hooks/use-online";
import { useOperationKey } from "@/hooks/use-operation-key";
import { InlineNote } from "@/components/shared/inline-note";
import { WifiOff } from "lucide-react";
import type { Site, SiteStatus } from "@/types/domain";

/** Aggiornamento rapido di stato e avanzamento del cantiere. */
export function SiteStatusDialog({ site, trigger }: { site: Site; trigger: React.ReactNode }) {
  const user = useCurrentUser();
  const { runAsync, pending } = useActions();
  const online = useOnline();
  const offline = appStore.isRemote && !online;
  const [opKey, renewKey] = useOperationKey();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<SiteStatus>(site.status);
  const [progress, setProgress] = useState(site.progress);
  const adminOnly: SiteStatus[] = ["completato", "archiviato"];

  const save = async () => {
    const res = await runAsync(updateSiteStatus, { id: site.id, status, progress, operationKey: opKey }, {
      success: "Stato del cantiere aggiornato",
      duplicate: "Già salvato: nulla è stato registrato due volte.",
    });
    if (res.ok) {
      renewKey();
      setOpen(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setStatus(site.status);
          setProgress(site.progress);
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Aggiorna stato</DialogTitle>
          <DialogDescription>{site.code} · {site.name}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4">
          <Field label="Stato" hint={user.role !== "admin" ? "Solo il titolare completa, archivia o riapre un cantiere." : undefined}>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Stato del cantiere">
              {(Object.keys(SITE_STATUS) as SiteStatus[]).map((s) => {
                const disabled = user.role !== "admin" && (adminOnly.includes(s) || adminOnly.includes(site.status));
                return (
                  <Button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={status === s}
                    disabled={disabled}
                    variant={status === s ? "default" : "outline"}
                    onClick={() => {
                      setStatus(s);
                      if (s === "completato") setProgress(100);
                    }}
                  >
                    {SITE_STATUS[s].label}
                  </Button>
                );
              })}
            </div>
          </Field>
          <Field label={`Avanzamento: ${progress}%`}>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={progress}
              disabled={status === "completato"}
              onChange={(e) => setProgress(Number(e.target.value))}
              className="h-8 w-full accent-[#172638]"
              aria-label="Percentuale di avanzamento"
            />
          </Field>
        </div>
        {offline && (
          <InlineNote tone="warning" icon={WifiOff} title="Serve la connessione">
            Lo stato si salva subito sul server e non si mette in coda. Riprova quando torna la rete.
          </InlineNote>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button onClick={save} disabled={pending || offline}>Salva modifiche</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
