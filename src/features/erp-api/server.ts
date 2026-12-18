import { createClient } from "@supabase/supabase-js";

/**
 * API per l'ERP (/api/v1) — parte server delle route.
 *
 * Le route NON verificano la chiave: la passano intera alle funzioni `api_v1_*` del database
 * (SECURITY DEFINER), che calcolano sha256, controllano ambito, scadenza, revoca e limiti,
 * scrivono il registro e restituiscono `{ status, body }`. Qui si usa solo la chiave pubblica
 * (anon), senza sessione e senza cookie: nessun service_role.
 *
 * Chiamare le funzioni direttamente con PostgREST equivale a chiamare queste route; per questo
 * l'interruttore delle scritture è solo il flag per azienda nel database (Impostazioni).
 *
 * Nei log: solo nome della funzione e codice d'errore, mai chiave, corpo o risposta.
 */

if (typeof window !== "undefined") {
  throw new Error("erp-api/server è un modulo solo server");
}

export type ApiResult = { status: number; body: unknown };
export type RpcCall = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string } | null }>;

export interface ErpApiDeps {
  rpc: RpcCall | null;
  log: (message: string) => void;
}

/** Corpo massimo di POST /scarichi (uno scarico è poche centinaia di byte). */
export const MAX_BODY_BYTES = 4096;

export function defaultDeps(env: Record<string, string | undefined> = process.env): ErpApiDeps {
  const url = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const anon = env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  if (!url || !anon) return { rpc: null, log: (m) => console.warn(`[api-erp] ${m}`) };
  const client = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { "x-client-info": "edilcontrol-api-erp" } },
  });
  return {
    rpc: async (fn, args) => {
      const { data, error } = await client.rpc(fn, args);
      return { data, error };
    },
    log: (m) => console.warn(`[api-erp] ${m}`),
  };
}

export function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

export function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

/** Chiave dall'header `Authorization: Bearer <chiave>`; stringa vuota se assente (il database risponde 401). */
export function bearerKey(request: Request): string {
  const h = request.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(\S{1,200})\s*$/i.exec(h);
  return m ? m[1] : "";
}

/** Chiama la funzione e traduce `{status, body}` in una Response. Errori del collegamento → 503 senza dettagli. */
export async function callApi(fn: string, args: Record<string, unknown>, deps: ErpApiDeps): Promise<Response> {
  if (!deps.rpc) return json(503, errorBody("servizio_non_configurato", "API non configurata su questo ambiente"));
  let res: { data: unknown; error: { code?: string } | null };
  try {
    res = await deps.rpc(fn, args);
  } catch {
    deps.log(`${fn}: collegamento al database non riuscito`);
    return json(503, errorBody("servizio_non_disponibile", "servizio momentaneamente non disponibile: riprova"), { "retry-after": "30" });
  }
  const r = res.data as ApiResult | null;
  if (res.error || !r || typeof r.status !== "number") {
    deps.log(`${fn}: risposta non valida (${res.error?.code ?? "vuota"})`);
    return json(503, errorBody("servizio_non_disponibile", "servizio momentaneamente non disponibile: riprova"), { "retry-after": "30" });
  }
  const extra: Record<string, string> = {};
  if (r.status === 429) extra["retry-after"] = "60";
  if (r.status === 401) extra["www-authenticate"] = 'Bearer realm="edilcontrol-api"';
  return json(r.status, r.body, extra);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2}))?$/;

type Param = { ok: true; value: string | number | null } | { ok: false; response: Response };
const bad = (name: string, hint: string): Param => ({ ok: false, response: json(422, errorBody("parametro_non_valido", `${name}: ${hint}`)) });

