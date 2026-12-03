import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { env, isSupabaseConfigured } from "@/config/env";
import type { Database } from "@/types/database";

/**
 * Client Supabase lato server (Server Components, Route Handlers, Server Actions).
 *
 * Agisce con la sessione dell'utente letta dai cookie: le policy RLS restano
 * attive. In Next.js 16 `cookies()` è asincrona. Nei Server Components i cookie
 * sono in sola lettura: il rinnovo della sessione va gestito in `proxy.ts`
 * (la convenzione che sostituisce `middleware.ts`), da aggiungere quando
 * l'autenticazione reale viene attivata.
 */
export async function getSupabaseServerClient(): Promise<SupabaseClient<Database>> {
  if (!isSupabaseConfigured) {
    throw new Error(
      "Supabase non è configurato: impostare NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY.",
    );
  }
  const cookieStore = await cookies();
  return createServerClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Chiamato da un Server Component: i cookie non sono scrivibili qui.
          // Il rinnovo della sessione avviene nel proxy.
        }
      },
    },
  });
}
