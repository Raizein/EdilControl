import { describe, expect, it } from "vitest";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import type { Action, ActionContext } from "@/lib/domain/core";
import type { DemoDatabase } from "@/types/domain";
import type { EmployeeInput, SiteInput } from "@/lib/validation/schemas";
import { createSite, updateSite, updateSiteStatus } from "@/features/sites/service";
import { assignEmployee, createEmployee, updateEmployee } from "@/features/employees/service";
import { linkAccount, setProfileActive, setProfileRole } from "@/features/employees/accounts";
import { employeePayload, linkAccountPayload, remoteCommandFor, sitePayload } from "@/store/remote-commands";
import { userFromRow } from "@/repositories/supabase/mappers";
import { ensureSiteWarehouse } from "@/features/inventory/temporary";

const NOW = new Date("2026-12-15T09:00:00Z");
const base = createDemoDatabase(NOW);
const admin = base.users.find((u) => u.role === "admin")!;
const foreman = base.users.find((u) => u.role === "capocantiere")!;
const worker = base.users.find((u) => u.role === "operaio")!;
const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let n = 0;
const ctxOf = (user = admin): ActionContext => ({ user, now: NOW, newId: () => `id-ana-${++n}` });
function must<I, T>(db: DemoDatabase, action: Action<I, T>, input: I, user = admin) {
  const res = action(db, input, ctxOf(user));
  if (!res.ok) throw new Error(res.error);
  return { db: res.db, value: res.value };
}
function fails<I, T>(db: DemoDatabase, action: Action<I, T>, input: I, user = admin): string {
  const res = action(db, input, ctxOf(user));
  if (res.ok) throw new Error("doveva fallire");
  return res.error;
}

const siteInput = (extra: Partial<SiteInput> = {}): SiteInput => ({
  name: "Cantiere prova", code: "prova-01", client: "Cliente", address: "Via Prova 1", city: "Torino", description: "",
  startDate: "2026-12-01", expectedEndDate: "2027-03-01", budget: 1000, contractValue: null, foremanId: foreman.employeeId,
  workerIds: [], status: "pianificazione", progress: 0, notes: "", ...extra,
});
const employeeInput = (extra: Partial<EmployeeInput> = {}): EmployeeInput => ({
  firstName: "Nome", lastName: "Prova", jobTitle: "Muratore", phone: "", email: "", siteId: null, status: "attivo",
  hireDate: "2026-01-10", skills: [], hourlyCost: 30, notes: "", ...extra,
});

