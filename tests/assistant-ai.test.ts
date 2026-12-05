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
/** Preview di Vercel con AI demo abilitata: unico ambiente remoto in cui la POST è ammessa. */
const PREVIEW = { NEXT_PUBLIC_DEMO_MODE: "true", VERCEL_ENV: "preview", VERCEL_URL: "edilcontrol.test", ASSISTANT_DEMO_AI: "on" };
const CONFIGURED = { ...PREVIEW, CLOUDFLARE_ACCOUNT_ID: TEST_ACCOUNT, CLOUDFLARE_API_TOKEN: TEST_TOKEN };

function deepFreeze<T>(o: T): T {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v);
  }
  return o;
}

// ---------------------------------------------------------------- streaming SSE simulato
// Formato osservato nella misura reale: Content-Type text/event-stream, eventi
// `data: {"object":"chat.completion.chunk","choices":[{"delta":{"content":"..."}}]}` e `data: [DONE]`.

const enc = new TextEncoder();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const chunkEvent = (delta: Record<string, unknown>, finish: string | null = null) =>
  `data: ${JSON.stringify({ id: "chatcmpl-test", object: "chat.completion.chunk", created: 0, model: AI_MODEL_ID, choices: [{ index: 0, delta, finish_reason: finish, logprobs: null }] })}\n\n`;

/** Eventi di uno stream completo: ruolo, frammenti di testo, chiusura con finish_reason, usage, [DONE]. */
function sseEvents(pieces: string[], finish = "stop"): string[] {
  return [
    chunkEvent({ role: "assistant", content: "" }),
    ...pieces.map((p) => chunkEvent({ content: p })),
    chunkEvent({}, finish),
    `data: ${JSON.stringify({ id: "chatcmpl-test", object: "chat.completion.chunk", choices: [], usage: { prompt_tokens: 1900, completion_tokens: 380, total_tokens: 2280 } })}\n\n`,
    "data: [DONE]\n\n",
  ];
}

/**
 * Risposta HTTP in streaming. `parts` sono i blocchi di byte consegnati uno alla volta
 * (anche a metà di una riga), con una pausa facoltativa tra un blocco e l'altro.
 * `hangAfter`: dopo quel numero di blocchi lo stream resta aperto senza dati.
 */
function sseResponse(parts: string[], opts: { delayMs?: number; hangAfter?: number; contentType?: string; status?: number } = {}): Response {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    async start(c) {
      for (let i = 0; i < parts.length; i++) {
        if (opts.hangAfter !== undefined && i >= opts.hangAfter) return;
        if (opts.delayMs) await sleep(opts.delayMs);
        if (cancelled) return;
        c.enqueue(enc.encode(parts[i]));
      }
      if (opts.hangAfter === undefined) c.close();
    },
    cancel() {
      cancelled = true;
    },
  });
  return new Response(body, { status: opts.status ?? 200, headers: { "content-type": opts.contentType ?? "text/event-stream" } });
}

const streamOf = (pieces: string[], finish = "stop") => sseResponse(sseEvents(pieces, finish));

const cfError = (status: number, code: number, message: string) => new Response(JSON.stringify({ success: false, errors: [{ code, message }], messages: [], result: null }), { status });

