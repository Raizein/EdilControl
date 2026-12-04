import type { DemoDatabase, DemoUser } from "@/types/domain";
import { ROLE_LABELS } from "@/config/labels";
import { visibleSiteIds } from "@/lib/permissions";
import { formatDate } from "@/lib/utils/format";
import { AI_LIMITS, type AssistantAiRequest } from "./ai-protocol";
import { allowedIntents, answerIntent, answerQuestion, detectIntent, restrictedTopic, type AssistantAnswer, type IntentId } from "./engine";

/**
 * Contesto per l'AI Cloud: un riepilogo testuale sintetico, calcolato dal motore
 * deterministico nel perimetro del ruolo (stessi filtri delle pagine del gestionale).
 *
 * - Non invia mai il database: solo titoli, conteggi e righe già filtrate per ruolo.
 * - Le domande di azione e quelle fuori perimetro non arrivano all'AI: risponde il motore
 *   a regole (nessun consumo di quota e nessun rischio di "aggirare" il ruolo con l'AI).
 *   Fuori perimetro: intenti non consentiti al ruolo e argomenti riservati (`restrictedTopic`).
 * - Funzione pura: legge `db` senza modificarlo.
 *
 * Nota: nella demo il ruolo è simulato nel browser, quindi questo filtro NON equivale a
 * un'autorizzazione verificata sul server. Con dati aziendali reali il contesto dovrà essere
 * costruito sul server dopo l'autenticazione.
 */

export interface AiHistoryTurn {
  question: string;
  answer: string;
}

export type AiPlan =
  | { mode: "ai"; request: AssistantAiRequest; intent: IntentId | null }
  /** Risposta definitiva del motore a regole (sola lettura o informazione fuori perimetro). */
  | { mode: "local"; answer: AssistantAnswer };

/** Righe per sezione: più dettaglio sull'argomento della domanda, meno sugli altri. */
const ITEMS_FOCUS = 8;
const ITEMS_OTHER = 3;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

function section(a: AssistantAnswer, maxItems: number): string {
  const lines = [`## ${a.title}`, a.summary];
  if (a.kpis.length) lines.push(`Indicatori: ${a.kpis.map((k) => `${k.label} ${k.value}`).join("; ")}`);
  for (const it of a.items.slice(0, maxItems)) {
    const extra = [it.detail, it.badge?.label].filter(Boolean).join(" · ");
    lines.push(`- ${it.title}${extra ? ` — ${extra}` : ""}`);
  }
  const hidden = a.items.length - Math.min(a.items.length, maxItems) + a.moreCount;
  if (hidden > 0) lines.push(`(altri ${hidden} elementi non elencati)`);
  return lines.join("\n");
}

function scopeLine(db: DemoDatabase, user: DemoUser): string {
  if (user.role === "admin") return `Perimetro: tutta l'impresa ${db.organization.name.replace(/\.$/, "")}.`;
  if (user.role === "capocantiere") {
    const ids = visibleSiteIds(db, user);
    const names = db.sites.filter((s) => !s.deletedAt && (ids === null || ids.has(s.id))).map((s) => s.name);
    return `Perimetro: solo i cantieri assegnati a ${user.fullName}${names.length ? ` (${names.join(", ")})` : " (nessuno)"}.`;
  }
  return `Perimetro: solo le attività e i lavori di ${user.fullName}. Dati di altri dipendenti e dell'impresa non disponibili.`;
}

/** Riepilogo dei dati visibili all'utente, limitato a `AI_LIMITS.contextChars` caratteri. */
export function buildAiContext(db: DemoDatabase, user: DemoUser, focus: IntentId | null, now: Date = new Date()): string {
  const head = [`Data di oggi: ${formatDate(now)}.`, `Utente: ${user.fullName} (${ROLE_LABELS[user.role]}).`, scopeLine(db, user)].join("\n");
  const ids = allowedIntents(db, user, now);
  const ordered = focus && ids.includes(focus) ? [focus, ...ids.filter((id) => id !== focus)] : ids;
  const parts = [head];
  let size = head.length;
  for (const id of ordered) {
    const a = answerIntent(db, user, id, now);
    if (!a) continue;
    const text = section(a, id === focus ? ITEMS_FOCUS : ITEMS_OTHER);
    if (size + text.length + 2 > AI_LIMITS.contextChars) {
      // Spazio esaurito: si aggiunge solo il titolo con il riepilogo, se ci sta.
      const short = `## ${a.title}\n${a.summary}`;
      if (size + short.length + 2 <= AI_LIMITS.contextChars) {
        parts.push(short);
        size += short.length + 2;
      }
      continue;
    }
    parts.push(text);
    size += text.length + 2;
  }
  return clip(parts.join("\n\n"), AI_LIMITS.contextChars);
}

/** Cronologia minima: ultimi scambi già risposti dall'AI, accorciati. */
function historyMessages(history: AiHistoryTurn[]): AssistantAiRequest["history"] {
  const turns = history.slice(-Math.floor(AI_LIMITS.historyMessages / 2));
  return turns.flatMap((t) => [
    { role: "user" as const, content: clip(t.question.trim(), AI_LIMITS.historyMessageChars) },
    { role: "assistant" as const, content: clip(t.answer.trim(), AI_LIMITS.historyMessageChars) },
  ]);
}

/**
 * Decide come rispondere a una domanda: con l'AI (preparando la richiesta minima) oppure
 * subito con il motore a regole, quando la domanda chiede un'azione o esce dal perimetro.
 */
export function planAiAnswer(db: DemoDatabase, user: DemoUser, question: string, history: AiHistoryTurn[] = [], now: Date = new Date()): AiPlan {
  const text = question.trim().slice(0, AI_LIMITS.questionChars);
  const detected = detectIntent(text);
  if (detected === "read_only") return { mode: "local", answer: answerQuestion(db, user, text, now) };
  // Argomenti riservati al ruolo (economici, altri dipendenti) e intenti non consentiti:
  // risposta locale, nessuna POST e nessun consumo di quota. Non dipende dalle istruzioni del modello.
  if (detected || restrictedTopic(db, user, text)) {
    const local = answerQuestion(db, user, text, now);
    if (local.kind === "not_allowed") return { mode: "local", answer: local };
  }
  const focus = detected ?? null;
  return {
    mode: "ai",
    intent: focus,
    request: { question: text, role: user.role, context: buildAiContext(db, user, focus, now), history: historyMessages(history) },
  };
}
