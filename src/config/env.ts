/**
 * Variabili d'ambiente pubbliche. Le chiavi "service role" NON devono mai avere
 * il prefisso NEXT_PUBLIC_ né essere lette dal codice client.
 */
import { brand } from "@/config/brand";

export const env = {
  demoMode: (process.env.NEXT_PUBLIC_DEMO_MODE ?? "true") !== "false",
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  appName: brand.name,
} as const;

export const isSupabaseConfigured = Boolean(env.supabaseUrl && env.supabaseAnonKey);

/**
 * Autenticazione reale (Supabase Auth) attiva: tutte le modalità diverse dalla demo.
 * Se Supabase non è configurato l'app resta bloccata sulla pagina di accesso
 * (fallisce in modo chiuso, senza mai ricadere sul selettore di ruolo simulato).
 */
export const isAuthEnabled = !env.demoMode;
