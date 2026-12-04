import type { AssistantAiRequest, AssistantAiResponse, AssistantAiStatus } from "./ai-protocol";

/**
 * Chiamate del browser verso la route server `/api/assistant`.
 * Il browser non conosce né riceve le credenziali Cloudflare: parla solo con il proprio server.
 */

const ENDPOINT = "/api/assistant";
/** Margine oltre il timeout complessivo del server (45 s), entro la durata massima della funzione (60 s). */
const CLIENT_TIMEOUT_MS = 60_000;

/** Stato della configurazione AI: non chiama il modello e non consuma quota. */
export async function fetchAiStatus(signal?: AbortSignal): Promise<AssistantAiStatus | null> {
  try {
    const res = await fetch(ENDPOINT, { method: "GET", cache: "no-store", signal });
    if (!res.ok) return null;
    return (await res.json()) as AssistantAiStatus;
  } catch {
    return null;
  }
}

/** Una domanda = una sola richiesta. Nessun nuovo tentativo automatico in caso di errore. */
export async function askAi(request: AssistantAiRequest): Promise<AssistantAiResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);
  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      cache: "no-store",
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => null)) as AssistantAiResponse | null;
    if (body && typeof body === "object" && "ok" in body) return body;
    return { ok: false, reason: "unavailable" };
  } catch {
    return { ok: false, reason: controller.signal.aborted ? "timeout" : "network" };
  } finally {
    clearTimeout(timer);
  }
}