describe("anagrafiche: regole demo allineate al server (0021)", () => {
  it("cantiere: codice duplicato rifiutato senza distinzione di maiuscole", () => {
    const { db } = must(base, createSite, siteInput());
    expect(db.sites.some((s) => s.code === "PROVA-01")).toBe(true);
    expect(fails(db, createSite, siteInput({ code: "Prova-01" }))).toMatch(/già usato/);
  });

  it("cantiere: un nuovo cantiere non parte completato o archiviato", () => {
    expect(fails(base, createSite, siteInput({ status: "archiviato" }))).toMatch(/parte in pianificazione/);
  });

  it("cantiere: completare, archiviare e riaprire solo il titolare", () => {
    const own = base.sites.find((s) => s.foremanId === foreman.employeeId && s.status !== "completato" && s.status !== "archiviato")!;
    expect(fails(base, updateSiteStatus, { id: own.id, status: "archiviato", progress: own.progress }, foreman)).toMatch(/Solo il titolare/);
    const completed = { ...base, sites: base.sites.map((s) => (s.id === own.id ? { ...s, status: "completato" as const } : s)) };
    expect(fails(completed, updateSiteStatus, { id: own.id, status: "attivo", progress: 50 }, foreman)).toMatch(/Solo il titolare/);
    expect(must(completed, updateSiteStatus, { id: own.id, status: "attivo", progress: 50 }).db.sites.find((s) => s.id === own.id)!.status).toBe("attivo");
  });

  it("cantiere: archiviazione rifiutata con un magazzino del cantiere aperto", () => {
    const site = base.sites.find((s) => s.foremanId && s.status === "attivo")!;
    const { db } = ensureSiteWarehouse(base, site.id, ctxOf());
    expect(fails(db, updateSiteStatus, { id: site.id, status: "archiviato", progress: 100 })).toMatch(/affidamento o in giacenza/);
    expect(fails(db, updateSite, { id: site.id, values: siteInput({ ...site, workerIds: [], status: "archiviato" } as SiteInput) })).toMatch(/affidamento o in giacenza/);
  });

  it("cantiere archiviato: non si modifica dalla scheda", () => {
    const { db, value } = must(base, createSite, siteInput({ code: "ARC-01", foremanId: null }));
    const archived = must(db, updateSiteStatus, { id: value, status: "archiviato", progress: 0 }).db;
    expect(fails(archived, updateSite, { id: value, values: siteInput({ code: "ARC-01", foremanId: null }) })).toMatch(/archiviato/);
  });

  it("persona: e-mail unica tra le persone attive (senza maiuscole), salvata in minuscolo", () => {
    const { db, value } = must(base, createEmployee, employeeInput({ email: "Nuova.Persona@Esempio.test" }));
    expect(db.employees.find((e) => e.id === value)!.email).toBe("nuova.persona@esempio.test");
    expect(fails(db, createEmployee, employeeInput({ email: "NUOVA.persona@esempio.test" }))).toMatch(/già usata/);
  });

  it("persona: disattivazione rifiutata se responsabile di un mezzo; ammessa e tolta dal cantiere altrimenti", () => {
    const resp = base.equipment.find((e) => e.responsibleId)!;
    const emp = base.employees.find((e) => e.id === resp.responsibleId)!;
    expect(fails(base, updateEmployee, { id: emp.id, values: employeeInput({ ...emp, status: "non_attivo" } as EmployeeInput) })).toMatch(/responsabile/);
    const created = must(base, createEmployee, employeeInput({ siteId: base.sites.find((s) => s.status === "attivo")!.id }));
    const off = must(created.db, updateEmployee, { id: created.value, values: employeeInput({ status: "non_attivo" }) }).db;
    expect(off.employees.find((e) => e.id === created.value)!.siteId).toBeNull();
    expect(off.siteAssignments.filter((a) => a.employeeId === created.value && a.endDate === null)).toHaveLength(0);
  });

  it("persona: disattivazione rifiutata con rapportini in bozza", () => {
    const draft = base.dailyReports.find((r) => r.status === "bozza");
    const author = draft && base.users.find((u) => u.id === draft.authorId && u.employeeId);
    expect(author).toBeTruthy();
    if (!author) return;
    const emp = base.employees.find((e) => e.id === author.employeeId)!;
    const clean = { ...base, equipment: base.equipment.map((e) => ({ ...e, responsibleId: null })), warehouses: base.warehouses.map((w) => (w.responsibleEmployeeId === emp.id ? { ...w, active: false } : w)) };
    expect(fails(clean, updateEmployee, { id: emp.id, values: employeeInput({ status: "non_attivo" }) })).toMatch(/bozza/);
  });

  it("solo il titolare gestisce persone e cantieri", () => {
    expect(fails(base, createEmployee, employeeInput(), foreman)).toBeTruthy();
    expect(fails(base, createSite, siteInput({ code: "X-1" }), worker)).toBeTruthy();
  });
});

