/**
 * Registro delle assegnazioni di mezzi e attrezzature (ASS-AAAA-NNN), versione demo.
 *
 * Stesse regole delle funzioni server `register_assignment` / `cancel_assignment` (migrazione 0020):
 * - il controllo della chiave di idempotenza viene PRIMA del numero: un reinvio non consuma il contatore;
 * - il registro non si modifica: un errore si corregge con un annullamento che rimanda alla riga sbagliata;
 * - si annulla solo l'ultima assegnazione non annullata del mezzo, una per volta; un annullamento non si annulla;
 * - nessuna scrittura su giacenze, movimenti o magazzini.
 */
import type { AssignmentLogEntry, DemoDatabase, Equipment, ID } from "@/types/domain";
import { type Action, DomainError, addAudit, assertCan, findOrThrow, guard, iso, nextNumber, ok, replaceById } from "@/lib/domain/core";
import { canAccessSite } from "@/lib/permissions";
import { availabilityOf } from "@/lib/domain/people";
import type { DemoUser } from "@/types/domain";

/** Mezzi: veicoli, movimento terra, sollevamento. Il resto sono attrezzature. */
export const VEHICLE_CATEGORIES = ["veicoli", "mezzi_movimento_terra", "sollevamento"] as const;
export function isVehicleCategory(category: string): boolean {
  return (VEHICLE_CATEGORIES as readonly string[]).includes(category);
}

export interface AssignmentInput {
  equipmentId: ID;
  responsibleId: ID | null;
  vehicleId: ID | null;
  siteId: ID | null;
  note: string;
  operationKey: string;
}

export interface CancelAssignmentInput {
  id: ID;
  note: string;
  operationKey: string;
}

export interface AssignmentResult {
  id: ID;
  number: string;
  duplicate: boolean;
}

const MAX_NOTE = 500;

export function employeeLabel(db: DemoDatabase, id: ID | null): string {
  const e = id ? db.employees.find((x) => x.id === id) : undefined;
  return e ? `${e.firstName} ${e.lastName}`.trim() : "";
}

export function equipmentLabel(db: DemoDatabase, id: ID | null): string {
  const e = id ? db.equipment.find((x) => x.id === id) : undefined;
  if (!e) return "";
  const plate = db.warehouses
    .filter((w) => w.equipmentId === e.id && w.plate)
    .sort((a, b) => Number(b.active) - Number(a.active))[0]?.plate;
  return `${e.code} – ${e.name}${plate ? ` (${plate})` : ""}`;
}

export function siteLabel(db: DemoDatabase, id: ID | null): string {
  const s = id ? db.sites.find((x) => x.id === id) : undefined;
  return s ? `${s.code} – ${s.name}` : "";
}

/** Righe annullate (id della riga → riga di annullamento). */
export function cancelledBy(log: AssignmentLogEntry[]): Map<ID, AssignmentLogEntry> {
  const m = new Map<ID, AssignmentLogEntry>();
  for (const r of log) if (r.cancelsId) m.set(r.cancelsId, r);
  return m;
}

/** L'ultima assegnazione non annullata del mezzo: l'unica che si può annullare. */
export function lastOpenAssignment(db: DemoDatabase, equipmentId: ID): AssignmentLogEntry | null {
  const cancelled = cancelledBy(db.assignmentLog);
  let best: AssignmentLogEntry | null = null;
  for (const r of db.assignmentLog) {
    if (r.equipmentId !== equipmentId || r.kind !== "assegnazione" || cancelled.has(r.id)) continue;
    if (!best || r.seq > best.seq) best = r;
  }
  return best;
}

/** Il capocantiere scrive solo se la commessa di partenza e quella di arrivo sono sue. */
function checkRole(db: DemoDatabase, user: DemoUser, fromSite: ID | null, toSite: ID | null) {
  if (user.role === "admin") return;
  if (user.role !== "capocantiere") throw new DomainError("Le assegnazioni le registra il titolare o il capocantiere.");
  if (!fromSite || !canAccessSite(db, user, fromSite)) throw new DomainError("Il mezzo non è su un tuo cantiere: chiedi al titolare.");
  if (!toSite || !canAccessSite(db, user, toSite)) {
    throw new DomainError("Puoi assegnare solo a un tuo cantiere: per toglierlo dalla commessa chiedi al titolare.");
  }
}

function contentOf(kind: string, v: Record<string, unknown>): string {
  return JSON.stringify({ kind, ...v });
}

/** Il contenuto di una riga, per riconoscere un reinvio con la stessa chiave. */
function sameContent(r: AssignmentLogEntry, kind: AssignmentLogEntry["kind"], v: Record<string, unknown>): boolean {
  const stored =
    r.kind === "annullamento"
      ? contentOf("annullamento", { id: r.cancelsId, note: r.note })
      : contentOf("assegnazione", { equipmentId: r.equipmentId, responsibleId: r.responsibleId, vehicleId: r.vehicleId, siteId: r.siteId, note: r.note });
  return r.kind === kind && stored === contentOf(kind, v);
}

