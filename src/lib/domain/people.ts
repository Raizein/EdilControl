/**
 * Persone: disponibilità dei dipendenti ed elenco dei nomi.
 *
 * In modalità Supabase (migrazione 0011) chi non è titolare non legge `status`, `notes` e `hire_date` dei
 * dipendenti: vede solo la disponibilità (`attivo` / `assente` / `non_attivo`, ferie e malattia insieme) e solo il
 * personale dei cantieri a cui ha accesso. Le persone di altri cantieri compaiono solo nell'elenco dei nomi
 * (`people_directory()`, `db.people`). Nella demo locale lo stato è sempre presente.
 */
import type { DemoDatabase, Employee, EmployeeAvailability, EmployeeStatus, ID } from "@/types/domain";
import { EMPLOYEE_AVAILABILITY, EMPLOYEE_STATUS, type LabelDef } from "@/config/labels";

export function availabilityFromStatus(status: EmployeeStatus): EmployeeAvailability {
  return status === "attivo" ? "attivo" : status === "non_attivo" ? "non_attivo" : "assente";
}

/** Disponibilità: dallo stato se leggibile (titolare, demo), altrimenti quella calcolata dal server. */
export function availabilityOf(e: Pick<Employee, "status" | "availability">): EmployeeAvailability {
  if (e.status) return availabilityFromStatus(e.status);
  return e.availability ?? "attivo";
}

/** `true` se il filtro per stato (`attivo`, `ferie`, `malattia`, `non_attivo`) comprende il dipendente. */
export function matchesEmployeeStatus(e: Employee, filter: EmployeeStatus): boolean {
  if (e.status) return e.status === filter;
  // Stato non leggibile: ferie e malattia sono entrambe «assente».
  return availabilityOf(e) === availabilityFromStatus(filter);
}

/** Dipendente noto all'utente: leggibile nella tabella oppure presente nell'elenco dei nomi. */
export function knownEmployee(db: DemoDatabase, id: ID): { name: string; employee: Employee | null } | null {
  const e = db.employees.find((x) => x.id === id);
  if (e) return { name: `${e.firstName} ${e.lastName}`, employee: e };
  const p = db.people?.find((x) => x.employeeId === id);
  return p ? { name: p.displayName, employee: null } : null;
}

/** Persona da indicare nel rapportino: personale leggibile non disattivato e, in prestito, gli altri dall'elenco. */
export interface WorkerOption {
  id: ID;
  label: string;
  /** Persona di un altro cantiere (dall'elenco dei nomi): disponibilità verificata dal server al salvataggio. */
  otherSite: boolean;
}

export function reportWorkerOptions(db: DemoDatabase): WorkerOption[] {
  const own = db.employees
    .filter((e) => availabilityOf(e) !== "non_attivo")
    .map((e) => ({ id: e.id, label: `${e.firstName} ${e.lastName} · ${e.jobTitle}`, otherSite: false }));
  const ownIds = new Set(db.employees.map((e) => e.id));
  const others = (db.people ?? [])
    .filter((p) => p.employeeId && !ownIds.has(p.employeeId))
    .map((p) => ({ id: p.employeeId as ID, label: `${p.displayName} · altro cantiere`, otherSite: true }))
    .sort((a, b) => a.label.localeCompare(b.label, "it"));
  return [...own, ...others];
}

/**
 * Assegnatario ammesso per un'attività del cantiere `siteId`: dipendente di quel cantiere o suo capocantiere.
 * Chi non può accedere al cantiere non vedrebbe l'attività (migrazione 0010); il server applica la stessa regola.
 */
export function canBeAssignee(db: DemoDatabase, employeeId: ID, siteId: ID): boolean {
  const e = db.employees.find((x) => x.id === employeeId);
  if (e?.siteId === siteId) return true;
  return db.sites.some((s) => s.id === siteId && s.foremanId === employeeId);
}

export function assigneeOptions(db: DemoDatabase, siteId: ID | null | undefined): Employee[] {
  if (!siteId) return [];
  return db.employees
    .filter((e) => availabilityOf(e) !== "non_attivo" && canBeAssignee(db, e.id, siteId))
    .sort((a, b) => a.lastName.localeCompare(b.lastName, "it"));
}

/** Etichetta dello stato: lo stato se leggibile, altrimenti la disponibilità. */
export function employeeStatusDef(e: Pick<Employee, "status" | "availability">): LabelDef {
  return e.status ? EMPLOYEE_STATUS[e.status] : EMPLOYEE_AVAILABILITY[availabilityOf(e)];
}
