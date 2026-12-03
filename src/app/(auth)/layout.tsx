import { BrandLogo } from "@/components/layout/brand";

/** Pagine di accesso: fuori dalla struttura dell'app, nessun dato caricato. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-muted/40">
      <header className="bg-navy px-4 py-3">
        <BrandLogo />
      </header>
      <main id="contenuto" className="flex flex-1 items-start justify-center px-4 py-10 sm:items-center sm:py-16">
        <div className="w-full max-w-sm">{children}</div>
      </main>
      <footer className="px-4 pb-6 text-center text-xs text-muted-foreground">
        Accesso riservato al personale autorizzato.
      </footer>
    </div>
  );
}
