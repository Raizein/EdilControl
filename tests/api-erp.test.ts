import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  MAX_BODY_BYTES,
  bearerKey,
  defaultDeps,
  handleArticoli,
  handleCommesse,
  handleDisponibilita,
  handleGiacenze,
  handleMagazzini,
  handleMovimenti,
  handleScarichi,
  type ErpApiDeps,
  type RpcCall,
} from "@/features/erp-api/server";
import { openApiSpec } from "@/features/erp-api/openapi";
import { isErpApiPath, isPublicPath } from "@/lib/auth/paths";
import { operationOriginFromRow } from "@/repositories/supabase/mappers";

/**
 * API per l'ERP (0027) — route handler con un database finto.
 * Le regole vere (chiave, ambiti, limiti, idempotenza, giacenza) sono provate in db:verify (PGlite)
 * e db:verify:concurrency (PostgreSQL 16): qui si prova solo il comportamento delle route.
 * Le chiavi sono generate al volo e non sono credenziali reali.
 */

const KEY = `ec_abcd1234_${"A".repeat(43)}`;
const BASE = "https://edilcontrol.invalid/api/v1";

function fakeDeps(result: unknown = { status: 200, body: { data: [] } }, error: { code?: string } | null = null) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const logs: string[] = [];
  const rpc: RpcCall = vi.fn(async (fn, args) => {
    calls.push({ fn, args });
    return { data: result, error };
  });
  const deps: ErpApiDeps = { rpc, log: (m) => logs.push(m) };
  return { deps, calls, logs };
}

const get = (path: string, key: string | null = KEY) =>
  new Request(`${BASE}${path}`, { headers: key === null ? {} : { authorization: `Bearer ${key}` } });
