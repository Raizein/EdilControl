"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/shared/form-field";
import { useSubmitGuard } from "@/hooks/use-submit-guard";
import { ACTIVITY_STATUS } from "@/config/labels";
import { updateActivityProgress } from "@/features/activities/service";
import { useActions } from "@/store/hooks";
import type { Activity, ActivityStatus } from "@/types/domain";
import { parseDecimal } from "@/lib/utils/decimal";

/** Aggiornamento rapido di stato, percentuale e ore lavorate di un'attività. */
export function ActivityProgressDialog({ activity, trigger }: { activity: Activity; trigger: React.ReactNode }) {
  const { run } = useActions();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<ActivityStatus>(activity.status);
  const [progress, setProgress] = useState(activity.progress);
  const [hours, setHours] = useState("");
  // Doppio clic su «Salva aggiornamento»: il secondo invio è ignorato (altrimenti le ore si sommano due volte).
  const guard = useSubmitGuard();

  const reset = () => {
    setStatus(activity.status);
    setProgress(activity.progress);
    setHours("");
  };

  const save = guard.wrap(() => {
    const addHours = hours.trim() ? parseDecimal(hours) : 0;
    const res = run(updateActivityProgress, { id: activity.id, status, progress, addHours }, { success: "Attività aggiornata" });
    if (res.ok) {
      guard.done();
      setOpen(false);
    }
  });

  return (
    <Dialog open={open} onOpenChange={(o) => { if (o) { guard.reset(); reset(); } setOpen(o); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Aggiorna attività</DialogTitle>
          <DialogDescription>{activity.title}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4">
          <Field label="Stato">
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Stato">
              {(Object.keys(ACTIVITY_STATUS) as ActivityStatus[]).map((s) => (
                <Button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={status === s}
                  variant={status === s ? "default" : "outline"}
                  onClick={() => {
                    setStatus(s);
                    if (s === "completata") setProgress(100);
                    else if (s !== "bloccata" && progress === 100) setProgress(95);
                  }}
                >
                  {ACTIVITY_STATUS[s].label}
                </Button>
              ))}
            </div>
          </Field>
          <Field label={`Avanzamento: ${progress}%`}>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={progress}
              onChange={(e) => {
                const value = Number(e.target.value);
                setProgress(value);
                // Stato coerente con la percentuale: sotto il 100% un'attività completata torna "In corso",
                // al 100% diventa completata (salvo se bloccata).
                if (value < 100 && status === "completata") setStatus("in_corso");
                if (value === 100 && status !== "bloccata") setStatus("completata");
              }}
              className="h-8 w-full accent-[#172638]"
              aria-label="Percentuale di avanzamento"
            />
          </Field>
          <Field label="Ore lavorate da aggiungere" hint={`Ore lavorate finora: ${activity.actualHours} su ${activity.plannedHours} previste`}>
            <Input type="text" inputMode="decimal" step="0.5" min={0} max={24} value={hours} onChange={(e) => setHours(e.target.value)} placeholder="0" />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button onClick={save}>Salva aggiornamento</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
