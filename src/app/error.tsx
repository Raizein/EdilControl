"use client"; // I confini di errore devono essere Client Component.

import { useEffect } from "react";
import { RouteErrorState } from "@/components/shared/route-error";

/** Errore fuori dalle pagine dell'app (accesso, struttura comune). */
export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main id="contenuto" className="min-h-dvh bg-muted/40 px-4 py-10">
      <RouteErrorState retry={retry} />
    </main>
  );
}
