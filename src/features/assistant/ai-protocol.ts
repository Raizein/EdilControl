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

/** Messaggi per l'utente, in italiano. */
export const AI_REASON_MESSAGE: Record<AiUnavailableReason, string> = {
  not_configured: "AI Cloud non ancora configurata: rispondo con il motore a regole.",
  demo_only: "AI Cloud disponibile solo nella demo con dati dimostrativi: con dati reali serve prima l'autenticazione verificata sul server.",
  disabled: "AI Cloud non attiva in questo ambiente: rispondo con il motore a regole.",
  quota: "La disponibilità AI gratuita di oggi è terminata (si ripristina alle 00:00 UTC): rispondo con il motore a regole.",
  busy: "Il servizio AI Cloudflare è momentaneamente occupato: rispondo con il motore a regole.",
  rate_limited: "Troppe domande in poco tempo: attendi un minuto. Intanto rispondo con il motore a regole.",
  auth: "Credenziali AI Cloud non valide o senza permessi: rispondo con il motore a regole.",
  timeout: "L'AI Cloud non ha risposto in tempo: rispondo con il motore a regole.",
  unavailable: "AI Cloud non raggiungibile in questo momento: rispondo con il motore a regole.",
  invalid_request: "Domanda non valida per l'AI Cloud: rispondo con il motore a regole.",
  forbidden: "Richiesta non consentita: rispondo con il motore a regole.",
  network: "Connessione assente o instabile: rispondo con il motore a regole.",
};

/** Motivi che rendono inutile riprovare nella stessa sessione (niente tentativi continui). */
export const AI_STICKY_REASONS: ReadonlySet<AiUnavailableReason> = new Set(["not_configured", "demo_only", "disabled", "quota", "auth"]);
