import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { isAuthEnabled, isSupabaseConfigured } from "@/config/env";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { DEFAULT_AFTER_LOGIN, LOGIN_PATH, UPDATE_PASSWORD_PATH, safeRedirectPath } from "@/lib/auth/paths";

const OTP_TYPES: readonly EmailOtpType[] = ["invite", "recovery", "signup", "magiclink", "email", "email_change"];

/** Link che portano a impostare una password (invito, recupero). */
const NEEDS_PASSWORD: readonly EmailOtpType[] = ["invite", "recovery"];

/**
 * Destinazione dei link inviati da Supabase Auth per email (invito, recupero
 * password, conferma). Accetta sia `token_hash` + `type` (modelli email
 * personalizzati, vedi docs/architettura.md) sia `code` (flusso PKCE).
 * Scambia il token con una sessione nei cookie e prosegue.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const fail = (reason: string) => NextResponse.redirect(new URL(`${LOGIN_PATH}?errore=${reason}`, request.url));

  if (!isAuthEnabled || !isSupabaseConfigured) return fail("non-disponibile");

  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");
  const fallback = type && NEEDS_PASSWORD.includes(type) ? UPDATE_PASSWORD_PATH : DEFAULT_AFTER_LOGIN;
  const next = safeRedirectPath(searchParams.get("next"), fallback);

  try {
    const supabase = await getSupabaseServerClient();
    if (tokenHash && type && OTP_TYPES.includes(type)) {
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
      if (!error) return NextResponse.redirect(new URL(next, request.url));
    } else if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) return NextResponse.redirect(new URL(next, request.url));
    }
  } catch {
    return fail("non-disponibile");
  }
  return fail("link-non-valido");
}
