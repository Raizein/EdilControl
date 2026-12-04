import { afterEach, describe, expect, it, vi } from "vitest";
import { aiStatus, handleAssistantPost, handleAssistantStatus, resetAiServerState, type AiServerDeps } from "@/features/assistant/ai-server";
import type { AssistantAiRequest, AssistantAiResponse, AssistantAiStatus } from "@/features/assistant/ai-protocol";

/**
 * Fase 1 — chiusura dell'endpoint `/api/assistant` per ambiente.
 *
 * - Production simulata: rifiuto PRIMA di leggere il corpo e nessuna chiamata a Cloudflare,
 *   anche con credenziali presenti e flag attivo.
 * - Preview: AI demo solo con `ASSISTANT_DEMO_AI=on`, Origin ammesso e Content-Type JSON.
 *
 * Nessuna chiamata reale: `fetch` è sempre un mock. I valori sono segnaposto di test.
 */

const TEST_ACCOUNT = "0".repeat(32);
const TEST_TOKEN = `segnaposto-di-test-${"x".repeat(24)}`;
const CREDENTIALS = { CLOUDFLARE_ACCOUNT_ID: TEST_ACCOUNT, CLOUDFLARE_API_TOKEN: TEST_TOKEN };

const DEPLOYMENT_HOST = "edil-control-abc123-sfiora.vercel.app";
const BRANCH_HOST = "edil-control-git-feat-prova-sfiora.vercel.app";
const PRODUCTION_HOST = "edil-control.vercel.app";

const PREVIEW_ENV = {
  ...CREDENTIALS,
  NEXT_PUBLIC_DEMO_MODE: "true",
  NODE_ENV: "production",
  VERCEL_ENV: "preview",
  VERCEL_URL: DEPLOYMENT_HOST,
  VERCEL_BRANCH_URL: BRANCH_HOST,
  ASSISTANT_DEMO_AI: "on",
};
const PRODUCTION_ENV = {
  ...PREVIEW_ENV,
  VERCEL_ENV: "production",
  VERCEL_URL: "edil-control-xyz789-sfiora.vercel.app",
  VERCEL_BRANCH_URL: "edil-control-git-main-sfiora.vercel.app",
  VERCEL_PROJECT_PRODUCTION_URL: PRODUCTION_HOST,
};
const DEV_ENV = { ...CREDENTIALS, NEXT_PUBLIC_DEMO_MODE: "true", NODE_ENV: "development", ASSISTANT_DEMO_AI: "on" };

const VALID_BODY: AssistantAiRequest = {
  question: "Quali attività sono in ritardo?",
  role: "admin",
  context: "Data di oggi: 04/12/2026.\n## Attività in ritardo\nNessuna attività in ritardo.",
  history: [],
};

