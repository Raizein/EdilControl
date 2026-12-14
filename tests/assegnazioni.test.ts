import { describe, expect, it } from "vitest";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import type { Action, ActionContext } from "@/lib/domain/core";
import type { DemoDatabase } from "@/types/domain";
import {
  cancelAssignment,
  isVehicleCategory,
  lastOpenAssignment,
  registerAssignment,
  visibleAssignmentRows,
} from "@/features/equipment/assignments";
import { createEquipment } from "@/features/misc/service";
import { can } from "@/lib/permissions";
import { REMOTE_COMMANDS, assignmentPayload, remoteCommandFor } from "@/store/remote-commands";
import { assignmentFromRow } from "@/repositories/supabase/mappers";

const NOW = new Date("2026-12-14T09:00:00Z");
const base = createDemoDatabase(NOW);
const admin = base.users.find((u) => u.role === "admin")!;
const foreman = base.users.find((u) => u.role === "capocantiere")!;
const worker = base.users.find((u) => u.role === "operaio")!;
const eq = (code: string) => base.equipment.find((e) => e.code === code)!;
const BET = eq("BET-01"); // macchinari, villa
const FUR = eq("FUR-01"); // veicoli
const CMP = eq("CMP-01"); // macchinari, deposito
const ESC = eq("ESC-01"); // movimento terra
const sites = base.sites.filter((s) => !s.deletedAt && s.status !== "completato" && s.status !== "archiviato");
const foremanSites = sites.filter((s) => s.foremanId === foreman.employeeId);
const otherSite = sites.find((s) => s.foremanId !== foreman.employeeId)!;
const activeEmp = base.employees.filter((e) => e.status !== "non_attivo");

let n = 0;
const ctxOf = (user = admin): ActionContext => ({ user, now: NOW, newId: () => `id-ass-${++n}` });
function run<I, T>(db: DemoDatabase, action: Action<I, T>, input: I, user = admin) {
  return action(db, input, ctxOf(user));
}
function must<I, T>(db: DemoDatabase, action: Action<I, T>, input: I, user = admin) {
  const res = run(db, action, input, user);
  if (!res.ok) throw new Error(res.error);
  return { db: res.db, value: res.value };
}
function fails<I, T>(db: DemoDatabase, action: Action<I, T>, input: I, user = admin): string {
  const res = run(db, action, input, user);
  if (res.ok) throw new Error("doveva fallire");
  return res.error;
}
const key = () => `key-${++n}`;
const counter = (db: DemoDatabase) => db.counters["assegnazione:2026"] ?? 0;

