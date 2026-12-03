import "server-only";
import { cache } from "react";
import type { AppRole, DemoUser } from "@/types/domain";
import { isSupabaseConfigured } from "@/config/env";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const ROLES: readonly AppRole[] = ["admin", "capocantiere", "operaio"];

export type AuthState =
  | { status: "authenticated"; user: DemoUser; organizationId: string }
  /** Nessuna sessione valida. */
  | { status: "anonymous" }
  /** Account Auth valido ma senza profilo attivo collegato (`profiles.user_id`). */
  | { status: "no-profile" }
  /** Supabase non configurato o non raggiungibile. */
  | { status: "unavailable" };

/**
 * Utente autenticato e relativo profilo applicativo, letti sul server.
 *
 * Identità verificata con `getClaims()`; il profilo è letto con la sessione
 * dell'utente, quindi passa dalle policy RLS: il ruolo non arriva mai dal browser.
 * Memorizzato per la singola richiesta (`cache`).
 */
export const getAuthState = cache(async (): Promise<AuthState> => {
  if (!isSupabaseConfigured) return { status: "unavailable" };
  try {
    const supabase = await getSupabaseServerClient();
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
    const userId = claimsData?.claims?.sub;
    if (claimsError || typeof userId !== "string") return { status: "anonymous" };

    const { data: profile, error } = await supabase
      .from("profiles")
      .select("id, organization_id, full_name, email, role, employee_id, title, active")
      .eq("user_id", userId)
      .eq("active", true)
      .maybeSingle();
    if (error) return { status: "unavailable" };
    if (!profile || !ROLES.includes(profile.role as AppRole)) return { status: "no-profile" };

    return {
      status: "authenticated",
      organizationId: profile.organization_id,
      user: {
        id: profile.id,
        fullName: profile.full_name,
        email: profile.email,
        role: profile.role as AppRole,
        employeeId: profile.employee_id,
        title: profile.title,
      },
    };
  } catch {
    return { status: "unavailable" };
  }
});