function write(
  db: DemoDatabase,
  ctx: Parameters<Action<unknown, unknown>>[2],
  kind: AssignmentLogEntry["kind"],
  eq: Equipment,
  next: { responsibleId: ID | null; vehicleId: ID | null; siteId: ID | null },
  cancelsId: ID | null,
  note: string,
  operationKey: string,
): { db: DemoDatabase; row: AssignmentLogEntry } {
  // Il numero si prende per ultimo, dopo tutti i controlli.
  const [counted, number] = nextNumber(db, "assegnazione", "ASS", ctx.now);
  const seq = db.assignmentLog.reduce((m, r) => Math.max(m, r.seq), 0) + 1;
  const row: AssignmentLogEntry = {
    id: ctx.newId(),
    seq,
    number,
    kind,
    equipmentId: eq.id,
    responsibleId: next.responsibleId,
    vehicleId: next.vehicleId,
    siteId: next.siteId,
    prevResponsibleId: eq.responsibleId,
    prevVehicleId: eq.vehicleId,
    prevSiteId: eq.siteId,
    equipmentLabel: equipmentLabel(db, eq.id),
    responsibleLabel: employeeLabel(db, next.responsibleId),
    vehicleLabel: equipmentLabel(db, next.vehicleId),
    siteLabel: siteLabel(db, next.siteId),
    prevResponsibleLabel: employeeLabel(db, eq.responsibleId),
    prevVehicleLabel: equipmentLabel(db, eq.vehicleId),
    prevSiteLabel: siteLabel(db, eq.siteId),
    cancelsId,
    note,
    createdBy: ctx.user.id,
    createdByLabel: ctx.user.fullName,
    createdAt: iso(ctx.now),
    operationKey,
  };
  const status =
    next.siteId && eq.status === "disponibile" ? "in_uso" : !next.siteId && eq.status === "in_uso" ? "disponibile" : eq.status;
  let out: DemoDatabase = {
    ...counted,
    assignmentLog: [...counted.assignmentLog, row],
    equipment: replaceById(counted.equipment, { ...eq, ...next, status, updatedAt: iso(ctx.now) }),
  };
  out = addAudit(out, ctx, {
    action: kind === "annullamento" ? "assegnazione.annullata" : "assegnazione.registrata",
    entityType: "equipment",
    entityId: eq.id,
    summary: `${number} ${kind}: ${row.equipmentLabel}`,
  });
  return { db: out, row };
}

export const registerAssignment: Action<AssignmentInput, AssignmentResult> = (db, input, ctx) =>
  guard<AssignmentResult>(() => {
    assertCan(ctx.user, "equipment.assign");
    const key = input.operationKey?.trim();
    if (!key) throw new DomainError("Chiave dell'operazione mancante: riapri la finestra e riprova.");
    const note = (input.note ?? "").trim();
    const content = { equipmentId: input.equipmentId, responsibleId: input.responsibleId, vehicleId: input.vehicleId, siteId: input.siteId, note };

    // Idempotenza PRIMA del numero.
    const dup = db.assignmentLog.find((r) => r.operationKey === key);
    if (dup) {
      if (!sameContent(dup, "assegnazione", content) || dup.createdBy !== ctx.user.id) {
        throw new DomainError("Questa assegnazione risulta già registrata con dati diversi: nulla è stato modificato.");
      }
      return ok(db, { id: dup.id, number: dup.number, duplicate: true }, { duplicate: true });
    }

    if (note.length > MAX_NOTE) throw new DomainError(`Note: al massimo ${MAX_NOTE} caratteri.`);
    const eq = findOrThrow(db.equipment, input.equipmentId, "Mezzo o attrezzatura");
    checkRole(db, ctx.user, eq.siteId, input.siteId);
    // 0024: un mezzo disattivato (dismesso) non si assegna; le assegnazioni che lo «liberano» restano ammesse.
    if (eq.active === false && (input.responsibleId || input.vehicleId || input.siteId)) {
      throw new DomainError(`${eq.code} non è attivo: riattivalo prima di assegnarlo.`);
    }

    if (input.responsibleId) {
      const emp = findOrThrow(db.employees, input.responsibleId, "Dipendente");
      if (availabilityOf(emp) === "non_attivo") throw new DomainError(`${emp.firstName} ${emp.lastName} non è più attivo: scegli un altro responsabile.`);
    }
    if (input.vehicleId) {
      if (isVehicleCategory(eq.category)) throw new DomainError("Un mezzo non sta su un altro mezzo: il mezzo si indica solo per le attrezzature.");
      const veh = db.equipment.find((x) => x.id === input.vehicleId);
      if (!veh || veh.category !== "veicoli") throw new DomainError("Il mezzo di un'attrezzatura deve essere un veicolo (furgone).");
      if (veh.status === "fuori_servizio") throw new DomainError(`${veh.code} è fuori servizio: scegli un altro mezzo.`);
      if (veh.active === false && input.vehicleId !== eq.vehicleId) throw new DomainError("Il mezzo scelto non è attivo.");
    }
    if (input.siteId) {
      const s = db.sites.find((x) => x.id === input.siteId);
      if (!s || s.deletedAt) throw new DomainError("Commessa non trovata.");
      if (s.status === "completato" || s.status === "archiviato") throw new DomainError(`La commessa ${s.code} è completata o archiviata: scegline un'altra.`);
      if (input.siteId !== eq.siteId && (eq.status === "manutenzione" || eq.status === "fuori_servizio")) {
        throw new DomainError(`${eq.code} è in manutenzione o fuori servizio: non si assegna a una commessa.`);
      }
    }
    if (input.responsibleId === eq.responsibleId && input.vehicleId === eq.vehicleId && input.siteId === eq.siteId) {
      throw new DomainError("Nessun cambiamento: responsabile, mezzo e commessa sono già questi.");
    }

    const res = write(db, ctx, "assegnazione", eq, { responsibleId: input.responsibleId, vehicleId: input.vehicleId, siteId: input.siteId }, null, note, key);
    return ok(res.db, { id: res.row.id, number: res.row.number, duplicate: false });
  });