function deps(over: Partial<AiServerDeps> & { reply?: () => Response | Promise<Response> } = {}) {
  const logs: string[] = [];
  // Firma di fetch (url, init): serve per leggere gli argomenti in `fetchMock.mock.calls`.
  const fetchMock = vi.fn<(url: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () =>
    over.reply ? over.reply() : streamOf(["Risposta ", "di prova"]),
  );
  const d: AiServerDeps = {
    env: over.env ?? CONFIGURED,
    fetch: fetchMock as unknown as typeof fetch,
    now: over.now ?? (() => NOW),
    timeouts: over.timeouts ?? { firstContentMs: 2_000, totalMs: 4_000 },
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
    const { d, fetchMock } = deps({ reply: () => streamOf(["**Priorità:**", "\n- Approvare ", "le richieste ", "urgenti"]) });
    const res = await handleAssistantPost(post(request(USER.admin, "Su cosa dovrei concentrarmi questa settimana?")), d);
    const body = await read(res);
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ ok: true, model: AI_MODEL_ID, truncated: false });
    if (body.ok) expect(body.text).toBe("**Priorità:**\n- Approvare le richieste urgenti");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(`https://api.cloudflare.com/client/v4/accounts/${TEST_ACCOUNT}/ai/run/@cf/google/gemma-4-26b-a4b-it`);
    expect((init!.headers as Record<string, string>).Authorization).toBe(`Bearer ${TEST_TOKEN}`);
    expect((init!.headers as Record<string, string>).Accept).toBe("text/event-stream");
    const sent = JSON.parse(String(init!.body));
    expect(sent.stream).toBe(true);
    expect(sent.max_completion_tokens).toBe(500);
    expect(sent.temperature).toBe(0.2);
    expect(sent.chat_template_kwargs).toEqual({ enable_thinking: false });
    // Nessuno strumento: il modello non può eseguire operazioni
    expect(sent.tools).toBeUndefined();
    expect(sent.functions).toBeUndefined();
    expect(sent.messages[0].role).toBe("system");
    expect(sent.messages.at(-1).content).toContain("Su cosa dovrei concentrarmi questa settimana?");
  });

  // ---------------------------------------------------------------- streaming (formato osservato)

  const ask = (d: AiServerDeps) => handleAssistantPost(post(request(USER.admin, "Come va?")), d).then(read);

  it("streaming: ricompone i frammenti anche spezzati a metà riga, con CRLF, commenti e campi event:", async () => {
    const events = sseEvents(["Tre ", "priorità: ", "richieste urgenti, ", "rapportini, ", "attività in ritardo."]);
    // Stesso flusso consegnato in blocchi arbitrari (a metà JSON), con CRLF e righe da ignorare
    const raw = [": keepalive\r\n\r\n", "event: message\r\n", ...events.map((e) => e.replace(/\n/g, "\r\n"))].join("");
    const parts = [raw.slice(0, 7), raw.slice(7, 120), raw.slice(120, 121), raw.slice(121, 400), raw.slice(400)];
    const { d } = deps({ reply: () => sseResponse(parts, { delayMs: 2 }) });
    expect(await ask(d)).toMatchObject({ ok: true, text: "Tre priorità: richieste urgenti, rapportini, attività in ritardo.", truncated: false });
    // Testo con caratteri multibyte spezzati tra due blocchi di byte
    const bytes = enc.encode(sseEvents(["Già è così"]).join(""));
    const cut = bytes.indexOf(0xc3) + 1; // a metà di "à"
    const split = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(bytes.slice(0, cut));
        c.enqueue(bytes.slice(cut));
        c.close();
      },
    });
    const multi = deps({ reply: () => new Response(split, { headers: { "content-type": "text/event-stream" } }) });
    expect(await ask(multi.d)).toMatchObject({ ok: true, text: "Già è così" });
  });

  it("streaming: [DONE] chiude la lettura e ciò che segue viene ignorato", async () => {
    const parts = [...sseEvents(["Risposta completa."]), chunkEvent({ content: " TESTO DOPO DONE" })];
    const { d } = deps({ reply: () => sseResponse(parts) });
    expect(await ask(d)).toMatchObject({ ok: true, text: "Risposta completa." });
  });

  it("streaming: finish_reason «length» restituisce la risposta come troncata", async () => {
    const { d } = deps({ reply: () => streamOf(["Prima parte della risposta ", "interrotta"], "length") });
    expect(await ask(d)).toMatchObject({ ok: true, text: "Prima parte della risposta interrotta", truncated: true });
  });

  it("streaming interrotto o malformato: fallback, mai una risposta parziale", async () => {
    const events = sseEvents(["Frase ", "a metà"]);
    const cases: [string, () => Response][] = [
      ["senza [DONE]", () => sseResponse(events.slice(0, -1))],
      ["JSON non valido", () => sseResponse([events[0], "data: {non è json\n\n", ...events.slice(1)])],
      ["nessun contenuto", () => sseResponse(sseEvents([]))],
      ["stream vuoto", () => sseResponse([])],
      ["content-type inatteso", () => new Response(JSON.stringify({ success: true, result: { response: "testo" } }), { headers: { "content-type": "application/json" } })],
    ];
    for (const [name, reply] of cases) {
      resetAiServerState();
      const { d, logs } = deps({ reply });
      expect(await ask(d), name).toEqual({ ok: false, reason: "unavailable" });
      expect(logs.join("\n"), name).toMatch(/fase=\w+ dettaglio=.+ durata=\d+ms/);
    }
  });

  it("errori dentro lo stream: quota, capacità e generici", async () => {
    const errorEvent = (code: number, message: string) => `data: ${JSON.stringify({ errors: [{ code, message }] })}\n\n`;
    const cases: [string, AssistantAiResponse][] = [
      [errorEvent(3036, "You have used up your daily free allocation of 10,000 neurons."), { ok: false, reason: "quota" }],
      [errorEvent(3040, "Capacity temporarily exceeded, please try again."), { ok: false, reason: "busy" }],
      [`data: ${JSON.stringify({ error: "Internal error" })}\n\n`, { ok: false, reason: "unavailable" }],
    ];
    for (const [event, expected] of cases) {
      resetAiServerState();
      const { d } = deps({ reply: () => sseResponse([chunkEvent({ content: "Inizio" }), event]) });
      expect(await ask(d)).toEqual(expected);
    }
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
    const { d } = deps({ reply: () => streamOf(invented.match(/.{1,12}/g)!) });
    const body = await read(await handleAssistantPost(post(req), d));
    expect(body.ok && body.unverified).toEqual(["31/01/2031", "€ 48.500"]);
    // Valori presenti nei dati: nessun avviso
    expect(unverifiedValues(`Scade il ${realDate}.`, req.context)).toEqual([]);
  });

  // ---------------------------------------------------------------- 5-6 perimetro e sola lettura

  it("5. contesto filtrato per ruolo: capocantiere solo i suoi cantieri, operaio solo i propri dati", () => {
    // Le domande economiche e quelle su altri dipendenti sono bloccate in locale (vedi assistant-scope.test.ts).
    const freeQuestions = ["Fammi un quadro generale", "Chi sta lavorando di più?", "Come sta andando l'impresa?", "Confronta tutti i cantieri dell'impresa"];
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
      const { d, fetchMock } = deps({ env: { ...PREVIEW, ...env } });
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

  it("10a. timeout prima della risposta: nessuna intestazione entro il limite del primo contenuto", async () => {
    const { d, logs } = deps({ timeouts: { firstContentMs: 40, totalMs: 1_000 } });
    // fetch che rispetta il segnale di interruzione, come quello reale
    d.fetch = ((_: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))))) as typeof fetch;
    const started = Date.now();
    expect(await ask(d)).toEqual({ ok: false, reason: "timeout" });
    expect(Date.now() - started).toBeLessThan(800);
    expect(logs.join("\n")).toMatch(/motivo=timeout fase=connessione dettaglio=tempo scaduto durata=\d+ms stato=-/);
  });

  it("10b. timeout prima del primo contenuto: stream aperto ma senza testo", async () => {
    // Arriva solo l'evento con il ruolo (contenuto vuoto), poi lo stream resta fermo
    const { d, logs } = deps({ timeouts: { firstContentMs: 40, totalMs: 1_000 }, reply: () => sseResponse(sseEvents(["mai"]), { hangAfter: 1 }) });
    const started = Date.now();
    expect(await ask(d)).toEqual({ ok: false, reason: "timeout" });
    expect(Date.now() - started).toBeLessThan(800);
    expect(logs.join("\n")).toMatch(/motivo=timeout fase=primo_contenuto .* stato=200/);
  });

  it("10c. timeout durante lo streaming: oltre il limite complessivo la risposta parziale non si usa", async () => {
    // Il primo contenuto arriva subito (il limite del primo contenuto non scatta), poi si ferma
    const { d, logs } = deps({ timeouts: { firstContentMs: 40, totalMs: 150 }, reply: () => sseResponse(sseEvents(["Parziale ", "mai finita"]), { hangAfter: 2 }) });
    const started = Date.now();
    const body = await ask(d);
    expect(body).toEqual({ ok: false, reason: "timeout" });
    expect(Date.now() - started).toBeGreaterThanOrEqual(140);
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(logs.join("\n")).toMatch(/motivo=timeout fase=generazione .* stato=200/);
  });

  it("10d. generazione lenta ma entro i limiti: la risposta completa arriva", async () => {
    // 6 eventi a 30 ms: oltre il limite del primo contenuto (40 ms) in totale, ma il primo contenuto arriva prima
    const { d } = deps({ timeouts: { firstContentMs: 80, totalMs: 1_000 }, reply: () => sseResponse(sseEvents(["a", "b", "c"]), { delayMs: 30 }) });
    expect(await ask(d)).toMatchObject({ ok: true, text: "abc" });
  });

  it("errori di rete e 5xx: fallback senza eccezioni", async () => {
    const cases: (() => Response | Promise<Response>)[] = [() => Promise.reject(new TypeError("fetch failed")), () => new Response("Bad gateway", { status: 502 })];
    for (const reply of cases) {
      const { d } = deps({ reply });
      expect(await ask(d)).toEqual({ ok: false, reason: "unavailable" });
    }
  });

  it("fallback deterministico: ogni errore arriva al browser come ok:false e la UI usa il motore a regole", async () => {
    // Il client converte qualsiasi problema in { ok: false } senza ritentare
    const { askAi } = await import("@/features/assistant/ai-client");
    const req = request(USER.admin, "Come va?");
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      calls.push(url);
      throw new TypeError("rete assente");
    });
    expect(await askAi(req)).toEqual({ ok: false, reason: "network" });
    vi.stubGlobal("fetch", async () => new Response("<html>errore</html>", { status: 502 }));
    expect(await askAi(req)).toEqual({ ok: false, reason: "unavailable" });
    vi.stubGlobal("fetch", async () => Response.json({ ok: true, text: "Risposta", model: AI_MODEL_ID, truncated: true, unverified: [] }));
    expect(await askAi(req)).toEqual({ ok: true, text: "Risposta", model: AI_MODEL_ID, truncated: true, unverified: [] });
    vi.unstubAllGlobals();
    expect(calls).toHaveLength(1);
    // La UI mostra il motore a regole per ogni risposta non riuscita e la nota per le risposte troncate
    const view = readFileSync(fileURLToPath(new URL("../src/components/assistente/assistant-view.tsx", import.meta.url)), "utf8");
    const answers = readFileSync(fileURLToPath(new URL("../src/components/assistente/assistant-answers.tsx", import.meta.url)), "utf8");
    expect(view).toContain('update(id, { state: "fallback", reason: res.reason })');
    expect(view).toMatch(/m\.ai\.state === "fallback"[\s\S]*<AnswerCard answer=\{m\.answer\}/);
    expect(answers).toContain("Risposta interrotta per il limite di lunghezza.");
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
        // Per l'operaio la domanda proposta riguarda i propri lavori (quella sugli operai è bloccata in locale).
        const question = id === USER.giuseppe && intent === "lavori_operai" ? "Come sono i miei lavori registrati?" : q;
        const direct = answerIntent(db, user(id), intent, NOW);
        const full = answerQuestion(db, user(id), question, NOW);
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
