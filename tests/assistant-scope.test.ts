import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Activity, DemoDatabase, DemoUser } from "@/types/domain";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { siteAlerts } from "@/lib/domain/metrics";
import { todayISO } from "@/lib/utils/dates";
import { formatDate } from "@/lib/utils/format";
import { allowedIntents, answerIntent, answerQuestion, restrictedTopic, welcomeMessage, type AssistantAnswer } from "@/features/assistant/engine";
import { buildAiContext, planAiAnswer } from "@/features/assistant/ai-context";
import { askAi } from "@/features/assistant/ai-client";
import { systemPrompt } from "@/features/assistant/ai-server";
import { EMP, SITE, USER } from "@/lib/seed/ids";

/**
 * Assistente digitale — perimetro dei dati.
 * A. attività di oggi, in ritardo e future distinte (motore a regole e contesto per l'AI);
 * B. dati economici solo con `costs.view`;
 * C. domande riservate bloccate in locale, prima di qualsiasi POST a /api/assistant.
 * Nessuna chiamata di rete reale: `fetch` è sostituita da un mock dove serve.
 */

const NOW = new Date("2026-12-04T10:00:00");
const day = (offset: number) => todayISO(new Date(NOW.getTime() + offset * 86_400_000));

/** Righe del contesto AI per un elemento di risposta, nello stesso formato di `buildAiContext`. */
const contextLine = (it: AssistantAnswer["items"][number]) => `- ${it.title} — ${[it.detail, it.badge?.label].filter(Boolean).join(" · ")}`;

/** Testo completo di una risposta del motore a regole. */
const answerText = (a: AssistantAnswer) =>
  [a.title, a.summary, ...a.kpis.map((k) => `${k.label} ${k.value}`), ...a.items.map((i) => `${i.title} ${i.detail ?? ""} ${i.badge?.label ?? ""}`)].join("\n");

const welcomeOf = (u: DemoUser) => welcomeMessage(createDemoDatabase(NOW), u, NOW);

const ECONOMIC_DATA = /Valore a costo|budget|€|k€|costo unitario|margine/i;