export const cancelAssignment: Action<CancelAssignmentInput, AssignmentResult> = (db, input, ctx) =>
  guard<AssignmentResult>(() => {
    assertCan(ctx.user, "equipment.assign");
    const key = input.operationKey?.trim();
    if (!key) throw new DomainError("Chiave dell'operazione mancante: riapri la finestra e riprova.");
    const note = (input.note ?? "").trim();

    const dup = db.assignmentLog.find((r) => r.operationKey === key);
    if (dup) {
      if (!sameContent(dup, "annullamento", { id: input.id, note }) || dup.createdBy !== ctx.user.id) {
        throw new DomainError("Questo annullamento risulta già registrato con dati diversi: nulla è stato modificato.");
      }
      return ok(db, { id: dup.id, number: dup.number, duplicate: true }, { duplicate: true });
    }

    if (!note) throw new DomainError("Scrivi il motivo dell'annullamento.");
    if (note.length > MAX_NOTE) throw new DomainError(`Note: al massimo ${MAX_NOTE} caratteri.`);
    const t = db.assignmentLog.find((r) => r.id === input.id);
    if (!t) throw new DomainError("Assegnazione non trovata.");
    if (t.kind === "annullamento") throw new DomainError(`${t.number} è un annullamento: non si annulla. Per rifare, registra una nuova assegnazione.`);
    if (db.assignmentLog.some((r) => r.cancelsId === t.id)) throw new DomainError(`${t.number} è già annullata.`);
    const eq = findOrThrow(db.equipment, t.equipmentId, "Mezzo o attrezzatura");
    const last = lastOpenAssignment(db, eq.id);
    if (!last || last.id !== t.id) {
      throw new DomainError(`Si annulla solo l'ultima assegnazione ancora valida di ${eq.code}${last ? ` (${last.number})` : ""}: annulla prima quella.`);
    }
    if (eq.responsibleId !== t.responsibleId || eq.vehicleId !== t.vehicleId || eq.siteId !== t.siteId) {
      throw new DomainError("Lo stato del mezzo non corrisponde più a questa assegnazione: registra una nuova assegnazione.");
    }
    checkRole(db, ctx.user, eq.siteId, t.prevSiteId);
    if (t.prevResponsibleId) {
      const emp = db.employees.find((x) => x.id === t.prevResponsibleId);
      if (emp && availabilityOf(emp) === "non_attivo") {
        throw new DomainError("Il responsabile precedente non è più attivo: registra una nuova assegnazione invece di annullare.");
      }
    }
    if (t.prevSiteId) {
      const s = db.sites.find((x) => x.id === t.prevSiteId);
      if (!s || s.deletedAt || s.status === "completato" || s.status === "archiviato") {
        throw new DomainError("La commessa precedente è chiusa: registra una nuova assegnazione invece di annullare.");
      }
    }

    const res = write(db, ctx, "annullamento", eq, { responsibleId: t.prevResponsibleId, vehicleId: t.prevVehicleId, siteId: t.prevSiteId }, t.id, note, key);
    return ok(res.db, { id: res.row.id, number: res.row.number, duplicate: false });
  });

/** Le righe che l'utente può leggere (stesse regole della policy `can_access_assignment_row`). */
export function visibleAssignmentRows(db: DemoDatabase, user: DemoUser): AssignmentLogEntry[] {
  if (user.role === "admin") return db.assignmentLog;
  const me = user.employeeId;
  return db.assignmentLog.filter((r) => {
    if (me && (r.responsibleId === me || r.prevResponsibleId === me)) return true;
    if (user.role !== "capocantiere") return false;
    if ((r.siteId && canAccessSite(db, user, r.siteId)) || (r.prevSiteId && canAccessSite(db, user, r.prevSiteId))) return true;
    return Boolean(me && db.equipment.find((e) => e.id === r.equipmentId)?.responsibleId === me);
  });
}
