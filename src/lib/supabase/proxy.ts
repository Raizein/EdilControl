import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { env, isSupabaseConfigured } from "@/config/env";
import type { Database } from "@/types/database";

export interface SessionResult {
  /** Risposta che prosegue verso la pagina, con gli eventuali cookie di sessione rinnovati. */
  response: NextResponse;
  /** ID dell'utente Supabase Auth se il token è valido, altrimenti `null`. */
  userId: string | null;
}

/**
 * Rinnova la sessione Supabase per la richiesta corrente (da chiamare solo in `proxy.ts`).
 *
 * Il token viene verificato con `getClaims()` (firma del JWT), non letto
 * ciecamente dal cookie. Se il token è scaduto la libreria usa il refresh token
 * e scrive i nuovi cookie sia sulla richiesta (per i Server Components) sia
 * sulla risposta (per il browser), insieme alle intestazioni anti-cache.
 */
export async function updateSession(request: NextRequest): Promise<SessionResult> {
  let response = NextResponse.next({ request });
  if (!isSupabaseConfigured) return { response, userId: null };

  const supabase = createServerClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
      },
    },
  });

  // Nessun codice tra createServerClient e getClaims: il rinnovo deve avvenire qui.
  try {
    const { data } = await supabase.auth.getClaims();
    const sub = data?.claims?.sub;
    return { response, userId: typeof sub === "string" ? sub : null };
  } catch {
    // Servizio Auth non raggiungibile: si tratta l'utente come non autenticato.
    return { response, userId: null };
  }
}

/**
 * Redirect che conserva i cookie (e le intestazioni anti-cache) impostati da
 * `updateSession`: senza, un token appena rinnovato andrebbe perso.
 */
export function redirectWithSession(from: NextResponse, url: URL): NextResponse {
  const redirect = NextResponse.redirect(url);
  for (const cookie of from.cookies.getAll()) redirect.cookies.set(cookie);
  for (const key of ["cache-control", "expires", "pragma"]) {
    const value = from.headers.get(key);
    if (value) redirect.headers.set(key, value);
  }
  return redirect;
}