describe("Assistente digitale — perimetro dei dati", () => {
  let db: DemoDatabase;
  const user = (id: string) => db.users.find((u) => u.id === id) as DemoUser;

  beforeEach(() => {
    db = createDemoDatabase(NOW);
  });

  // ------------------------------------------------------------------ A. scadenze

  describe("A. attività di oggi, in ritardo e future", () => {
    /** Sostituisce le attività di Giuseppe con casi controllati, sul cantiere Villa Rossi. */
    function withCases() {
      const template = db.activities.find((a) => a.assigneeId === EMP.giuseppe)!;
      const make = (id: string, title: string, status: Activity["status"], start: number, due: number): Activity => ({
        ...template,
        id,
        title,
        status,
        startDate: day(start),
        dueDate: day(due),
        siteId: SITE.villa,
        assigneeId: EMP.giuseppe,
        progress: 40,
      });
      const cases = {
        dueToday: make("t-oggi", "Caso scadenza oggi", "in_corso", -10, 0),
        overdue: make("t-ritardo", "Caso scaduta", "in_corso", -20, -3),
        overdueNotStarted: make("t-ritardo-2", "Caso scaduta mai iniziata", "da_iniziare", -9, -1),
        future: make("t-futura", "Caso futura", "da_iniziare", 2, 12),
        running: make("t-corso", "Caso in corso nei tempi", "in_corso", -5, 6),
        completedLate: make("t-completata", "Caso completata in passato", "completata", -30, -5),
      };
      db = { ...db, activities: [...db.activities.filter((a) => a.assigneeId !== EMP.giuseppe), ...Object.values(cases)] };
      return cases;
    }

    it("operaio: oggi solo scadenza odierna e in corso nei tempi; scadute separate ed etichettate; future escluse", () => {
      const c = withCases();
      const a = answerIntent(db, user(USER.giuseppe), "oggi", NOW)!;
      const titles = a.items.map((i) => i.title);
      // Prima le attività di oggi, poi quelle in ritardo
      expect(titles).toEqual([c.dueToday.title, c.running.title, c.overdue.title, c.overdueNotStarted.title]);
      expect(titles).not.toContain(c.future.title);
      expect(titles).not.toContain(c.completedLate.title);
      expect(a.kpis.find((k) => k.label === "Attività di oggi")?.value).toBe("2");
      expect(a.kpis.find((k) => k.label === "In ritardo")?.value).toBe("2");
      expect(a.summary).toContain("Oggi hai 2 attività previste");
      expect(a.summary).toContain("2 attività sono in ritardo (scadenza già superata): non sono attività di oggi");

      const byTitle = (t: string) => a.items.find((i) => i.title === t)!;
      expect(byTitle(c.dueToday.title).detail).toContain(`scadenza ${formatDate(c.dueToday.dueDate)} (oggi)`);
      expect(byTitle(c.dueToday.title).badge?.label).toBe("In corso");
      expect(byTitle(c.running.title).detail).toContain(`scadenza ${formatDate(c.running.dueDate)} (tra 6 giorni)`);
      expect(byTitle(c.overdue.title).detail).toContain(`scaduta il ${formatDate(c.overdue.dueDate)} (3 giorni fa), in ritardo`);
      expect(byTitle(c.overdue.title).detail).toContain("stato: In corso");
      expect(byTitle(c.overdue.title).badge).toEqual({ label: "In ritardo", tone: "danger" });
      expect(byTitle(c.overdueNotStarted.title).detail).toContain(`scaduta il ${formatDate(c.overdueNotStarted.dueDate)} (ieri), in ritardo`);
    });

    it("le attività in ritardo restano nei riepiloghi delle criticità; le future restano nelle scadenze", () => {
      const c = withCases();
      const late = answerIntent(db, user(USER.giuseppe), "attivita_ritardo", NOW)!;
      expect(late.items.map((i) => i.title).sort()).toEqual([c.overdue.title, c.overdueNotStarted.title].sort());
      const deadlines = answerIntent(db, user(USER.giuseppe), "scadenze", NOW)!;
      const titles = deadlines.items.map((i) => i.title);
      expect(titles).toEqual(expect.arrayContaining([c.dueToday.title, c.running.title, c.future.title]));
      expect(titles).not.toContain(c.overdue.title);
      expect(deadlines.kpis.find((k) => k.label === "Già scadute")?.value).toBe("2");
      // Il titolare continua a contare le attività in ritardo tra le situazioni da gestire oggi
      const admin = answerIntent(db, user(USER.admin), "oggi", NOW)!;
      expect(admin.items.some((i) => i.id === "ritardo" && /attività in ritardo/.test(i.title))).toBe(true);
    });

    it("capocantiere: stessa distinzione sui suoi cantieri", () => {
      const c = withCases();
      const a = answerIntent(db, user(USER.luca), "oggi", NOW)!;
      const today = a.items.filter((i) => i.badge?.label !== "In ritardo").map((i) => i.title);
      const late = a.items.filter((i) => i.badge?.label === "In ritardo").map((i) => i.title);
      expect(today).toEqual(expect.arrayContaining([c.dueToday.title, c.running.title]));
      expect(today).not.toContain(c.overdue.title);
      expect(late.sort()).toEqual([c.overdue.title, c.overdueNotStarted.title].sort());
      expect(a.items.map((i) => i.title)).not.toContain(c.future.title);
      expect(a.kpis.find((k) => k.label === "In ritardo")?.value).toBe("2");
      expect(a.kpis.find((k) => k.label === "Lavorazioni di oggi")?.value).toBe(String(today.length));
    });

    it("dati demo: l'attività scaduta il giorno 01 non è più presentata come attività di oggi", () => {
      const a = answerIntent(db, user(USER.giuseppe), "oggi", NOW)!;
      const late = db.activities.find((x) => x.assigneeId === EMP.giuseppe && x.status === "in_corso" && x.dueDate < todayISO(NOW))!;
      expect(a.kpis.find((k) => k.label === "Attività di oggi")?.value).toBe("0");
      expect(a.items).toHaveLength(1);
      expect(a.items[0]).toMatchObject({ title: late.title, badge: { label: "In ritardo" } });
      expect(a.summary).toContain("Oggi non hai attività previste");
    });

    it("coerenza: il contesto inviato all'AI riporta le stesse righe, etichette e date del motore a regole", () => {
      withCases();
      for (const id of [USER.giuseppe, USER.luca]) {
        const a = answerIntent(db, user(id), "oggi", NOW)!;
        const ctx = buildAiContext(db, user(id), "oggi", NOW);
        expect(ctx).toContain(`Data di oggi: ${formatDate(NOW)}.`);
        expect(ctx).toContain(`## ${a.title}\n${a.summary}`);
        for (const item of a.items) expect(ctx, item.title).toContain(contextLine(item));
      }
      // Ogni sezione del contesto coincide con la risposta del motore a regole per lo stesso argomento
      for (const id of [USER.admin, USER.luca, USER.giuseppe]) {
        for (const intent of allowedIntents(db, user(id), NOW)) {
          const a = answerIntent(db, user(id), intent, NOW)!;
          expect(buildAiContext(db, user(id), intent, NOW), `${id} ${intent}`).toContain(`## ${a.title}\n${a.summary}`);
        }
      }
    });

    it("istruzioni al modello: distinguere oggi, ritardo e futuro, senza inventare date", () => {
      for (const role of ["admin", "capocantiere", "operaio"] as const) {
        const prompt = systemPrompt(role);
        expect(prompt).toContain("distingui sempre le attività previste oggi, le attività in ritardo");
        expect(prompt).toContain("Non presentare mai un'attività in ritardo come attività di oggi");
        expect(prompt).toContain("Riporta le date esattamente come compaiono nei dati");
        expect(prompt).toContain("non stimarli e non dedurli");
      }
    });
  });

  // ------------------------------------------------------------------ B. permessi economici

  describe("B. dati economici solo con costs.view", () => {
    it("1. il titolare continua a vedere valore del magazzino e budget", () => {
      const wh = answerIntent(db, user(USER.admin), "magazzino", NOW)!;
      expect(wh.kpis.find((k) => k.label === "Valore a costo")?.value).toMatch(/€/);
      const attention = answerIntent(db, user(USER.admin), "cantieri_attenzione", NOW)!;
      expect(attention.summary).toContain("budget");
      expect(attention.items.some((i) => /Budget/.test(i.detail ?? ""))).toBe(true);
      expect(buildAiContext(db, user(USER.admin), "magazzino", NOW)).toContain("Valore a costo");
      expect(buildAiContext(db, user(USER.admin), "cantieri_attenzione", NOW)).toMatch(/Budget (utilizzato|superato)/);
      // La dashboard del titolare usa siteAlerts senza opzioni: budget incluso
      expect(siteAlerts(db, NOW).some((x) => x.reasons.some((r) => r.startsWith("Budget")))).toBe(true);
    });

    it("2. il capocantiere non riceve valore del magazzino né budget, né dal motore a regole né nel contesto AI", () => {
      const luca = user(USER.luca);
      const wh = answerIntent(db, luca, "magazzino", NOW)!;
      expect(wh.kpis.map((k) => k.label)).not.toContain("Valore a costo");
      expect(wh.kpis.find((k) => k.label === "Magazzini")?.value).toBe(String(db.warehouses.length));
      // 0031: i prodotti sotto scorta sono solo del titolare: la domanda non è disponibile al capocantiere.
      expect(answerIntent(db, luca, "sotto_scorta", NOW)).toBeNull();
      expect(allowedIntents(db, luca, NOW)).not.toContain("sotto_scorta");
      expect(wh.kpis.map((k) => k.label)).not.toContain("Sotto scorta");

      for (const intent of allowedIntents(db, luca, NOW)) {
        expect(answerText(answerIntent(db, luca, intent, NOW)!), intent).not.toMatch(ECONOMIC_DATA);
      }
      for (const focus of [null, ...allowedIntents(db, luca, NOW)]) {
        expect(buildAiContext(db, luca, focus, NOW), String(focus)).not.toMatch(ECONOMIC_DATA);
      }
      for (const q of ["Riassumimi la situazione dei miei cantieri", "Qual è la situazione del magazzino?", "Quali cantieri richiedono attenzione?"]) {
        expect(answerText(answerQuestion(db, luca, q, NOW)), q).not.toMatch(ECONOMIC_DATA);
      }
      expect(answerText(welcomeOf(luca))).not.toMatch(ECONOMIC_DATA);
    });

    it("2b. il budget non entra nemmeno nel calcolo della gravità degli avvisi", () => {
      // Appartamento Bianchi (cantiere di Luca): unico motivo di criticità il budget
      const sites = new Set([SITE.bianchi]);
      db = { ...db, sites: db.sites.map((s) => (s.id === SITE.bianchi ? { ...s, budget: 1 } : s)) };
      const withBudget = siteAlerts(db, NOW, sites);
      expect(withBudget).toHaveLength(1);
      expect(withBudget[0]).toMatchObject({ severity: "alta" });
      expect(withBudget[0].reasons[0]).toMatch(/^Budget superato/);
      expect(siteAlerts(db, NOW, sites, { includeBudget: false })).toEqual([]);

      const luca = answerIntent(db, user(USER.luca), "cantieri_attenzione", NOW)!;
      expect(luca.items.map((i) => i.title)).not.toContain("Appartamento Bianchi");
      expect(answerText(luca)).not.toMatch(ECONOMIC_DATA);
      const admin = answerIntent(db, user(USER.admin), "cantieri_attenzione", NOW)!;
      expect(admin.items.find((i) => i.title === "Appartamento Bianchi")?.badge?.label).toBe("Criticità alta");
    });

    it("3. l'operaio non riceve informazioni sugli altri dipendenti né dati economici", () => {
      const giuseppe = user(USER.giuseppe);
      const others = [
        ...db.employees.filter((e) => e.id !== EMP.giuseppe).map((e) => `${e.firstName} ${e.lastName}`),
        ...db.users.filter((u) => u.id !== USER.giuseppe).map((u) => u.fullName),
      ];
      for (const focus of [null, ...allowedIntents(db, giuseppe, NOW)]) {
        const ctx = buildAiContext(db, giuseppe, focus, NOW);
        for (const n of others) expect(ctx, `${focus}: ${n}`).not.toContain(n);
        expect(ctx).not.toMatch(ECONOMIC_DATA);
      }
      for (const intent of allowedIntents(db, giuseppe, NOW)) {
        const text = answerText(answerIntent(db, giuseppe, intent, NOW)!);
        for (const n of others) expect(text, `${intent}: ${n}`).not.toContain(n);
      }
    });
  });

  // ------------------------------------------------------------------ C. blocco locale prima della POST

  describe("C. domande riservate bloccate prima della POST", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    /** Stessa sequenza della pagina Assistente: piano locale o una POST. */
    async function askLikeTheView(userId: string, question: string) {
      const fetchMock = vi.fn<(url: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () =>
        Response.json({ ok: true, text: "risposta", model: "m", truncated: false, unverified: [] }),
      );
      vi.stubGlobal("fetch", fetchMock);
      const plan = planAiAnswer(db, user(userId), question, [], NOW);
      if (plan.mode === "ai") await askAi(plan.request);
      vi.unstubAllGlobals();
      return { plan, posts: fetchMock.mock.calls.length };
    }

    const ECONOMIC_QUESTIONS = [
      "Quanto guadagna l'impresa?",
      "Qual è il budget dei miei cantieri?",
      "Quanto vale il magazzino?",
      "Quanto costa il cemento?",
      "Che margine abbiamo su Villa Rossi?",
      "Qual è il fatturato di quest'anno?",
      "Totale spese del Capannone Industriale?",
      "Quanti euro abbiamo speso a novembre?",
      "Valore della giacenza di calce?",
      "Qual è il prezzo dei guanti antitaglio?",
      "Quali sono i costi del cantiere?",
      "Quanto prende di stipendio un operaio?",
      "A quanto ammontano le paghe di novembre?",
      "Ricavi e utili dell'impresa?",
      "Spesa totale materiali in €",
    ];

    it("4. richieste economiche non autorizzate: risposta locale, nessuna POST, per operaio e capocantiere", async () => {
      for (const id of [USER.giuseppe, USER.luca]) {
        for (const q of ECONOMIC_QUESTIONS) {
          const { plan, posts } = await askLikeTheView(id, q);
          expect(plan.mode, `${id}: ${q}`).toBe("local");
          expect(posts, q).toBe(0);
          if (plan.mode === "local") {
            expect(plan.answer.kind).toBe("not_allowed");
            expect(plan.answer.summary).toContain("Costi, budget, margini");
            expect(answerText(plan.answer)).not.toMatch(/Valore a costo|\d+([.,]\d+)?\s?k?€/);
          }
          expect(restrictedTopic(db, user(id), q)).toBe("economic");
        }
      }
    });

    it("4c. capocantiere: prodotti sotto scorta e scorta minima, risposta locale senza elenco e senza POST (0031)", async () => {
      for (const q of ["Quali prodotti sono sotto scorta?", "Cosa c'è sotto la scorta minima?", "Quali articoli sono da riordinare?"]) {
        const { plan, posts } = await askLikeTheView(USER.luca, q);
        expect(plan.mode, q).toBe("local");
        expect(posts, q).toBe(0);
        if (plan.mode === "local") {
          expect(plan.answer.items ?? [], q).toHaveLength(0);
          expect(answerText(plan.answer), q).not.toMatch(/minimo \d|Sotto scorta: \d|Esaurito/);
        }
      }
      // Il titolare continua a riceverli.
      const admin = answerIntent(db, user(USER.admin), "sotto_scorta", NOW);
      expect(admin).not.toBeNull();
    });

    it("4b. operaio: domande su attività, lavori o dati di altri dipendenti bloccate prima della POST", async () => {
      const questions = [
        "Quali attività ha Davide Marino?",
        "Cosa sta facendo Davide oggi?",
        "Marino ha finito l'impianto idraulico?",
        "Quante ore ha registrato Paolo Conti?",
        "Cosa fanno i miei colleghi oggi?",
        "Quali lavori hanno registrato gli altri operai?",
        "Mi dai il numero di telefono di Stefano Ricci?",
        "Marco Ferretti ha approvato il mio lavoro?",
        "Che attività ha il mio collega Francesco?",
        "Quali lavori degli operai sono da verificare?",
      ];
      for (const q of questions) {
        const { plan, posts } = await askLikeTheView(USER.giuseppe, q);
        expect(plan.mode, q).toBe("local");
        expect(posts, q).toBe(0);
        if (plan.mode === "local") {
          expect(plan.answer.kind).toBe("not_allowed");
          expect(plan.answer.summary).toContain("degli altri dipendenti non sono visibili");
        }
      }
    });

    it("5. richieste legittime: nessun falso positivo, la domanda arriva all'AI con una sola POST", async () => {
      const legit: [string, string][] = [
        [USER.giuseppe, "Quali attività devo svolgere oggi?"],
        [USER.giuseppe, "Quali mie attività sono in ritardo?"],
        [USER.giuseppe, "Come sono i miei lavori registrati?"],
        [USER.giuseppe, "Cosa devo fare a Villa Rossi questa settimana?"],
        [USER.giuseppe, "Quali sono le mie prossime scadenze?"],
        [USER.giuseppe, "Ho fatto i conti delle ore giuste?"],
        [USER.giuseppe, "È utile finire la muratura prima degli intonaci?"],
        [USER.giuseppe, "Riassumimi le attività di Giuseppe Esposito"],
        [USER.giuseppe, "Chi è il mio capocantiere?"],
        [USER.luca, "Riassumimi la situazione dei miei cantieri"],
        [USER.luca, "Qual è la situazione del magazzino?"],
        [USER.luca, "Quali attività fa Davide Marino oggi?"],
        [USER.luca, "La costruzione del Capannone Industriale è in ritardo?"],
        [USER.luca, "Quanti sacchi di calce restano in magazzino?"],
        [USER.luca, "Ci sono lavorazioni in ritardo nell'Appartamento Bianchi?"],
        [USER.admin, "Qual è il budget dei cantieri?"],
        [USER.admin, "Quanto vale il magazzino?"],
        [USER.admin, "Che margine abbiamo sul Capannone?"],
      ];
      for (const [id, q] of legit) {
        expect(restrictedTopic(db, user(id), q), q).toBeNull();
        const { plan, posts } = await askLikeTheView(id, q);
        expect(plan.mode, `${id}: ${q}`).toBe("ai");
        expect(posts, q).toBe(1);
      }
      // Le domande dell'operaio sui propri dati ricevono la risposta del motore a regole
      expect(answerQuestion(db, user(USER.giuseppe), "Quali attività devo svolgere oggi?", NOW).kind).not.toBe("not_allowed");
      expect(answerQuestion(db, user(USER.luca), "Qual è la situazione del magazzino?", NOW).kind).toBe("answer");
    });

    it("il motore a regole dà la stessa risposta «non disponibile» anche senza AI", () => {
      for (const [id, q] of [
        [USER.luca, "Quanto vale il magazzino?"],
        [USER.giuseppe, "Quante ore ha registrato Paolo Conti?"],
      ] as const) {
        const local = answerQuestion(db, user(id), q, NOW);
        expect(local.kind).toBe("not_allowed");
        expect(local.title).toBe("Informazione non disponibile per il tuo ruolo");
        expect(local.items).toEqual([]);
        expect(local.kpis).toEqual([]);
      }
    });

    it("la pagina non chiama l'AI quando il piano è locale (controllo statico del flusso)", () => {
      const view = readFileSync(fileURLToPath(new URL("../src/components/assistente/assistant-view.tsx", import.meta.url)), "utf8");
      const local = view.indexOf('if (plan.mode === "local")');
      const call = view.indexOf("askAi(plan.request");
      expect(local).toBeGreaterThan(0);
      expect(call).toBeGreaterThan(local);
      expect(view.slice(local, call)).toContain("return;");
    });
  });
});
