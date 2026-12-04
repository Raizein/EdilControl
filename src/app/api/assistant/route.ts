import { handleAssistantPost, handleAssistantStatus } from "@/features/assistant/ai-server";

/**
 * Assistente digitale — AI Cloud (Cloudflare Workers AI, piano Free).
 * GET: stato della configurazione (non chiama Cloudflare e non consuma quota).
 * POST: una domanda → una sola chiamata al modello, con contesto sintetico già filtrato per ruolo.
 * In Production la POST è sempre rifiutata prima di leggere il corpo; in Preview serve
 * `ASSISTANT_DEMO_AI=on`, più Origin ammesso e Content-Type JSON.
 * Le credenziali restano sul server: vedi src/features/assistant/ai-server.ts.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export function GET() {
  return handleAssistantStatus();
}

export function POST(request: Request) {
  return handleAssistantPost(request);
}