describe("account (0021, demo)", () => {
  const free = base.employees.find((e) => e.status === "attivo" && !base.users.some((u) => u.employeeId === e.id))!;

  it("collega: e-mail senza maiuscole, rifiuta e-mail già usata e persona già collegata", () => {
    const { db, value } = must(base, linkAccount, { employeeId: free.id, email: "  Nuovo@Esempio.TEST ", role: "operaio", operationKey: UUID(1) });
    expect(db.users.find((u) => u.id === value)).toMatchObject({ email: "nuovo@esempio.test", role: "operaio", employeeId: free.id });
    expect(fails(db, linkAccount, { employeeId: free.id, email: "altro@esempio.test", role: "operaio", operationKey: UUID(2) })).toMatch(/già un account/);
    expect(fails(base, linkAccount, { employeeId: free.id, email: admin.email.toUpperCase(), role: "operaio", operationKey: UUID(3) })).toMatch(/già usata/);
  });

  it("titolare: serve la conferma esplicita, con audit dedicato", () => {
    expect(fails(base, linkAccount, { employeeId: free.id, email: "t2@esempio.test", role: "admin", operationKey: UUID(4) })).toMatch(/conferma/);
    const { db } = must(base, linkAccount, { employeeId: free.id, email: "t2@esempio.test", role: "admin", confirmAdmin: true, operationKey: UUID(5) });
    expect(db.auditLogs.some((a) => a.action === "account.titolare_concesso")).toBe(true);
  });

  it("ruolo e accesso: mai il proprio; resta sempre un titolare attivo; solo il titolare", () => {
    expect(fails(base, setProfileRole, { profileId: admin.id, role: "operaio", operationKey: UUID(6) })).toMatch(/tuo ruolo/);
    expect(fails(base, setProfileActive, { profileId: admin.id, active: false, operationKey: UUID(7) })).toMatch(/tuo account/);
    const two = must(base, linkAccount, { employeeId: free.id, email: "t3@esempio.test", role: "admin", confirmAdmin: true, operationKey: UUID(8) });
    const second = two.db.users.find((u) => u.id === two.value)!;
    // Il secondo titolare toglie il primo: ammesso; poi il primo (ora capocantiere) non gestisce più account.
    const demoted = must(two.db, setProfileRole, { profileId: admin.id, role: "capocantiere", operationKey: UUID(9) }, second).db;
    const adminNow = demoted.users.find((u) => u.id === admin.id)!;
    expect(fails(demoted, setProfileRole, { profileId: second.id, role: "operaio", operationKey: UUID(10) }, adminNow)).toBeTruthy();
    expect(fails(base, setProfileRole, { profileId: worker.id, role: "capocantiere", operationKey: UUID(11) }, foreman)).toBeTruthy();
    const off = must(base, setProfileActive, { profileId: worker.id, active: false, operationKey: UUID(12) }).db;
    expect(off.users.find((u) => u.id === worker.id)!.active).toBe(false);
  });
});

describe("anagrafiche: comandi verso Supabase (solo online, chiave del modulo)", () => {
  it("nove comandi nella lista bianca, nessuno in coda", () => {
    for (const a of [createSite, updateSite, updateSiteStatus, createEmployee, updateEmployee, assignEmployee, linkAccount, setProfileRole, setProfileActive]) {
      const cmd = remoteCommandFor(a as never);
      expect(cmd).not.toBeNull();
      expect(cmd!.queue).toBeFalsy();
    }
  });

  it("payload: codice maiuscolo, chiave del modulo, e-mail in minuscolo, conferma titolare solo per il ruolo titolare", () => {
    expect(sitePayload(siteInput({ workerIds: ["b", "a"] }), UUID(1))).toMatchObject({ code: "PROVA-01", operation_key: UUID(1), worker_ids: ["a", "b"], contract_value: null });
    expect(employeePayload(employeeInput({ email: " A@B.IT " }), UUID(2))).toMatchObject({ email: "a@b.it", operation_key: UUID(2), site_id: null, hourly_cost: 30 });
    expect(linkAccountPayload({ employeeId: "e", email: "X@Y.it", role: "operaio", confirmAdmin: true, operationKey: UUID(3) })).toEqual({
      operation_key: UUID(3), employee_id: "e", email: "x@y.it", role: "operaio", confirm_admin: false,
    });
  });

  it("invio: create_site con la chiave; senza chiave non parte nulla; l'id è quello del server", async () => {
    const calls: { name: string; args: Record<string, unknown> }[] = [];
    const w = { rpc: async (name: string, args: Record<string, unknown>) => (calls.push({ name, args }), { id: "srv-1", duplicate: true }), insert: async () => undefined, update: async () => undefined };
    const cmd = remoteCommandFor(createSite)!;
    const ctx = (input: unknown) => ({ input, local: { db: base, value: "local-id" }, before: base, user: admin }) as never;
    const res = await cmd.send(w as never, ctx({ ...siteInput(), operationKey: UUID(4) }));
    expect(calls[0]).toMatchObject({ name: "create_site", args: { p: { operation_key: UUID(4), code: "PROVA-01" } } });
    expect(res).toEqual({ value: "srv-1", duplicate: true });
    await expect(cmd.send(w as never, ctx(siteInput()))).rejects.toThrow(/Chiave/);
    expect(calls).toHaveLength(1);
  });

  it("profilo disattivato: letto come active=false, attivo senza campo (andata e ritorno invariata)", () => {
    const row = { id: "p", full_name: "X", email: "x@y.it", role: "operaio", employee_id: null, title: "", active: false, organization_id: "o" };
    expect(userFromRow(row as never).active).toBe(false);
    expect(userFromRow({ ...row, active: true } as never)).not.toHaveProperty("active");
  });
});
