import { NextResponse, type NextRequest } from "next/server";
import { isAuthEnabled } from "@/config/env";
import { DEFAULT_AFTER_LOGIN, isErpApiPath, isGuestOnlyPath, isPublicPath, loginUrlFor } from "@/lib/auth/paths";
import { redirectWithSession, updateSession } from "@/lib/supabase/proxy";

/**
 * Proxy (ex middleware) di EDILCONTROL.
 *
 * - Demo: non fa nulla, l'app resta statica.
 * - Autenticazione reale: rinnova la sessione Supabase a ogni richiesta, manda al
 *   login chi non è autenticato e rimanda all'app chi apre il login già autenticato.
 *
 * Il proxy è solo il primo filtro: il layout dell'app verifica di nuovo utente e
 * profilo, le Server Action verificano la sessione e i dati sono protetti da RLS.
 */
export async function proxy(request: NextRequest) {
  // API per l'ERP: niente sessione né rinvio al login; la chiave API è verificata nel database.
  if (isErpApiPath(request.nextUrl.pathname)) return NextResponse.next();
  if (!isAuthEnabled) return NextResponse.next();

  const { response, userId } = await updateSession(request);
  const { pathname, search } = request.nextUrl;

  if (!userId && !isPublicPath(pathname)) {
    return redirectWithSession(response, new URL(loginUrlFor(pathname, search), request.url));
  }
  if (userId && isGuestOnlyPath(pathname)) {
    return redirectWithSession(response, new URL(DEFAULT_AFTER_LOGIN, request.url));
  }
  return response;
}

export const config = {
  matcher: [
    // Tutto tranne asset statici, ottimizzazione immagini e file con estensione di immagine.
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
