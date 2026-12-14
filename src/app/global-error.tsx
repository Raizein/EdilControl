"use client"; // I confini di errore devono essere Client Component.

import { brand } from "@/config/brand";
import { useEffect } from "react";
import "./globals.css";

/**
 * Errore nella struttura principale: sostituisce l'intero documento, quindi ha
 * <html>, <body> e stili propri. Il link usa un ricaricamento completo della pagina.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="it">
      <body className="min-h-dvh bg-muted/40 font-sans antialiased">
        <title>{`Errore · ${brand.name}`}</title>
        <main id="contenuto" className="px-4 py-10">
          <div role="alert" className="mx-auto mt-6 max-w-md rounded-lg border border-danger/30 bg-card px-6 py-8 text-center shadow-xs md:mt-10">
            <h1 className="text-base font-semibold text-navy">Si è verificato un errore</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Non è stato possibile caricare {brand.name}. Riprova; se il problema continua, ricarica la pagina più tardi.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => retry()}
                className="inline-flex h-11 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-navy-2 focus-visible:ring-3 focus-visible:ring-ring/70 focus-visible:outline-none md:h-9"
              >
                Riprova
              </button>
              <a
                href="/dashboard"
                className="inline-flex h-11 items-center rounded-md border border-border bg-card px-4 text-sm font-medium shadow-xs hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/70 focus-visible:outline-none md:h-9"
              >
                Torna alla home
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
