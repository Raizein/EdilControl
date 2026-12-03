import { LogOut, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/layout/brand";
import { signOut } from "@/lib/auth/actions";

const COPY = {
  "no-profile": {
    title: "Account non abilitato",
    text: "Il tuo accesso è valido, ma l'account non è collegato a un profilo attivo dell'impresa. Chiedi al titolare di abilitarlo, poi accedi di nuovo.",
  },
  unavailable: {
    title: "Servizio non disponibile",
    text: "Non è stato possibile verificare il tuo profilo. Controlla la connessione e riprova tra qualche istante.",
  },
} as const;

/** Schermata mostrata al posto dell'app quando la sessione non basta per entrare. */
export function AuthBlocked({ reason }: { reason: keyof typeof COPY }) {
  const { title, text } = COPY[reason];
  return (
    <div className="flex min-h-dvh flex-col bg-muted/40">
      <header className="bg-navy px-4 py-3">
        <BrandLogo />
      </header>
      <main id="contenuto" className="flex flex-1 items-start justify-center px-4 py-16">
        <section className="w-full max-w-sm rounded-xl border bg-card p-6 shadow-sm">
          <h1 className="text-lg font-semibold text-navy">{title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{text}</p>
          <div className="mt-5 flex flex-col gap-2">
            {reason === "unavailable" && (
              <Button asChild>
                {/* Link semplice: ricarica la pagina corrente lato server. */}
                <a href="">
                  <RotateCw /> Riprova
                </a>
              </Button>
            )}
            <form action={signOut}>
              <Button type="submit" variant={reason === "unavailable" ? "outline" : "default"} className="w-full">
                <LogOut /> Esci
              </Button>
            </form>
          </div>
        </section>
      </main>
    </div>
  );
}