export function uuidParam(url: URL, name: string): Param {
  const v = url.searchParams.get(name);
  if (v === null || v === "") return { ok: true, value: null };
  return UUID.test(v) ? { ok: true, value: v.toLowerCase() } : bad(name, "UUID atteso");
}
export function intParam(url: URL, name: string, min: number, max: number): Param {
  const v = url.searchParams.get(name);
  if (v === null || v === "") return { ok: true, value: null };
  if (!/^\d{1,18}$/.test(v)) return bad(name, "intero non negativo atteso");
  const n = Number(v);
  return n >= min && n <= max ? { ok: true, value: n } : bad(name, `tra ${min} e ${max}`);
}
export function isoParam(url: URL, name: string): Param {
  const v = url.searchParams.get(name);
  if (v === null || v === "") return { ok: true, value: null };
  return ISO.test(v) && !Number.isNaN(Date.parse(v)) ? { ok: true, value: v } : bad(name, "data ISO 8601 attesa (es. 2026-12-16T10:30:00Z)");
}

const CODE = /^[A-Za-z0-9._-]{1,30}$/;
/** Codice ERP obbligatorio (site_code, operator_code): stesso formato verificato dal database. */
export function codeParam(url: URL, name: string): Param {
  const v = (url.searchParams.get(name) ?? "").trim();
  if (v === "") return bad(name, "obbligatorio");
  return CODE.test(v) ? { ok: true, value: v.toUpperCase() } : bad(name, "1-30 caratteri tra lettere, cifre, punto, trattino e trattino basso");
}

type Handler = (request: Request, deps?: ErpApiDeps) => Promise<Response>;

/** GET con parametri di query validati prima di toccare il database. */
function getHandler(fn: string, params: (url: URL) => Record<string, Param>): Handler {
  return async (request, deps = defaultDeps()) => {
    const url = new URL(request.url);
    const parsed = params(url);
    const args: Record<string, unknown> = { p_key: bearerKey(request) };
    for (const [k, p] of Object.entries(parsed)) {
      if (!p.ok) return p.response;
      args[k] = p.value;
    }
    return callApi(fn, args, deps);
  };
}

export const handleArticoli = getHandler("api_v1_articoli", (u) => ({ p_after: uuidParam(u, "after"), p_limit: intParam(u, "limit", 1, 500) }));
export const handleMagazzini = getHandler("api_v1_magazzini", () => ({}));
export const handleCantieri = getHandler("api_v1_cantieri", (u) => ({ p_after: uuidParam(u, "after"), p_limit: intParam(u, "limit", 1, 500) }));
export const handleGiacenze = getHandler("api_v1_giacenze", (u) => ({ p_updated_since: isoParam(u, "updated_since"), p_after_seq: intParam(u, "after_seq", 0, Number.MAX_SAFE_INTEGER) }));
export const handleDisponibilita = getHandler("api_v1_disponibilita", (u) => ({ p_site_code: codeParam(u, "site_code"), p_operator_code: codeParam(u, "operator_code") }));
export const handleMovimenti = getHandler("api_v1_movimenti", (u) => ({ p_after: intParam(u, "after", 0, Number.MAX_SAFE_INTEGER), p_limit: intParam(u, "limit", 1, 500) }));

/** POST /scarichi: JSON, al più MAX_BODY_BYTES; il contenuto lo valida il database. */
/** POST con un oggetto JSON (Content-Type, dimensione e forma controllati prima del database). */
function postHandler(fn: string, what: string): Handler {
  return async (request, deps = defaultDeps()) => {
    const type = request.headers.get("content-type") ?? "";
    if (!/^application\/json\b/i.test(type)) {
      return json(415, errorBody("tipo_non_supportato", "Content-Type: application/json"));
    }
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (declared > MAX_BODY_BYTES) return json(413, errorBody("corpo_troppo_grande", `al massimo ${MAX_BODY_BYTES} byte`));
    const text = await request.text();
    if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
      return json(413, errorBody("corpo_troppo_grande", `al massimo ${MAX_BODY_BYTES} byte`));
    }
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return json(422, errorBody("dati_non_validi", "JSON non valido"));
    }
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      return json(422, errorBody("dati_non_validi", `atteso un oggetto JSON con ${what}`));
    }
    return callApi(fn, { p_key: bearerKey(request), p: body }, deps);
  };
}

export const handleScarichi = postHandler("api_v1_scarichi", "un solo scarico");
/** POST /commesse (0032): commessa in bozza; i campi ammessi li controlla il database. */
export const handleCommesse = postHandler("api_v1_commesse", "una sola commessa");
