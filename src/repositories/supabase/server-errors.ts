/**
 * Errori delle scritture verso Supabase, tradotti in messaggi per l'utente.
 * Modulo senza dipendenze dal client Supabase: lo usa anche lo store.
 */

/**
 * Codici d'errore stabili delle RPC (migrazione 20261210000006): il messaggio del
 * server inizia con il codice, seguito da una spiegazione in italiano.
 */
export type ServerErrorCode = "EC_GIACENZA" | "EC_PERMESSO" | "EC_DATI" | "EC_CHIAVE" | "EC_STATO";

export interface ServerError {
  code: ServerErrorCode | null;
  /** Testo da mostrare all'utente, senza il codice. */
  message: string;
}

export const GENERIC_SERVER_ERROR = "Operazione non riuscita. Riprova; se il problema continua, contatta l'assistenza.";
export const NETWORK_ERROR = "Connessione assente: nulla è stato registrato. Riprova.";

/** Errori di PostgreSQL/PostgREST senza codice EC_*: solo quelli con un significato chiaro per l'utente. */
const POSTGRES_MESSAGES: Record<string, string> = {
  "42501": "Non hai i permessi per questa operazione.",
  "23505": "Esiste già un elemento con lo stesso codice: controlla e riprova.",
};

export function parseServerError(error: { message?: string; code?: string } | null | undefined): ServerError | null {
  if (!error) return null;
  const raw = error.message ?? "";
  const match = /^(EC_GIACENZA|EC_PERMESSO|EC_DATI|EC_CHIAVE|EC_STATO):\s*([\s\S]*)$/.exec(raw);
  if (!match) return { code: null, message: (error.code && POSTGRES_MESSAGES[error.code]) || GENERIC_SERVER_ERROR };
  const text = match[2];
  return { code: match[1] as ServerErrorCode, message: text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?]$/.test(text) ? "" : ".") };
}

/**
 * Scrittura non riuscita. `network`: la richiesta non ha avuto risposta (nessuna conferma dal server);
 * `server`: il server ha risposto con un errore (nulla è stato registrato: le RPC sono transazionali).
 */
export class RemoteWriteError extends Error {
  constructor(
    readonly kind: "network" | "server",
    readonly serverError: { message?: string; code?: string } | null = null,
  ) {
    super(kind === "network" ? NETWORK_ERROR : (parseServerError(serverError)?.message ?? GENERIC_SERVER_ERROR));
    this.name = "RemoteWriteError";
  }
}

/** Un errore restituito da supabase-js senza codice e con un testo da `fetch` è un errore di rete. */
export function isNetworkError(error: { message?: string; code?: string } | null | undefined): boolean {
  if (!error) return false;
  return !error.code && /fetch|network|load failed|connessione/i.test(error.message ?? "");
}

/** Messaggio per l'utente da qualsiasi errore di una scrittura. */
export function remoteErrorMessage(e: unknown): string {
  if (e instanceof RemoteWriteError) return e.message;
  if (e instanceof TypeError) return NETWORK_ERROR;
  return GENERIC_SERVER_ERROR;
}
