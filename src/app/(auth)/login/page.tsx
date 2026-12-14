import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { brand } from "@/config/brand";
import { isAuthEnabled, isSupabaseConfigured } from "@/config/env";
import { safeRedirectPath } from "@/lib/auth/paths";
import { AuthCard, FormAlert, LoginForm } from "@/components/auth/auth-forms";

export const metadata: Metadata = { title: "Accesso" };

const NOTICES: Record<string, string> = {
  "link-non-valido": "Il link non è valido o è scaduto. Richiedine uno nuovo.",
  "non-disponibile": "Servizio di accesso non disponibile. Riprova tra qualche istante.",
  profilo: "Il tuo account non è collegato a un profilo attivo: chiedi al titolare di abilitarlo.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  // Nella demo non c'è login: si usa il selettore di ruolo simulato.
  if (!isAuthEnabled) redirect("/dashboard");

  const params = await searchParams;
  const rawNext = typeof params.next === "string" ? params.next : undefined;
  const next = rawNext ? safeRedirectPath(rawNext) : undefined;
  const errore = typeof params.errore === "string" ? params.errore : undefined;

  return (
    <AuthCard title={`Accedi a ${brand.name}`} description="Usa l'email e la password del tuo account aziendale.">
      {isSupabaseConfigured ? (
        <LoginForm next={next} notice={errore ? NOTICES[errore] : undefined} />
      ) : (
        <FormAlert tone="error">
          Accesso non ancora configurato su questo server. Contatta chi gestisce l&apos;installazione di {brand.name}.
        </FormAlert>
      )}
    </AuthCard>
  );
}
