import { z } from "zod";

/**
 * Protocollo tra la pagina dell'Assistente digitale e la route server `/api/assistant`.
 * Modulo condiviso (browser e server): contiene solo tipi, limiti e messaggi, nessun segreto.
 */

/** Modello Cloudflare Workers AI (verificato sulla documentazione ufficiale, piano Free). */
export const AI_MODEL_ID = "@cf/google/gemma-4-26b-a4b-it";
export const AI_MODEL_LABEL = "Gemma 4 26B · Cloudflare Workers AI";

/** Limiti per contenere il consumo della quota gratuita (10.000 Neurons/giorno per account). */
export const AI_LIMITS = {
  questionChars: 500,
  contextChars: 6000,
  /** Messaggi precedenti inviati (domanda + risposta = 2 messaggi). */
  historyMessages: 4,
  historyMessageChars: 800,
  /** Token massimi generati per risposta. */
  maxOutputTokens: 500,
  /** Dimensione massima del corpo della richiesta, in byte. */
  bodyBytes: 24_000,
} as const;

export const assistantRoleSchema = z.enum(["admin", "capocantiere", "operaio"]);

export const assistantRequestSchema = z
  .object({
    question: z.string().trim().min(1).max(AI_LIMITS.questionChars),
    role: assistantRoleSchema,
    context: z.string().min(1).max(AI_LIMITS.contextChars),
    history: z
      .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(AI_LIMITS.historyMessageChars) }).strict())
      .max(AI_LIMITS.historyMessages),
  })
  .strict();

export type AssistantAiRequest = z.infer<typeof assistantRequestSchema>;

/** Motivi per cui la risposta AI non è disponibile: si usa il motore a regole. */
export type AiUnavailableReason =
  | "not_configured"
  | "demo_only"
  /** AI demo non abilitata in questo ambiente (sempre in Production; in Preview senza flag esplicito). */
  | "disabled"
  | "quota"
  | "busy"
  | "rate_limited"
  | "auth"
  | "timeout"
  | "unavailable"
  | "invalid_request"
  | "forbidden"
  | "network";

export type AssistantAiResponse =
  | { ok: true; text: string; model: string; truncated: boolean; unverified: string[] }
  | { ok: false; reason: AiUnavailableReason };

export interface AssistantAiStatus {
  /** Credenziali presenti sul server (senza mai restituirne il valore). */
  configured: boolean;
  /**
   * AI utilizzabile adesso: modalità demo, ambiente consentito (Preview o sviluppo locale con
   * `ASSISTANT_DEMO_AI=on`, mai Production), configurata, quota non esaurita su questa istanza.
   */
  available: boolean;
  reason: AiUnavailableReason | null;
  model: string;
}

/**
 * Causa per l'utente, in italiano. La pagina aggiunge il contesto («Risposta del motore locale»):
 * qui solo il motivo e, quando serve, cosa fare.
 */
export const AI_REASON_MESSAGE: Record<AiUnavailableReason, string> = {
  not_configured: "AI Cloud non è ancora configurata in questo ambiente.",
  demo_only: "AI Cloud è disponibile solo nella demo con dati dimostrativi: con dati reali serve prima l'accesso verificato sul server.",
  disabled: "AI Cloud non è attiva in questo ambiente.",
  quota: "Il limite gratuito giornaliero di AI Cloud è esaurito: torna disponibile alle 00:00 UTC (01:00 in Italia, 02:00 con l'ora legale).",
  busy: "Il servizio AI Cloud è momentaneamente occupato. Riprova tra qualche minuto.",
  rate_limited: "Hai inviato molte domande in poco tempo: attendi un minuto prima di usare di nuovo AI Cloud.",
  auth: "Le credenziali di AI Cloud non sono valide o non hanno i permessi necessari.",
  timeout: "AI Cloud non ha risposto in tempo.",
  unavailable: "AI Cloud non è raggiungibile in questo momento.",
  invalid_request: "AI Cloud non ha accettato la domanda.",
  forbidden: "La richiesta ad AI Cloud non è consentita da questa pagina.",
  network: "La connessione è assente o instabile.",
};

/** Motivi che rendono inutile riprovare nella stessa sessione (niente tentativi continui). */
export const AI_STICKY_REASONS: ReadonlySet<AiUnavailableReason> = new Set(["not_configured", "demo_only", "disabled", "quota", "auth"]);
