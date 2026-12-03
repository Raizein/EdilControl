import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isAuthEnabled } from "@/config/env";
import { AuthCard, ForgotPasswordForm } from "@/components/auth/auth-forms";

export const metadata: Metadata = { title: "Password dimenticata" };

export default function ForgotPasswordPage() {
  if (!isAuthEnabled) redirect("/dashboard");
  return (
    <AuthCard title="Password dimenticata" description="Inserisci l'email del tuo account: ti invieremo un link per impostarne una nuova.">
      <ForgotPasswordForm />
    </AuthCard>
  );
}
