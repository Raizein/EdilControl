import { beforeEach, describe, expect, it } from "vitest";
import type { DemoDatabase, DemoUser } from "@/types/domain";
import type { Action, ActionContext } from "@/lib/domain/core";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { getStock } from "@/lib/domain/inventory";
import { validateDatabaseIntegrity } from "@/lib/domain/integrity";
import { addSitePhotos, registerWork, workLog, type WorkEntry } from "@/features/worker/service";
import { saveReportDraft } from "@/features/reports/service";
import { SITE, USER, WH, p } from "@/lib/seed/ids";

const NOW = new Date("2026-12-03T10:00:00");
let counter = 0;

function harness() {
  let db: DemoDatabase = createDemoDatabase(NOW);
  const user = (id: string) => db.users.find((u) => u.id === id) as DemoUser;
  const ctx = (userId: string): ActionContext => ({ user: user(userId), now: NOW, newId: () => `w-${++counter}` });
  return {
    get db() {
      return db;
    },
    run<I, T>(action: Action<I, T>, input: I, userId: string) {
      const res = action(db, input, ctx(userId));
      if (res.ok) db = res.db;
      return res;
    },
  };
}

const photo = (id: string) => ({ id, fileName: `${id}.jpg`, sizeBytes: 1000, width: 800, height: 600, caption: "", takenAt: "2026-12-03T09:00:00.000Z" });

describe("Operaio: operazioni semplici", () => {
  let h: ReturnType<typeof harness>;
  const giuseppeActivity = () => h.db.activities.find((a) => a.title === "Muratura nuove partizioni interne")!;
  const entry = (over: Partial<WorkEntry> = {}): WorkEntry => ({
    activityId: giuseppeActivity().id,
    progress: 70,
    hours: 6,
    description: "Posati blocchi forati piano terra lato nord",
    materials: [{ productId: p(1), quantity: 4 }],
    warehouseId: WH.central,
    photos: [photo("foto-a")],
    operationKey: "op-1",
    ...over,
  });
  beforeEach(() => {
    h = harness();
  });

  it("l'operaio non ha il rapportino giornaliero: il permesso resta invariato", () => {
    const res = h.run(
      saveReportDraft,
      { values: { siteId: SITE.villa, date: "2026-12-03", weather: "sereno", temperature: null, workers: [], works: [], materials: [], problems: "", delays: "", incident: { occurred: false, description: "" }, notes: "", photoIds: [] }, photos: [] },
      USER.giuseppe,
    );
    expect(res.ok).toBe(false);
  });

  it("registra lavoro: avanzamento, ore, materiali e foto in un'unica operazione", () => {
    const before = { stock: getStock(h.db, p(1), WH.central), hours: giuseppeActivity().actualHours, movements: h.db.movements.length };
    const res = h.run(registerWork, entry(), USER.giuseppe);
    expect(res.ok).toBe(true);
    expect(giuseppeActivity()).toMatchObject({ progress: 70, status: "in_corso", actualHours: before.hours + 6 });
    expect(getStock(h.db, p(1), WH.central)).toBe(before.stock - 4);
    expect(h.db.movements.length).toBe(before.movements + 1);
    expect(h.db.photos.find((x) => x.id === "foto-a")).toMatchObject({ siteId: SITE.villa, reportId: null, issueId: null });
    expect(validateDatabaseIntegrity(h.db)).toEqual([]);

    const log = workLog(h.db, USER.giuseppe);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ activityId: giuseppeActivity().id, hours: 6 });
    expect(log[0].summary).not.toContain("[lavoro:");

    // stesso invio ripetuto: nessun effetto
    const again = h.run(registerWork, entry(), USER.giuseppe);
    expect(again.ok && again.duplicate).toBe(true);
    expect(giuseppeActivity().actualHours).toBe(before.hours + 6);
    expect(h.db.movements.length).toBe(before.movements + 1);
  });

  it("registra lavoro: se un materiale supera la giacenza non salva niente", () => {
    const snapshot = h.db;
    const res = h.run(registerWork, entry({ materials: [{ productId: p(1), quantity: 99999 }], operationKey: "op-2" }), USER.giuseppe);
    expect(res.ok).toBe(false);
    expect(h.db).toBe(snapshot);
  });

  it("registra lavoro: rifiuta attività non assegnate e descrizioni vuote", () => {
    const other = h.db.activities.find((a) => a.siteId === SITE.villa && a.assigneeId && a.assigneeId !== giuseppeActivity().assigneeId)!;
    expect(h.run(registerWork, entry({ activityId: other.id, operationKey: "op-3" }), USER.giuseppe).ok).toBe(false);
    expect(h.run(registerWork, entry({ description: " ", operationKey: "op-4" }), USER.giuseppe).ok).toBe(false);
  });

  it("registra lavoro al 100%: l'attività risulta completata", () => {
    expect(h.run(registerWork, entry({ progress: 100, materials: [], photos: [], operationKey: "op-5" }), USER.giuseppe).ok).toBe(true);
    expect(giuseppeActivity()).toMatchObject({ progress: 100, status: "completata" });
  });

  it("foto di cantiere: solo sui cantieri accessibili", () => {
    expect(h.run(addSitePhotos, { siteId: SITE.villa, caption: "Stato lavori", photos: [photo("foto-b")] }, USER.giuseppe).ok).toBe(true);
    expect(h.db.photos.some((x) => x.id === "foto-b")).toBe(true);
    expect(h.run(addSitePhotos, { siteId: SITE.capannone, caption: "", photos: [photo("foto-c")] }, USER.giuseppe).ok).toBe(false);
    expect(h.run(addSitePhotos, { siteId: SITE.villa, caption: "", photos: [] }, USER.giuseppe).ok).toBe(false);
  });
});
