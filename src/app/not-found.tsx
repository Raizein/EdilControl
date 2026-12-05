import type { Metadata } from "next";
import Link from "next/link";
import { FileQuestion } from "lucide-react";
import { BrandLogo } from "@/components/layout/brand";
import { StateCard } from "@/components/shared/state-card";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Pagina non trovata" };

/** Pagina 404 per gli indirizzi che non esistono (link vecchi, elementi eliminati). */
export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col bg-muted/40">
      <header className="bg-navy px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <BrandLogo />
      </header>
      <main id="contenuto" className="flex-1 px-4 py-10">
        <StateCard
          as="h1"
          icon={FileQuestion}
          title="Pagina non trovata"
          description="L'indirizzo non esiste o la pagina è stata spostata."
          action={
            <Button asChild>
              <Link href="/dashboard">Torna alla home</Link>
            </Button>
          }
        />
      </main>
    </div>
  );
}
