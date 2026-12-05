"use client";

import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StateCard } from "./state-card";

/**
 * Contenuto delle pagine di errore (`error.tsx`): dice cosa è successo e offre
 * due uscite, riprovare o tornare alla home. Nessun dettaglio tecnico all'utente.
 */
export function RouteErrorState({ retry }: { retry: () => void }) {
  return (
    <StateCard
      as="h1"
      tone="danger"
      icon={TriangleAlert}
      title="Si è verificato un errore"
      description="Non è stato possibile mostrare questa pagina. Riprova; se il problema continua, torna alla home."
      action={
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" onClick={() => retry()}>
            Riprova
          </Button>
          <Button asChild variant="outline">
            <Link href="/dashboard">Torna alla home</Link>
          </Button>
        </div>
      }
    />
  );
}
