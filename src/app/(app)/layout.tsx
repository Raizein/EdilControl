import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { AuthBlocked } from "@/components/auth/auth-blocked";
import { isAuthEnabled } from "@/config/env";
import { LOGIN_PATH } from "@/lib/auth/paths";
import { getAuthState } from "@/lib/auth/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Demo: nessuna lettura di cookie, le pagine restano statiche.
  if (!isAuthEnabled) return <AppShell>{children}</AppShell>;

  // Seconda verifica dopo il proxy: identità e profilo letti sul server.
  const auth = await getAuthState();
  if (auth.status === "anonymous") redirect(LOGIN_PATH);
  if (auth.status === "no-profile") return <AuthBlocked reason="no-profile" />;
  if (auth.status === "unavailable") return <AuthBlocked reason="unavailable" />;

  return <AppShell authUser={auth.user}>{children}</AppShell>;
}
