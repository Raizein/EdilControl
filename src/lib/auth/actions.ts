"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isAuthEnabled, isSupabaseConfigured } from "@/config/env";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { DEFAULT_AFTER_LOGIN, LOGIN_PATH, PASSWORD_MIN_LENGTH, UPDATE_PASSWORD_PATH, safeRedirectPath } from "./paths";

/** Stato restituito ai form (useActionState). */
export interface AuthFormState {
  error?: string;
  fieldErrors?: Partial<Record<"email" | "password" | "confirm", string>>;
  /** Messaggio di esito positivo (es. email di recupero inviata). */
  message?: string;
  /** Email digitata, per ripopolare il campo dopo un errore. */
  email?: string;
}

const NOT_CONFIGURED = "Accesso non ancora configurato su questo server. Contatta chi gestisce l'installazione.";
const UNREACHABLE = "Servizio di accesso non raggiungibile. Riprova tra qualche istante.";

const emailField = z.string().trim().toLowerCase().min(1, "Inserisci l'email").max(254, "L'email può avere al massimo 254 caratteri").email("Email non valida: controlla di averla scritta per intero");

const newPasswordField = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `La password deve avere almeno ${PASSWORD_MIN_LENGTH} caratteri`)
  .max(72, "La password può avere al massimo 72 caratteri");

function guard(): string | null {
  if (!isAuthEnabled) return "Accesso disattivato nella modalità demo.";
  if (!isSupabaseConfigured) return NOT_CONFIGURED;
  return null;
}

function isNetworkError(error: { name?: string; status?: number } | null): boolean {
  return Boolean(error && (error.name === "AuthRetryableFetchError" || error.status === 0 || (error.status ?? 0) >= 500));
}

/** Origine pubblica dell'app, per i link nelle email di Supabase. */
async function appOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function signIn(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const blocked = guard();
  if (blocked) return { error: blocked };

  const rawEmail = String(formData.get("email") ?? "");
  const parsed = z
    .object({ email: emailField, password: z.string().min(1, "Inserisci la password").max(72, "La password può avere al massimo 72 caratteri") })
    .safeParse({ email: rawEmail, password: formData.get("password") ?? "" });
  if (!parsed.success) {
    const f = parsed.error.flatten().fieldErrors;
    return { email: rawEmail, fieldErrors: { email: f.email?.[0], password: f.password?.[0] } };
  }

  let destination: string;
  try {
    const supabase = await getSupabaseServerClient();
    const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
    if (error || !data.user) {
      if (isNetworkError(error)) return { email: rawEmail, error: UNREACHABLE };
      if (error?.code === "email_not_confirmed") return { email: rawEmail, error: "Email non ancora confermata: apri il link che hai ricevuto per email." };
      if (error?.status === 429) return { email: rawEmail, error: "Troppi tentativi. Attendi qualche minuto e riprova." };
      // Messaggio unico: non rivela se l'email esiste.
      return { email: rawEmail, error: "Email o password non corretti." };
    }

    // L'account deve essere collegato a un profilo attivo (letto via RLS).
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("id")
      .eq("user_id", data.user.id)
      .eq("active", true)
      .maybeSingle();
    if (profileError) {
      await supabase.auth.signOut();
      return { email: rawEmail, error: UNREACHABLE };
    }
    if (!profile) {
      await supabase.auth.signOut();
      return { email: rawEmail, error: "Account non abilitato: chiedi al titolare di collegarlo a un profilo attivo." };
    }
    destination = safeRedirectPath(formData.get("next"));
  } catch {
    return { email: rawEmail, error: UNREACHABLE };
  }
  redirect(destination);
}

export async function signOut(): Promise<void> {
  if (isAuthEnabled && isSupabaseConfigured) {
    try {
      const supabase = await getSupabaseServerClient();
      // scope "local": chiude solo la sessione di questo dispositivo.
      await supabase.auth.signOut({ scope: "local" });
    } catch {
      /* si prosegue comunque verso il login */
    }
  }
  redirect(LOGIN_PATH);
}

export async function requestPasswordReset(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const blocked = guard();
  if (blocked) return { error: blocked };

  const rawEmail = String(formData.get("email") ?? "");
  const parsed = emailField.safeParse(rawEmail);
  if (!parsed.success) return { email: rawEmail, fieldErrors: { email: parsed.error.issues[0]?.message } };

  try {
    const supabase = await getSupabaseServerClient();
    const redirectTo = `${await appOrigin()}/auth/confirm?next=${encodeURIComponent(UPDATE_PASSWORD_PATH)}`;
    const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, { redirectTo });
    if (isNetworkError(error)) return { email: rawEmail, error: UNREACHABLE };
    if (error?.status === 429) return { email: rawEmail, error: "Troppe richieste. Attendi qualche minuto e riprova." };
  } catch {
    return { email: rawEmail, error: UNREACHABLE };
  }
  // Stessa risposta che l'email esista o no.
  return {
    email: rawEmail,
    message: "Se l'indirizzo corrisponde a un account, riceverai a breve un'email con il link per impostare una nuova password.",
  };
}

export async function updatePassword(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const blocked = guard();
  if (blocked) return { error: blocked };

  const parsed = z
    .object({ password: newPasswordField, confirm: z.string() })
    .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Le password non coincidono" })
    .safeParse({ password: formData.get("password") ?? "", confirm: formData.get("confirm") ?? "" });
  if (!parsed.success) {
    const f = parsed.error.flatten().fieldErrors;
    return { fieldErrors: { password: f.password?.[0], confirm: f.confirm?.[0] } };
  }

  try {
    const supabase = await getSupabaseServerClient();
    // Verifica della sessione dentro l'azione: il proxy da solo non basta.
    const { data: claims } = await supabase.auth.getClaims();
    if (!claims?.claims?.sub) return { error: "Sessione scaduta: apri di nuovo il link ricevuto per email oppure accedi." };

    const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
    if (error) {
      if (isNetworkError(error)) return { error: UNREACHABLE };
      if (error.code === "same_password") return { fieldErrors: { password: "Scegli una password diversa da quella attuale" } };
      if (error.code === "weak_password") return { fieldErrors: { password: "Password troppo debole: usa lettere, numeri e simboli" } };
      if (error.code === "reauthentication_needed") return { error: "Per sicurezza accedi di nuovo prima di cambiare la password." };
      return { error: "Impossibile aggiornare la password. Riprova." };
    }
  } catch {
    return { error: UNREACHABLE };
  }
  redirect(`${DEFAULT_AFTER_LOGIN}?password=aggiornata`);
}
