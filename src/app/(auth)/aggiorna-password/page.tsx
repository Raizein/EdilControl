import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isAuthEnabled } from "@/config/env";
import { getAuthState } from "@/lib/auth/session";
import { LOGIN_PATH, UPDATE_PASSWORD_PATH } from "@/lib/auth/paths";
import { AuthCard, UpdatePasswordForm } from "@/components/auth/auth-forms";

export const metadata: Metadata = { title: "Imposta la password" };

/**
 * Pagina raggiunta dal link di invito o di recupero (dopo /auth/confirm) oppure
 * dall'app per cambiare la password. Richiede una sessione valida.
 */
export default async function UpdatePasswordPage() {
  if (!isAuthEnabled) redirect("/dashboard");
  const auth = await getAuthState();
  if (auth.status === "anonymous") redirect(`${LOGIN_PATH}?next=${encodeURIComponent(UPDATE_PASSWORD_PATH)}`);

  const name = auth.status === "authenticated" ? auth.user.fullName : null;
  return (
    <AuthCard title="Imposta la password" description={name ? `Account di ${name}.` : "Scegli la password per il tuo account."}>
      <UpdatePasswordForm />
    </AuthCard>
  );
}