function sse(chunks: string[]): Response {
  const enc = new TextEncoder();
  const events = [
    ...chunks.map((c) => `data: ${JSON.stringify({ object: "chat.completion.chunk", choices: [{ index: 0, delta: { content: c }, finish_reason: null }] })}\n\n`),
    `data: ${JSON.stringify({ object: "chat.completion.chunk", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
    "data: [DONE]\n\n",
  ];
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const e of events) controller.enqueue(enc.encode(e));
        controller.close();
      },
    }),
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );
}

function deps(env: Record<string, string | undefined>) {
  const fetchMock = vi.fn<(url: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () => sse(["Nessuna ", "attività in ritardo."]));
  const d: AiServerDeps = {
    env,
    fetch: fetchMock as unknown as typeof fetch,
    now: () => new Date("2026-12-04T10:00:00"),
    timeouts: { firstContentMs: 2_000, totalMs: 4_000 },
    log: () => {},
  };
  return { d, fetchMock };
}

/**
 * Richiesta con corpo in streaming che registra ogni lettura: `bodyRead()` dice se il gestore
 * ha consumato anche un solo byte del corpo.
 */
function trackedPost(url: string, headers: Record<string, string>, body: unknown = VALID_BODY) {
  let pulled = false;
  const bytes = new TextEncoder().encode(typeof body === "string" ? body : JSON.stringify(body));
  // highWaterMark 0: lo stream non si riempie da solo, `pull` parte solo quando qualcuno legge.
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        pulled = true;
        controller.enqueue(bytes);
        controller.close();
      },
    },
    { highWaterMark: 0 },
  );
  const request = new Request(url, { method: "POST", headers, body: stream, duplex: "half" } as RequestInit & { duplex: "half" });
  return { request, bodyRead: () => pulled || request.bodyUsed };
}

const json = { "content-type": "application/json" };
const fromOrigin = (origin: string, extra: Record<string, string> = {}) => ({ ...json, origin, "x-forwarded-for": `10.1.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`, ...extra });
const read = async (res: Response) => (await res.json()) as AssistantAiResponse;

afterEach(() => resetAiServerState());

describe("Fase 1 — Production simulata", () => {
  it("rifiuta la POST prima di leggere il corpo e non chiama Cloudflare, anche con credenziali e flag attivo", async () => {
    const { d, fetchMock } = deps(PRODUCTION_ENV);
    // Richiesta altrimenti perfetta: Origin del dominio di produzione, JSON valido.
    const { request, bodyRead } = trackedPost(`https://${PRODUCTION_HOST}/api/assistant`, fromOrigin(`https://${PRODUCTION_HOST}`));
    const res = await handleAssistantPost(request, d);
    expect(res.status).toBe(503);
    expect(await read(res)).toEqual({ ok: false, reason: "disabled" });
    expect(bodyRead()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("resta chiusa con qualsiasi Origin, Content-Type o corpo, e con il flag assente", async () => {
    for (const env of [PRODUCTION_ENV, { ...PRODUCTION_ENV, ASSISTANT_DEMO_AI: undefined }]) {
      const { d, fetchMock } = deps(env);
      const variants = [
        trackedPost(`https://${PRODUCTION_HOST}/api/assistant`, fromOrigin(`https://${PRODUCTION_ENV.VERCEL_URL}`)),
        trackedPost(`https://${PRODUCTION_HOST}/api/assistant`, fromOrigin(`https://${PRODUCTION_ENV.VERCEL_BRANCH_URL}`)),
        trackedPost(`https://${PRODUCTION_HOST}/api/assistant`, { ...json }),
        trackedPost(`https://${PRODUCTION_HOST}/api/assistant`, fromOrigin("https://sito-esterno.example", { "content-type": "text/plain" })),
        trackedPost(`https://${PRODUCTION_HOST}/api/assistant`, fromOrigin(`https://${PRODUCTION_HOST}`), "non è json"),
      ];
      for (const v of variants) {
        const res = await handleAssistantPost(v.request, d);
        expect(res.status).toBe(503);
        expect(await read(res)).toEqual({ ok: false, reason: "disabled" });
        expect(v.bodyRead()).toBe(false);
      }
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });

  it("lo stato (GET) dichiara l'AI non attiva, senza chiamare Cloudflare", async () => {
    const { d, fetchMock } = deps(PRODUCTION_ENV);
    const status = (await handleAssistantStatus(d).json()) as AssistantAiStatus;
    expect(status).toMatchObject({ configured: true, available: false, reason: "disabled" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ambienti non riconosciuti falliscono chiusi (build di produzione fuori da Vercel, valori sconosciuti)", async () => {
    const unknown = [
      { ...CREDENTIALS, NEXT_PUBLIC_DEMO_MODE: "true", NODE_ENV: "production", ASSISTANT_DEMO_AI: "on" },
      { ...CREDENTIALS, NEXT_PUBLIC_DEMO_MODE: "true", ASSISTANT_DEMO_AI: "on" },
      { ...PREVIEW_ENV, VERCEL_ENV: "staging" },
      { ...PREVIEW_ENV, VERCEL_ENV: "Preview" },
    ];
    for (const env of unknown) {
      const { d, fetchMock } = deps(env);
      expect(aiStatus(d).reason).toBe("disabled");
      const { request, bodyRead } = trackedPost(`https://${DEPLOYMENT_HOST}/api/assistant`, fromOrigin(`https://${DEPLOYMENT_HOST}`));
      expect((await handleAssistantPost(request, d)).status).toBe(503);
      expect(bodyRead()).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });
});

describe("Fase 1 — Preview", () => {
  it("Preview consentita: risponde dall'URL del deployment e dall'alias del branch", async () => {
    const { d, fetchMock } = deps(PREVIEW_ENV);
    expect(aiStatus(d)).toMatchObject({ configured: true, available: true, reason: null });
    for (const host of [DEPLOYMENT_HOST, BRANCH_HOST]) {
      const { request, bodyRead } = trackedPost(`https://${host}/api/assistant`, fromOrigin(`https://${host}`));
      const res = await handleAssistantPost(request, d);
      expect(res.status).toBe(200);
      expect(await read(res)).toMatchObject({ ok: true, text: "Nessuna attività in ritardo." });
      // Controllo della sonda: quando la richiesta supera i controlli, il corpo risulta letto.
      expect(bodyRead()).toBe(true);
    }
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("accetta Content-Type JSON con charset", async () => {
    const { d, fetchMock } = deps(PREVIEW_ENV);
    const { request } = trackedPost(`https://${BRANCH_HOST}/api/assistant`, fromOrigin(`https://${BRANCH_HOST}`, { "content-type": "application/json; charset=utf-8" }));
    expect((await handleAssistantPost(request, d)).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("flag assente o diverso da «on»: 503 prima di leggere il corpo, nessuna chiamata", async () => {
    for (const flag of [undefined, "", "off", "true", "1", "ON", "yes"]) {
      const { d, fetchMock } = deps({ ...PREVIEW_ENV, ASSISTANT_DEMO_AI: flag });
      expect(aiStatus(d)).toMatchObject({ available: false, reason: "disabled" });
      const { request, bodyRead } = trackedPost(`https://${BRANCH_HOST}/api/assistant`, fromOrigin(`https://${BRANCH_HOST}`));
      const res = await handleAssistantPost(request, d);
      expect(res.status).toBe(503);
      expect(await read(res)).toEqual({ ok: false, reason: "disabled" });
      expect(bodyRead()).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });

  it("Origin mancante: 403 prima di leggere il corpo, anche con Sec-Fetch-Site same-origin", async () => {
    const { d, fetchMock } = deps(PREVIEW_ENV);
    for (const headers of [{ ...json }, { ...json, "sec-fetch-site": "same-origin" }, { ...json, origin: "null" }, { ...json, origin: "" }]) {
      const { request, bodyRead } = trackedPost(`https://${BRANCH_HOST}/api/assistant`, headers);
      const res = await handleAssistantPost(request, d);
      expect(res.status).toBe(403);
      expect(await read(res)).toEqual({ ok: false, reason: "forbidden" });
      expect(bodyRead()).toBe(false);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Origin non consentito: 403 prima di leggere il corpo (altri siti, http, suffissi, intestazioni host falsificate)", async () => {
    const { d, fetchMock } = deps(PREVIEW_ENV);
    const cases: Record<string, string>[] = [
      fromOrigin("https://sito-esterno.example"),
      fromOrigin(`http://${BRANCH_HOST}`),
      fromOrigin(`https://${BRANCH_HOST}.sito-esterno.example`),
      fromOrigin(`https://sub.${BRANCH_HOST}`),
      fromOrigin(`https://${BRANCH_HOST}:8443`),
      fromOrigin(`https://${PRODUCTION_HOST}`),
      fromOrigin("http://localhost:3000"),
      // Il vecchio controllo si fidava di Host / X-Forwarded-Host: ora non contano.
      fromOrigin("https://sito-esterno.example", { host: "sito-esterno.example", "x-forwarded-host": "sito-esterno.example" }),
    ];
    for (const headers of cases) {
      const { request, bodyRead } = trackedPost(`https://${BRANCH_HOST}/api/assistant`, headers);
      const res = await handleAssistantPost(request, d);
      expect(res.status).toBe(403);
      expect(bodyRead()).toBe(false);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Content-Type errato o assente: 415 prima di leggere il corpo", async () => {
    const { d, fetchMock } = deps(PREVIEW_ENV);
    for (const type of [undefined, "text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "application/json-patch+json", "text/json"]) {
      const headers: Record<string, string> = { origin: `https://${BRANCH_HOST}` };
      if (type) headers["content-type"] = type;
      const { request, bodyRead } = trackedPost(`https://${BRANCH_HOST}/api/assistant`, headers);
      const res = await handleAssistantPost(request, d);
      expect(res.status).toBe(415);
      expect(await read(res)).toEqual({ ok: false, reason: "invalid_request" });
      expect(bodyRead()).toBe(false);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("senza VERCEL_URL e VERCEL_BRANCH_URL nessuna origine è ammessa (fallisce chiuso)", async () => {
    const { d, fetchMock } = deps({ ...PREVIEW_ENV, VERCEL_URL: undefined, VERCEL_BRANCH_URL: " " });
    const { request, bodyRead } = trackedPost(`https://${BRANCH_HOST}/api/assistant`, fromOrigin(`https://${BRANCH_HOST}`));
    expect((await handleAssistantPost(request, d)).status).toBe(403);
    expect(bodyRead()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("Fase 1 — sviluppo locale", () => {
  it("npm run dev con flag: ammesso solo da localhost", async () => {
    const { d, fetchMock } = deps(DEV_ENV);
    const ok = trackedPost("http://localhost:3000/api/assistant", fromOrigin("http://localhost:3000"));
    expect((await handleAssistantPost(ok.request, d)).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Server di sviluppo esposto in rete locale: non è loopback, quindi rifiutato.
    const lan = trackedPost("http://192.168.1.20:3000/api/assistant", fromOrigin("http://192.168.1.20:3000"));
    expect((await handleAssistantPost(lan.request, d)).status).toBe(403);
    expect(lan.bodyRead()).toBe(false);
    // Porta diversa da quella del server: rifiutato.
    const port = trackedPost("http://localhost:3000/api/assistant", fromOrigin("http://localhost:4000"));
    expect((await handleAssistantPost(port.request, d)).status).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("npm run dev senza flag: AI non attiva", async () => {
    const { d, fetchMock } = deps({ ...DEV_ENV, ASSISTANT_DEMO_AI: undefined });
    const { request, bodyRead } = trackedPost("http://localhost:3000/api/assistant", fromOrigin("http://localhost:3000"));
    expect((await handleAssistantPost(request, d)).status).toBe(503);
    expect(bodyRead()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
