import type { DemoDatabase, Employee, ID } from "@/types/domain";
import { employeeSchema, type EmployeeInput } from "@/lib/validation/schemas";
import {
  type Action,
  type ActionContext,
  DomainError,
  addAudit,
  assertCan,
  findOrThrow,
  guard,
  iso,
  ok,
  replaceById,
} from "@/lib/domain/core";
import { parseInput } from "@/lib/domain/parse";
import { toISODate } from "@/lib/utils/dates";
import { availabilityOf } from "@/lib/domain/people";

/**
 * Assegna (o rimuove) un dipendente a un cantiere, chiudendo l'assegnazione
 * precedente nello storico. Funzione interna riutilizzata da cantieri e personale.
 */
export function assignEmployeeInternal(
  db: DemoDatabase,
  ctx: ActionContext,
  employeeId: ID,
  siteId: ID | null,
  note = "",
): DemoDatabase {
  const employee = findOrThrow(db.employees, employeeId, "Dipendente");
  if (employee.siteId === siteId) return db;
  if (siteId && !db.sites.some((s) => s.id === siteId && !s.deletedAt)) throw new DomainError("Cantiere non valido: scegline uno dall'elenco.");
  const today = toISODate(ctx.now);
  const assignments = db.siteAssignments.map((a) =>
    a.employeeId === employeeId && a.endDate === null ? { ...a, endDate: today } : a,
  );
  if (siteId) {
    assignments.push({ id: ctx.newId(), employeeId, siteId, startDate: today, endDate: null, note, createdBy: ctx.user.id });
  }
  return {
    ...db,
    siteAssignments: assignments,
    employees: replaceById(db.employees, { ...employee, siteId, updatedAt: iso(ctx.now) }),
  };
}

/** E-mail unica tra le persone non disattivate (0021), senza distinzione di maiuscole. */
function ensureUniqueEmail(db: DemoDatabase, email: string, status: Employee["status"], exceptId?: ID) {
  const e = email.trim().toLowerCase();
  if (!e || status === "non_attivo") return;
  const clash = db.employees.find((x) => x.id !== exceptId && x.email.trim().toLowerCase() === e && availabilityOf(x) !== "non_attivo");
  if (clash) throw new DomainError(`L'email ${e} è già usata da ${clash.firstName} ${clash.lastName}.`);
}

/**
 * Disattivazione (0021): rifiutata se la persona è responsabile di un mezzo o attrezzatura, di un magazzino
 * aperto (squadra, furgone, cantiere) o ha rapportini in bozza.
 */
export function assertEmployeeDeactivatable(db: DemoDatabase, employeeId: ID) {
  const eq = db.equipment.find((e) => e.responsibleId === employeeId);
  if (eq) throw new DomainError(`È responsabile di ${eq.code}: riassegnalo prima di disattivare la persona.`);
  const wh = db.warehouses.find((w) => w.active && w.responsibleEmployeeId === employeeId);
  if (wh) throw new DomainError(`È responsabile del magazzino ${wh.name}: cambia responsabile o chiudilo prima di disattivare la persona.`);
  const authors = new Set(db.users.filter((u) => u.employeeId === employeeId).map((u) => u.id));
  if (db.dailyReports.some((r) => r.status === "bozza" && authors.has(r.authorId))) {
    throw new DomainError("Ha rapportini in bozza: vanno inviati o scartati prima di disattivare la persona.");
  }
}

/** `operationKey` (UUID del modulo): usata solo in modalità Supabase per l'idempotenza (0021). */
export const createEmployee: Action<EmployeeInput & { operationKey?: string }, ID> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "employees.manage");
    const v = parseInput(employeeSchema, input);
    ensureUniqueEmail(db, v.email, v.status);
    const employee: Employee = { id: ctx.newId(), ...v, email: v.email.trim().toLowerCase(), siteId: null, createdAt: iso(ctx.now), updatedAt: iso(ctx.now) };
    let next: DemoDatabase = { ...db, employees: [...db.employees, employee] };
    if (v.siteId) next = assignEmployeeInternal(next, ctx, employee.id, v.siteId, "Assegnazione iniziale");
    next = addAudit(next, ctx, { action: "dipendente.creato", entityType: "employee", entityId: employee.id, summary: `Creato il dipendente ${v.firstName} ${v.lastName}` });
    return ok(next, employee.id);
  });

export const updateEmployee: Action<{ id: ID; values: EmployeeInput; operationKey?: string }> = (db, { id, values }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "employees.manage");
    const v = parseInput(employeeSchema, values);
    const current = findOrThrow(db.employees, id, "Dipendente");
    ensureUniqueEmail(db, v.email, v.status, id);
    const deactivating = v.status === "non_attivo" && availabilityOf(current) !== "non_attivo";
    if (deactivating) assertEmployeeDeactivatable(db, id);
    let next: DemoDatabase = {
      ...db,
      employees: replaceById(db.employees, { ...current, ...v, email: v.email.trim().toLowerCase(), siteId: current.siteId, updatedAt: iso(ctx.now) }),
    };
    // Chi non è attivo non resta assegnato a un cantiere (come il server).
    const siteId = deactivating ? null : v.siteId;
    if (siteId !== current.siteId) next = assignEmployeeInternal(next, ctx, id, siteId, deactivating ? "Persona disattivata" : "Cambio assegnazione");
    next = addAudit(next, ctx, { action: deactivating ? "dipendente.disattivato" : "dipendente.modificato", entityType: "employee", entityId: id, summary: `Aggiornato il dipendente ${v.firstName} ${v.lastName}` });
    return ok(next, undefined);
  });

export const assignEmployee: Action<{ employeeId: ID; siteId: ID | null; note: string; operationKey?: string }> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "employees.manage");
    const employee = findOrThrow(db.employees, input.employeeId, "Dipendente");
    if (input.siteId) {
      const site = findOrThrow(db.sites, input.siteId, "Cantiere");
      if (site.deletedAt || site.status === "completato" || site.status === "archiviato") {
        throw new DomainError("Il cantiere selezionato è completato, archiviato o eliminato: scegline un altro.");
      }
      if (availabilityOf(employee) === "non_attivo") throw new DomainError("Il dipendente non è attivo: aggiornane lo stato prima di assegnarlo.");
    }
    if (employee.siteId === input.siteId) throw new DomainError("Il dipendente è già assegnato a questo cantiere.");
    let next = assignEmployeeInternal(db, ctx, input.employeeId, input.siteId, input.note.trim());
    const siteName = db.sites.find((s) => s.id === input.siteId)?.name ?? "nessun cantiere";
    next = addAudit(next, ctx, { action: "dipendente.assegnato", entityType: "employee", entityId: employee.id, summary: `Assegnazione: ${employee.firstName} ${employee.lastName} → ${siteName}` });
    return ok(next, undefined);
  });