describe("registro assegnazioni (demo)", () => {
  it("categorie: mezzi = veicoli, movimento terra, sollevamento", () => {
    expect(isVehicleCategory("veicoli")).toBe(true);
    expect(isVehicleCategory("mezzi_movimento_terra")).toBe(true);
    expect(isVehicleCategory("sollevamento")).toBe(true);
    expect(isVehicleCategory("macchinari")).toBe(false);
  });

  it("permessi: titolare e capocantiere assegnano, l'operaio legge soltanto", () => {
    expect(can("admin", "equipment.assign")).toBe(true);
    expect(can("capocantiere", "equipment.assign")).toBe(true);
    expect(can("operaio", "equipment.assign")).toBe(false);
    expect(can("operaio", "equipment.log")).toBe(true);
    expect(can("operaio", "equipment.view")).toBe(false);
  });

  it("numera ASS-AAAA-NNN, salva i valori precedenti e non tocca magazzino né movimenti", () => {
    const k = key();
    const r = must(base, registerAssignment, { equipmentId: CMP.id, responsibleId: activeEmp[0].id, vehicleId: FUR.id, siteId: sites[0].id, note: " via ", operationKey: k });
    expect(r.value).toEqual({ id: expect.any(String), number: "ASS-2026-001", duplicate: false });
    const row = r.db.assignmentLog.at(-1)!;
    expect(row).toMatchObject({ kind: "assegnazione", prevSiteId: null, prevResponsibleId: null, prevVehicleId: null, note: "via", createdBy: admin.id });
    expect(row.vehicleLabel).toContain("FUR-01");
    const after = r.db.equipment.find((e) => e.id === CMP.id)!;
    expect(after).toMatchObject({ siteId: sites[0].id, vehicleId: FUR.id, status: "in_uso" });
    expect(r.db.movements).toBe(base.movements);
    expect(r.db.stockOperations).toBe(base.stockOperations);
    expect(r.db.warehouses).toBe(base.warehouses);
    expect(r.db.auditLogs[0].action).toBe("assegnazione.registrata");
  });

  it("un duplicato non consuma il numero; stessa chiave con dati diversi o altro utente: rifiutato", () => {
    const k = key();
    const input = { equipmentId: CMP.id, responsibleId: activeEmp[0].id, vehicleId: null, siteId: sites[0].id, note: "", operationKey: k };
    const a = must(base, registerAssignment, input);
    const dup = run(a.db, registerAssignment, input);
    expect(dup.ok && dup.value).toEqual({ id: a.value.id, number: a.value.number, duplicate: true });
    expect(dup.ok && dup.db).toBe(a.db);
    expect(counter(a.db)).toBe(1);
    expect(fails(a.db, registerAssignment, { ...input, note: "altro" })).toMatch(/dati diversi/);
    expect(fails(a.db, registerAssignment, input, foreman)).toMatch(/dati diversi/);
    const b = must(a.db, registerAssignment, { ...input, siteId: null, operationKey: key() });
    expect(b.value.number).toBe("ASS-2026-002");
  });

  it("errori: nessun numero consumato", () => {
    const k = () => key();
    expect(fails(base, registerAssignment, { equipmentId: ESC.id, responsibleId: null, vehicleId: FUR.id, siteId: ESC.siteId, note: "", operationKey: k() })).toMatch(/solo per le attrezzature/);
    expect(fails(base, registerAssignment, { equipmentId: CMP.id, responsibleId: null, vehicleId: BET.id, siteId: null, note: "", operationKey: k() })).toMatch(/veicolo/);
    expect(fails(base, registerAssignment, { equipmentId: CMP.id, responsibleId: null, vehicleId: null, siteId: null, note: "", operationKey: k() })).toMatch(/Nessun cambiamento/);
    expect(fails(base, registerAssignment, { equipmentId: CMP.id, responsibleId: null, vehicleId: null, siteId: sites[0].id, note: "", operationKey: "" })).toMatch(/Chiave/);
    expect(fails(base, registerAssignment, { equipmentId: CMP.id, responsibleId: null, vehicleId: null, siteId: sites[0].id, note: "", operationKey: k() }, worker)).toMatch(/non può/);
    expect(counter(base)).toBe(0);
  });

  it("capocantiere: solo dai suoi cantieri ai suoi cantieri", () => {
    const mine = base.equipment.find((e) => e.siteId && foremanSites.some((s) => s.id === e.siteId) && e.status !== "manutenzione" && e.status !== "fuori_servizio")!;
    expect(mine).toBeDefined();
    expect(fails(base, registerAssignment, { equipmentId: mine.id, responsibleId: mine.responsibleId, vehicleId: mine.vehicleId, siteId: otherSite.id, note: "", operationKey: key() }, foreman)).toMatch(/solo a un tuo cantiere/);
    expect(fails(base, registerAssignment, { equipmentId: mine.id, responsibleId: mine.responsibleId, vehicleId: mine.vehicleId, siteId: null, note: "", operationKey: key() }, foreman)).toMatch(/solo a un tuo cantiere/);
    expect(fails(base, registerAssignment, { equipmentId: CMP.id, responsibleId: null, vehicleId: null, siteId: foremanSites[0].id, note: "", operationKey: key() }, foreman)).toMatch(/non è su un tuo cantiere/);
    const target = foremanSites.find((s) => s.id !== mine.siteId)!;
    const ok = must(base, registerAssignment, { equipmentId: mine.id, responsibleId: mine.responsibleId, vehicleId: mine.vehicleId, siteId: target.id, note: "", operationKey: key() }, foreman);
    expect(ok.value.number).toBe("ASS-2026-001");
  });

  it("annullamenti: l'ultima non annullata, una per volta; un annullamento non si annulla", () => {
    let db = base;
    const reg = (siteId: string | null, resp: string | null) => {
      const r = must(db, registerAssignment, { equipmentId: CMP.id, responsibleId: resp, vehicleId: null, siteId, note: "", operationKey: key() });
      db = r.db;
      return db.assignmentLog.find((x) => x.id === r.value.id)!;
    };
    const A1 = reg(sites[0].id, activeEmp[0].id);
    const A2 = reg(sites[1].id, activeEmp[1].id);
    const A3 = reg(sites[2].id, activeEmp[2].id);
    expect([A1.number, A2.number, A3.number]).toEqual(["ASS-2026-001", "ASS-2026-002", "ASS-2026-003"]);
    const cancel = (id: string, note = "errore") => run(db, cancelAssignment, { id, note, operationKey: key() });

    // Motivo obbligatorio; A1 e A2 non sono le ultime.
    expect(fails(db, cancelAssignment, { id: A3.id, note: " ", operationKey: key() })).toMatch(/motivo/);
    expect(fails(db, cancelAssignment, { id: A1.id, note: "x", operationKey: key() })).toMatch(/ultima.*ASS-2026-003/);
    expect(fails(db, cancelAssignment, { id: A2.id, note: "x", operationKey: key() })).toMatch(/ultima/);

    // Annulla A3: torna lo stato di A2.
    const k3 = key();
    const c3 = must(db, cancelAssignment, { id: A3.id, note: "errore", operationKey: k3 });
    db = c3.db;
    expect(c3.value.number).toBe("ASS-2026-004");
    expect(db.equipment.find((e) => e.id === CMP.id)).toMatchObject({ siteId: sites[1].id, responsibleId: activeEmp[1].id });
    expect(lastOpenAssignment(db, CMP.id)?.id).toBe(A2.id);
    // Reinvio dello stesso annullamento: duplicato, nessun numero.
    const dup = run(db, cancelAssignment, { id: A3.id, note: "errore", operationKey: k3 });
    expect(dup.ok && dup.value.duplicate).toBe(true);
    expect(counter(db)).toBe(4);
    // A3 di nuovo, o l'annullamento stesso: rifiutati. A1 mentre A2 è valida: rifiutato.
    const C3 = db.assignmentLog.find((x) => x.id === c3.value.id)!;
    expect(cancel(A3.id)).toMatchObject({ ok: false, error: expect.stringMatching(/già annullata/) });
    expect(cancel(C3.id)).toMatchObject({ ok: false, error: expect.stringMatching(/è un annullamento: non si annulla/) });
    expect(cancel(A1.id)).toMatchObject({ ok: false, error: expect.stringMatching(/ultima.*ASS-2026-002/) });

    // Poi A2, poi A1: si torna allo stato iniziale.
    db = must(db, cancelAssignment, { id: A2.id, note: "errore", operationKey: key() }).db;
    expect(db.equipment.find((e) => e.id === CMP.id)).toMatchObject({ siteId: sites[0].id, responsibleId: activeEmp[0].id });
    db = must(db, cancelAssignment, { id: A1.id, note: "errore", operationKey: key() }).db;
    expect(db.equipment.find((e) => e.id === CMP.id)).toMatchObject({ siteId: null, responsibleId: null, status: "disponibile" });
    expect(lastOpenAssignment(db, CMP.id)).toBeNull();
    expect(db.assignmentLog.map((r) => r.number)).toEqual(["ASS-2026-001", "ASS-2026-002", "ASS-2026-003", "ASS-2026-004", "ASS-2026-005", "ASS-2026-006"]);
    // Nulla si cancella: le righe originali sono ancora lì, uguali.
    expect(db.assignmentLog.find((x) => x.id === A1.id)).toEqual(A1);
    expect(db.movements).toBe(base.movements);
  });

  it("l'operaio legge solo le righe in cui è (o era) responsabile", () => {
    const me = worker.employeeId!;
    let db = must(base, registerAssignment, { equipmentId: CMP.id, responsibleId: me, vehicleId: null, siteId: null, note: "", operationKey: key() }).db;
    expect(FUR.responsibleId).not.toBe(me);
    db = must(db, registerAssignment, { equipmentId: FUR.id, responsibleId: activeEmp.find((e) => e.id !== me && e.id !== FUR.responsibleId)!.id, vehicleId: null, siteId: null, note: "", operationKey: key() }).db;
    const seen = visibleAssignmentRows(db, worker);
    expect(seen.length).toBe(1);
    expect(seen[0].responsibleId).toBe(me);
    expect(visibleAssignmentRows(db, admin).length).toBe(2);
  });

  it("un mezzo nuovo nasce in deposito, senza responsabile né mezzo", () => {
    const r = must(base, createEquipment, {
      code: "TST-01", name: "Prova", category: "macchinari", status: "in_uso", siteId: sites[0].id, responsibleId: activeEmp[0].id,
      purchaseDate: "2026-01-01", nextMaintenance: null, dailyCost: 10, notes: "",
    });
    const e = r.db.equipment.find((x) => x.id === r.value)!;
    expect(e).toMatchObject({ siteId: null, responsibleId: null, vehicleId: null, status: "disponibile" });
    expect(r.db.equipmentAssignments).toBe(base.equipmentAssignments);
  });
});