const post = (body: string, headers: Record<string, string> = {}) =>
  new Request(`${BASE}/scarichi`, { method: "POST", body, headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json", ...headers } });

describe("chiave API", () => {
  it("legge solo `Authorization: Bearer <chiave>`", () => {
    expect(bearerKey(get("/magazzini"))).toBe(KEY);
    expect(bearerKey(get("/magazzini", null))).toBe("");
    expect(bearerKey(new Request(BASE, { headers: { authorization: `Basic ${KEY}` } }))).toBe("");
    expect(bearerKey(new Request(BASE, { headers: { authorization: "Bearer a b" } }))).toBe("");
  });

  it("la route inoltra la chiave intera al database, mai un hash", async () => {
    const { deps, calls } = fakeDeps();
    await handleMagazzini(get("/magazzini"), deps);
    expect(calls).toEqual([{ fn: "api_v1_magazzini", args: { p_key: KEY } }]);
  });

  it("senza chiave chiama comunque il database (che risponde 401 e registra il tentativo)", async () => {
    const { deps, calls } = fakeDeps({ status: 401, body: { error: { code: "chiave_non_valida", message: "x" } } });
    const r = await handleMagazzini(get("/magazzini", null), deps);
    expect(calls[0].args.p_key).toBe("");
    expect(r.status).toBe(401);
    expect(r.headers.get("www-authenticate")).toMatch(/^Bearer/);
  });
});

describe("risposte", () => {
  it.each([200, 401, 403, 404, 409, 422, 429])("lo stato %i del database diventa lo stato HTTP, con no-store", async (status) => {
    const body = status === 200 ? { data: [1] } : { error: { code: "c", message: "m" } };
    const { deps } = fakeDeps({ status, body });
    const r = await handleArticoli(get("/articoli"), deps);
    expect(r.status).toBe(status);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual(body);
    if (status === 429) expect(r.headers.get("retry-after")).toBe("60");
  });

  it("errore o eccezione del collegamento → 503 senza dettagli; nel log mai la chiave", async () => {
    const a = fakeDeps(null, { code: "PGRST202" });
    const r1 = await handleMovimenti(get("/movimenti?after=5"), a.deps);
    expect(r1.status).toBe(503);
    expect(JSON.stringify(await r1.json())).not.toMatch(/PGRST|api_v1/);
    const logs: string[] = [];
    const r2 = await handleMovimenti(get("/movimenti"), { rpc: async () => { throw new Error(`fallito con ${KEY}`); }, log: (m) => logs.push(m) });
    expect(r2.status).toBe(503);
    expect([...a.logs, ...logs].join(" ")).not.toContain(KEY);
  });

  it("API non configurata (senza URL o chiave pubblica) → 503", async () => {
    const deps = defaultDeps({});
    expect(deps.rpc).toBeNull();
    const r = await handleMagazzini(get("/magazzini"), deps);
    expect(r.status).toBe(503);
  });
});

describe("parametri di query", () => {
  it("cursori e limiti validi passano al database con il nome atteso", async () => {
    const { deps, calls } = fakeDeps();
    await handleMovimenti(get("/movimenti?after=120&limit=50"), deps);
    await handleArticoli(get("/articoli?after=0D0E0000-0000-4000-8000-000000000001&limit=10"), deps);
    await handleGiacenze(get("/giacenze?after_seq=7&updated_since=2026-12-16T10:00:00Z"), deps);
    expect(calls.map((c) => c.args)).toEqual([
      { p_key: KEY, p_after: 120, p_limit: 50 },
      { p_key: KEY, p_after: "0d0e0000-0000-4000-8000-000000000001", p_limit: 10 },
      { p_key: KEY, p_after_seq: 7, p_updated_since: "2026-12-16T10:00:00Z" },
    ]);
  });

  it.each(["/movimenti?after=-1", "/movimenti?limit=501", "/movimenti?after=abc", "/articoli?after=1", "/giacenze?updated_since=ieri"])(
    "%s → 422 senza toccare il database",
    async (path) => {
      const { deps, calls } = fakeDeps();
      const handler = path.startsWith("/articoli") ? handleArticoli : path.startsWith("/giacenze") ? handleGiacenze : handleMovimenti;
      const r = await handler(get(path), deps);
      expect(r.status).toBe(422);
      expect(calls).toHaveLength(0);
    },
  );
});

describe("POST /scarichi", () => {
  const scarico = { event_id: "ERP-1", product_id: "0d0e0000-0000-4000-8000-000000000001", quantity: 2, site_code: "COMM-1",
    operator_code: "OP-1", warehouse: "commessa", occurred_at: "2026-12-16T10:30:00+01:00" };

  it("inoltra l'oggetto così com'è (la validazione è nel database)", async () => {
    const { deps, calls } = fakeDeps({ status: 201, body: { event_id: "ERP-1", duplicate: false } });
    const r = await handleScarichi(post(JSON.stringify(scarico)), deps);
    expect(r.status).toBe(201);
    expect(calls).toEqual([{ fn: "api_v1_scarichi", args: { p_key: KEY, p: scarico } }]);
  });

  it("giacenza insufficiente: il 422 porta la quantità disponibile", async () => {
    const body = { error: { code: "giacenza_insufficiente", message: "m", available: 3 } };
    const { deps } = fakeDeps({ status: 422, body });
    const r = await handleScarichi(post(JSON.stringify(scarico)), deps);
    expect(r.status).toBe(422);
    expect((await r.json()).error.available).toBe(3);
  });

  it("Content-Type diverso da JSON → 415; corpo troppo grande → 413; JSON non valido o non oggetto → 422; nessuna chiamata", async () => {
    const { deps, calls } = fakeDeps();
    expect((await handleScarichi(post(JSON.stringify(scarico), { "content-type": "text/plain" }), deps)).status).toBe(415);
    expect((await handleScarichi(post(JSON.stringify({ ...scarico, pad: "x".repeat(MAX_BODY_BYTES) })), deps)).status).toBe(413);
    expect((await handleScarichi(post("{non json"), deps)).status).toBe(422);
    expect((await handleScarichi(post("[1,2]"), deps)).status).toBe(422);
    expect((await handleScarichi(post("null"), deps)).status).toBe(422);
    expect(calls).toHaveLength(0);
  });
});

describe("sicurezza del codice", () => {
  const files = [join("src", "features", "erp-api", "server.ts"), ...readdirSync(join("src", "app", "api", "v1"), { recursive: true })
    .map(String).filter((f) => f.endsWith(".ts")).map((f) => join("src", "app", "api", "v1", f))];

  it("nessun service_role e nessun segreto non pubblico nelle route dell'API", () => {
    for (const f of files) {
      // Solo il codice: i commenti possono citare service_role per dire che non si usa.
      const src = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      expect(src, f).not.toMatch(/service_role|SERVICE_ROLE|SUPABASE_SECRET|createHash|sha256/i);
    }
  });

  it("nessuna variabile d'ambiente fa da interruttore delle scritture (vale solo il flag per azienda nel database)", () => {
    const src = readFileSync(join("src", "features", "erp-api", "server.ts"), "utf8");
    expect(src).not.toMatch(/ERP_API_WRITES/);
    expect(src.match(/env\.[A-Z_]+/g)?.sort()).toEqual(["env.NEXT_PUBLIC_SUPABASE_ANON_KEY", "env.NEXT_PUBLIC_SUPABASE_URL"]);
  });

  it("il proxy lascia passare /api/v1 senza sessione; il resto resta protetto", () => {
    expect(isErpApiPath("/api/v1/movimenti")).toBe(true);
    expect(isErpApiPath("/api/v1")).toBe(true);
    expect(isErpApiPath("/api/v10/x")).toBe(false);
    expect(isErpApiPath("/api/assistant")).toBe(false);
    expect(isPublicPath("/api/v1/movimenti")).toBe(false);
  });
});

describe("OpenAPI", () => {
  it("descrive tutti gli endpoint e nessun campo riservato", () => {
    expect(Object.keys(openApiSpec.paths).sort()).toEqual(["/articoli", "/cantieri", "/commesse", "/disponibilita", "/giacenze", "/magazzini", "/movimenti", "/scarichi"]);
    // Commessa è lo schema di INGRESSO di POST /commesse (cliente inviato dall'ERP): nessuna risposta lo restituisce.
    const txt = JSON.stringify(Object.fromEntries(Object.entries(openApiSpec.components.schemas).filter(([k]) => k !== "Commessa")));
    expect(txt).not.toMatch(/unit_cost|price|iban|budget|contract_value|min_stock|supplier|hourly_cost|"client"|phone|email/);
    expect(openApiSpec.components.schemas.Scarico.required).toEqual(["event_id", "product_id", "quantity", "site_code", "operator_code", "occurred_at"]);
    expect(openApiSpec.components.schemas.Scarico.properties.warehouse.enum).toEqual(["auto", "furgone", "commessa"]);
    expect(JSON.stringify(openApiSpec.components.schemas.Origine)).not.toMatch(/"ip"|key_id|address/);
  });
});

describe("GET /disponibilita (0029)", () => {
  it("site_code e operator_code obbligatori e validati prima del database; inoltrati normalizzati con la chiave", async () => {
    const { deps, calls } = fakeDeps();
    const r = await handleDisponibilita(get("/disponibilita?site_code=comm-1&operator_code=%20op-1%20"), deps);
    expect(r.status).toBe(200);
    expect(calls).toEqual([{ fn: "api_v1_disponibilita", args: { p_key: KEY, p_site_code: "COMM-1", p_operator_code: "OP-1" } }]);
    for (const q of ["", "?site_code=C1", "?operator_code=O1", "?site_code=con%20spazio&operator_code=O1", `?site_code=${"A".repeat(31)}&operator_code=O1`]) {
      const { deps: d, calls: c } = fakeDeps();
      const res = await handleDisponibilita(get(`/disponibilita${q}`), d);
      expect(res.status).toBe(422);
      expect((await res.json()).error.code).toBe("parametro_non_valido");
      expect(c).toHaveLength(0);
    }
  });
  it("401 e 404 del database passano invariati, con no-store", async () => {
    for (const [status, code] of [[401, "chiave_non_valida"], [404, "non_trovato"]] as const) {
      const { deps } = fakeDeps({ status, body: { error: { code, message: "m" } } });
      const r = await handleDisponibilita(get("/disponibilita?site_code=C1&operator_code=O1"), deps);
      expect(r.status).toBe(status);
      expect(r.headers.get("cache-control")).toContain("no-store");
    }
  });
});

describe("origine ERP dell'operazione (0029)", () => {
  it("mappa i dati salvati; senza origine o con dati non validi è «app»", () => {
    const erp = { source: "erp", key_id: "k", key_name: "ERP aziendale", event_id: "LAV-1", operator_code: "OP-1", operator_name: "Mario Prova",
      site_code: "COMM-1", occurred_at: "2026-12-16T09:30:00+00:00", received_at: "2026-12-16T09:31:00+00:00" };
    expect(operationOriginFromRow({ origin: "erp", erp })).toEqual({ origin: "erp", erp: { keyName: "ERP aziendale", eventId: "LAV-1", operatorCode: "OP-1",
      operatorName: "Mario Prova", siteCode: "COMM-1", occurredAt: erp.occurred_at, receivedAt: erp.received_at } });
    expect(operationOriginFromRow({ origin: "app", erp: null })).toEqual({ origin: "app", erp: null });
    expect(operationOriginFromRow({})).toEqual({ origin: "app", erp: null });
    expect(operationOriginFromRow({ origin: "erp", erp: "x" })).toEqual({ origin: "app", erp: null });
  });
});

describe("POST /commesse (0032)", () => {
  const req = (body: string, headers: Record<string, string> = {}) =>
    new Request(`${BASE}/commesse`, { method: "POST", body, headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json", ...headers } });
  const valid = { event_id: "COMM-1", site_code: "C-1", name: "Commessa di prova", client: "Cliente di prova", address: "Via Prova 1", city: "Città di prova" };

  it("inoltra l'oggetto e la chiave intera a api_v1_commesse (i campi ammessi li controlla il database)", async () => {
    const { deps, calls } = fakeDeps({ status: 201, body: { site_id: "s", status: "pianificazione", duplicate: false } });
    const r = await handleCommesse(req(JSON.stringify(valid)), deps);
    expect(r.status).toBe(201);
    expect(calls).toEqual([{ fn: "api_v1_commesse", args: { p_key: KEY, p: valid } }]);
  });
  it("409 e 403 del database passano invariati", async () => {
    for (const [status, code] of [[409, "commessa_esistente"], [409, "event_id_in_conflitto"], [403, "ambito_non_concesso"]] as const) {
      const { deps } = fakeDeps({ status, body: { error: { code, message: "m" } } });
      const r = await handleCommesse(req(JSON.stringify(valid)), deps);
      expect(r.status).toBe(status);
      expect((await r.json()).error.code).toBe(code);
    }
  });
  it("Content-Type non JSON → 415; corpo oltre il limite → 413; JSON non valido, array o null → 422; nessuna chiamata", async () => {
    const cases: [Request, number][] = [
      [req(JSON.stringify(valid), { "content-type": "text/plain" }), 415],
      [req(JSON.stringify({ ...valid, name: "x".repeat(MAX_BODY_BYTES) })), 413],
      [req("{non json"), 422], [req("[]"), 422], [req("null"), 422],
    ];
    for (const [request, status] of cases) {
      const { deps, calls } = fakeDeps();
      expect((await handleCommesse(request, deps)).status).toBe(status);
      expect(calls).toHaveLength(0);
    }
  });
  it("OpenAPI: solo i campi ammessi, nessun campo riservato", () => {
    const c = openApiSpec.components.schemas.Commessa;
    expect(Object.keys(c.properties).sort()).toEqual(["address", "city", "client", "event_id", "name", "occurred_at", "site_code"]);
    expect(c.additionalProperties).toBe(false);
    expect(JSON.stringify(c)).not.toMatch(/budget|contract|foreman|worker|status|progress|start_date/);
  });
});

describe("scadenza della chiave API", () => {
  it("è la fine del giorno scelto a Roma, con l'ora legale d'estate e l'ora solare d'inverno", async () => {
    const { romeEndOfDay } = await import("@/features/erp-api/keys");
    expect(romeEndOfDay("2026-07-15")).toBe("2026-07-15T23:59:59+02:00");
    expect(romeEndOfDay("2026-12-15")).toBe("2026-12-15T23:59:59+01:00");
    // Giorno del cambio d'ora (29 marzo 2026): a fine giornata vale già l'ora legale.
    expect(romeEndOfDay("2026-03-29")).toBe("2026-03-29T23:59:59+02:00");
    expect(new Date(romeEndOfDay("2026-07-15")).toISOString()).toBe("2026-07-15T21:59:59.000Z");
  });
});
