"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field } from "@/components/shared/form-field";
import { SITE_STATUS } from "@/config/labels";
import { updateSiteStatus } from "@/features/sites/service";
import { useActions, useCurrentUser } from "@/store/hooks";
import type { Site, SiteStatus } from "@/types/domain";

/** Aggiornamento rapido di stato e avanzamento del cantiere. */
export function SiteStatusDialog({ site, trigger }: { site: Site; trigger: React.ReactNode }) {
  const user = useCurrentUser();
  const { run } = useActions();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<SiteStatus>(site.status);
  const [progress, setProgress] = useState(site.progress);
  const adminOnly: SiteStatus[] = ["completato", "archiviato"];

  const save = () => {
    const res = run(updateSiteStatus, { id: site.id, status, progress }, { success: "Stato del cantiere aggiornato" });
    if (res.ok) setOpen(false);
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
          <Field label="Stato" hint={user.role !== "admin" ? "Solo il titolare può completare o archiviare un cantiere." : undefined}>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Stato del cantiere">
              {(Object.keys(SITE_STATUS) as SiteStatus[]).map((s) => {
                const disabled = user.role !== "admin" && adminOnly.includes(s);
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
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button onClick={save}>Salva modifiche</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
