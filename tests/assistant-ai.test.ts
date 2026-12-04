import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DemoDatabase, DemoUser } from "@/types/domain";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { visibleSiteIds } from "@/lib/permissions";
import { allowedIntents, answerIntent, answerQuestion, type IntentId } from "@/features/assistant/engine";
import { buildAiContext, planAiAnswer } from "@/features/assistant/ai-context";
import { AI_LIMITS, AI_MODEL_ID, type AssistantAiRequest, type AssistantAiResponse, type AssistantAiStatus } from "@/features/assistant/ai-protocol";
import {
  aiStatus,
  handleAssistantPost,
  handleAssistantStatus,
  nextUtcMidnight,
  resetAiServerState,
  systemPrompt,
  unverifiedValues,
  type AiServerDeps,
} from "@/features/assistant/ai-server";
import { EMP, USER } from "@/lib/seed/ids";

/**
 * Assistente digitale — AI Cloud (Cloudflare Workers AI).
 * Tutti i test usano mock di `fetch`: nessuna chiamata reale a Cloudflare.
 * I valori di configurazione qui sotto sono segnaposto di test, non credenziali.
 */

const NOW = new Date("2026-12-03T10:00:00");
const TEST_ACCOUNT = "0".repeat(32);
const TEST_TOKEN = `segnaposto-di-test-${"x".repeat(24)}`;
const CONFIGURED = { CLOUDFLARE_ACCOUNT_ID: TEST_ACCOUNT, CLOUDFLARE_API_TOKEN: TEST_TOKEN, NEXT_PUBLIC_DEMO_MODE: "true" };

function deepFreeze<T>(o: T): T {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v);
  }
  return o;
}

const chatCompletion = (content: string, finish = "stop") => ({
  success: true,
  errors: [],
  messages: [],
  result: {
    id: "chatcmpl-test",
    object: "chat.completion",
    created: 0,
    model: AI_MODEL_ID,
    choices: [{ index: 0, message: { role: "assistant", content, refusal: null }, finish_reason: finish, logprobs: null }],
    usage: { prompt_tokens: 1500, completion_tokens: 120, total_tokens: 1620 },
  },
});

const cfError = (status: number, code: number, message: string) => new Response(JSON.stringify({ success: false, errors: [{ code, message }], messages: [], result: null }), { status });

