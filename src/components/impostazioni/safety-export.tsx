"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Archive, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/shared/section-card";
import { InlineNote } from "@/components/shared/inline-note";
import { appStore } from "@/store/app-store";
import { useDb, usePermission } from "@/store/hooks";
import { buildSafetyExport, type SafetyExport } from "@/features/inventory/safety-export";
import { downloadBlob } from "@/lib/utils/csv";
import { formatDateTime } from "@/lib/utils/format";

/**
 * Esportazione di sicurezza (solo titolare). Prima di offrire il file rilegge tutto dal database e confronta i
 * conteggi con il server: se qualcosa non coincide, il file NON si scarica e il motivo è scritto in chiaro.
 */
export function SafetyExportCard() {
  const can = usePermission();
  const db = useDb();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<SafetyExport | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  if (!can("settings.manage")) return null;

  const run = async () => {
    setBusy(true);
    setDone(null);
    setProblems([]);
    try {
      const fresh = await appStore.freshForExport();
      const result = await buildSafetyExport(fresh.db, { now: new Date(), server: fresh.server });
      if (result.problems.length > 0) {
        setProblems(result.problems);
        toast.error("Esportazione non completa: il file non è stato scaricato.");
        return;
      }
      downloadBlob(result.filename, new Blob([result.zip as BlobPart], { type: "application/zip" }));
      setDone(result);
      toast.success("Esportazione di sicurezza scaricata");
    } catch (e) {
      setProblems([e instanceof Error ? e.message : "Non è stato possibile leggere i dati dal database."]);
      toast.error("Esportazione non riuscita: il file non è stato scaricato.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SectionCard
      id="esportazione-sicurezza"
      className="min-w-0 scroll-mt-24"
      title={<span className="flex items-center gap-2"><Archive className="size-4" /> Esportazione di sicurezza</span>}
      description="Giacenze, registro completo dei movimenti e anagrafiche in file CSV (apribili con Excel), con un file di controllo."
    >
      <p className="text-sm text-muted-foreground">
        Prima di scaricare, l&apos;app rilegge tutto dal database e controlla che i movimenti letti siano tutti quelli del server e che le giacenze tornino.
        Il file contiene costi e nomi: conservalo in un posto riservato. Non include foto e documenti.
        Attualmente in memoria: {db.movements.length} movimenti, {db.products.length} articoli.
      </p>
      <div className="mt-4">
        <Button variant="outline" onClick={() => void run()} disabled={busy}>
          <Download /> {busy ? "Controllo e preparazione…" : "Scarica esportazione di sicurezza"}
        </Button>
      </div>
      {problems.length > 0 && (
        <InlineNote className="mt-4" tone="danger" alert title="Esportazione non completa: nulla è stato scaricato">
          <ul className="list-disc pl-4">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
          <p className="mt-1">Riprova tra poco. Se si ripete, non usare questo file e avvisa chi gestisce il sistema.</p>
        </InlineNote>
      )}
      {done && (
        <InlineNote className="mt-4" tone="success" title={`Scaricato ${done.filename}`}>
          <p>Controllo del {formatDateTime(new Date().toISOString())}: {done.control.filter((c) => c.file === "movimenti.csv").map((c) => `${c.rows} movimenti`).join("")} e {done.control.filter((c) => c.file === "giacenze.csv").map((c) => `${c.rows} righe di giacenza`).join("")}, tutti verificati.</p>
          <p>Le somme e le impronte (SHA-256) di ogni file sono in controllo.csv dentro lo ZIP.</p>
        </InlineNote>
      )}
    </SectionCard>
  );
}