describe("comandi remoti e mapper", () => {
  it("solo online (nessuna coda) e payload del server", () => {
    const reg = remoteCommandFor(registerAssignment)!;
    const can_ = remoteCommandFor(cancelAssignment)!;
    expect(reg.queue).toBeUndefined();
    expect(can_.queue).toBeUndefined();
    expect(reg.reload).toEqual(["equipment", "equipment_assignment_log"]);
    expect(REMOTE_COMMANDS.has(registerAssignment)).toBe(true);
    expect(assignmentPayload({ equipmentId: "e", responsibleId: "", vehicleId: null, siteId: "s", note: " n ", operationKey: "k" })).toEqual({
      equipment_id: "e", responsible_id: null, vehicle_id: null, site_id: "s", note: "n", operation_key: "k",
    });
  });

  it("assignmentFromRow legge la riga del registro", () => {
    const row = assignmentFromRow({
      id: "1", seq: 7, number: "ASS-2026-007", kind: "annullamento", equipment_id: "e", responsible_id: null, vehicle_id: null, site_id: null,
      prev_responsible_id: "p", prev_vehicle_id: null, prev_site_id: "s", equipment_label: "E", responsible_label: "", vehicle_label: "", site_label: "",
      prev_responsible_label: "P", prev_vehicle_label: "", prev_site_label: "S", cancels_id: "0", note: "motivo", created_by: "u", created_by_label: "U",
      created_at: "2026-12-14T09:00:00Z", operation_key: "assann:x",
    } as never);
    expect(row).toMatchObject({ seq: 7, kind: "annullamento", cancelsId: "0", prevSiteId: "s", prevResponsibleLabel: "P", createdByLabel: "U" });
  });
});