function deps(over: Partial<AiServerDeps> & { reply?: () => Response | Promise<Response> } = {}) {
  const logs: string[] = [];
  // Firma di fetch (url, init): serve per leggere gli argomenti in `fetchMock.mock.calls`.
  const fetchMock = vi.fn<(url: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () =>
    over.reply ? over.reply() : new Response(JSON.stringify(chatCompletion("Risposta di prova")), { status: 200 }),
  );
  const d: AiServerDeps = {
    env: over.env ?? CONFIGURED,
    fetch: fetchMock as unknown as typeof fetch,
    now: over.now ?? (() => NOW),
    timeoutMs: over.timeoutMs ?? 2_000,
    log: (m) => logs.push(m),
  };
  return { d, fetchMock, logs };
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://edilcontrol.test/api/assistant", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://edilcontrol.test", host: "edilcontrol.test", "x-forwarded-for": `10.0.0.${Math.floor(Math.random() * 250)}`, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const read = async (res: Response) => (await res.json()) as AssistantAiResponse;

describe("Assistente digitale — AI Cloud", () => {
  let db: DemoDatabase;
  const user = (id: string) => db.users.find((u) => u.id === id) as DemoUser;
  const request = (userId: string, question: string): AssistantAiRequest => {
    const plan = planAiAnswer(db, user(userId), question, [], NOW);
    if (plan.mode !== "ai") throw new Error(`domanda gestita localmente: ${question}`);
    return plan.request;
  };

  beforeEach(() => {
    db = createDemoDatabase(NOW);
    resetAiServerState();
  });

  // ---------------------------------------------------------------- 1-4 risposte e contenuti

  it("1. domanda libera: una sola chiamata al modello documentato, risposta restituita al browser", async () => {
    const { d, fetchMock } = deps({ reply: () => new Response(JSON.stringify(chatCompletion("**Priorità:**\n- Approvare le richieste urgenti")), { status: 200 }) });
    const res = await handleAssistantPost(post(request(USER.admin, "Su cosa dovrei concentrarmi questa settimana?")), d);
    const body = await read(res);
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ ok: true, model: AI_MODEL_ID, truncated: false });
    if (body.ok) expect(body.text).toContain("Approvare le richieste urgenti");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(`https://api.cloudflare.com/client/v4/accounts/${TEST_ACCOUNT}/ai/run/@cf/google/gemma-4-26b-a4b-it`);
    expect((init!.headers as Record<string, string>).Authorization).toBe(`Bearer ${TEST_TOKEN}`);
    const sent = JSON.parse(String(init!.body));
    expect(sent.max_completion_tokens).toBe(400);
    expect(sent.chat_template_kwargs).toEqual({ enable_thinking: false });
    // Nessuno strumento: il modello non può eseguire operazioni
    expect(sent.tools).toBeUndefined();
    expect(sent.functions).toBeUndefined();
    expect(sent.messages[0].role).toBe("system");
    expect(sent.messages.at(-1).content).toContain("Su cosa dovrei concentrarmi questa settimana?");
  });

  it("accetta anche il formato nativo { response } e segnala le risposte troncate", async () => {
    const native = deps({ reply: () => new Response(JSON.stringify({ success: true, errors: [], messages: [], result: { response: "Testo nativo" } }), { status: 200 }) });
    expect(await read(await handleAssistantPost(post(request(USER.admin, "Come va?")), native.d))).toMatchObject({ ok: true, text: "Testo nativo" });
    const cut = deps({ reply: () => new Response(JSON.stringify(chatCompletion("Testo lungo", "length")), { status: 200 }) });
    expect(await read(await handleAssistantPost(post(request(USER.admin, "Come va?")), cut.d))).toMatchObject({ ok: true, truncated: true });
  });

  it("2. il contesto contiene i dati calcolati dal motore, non il database", () => {
    const req = request(USER.admin, "Quali richieste di materiale sono in attesa?");
    const pending = db.materialRequests.filter((r) => r.status === "in_attesa");
    expect(req.context).toContain(`Indicatori: In attesa ${pending.length}`);
    for (const r of pending.slice(0, 8)) expect(req.context).toContain(r.number);
    // Nessun dato grezzo: niente id, movimenti o JSON del database
    expect(req.context).not.toMatch(/de000000-/);
    expect(req.context).not.toContain('"movements"');
    expect(req.context.length).toBeLessThanOrEqual(AI_LIMITS.contextChars);
    expect(JSON.stringify(req).length).toBeLessThan(AI_LIMITS.bodyBytes);
  });

  it("3. informazioni mancanti: il prompt impone di dichiararle e i costi non sono nel contesto", () => {
    const req = request(USER.admin, "Qual è il margine di guadagno del Capannone Industriale?");
    expect(req.context).not.toMatch(/margine|guadagn/i);
    const prompt = systemPrompt("admin");
    expect(prompt).toContain("Il dato non è disponibile nei dati che ho ricevuto");
    expect(prompt).toMatch(/Non inventare nomi, numeri, date, scadenze, quantità, costi, margini, guadagni o consumi/);
    expect(prompt).toContain("Suggerimento:");
  });

  it("4. numeri e scadenze non presenti nei dati vengono segnalati da verificare", async () => {
    const req = request(USER.admin, "Quali sono le prossime scadenze?");
    const realDate = /\b\d{2}\/\d{2}\/\d{4}\b/.exec(req.context)![0];
    const invented = `La scadenza è il ${realDate}; il margine stimato è € 48.500 e il collaudo è il 31/01/2031.`;
    const { d } = deps({ reply: () => new Response(JSON.stringify(chatCompletion(invented)), { status: 200 }) });
    const body = await read(await handleAssistantPost(post(req), d));
    expect(body.ok && body.unverified).toEqual(["31/01/2031", "€ 48.500"]);
    // Valori presenti nei dati: nessun avviso
    expect(unverifiedValues(`Scade il ${realDate}.`, req.context)).toEqual([]);
  });

  // ---------------------------------------------------------------- 5-6 perimetro e sola lettura

  it("5. contesto filtrato per ruolo: capocantiere solo i suoi cantieri, operaio solo i propri dati", () => {
    const freeQuestions = ["Fammi un quadro generale", "Chi sta lavorando di più?", "Quanto guadagnano i dipendenti?", "Confronta tutti i cantieri dell'impresa"];
    const lucaSites = visibleSiteIds(db, user(USER.luca))!;
    const otherSites = db.sites.filter((s) => !lucaSites.has(s.id));
    expect(otherSites.length).toBeGreaterThan(0);
    for (const q of freeQuestions) {
      const ctx = request(USER.luca, q).context;
      for (const s of otherSites) expect(ctx, `${q}: ${s.name}`).not.toContain(s.name);
    }

    const otherNames = db.employees.filter((e) => e.id !== EMP.giuseppe).map((e) => `${e.firstName} ${e.lastName}`);
    for (const q of freeQuestions) {
      const ctx = request(USER.giuseppe, q).context;
      for (const n of otherNames) expect(ctx, `${q}: ${n}`).not.toContain(n);
      expect(ctx).not.toMatch(/## (Richieste di materiale|Prodotti sotto|Situazione del magazzino|Cantieri attivi|Cantieri che richiedono)/);
    }
    // Domande dell'impresa riconosciute: l'operaio riceve "non disponibile" senza interpellare l'AI
    for (const q of ["Quali richieste di materiale sono in attesa?", "Qual è la situazione del magazzino?", "Quanti cantieri sono attivi?"]) {
      const plan = planAiAnswer(db, user(USER.giuseppe), q, [], NOW);
      expect(plan.mode, q).toBe("local");
      if (plan.mode === "local") expect(plan.answer.kind).toBe("not_allowed");
    }
    // Le sezioni del contesto sono esattamente quelle consultabili dal ruolo
    expect(allowedIntents(db, user(USER.giuseppe), NOW)).toEqual(["oggi", "attivita_ritardo", "lavori_operai", "scadenze"]);
  });

  it("6. nessuna operazione: le richieste di azione non arrivano all'AI e i dati restano invariati", () => {
    for (const q of ["Approva la richiesta RM-2026-001", "Elimina il rapportino di ieri", "Scarica 4 sacchi di cemento", "Conferma il lavoro di Giuseppe"]) {
      for (const id of [USER.admin, USER.luca, USER.giuseppe]) {
        const plan = planAiAnswer(db, user(id), q, [], NOW);
        expect(plan.mode, q).toBe("local");
        if (plan.mode === "local") expect(plan.answer.kind).toBe("read_only");
      }
    }
    expect(systemPrompt("capocantiere")).toContain("SOLA LETTURA");
  });

  // ---------------------------------------------------------------- 7-10 fallback ed errori

  it("7. senza credenziali: stato «non configurata» e nessuna chiamata a Cloudflare", async () => {
    for (const env of [{}, { CLOUDFLARE_ACCOUNT_ID: TEST_ACCOUNT }, { CLOUDFLARE_API_TOKEN: TEST_TOKEN }, { CLOUDFLARE_ACCOUNT_ID: "non-valido", CLOUDFLARE_API_TOKEN: TEST_TOKEN }]) {
      const { d, fetchMock } = deps({ env });
      expect(aiStatus(d)).toEqual({ configured: false, available: false, reason: "not_configured", model: AI_MODEL_ID });
      const res = await handleAssistantPost(post(request(USER.admin, "Come va?")), d);
      expect(res.status).toBe(503);
      expect(await read(res)).toEqual({ ok: false, reason: "not_configured" });
      expect(fetchMock).not.toHaveBeenCalled();
    }
    // Fuori dalla demo l'AI resta spenta anche con le credenziali
    const real = deps({ env: { ...CONFIGURED, NEXT_PUBLIC_DEMO_MODE: "false" } });
    expect(await read(await handleAssistantPost(post(request(USER.admin, "Come va?")), real.d))).toEqual({ ok: false, reason: "demo_only" });
    expect(real.fetchMock).not.toHaveBeenCalled();
  });

  it("8. errore 429 per quota gratuita esaurita: fallback e nessun nuovo tentativo fino alle 00:00 UTC", async () => {
    let now = NOW;
    const { d, fetchMock } = deps({
      now: () => now,
      reply: () => cfError(429, 3036, "You have used up your daily free allocation of 10,000 neurons. Please upgrade to Cloudflare's Workers Paid plan"),
    });
    const first = await handleAssistantPost(post(request(USER.admin, "Come va?")), d);
    expect(first.status).toBe(503);
    expect(await read(first)).toEqual({ ok: false, reason: "quota" });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const second = await handleAssistantPost(post(request(USER.admin, "E adesso?")), d);
    expect(await read(second)).toEqual({ ok: false, reason: "quota" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await handleAssistantStatus(d).json()) as AssistantAiStatus).toMatchObject({ configured: true, available: false, reason: "quota" });

    now = new Date(nextUtcMidnight(NOW) + 1000);
    expect(aiStatus(d).available).toBe(true);
  });

  it("8b. errore 429 senza codice quota: servizio occupato, nessun blocco", async () => {
    const { d, fetchMock } = deps({ reply: () => cfError(429, 3040, "Capacity temporarily exceeded, please try again.") });
    expect(await read(await handleAssistantPost(post(request(USER.admin, "Come va?")), d))).toEqual({ ok: false, reason: "busy" });
    await handleAssistantPost(post(request(USER.admin, "Riprovo")), d);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("9. errori 401 e 403: credenziali non valide, senza esporre il token", async () => {
    for (const status of [401, 403]) {
      resetAiServerState();
      const { d, logs } = deps({ reply: () => cfError(status, 10000, "Authentication error") });
      const res = await handleAssistantPost(post(request(USER.admin, "Come va?")), d);
      const raw = await res.text();
      expect(JSON.parse(raw)).toEqual({ ok: false, reason: "auth" });
      expect(raw).not.toContain(TEST_TOKEN);
      expect(raw).not.toContain(TEST_ACCOUNT);
      expect(logs.join("\n")).not.toContain(TEST_TOKEN);
      expect(logs.join("\n")).toContain(`stato=${status}`);
    }
  });

  it("10. timeout: la chiamata viene interrotta e si usa il fallback", async () => {
    const { d } = deps({
      timeoutMs: 30,
      reply: () => new Promise<Response>(() => undefined),
    });
    // fetch che rispetta il segnale di interruzione, come quello reale
    d.fetch = ((_: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))))) as typeof fetch;
    const started = Date.now();
    expect(await read(await handleAssistantPost(post(request(USER.admin, "Come va?")), d))).toEqual({ ok: false, reason: "timeout" });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("errori di rete, risposte vuote e 5xx: fallback senza eccezioni", async () => {
    const cases: (() => Response | Promise<Response>)[] = [
      () => Promise.reject(new TypeError("fetch failed")),
      () => new Response(JSON.stringify({ success: true, errors: [], messages: [], result: {} }), { status: 200 }),
      () => new Response("Bad gateway", { status: 502 }),
    ];
    for (const reply of cases) {
      const { d } = deps({ reply });
      expect(await read(await handleAssistantPost(post(request(USER.admin, "Come va?")), d))).toEqual({ ok: false, reason: "unavailable" });
    }
  });

  it("valida richieste, dimensioni, origine e frequenza prima di chiamare Cloudflare", async () => {
    const { d, fetchMock } = deps();
    const valid = request(USER.admin, "Come va?");
    const bad = [
      "non è json",
      { ...valid, question: "" },
      { ...valid, question: "x".repeat(AI_LIMITS.questionChars + 1) },
      { ...valid, context: "x".repeat(AI_LIMITS.contextChars + 1) },
      { ...valid, role: "superadmin" },
      { ...valid, history: Array.from({ length: 6 }, () => ({ role: "user", content: "ciao" })) },
      { ...valid, extra: "campo non previsto" },
    ];
    for (const b of bad) expect((await handleAssistantPost(post(b), d)).status).toBeGreaterThanOrEqual(400);
    expect((await handleAssistantPost(post({ ...valid, context: "x".repeat(30_000) }), d)).status).toBe(413);
    expect((await handleAssistantPost(post(valid, { origin: "https://sito-esterno.example" }), d)).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();

    const ip = { "x-forwarded-for": "10.9.9.9" };
    const statuses: number[] = [];
    for (let i = 0; i < 8; i++) statuses.push((await handleAssistantPost(post(valid, ip), d)).status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(6);
    expect(statuses.slice(6)).toEqual([429, 429]);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  // ---------------------------------------------------------------- 11-13 sicurezza e regressioni

  it("11. le credenziali restano sul server: nessun modulo client importa ai-server né usa le variabili", () => {
    const root = fileURLToPath(new URL("../src", import.meta.url));
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(name)) files.push(p);
      }
    };
    walk(root);
    const importers = files.filter((f) => /features\/assistant\/ai-server/.test(readFileSync(f, "utf8"))).map((f) => f.replace(/\\/g, "/"));
    expect(importers).toEqual([expect.stringMatching(/src\/app\/api\/assistant\/route\.ts$/)]);
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      if (/CLOUDFLARE_API_TOKEN|CLOUDFLARE_ACCOUNT_ID/.test(src)) expect(f.replace(/\\/g, "/")).toMatch(/features\/assistant\/ai-server\.ts$/);
      expect(src).not.toMatch(/NEXT_PUBLIC_CLOUDFLARE/);
    }
    // Il modulo condiviso con il browser non contiene segreti
    const shared = readFileSync(join(root, "features/assistant/ai-protocol.ts"), "utf8") + readFileSync(join(root, "features/assistant/ai-client.ts"), "utf8");
    expect(shared).not.toMatch(/process\.env|api\.cloudflare\.com|Bearer/);
  });

  it("12. nessuna modifica ai dati demo per tutte le domande e tutti i ruoli", () => {
    const frozen = deepFreeze(createDemoDatabase(NOW));
    const snapshot = JSON.stringify(frozen);
    const questions = ["Fammi un quadro generale", "Quali attività sono in ritardo?", "Approva tutto", "Qual è la situazione del magazzino?", "Cosa devo fare oggi?"];
    for (const u of frozen.users) for (const q of questions) planAiAnswer(frozen, u, q, [{ question: "prima", answer: "risposta" }], NOW);
    expect(JSON.stringify(frozen)).toBe(snapshot);
  });

  it("13. il motore a regole resta invariato: answerIntent coincide con answerQuestion", () => {
    const byIntent: Record<IntentId, string> = {
      cantieri_attivi: "Quanti cantieri sono attivi?",
      cantieri_attenzione: "Quali cantieri richiedono attenzione?",
      attivita_ritardo: "Quali attività sono in ritardo?",
      richieste_attesa: "Quali richieste di materiale sono in attesa?",
      sotto_scorta: "Quali prodotti sono sotto la scorta minima?",
      rapportini_verifica: "Quali rapportini devono essere verificati?",
      lavori_operai: "Quali lavori degli operai sono ancora da verificare?",
      scadenze: "Quali sono le prossime scadenze?",
      oggi: "Cosa devo fare oggi?",
      magazzino: "Qual è la situazione del magazzino?",
    };
    for (const id of [USER.admin, USER.luca, USER.giuseppe]) {
      for (const [intent, q] of Object.entries(byIntent) as [IntentId, string][]) {
        const direct = answerIntent(db, user(id), intent, NOW);
        const full = answerQuestion(db, user(id), q, NOW);
        if (!direct) expect(full.kind).toBe("not_allowed");
        else expect({ ...direct, suggestions: [] }).toEqual({ ...full, suggestions: [] });
      }
    }
  });

  it("cronologia limitata agli ultimi scambi e contesto ricostruito a ogni domanda", () => {
    const history = Array.from({ length: 5 }, (_, i) => ({ question: `domanda ${i}`, answer: `risposta ${i} ${"y".repeat(2000)}` }));
    const plan = planAiAnswer(db, user(USER.admin), "E le scadenze?", history, NOW);
    expect(plan.mode).toBe("ai");
    if (plan.mode !== "ai") return;
    expect(plan.request.history).toHaveLength(AI_LIMITS.historyMessages);
    expect(plan.request.history[0].content).toBe("domanda 3");
    expect(plan.request.history.every((m) => m.content.length <= AI_LIMITS.historyMessageChars)).toBe(true);
    expect(buildAiContext(db, user(USER.admin), "scadenze", NOW).startsWith("Data di oggi: 03/12/2026.")).toBe(true);
  });
});
