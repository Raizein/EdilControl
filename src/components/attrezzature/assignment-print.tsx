"use client";

import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NotFoundState } from "@/components/shared/misc";
import { useGeneratedAt } from "@/components/magazzino/temporanei/operation-print";
import { visibleAssignmentRows } from "@/features/equipment/assignments";
import { useCurrentUser, useDb } from "@/store/hooks";
import { formatDateTime, formatGeneratedAt } from "@/lib/utils/format";
import type { ID } from "@/types/domain";

/**
 * Foglio di assegnazione stampabile (A4, una pagina, «Salva come PDF» dal browser). Usa le etichette salvate
 * nella riga del registro: il foglio resta uguale anche se un nome cambia dopo.
 */
export function AssignmentPrintSheet({ id }: { id: ID }) {
  const db = useDb();
  const user = useCurrentUser();
  const stamp = useGeneratedAt();
  const rows = visibleAssignmentRows(db, user);
  const r = rows.find((x) => x.id === id);
  if (!r) return <NotFoundState what="assegnazione" gender="f" backHref="/attrezzature/assegnazioni" backLabel="Registro assegnazioni" />;

  const target = r.cancelsId ? db.assignmentLog.find((x) => x.id === r.cancelsId) : undefined;
  const cancelRow = db.assignmentLog.find((x) => x.cancelsId === r.id);
  const org = db.organization?.name ?? "";
  const title = r.kind === "annullamento" ? "Annullamento di assegnazione" : "Foglio di assegnazione";
  const fields = [
    { label: "Responsabile", before: r.prevResponsibleLabel, after: r.responsibleLabel },
    { label: "Mezzo", before: r.prevVehicleLabel, after: r.vehicleLabel },
    { label: "Commessa", before: r.prevSiteLabel, after: r.siteLabel },
  ];

  return (
    <div className="print-sheet mx-auto max-w-[210mm] text-[13px] leading-snug text-black">
      <style>{`@page { size: A4; margin: 14mm; } @media print { .print-sheet { max-width: none; } html, body { background: #fff !important; } }`}</style>
      <div className="mb-4 flex flex-wrap gap-2 print:hidden">
        <Button asChild variant="outline"><Link href={`/attrezzature/assegnazioni`}><ArrowLeft /> Indietro</Link></Button>
        <Button onClick={() => window.print()}><Printer /> Stampa / Salva come PDF</Button>
      </div>

      {/* Altezza utile di una pagina A4: «Generato il» in basso a destra senza passare a una seconda pagina. */}
      <article className="flex flex-col rounded-md border bg-white p-5 print:min-h-[262mm] print:rounded-none print:border-0 print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-black/60 pb-3">
          <div>
            {org && <p className="text-xs uppercase tracking-wide">{org}</p>}
            <h1 className="text-lg font-bold">{title}</h1>
            <p className="break-words">{r.equipmentLabel}</p>
          </div>
          <div className="text-right">
            <p className="font-mono text-base font-bold">{r.number}</p>
            <p>{formatDateTime(r.createdAt)}</p>
          </div>
        </header>

        {target && <p className="mt-3 font-semibold">Annulla l&apos;assegnazione {target.number}.</p>}
        {cancelRow && <p className="mt-3 font-semibold">Questa assegnazione è stata annullata con {cancelRow.number}.</p>}

        <table className="mt-3 w-full border-collapse">
          <thead>
            <tr className="border-y border-black/60 text-left">
              <th scope="col" className="py-1.5 pr-2">Voce</th>
              <th scope="col" className="py-1.5 pr-2">Prima</th>
              <th scope="col" className="py-1.5">Dopo</th>
            </tr>
          </thead>
          <tbody>
            {fields.map((f) => (
              <tr key={f.label} className="border-b border-black/20 align-top">
                <th scope="row" className="py-1.5 pr-2 text-left font-normal">{f.label}</th>
                <td className="py-1.5 pr-2 break-words">{f.before || "—"}</td>
                <td className="py-1.5 font-semibold break-words">{f.after || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 py-3 sm:grid-cols-2 print:grid-cols-2">
          <div><dt className="text-xs uppercase">Registrata da</dt><dd>{r.createdByLabel || "—"}</dd></div>
          {r.note && <div className="sm:col-span-2 print:col-span-2"><dt className="text-xs uppercase">{r.kind === "annullamento" ? "Motivo" : "Note"}</dt><dd className="break-words">{r.note}</dd></div>}
        </dl>

        <section className="mt-8 grid grid-cols-1 gap-8 sm:grid-cols-2 print:grid-cols-2 break-inside-avoid" aria-label="Firme">
          <div>
            <p className="text-xs uppercase">Consegnato da</p>
            <div className="mt-10 border-b border-black" />
            <p className="mt-1 text-xs">{r.createdByLabel}</p>
          </div>
          <div>
            <p className="text-xs uppercase">Ricevuto da</p>
            <div className="mt-10 border-b border-black" />
            <p className="mt-1 text-xs">{r.responsibleLabel}</p>
          </div>
        </section>

        <footer className="mt-auto flex flex-wrap items-end justify-between gap-x-4 gap-y-1 pt-8 text-[10px]">
          <p>Documento interno del registro assegnazioni.</p>
          <p className="ml-auto text-right tabular" data-testid="generated-at">{stamp ? formatGeneratedAt(stamp) : ""}</p>
        </footer>
      </article>
    </div>
  );
}
