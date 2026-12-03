import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { env, isSupabaseConfigured } from "@/config/env";
import type { Database } from "@/types/database";

/**
 * Client Supabase per il browser (componenti client).
 *
 * Usa SOLO la chiave pubblica "anon": ogni accesso ai dati è filtrato dalle
 * policy RLS definite in `supabase/migrations`. La chiave service role non deve
 * mai arrivare al browser.
 *
 * Nella demo (NEXT_PUBLIC_DEMO_MODE=true, impostazione predefinita) questo client
 * non viene usato: i dati vivono in localStorage/IndexedDB.
 */
let browserClient: SupabaseClient<Database> | null = null;

export function getSupabaseBrowserClient(): SupabaseClient<Database> {
  if (!isSupabaseConfigured) {
    throw new Error(
      "Supabase non è configurato: impostare NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY.",
    );
  }
  browserClient ??= createBrowserClient<Database>(env.supabaseUrl, env.supabaseAnonKey);
  return browserClient;
}
