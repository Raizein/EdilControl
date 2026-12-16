/**
 * Regole di instradamento dell'autenticazione, senza dipendenze da Next.js o
 * Supabase (testabili in isolamento).
 */

export const LOGIN_PATH = "/login";
export const UPDATE_PASSWORD_PATH = "/aggiorna-password";
export const DEFAULT_AFTER_LOGIN = "/dashboard";
export const PASSWORD_MIN_LENGTH = 8;

/** Pagine raggiungibili senza sessione. */
const PUBLIC_PATHS = [LOGIN_PATH, "/password-dimenticata", "/auth/confirm"];

/** Pagine di accesso: chi è già autenticato viene rimandato all'app. */
const GUEST_ONLY_PATHS = [LOGIN_PATH, "/password-dimenticata"];

const matches = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => matches(pathname, p));
}

/** API per l'ERP: autenticata con chiave API (verificata nel database), non con la sessione. */
export function isErpApiPath(pathname: string): boolean {
  return matches(pathname, "/api/v1");
}

export function isGuestOnlyPath(pathname: string): boolean {
  return GUEST_ONLY_PATHS.some((p) => matches(pathname, p));
}

/**
 * Percorso interno sicuro a cui tornare dopo l'accesso. Accetta solo percorsi
 * relativi alla stessa origine: niente `//host`, `/\host`, schemi o caratteri di
 * controllo (open redirect). In tutti gli altri casi restituisce la dashboard.
 */
export function safeRedirectPath(value: unknown, fallback: string = DEFAULT_AFTER_LOGIN): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\\]/.test(value)) return fallback;
  try {
    const url = new URL(value, "http://edilcontrol.invalid");
    if (url.origin !== "http://edilcontrol.invalid") return fallback;
    if (isGuestOnlyPath(url.pathname) || matches(url.pathname, "/auth")) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

/** URL di accesso che, dopo il login, riporta alla pagina richiesta. */
export function loginUrlFor(pathname: string, search = ""): string {
  const next = safeRedirectPath(`${pathname}${search}`, "");
  return next && next !== DEFAULT_AFTER_LOGIN && next !== "/" ? `${LOGIN_PATH}?next=${encodeURIComponent(next)}` : LOGIN_PATH;
}
