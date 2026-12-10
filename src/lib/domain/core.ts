import type {
  AppNotification,
  AuditLog,
  DemoDatabase,
  DemoUser,
  ID,
} from "@/types/domain";
import { can, canAccessSite, type Permission } from "@/lib/permissions";
import { ROLE_LABELS } from "@/config/labels";

/**
 * Contesto di esecuzione di un'azione di dominio. `now` e `newId` sono iniettati
 * per rendere le azioni deterministiche e testabili.
 */
export interface ActionContext {
  user: DemoUser;
  now: Date;
  newId: () => string;
}

export type ActionResult<T = undefined> =
  | { ok: true; db: DemoDatabase; value: T; duplicate?: boolean; message?: string; queued?: boolean }
  | { ok: false; error: string };

/**
 * Un'azione è una funzione pura: riceve lo stato e restituisce un nuovo stato
 * completo oppure un errore. Lo store applica il risultato in modo atomico.
 */
export type Action<I, T = undefined> = (db: DemoDatabase, input: I, ctx: ActionContext) => ActionResult<T>;

export class DomainError extends Error {}

export function ok<T>(db: DemoDatabase, value: T, extra?: { duplicate?: boolean; message?: string }): ActionResult<T> {
  return { ok: true, db, value, ...extra };
}

export function fail<T = never>(error: string): ActionResult<T> {
  return { ok: false, error };
}

/** Esegue un'azione trasformando le `DomainError` in risultati di errore. */
export function guard<T>(fn: () => ActionResult<T>): ActionResult<T> {
  try {
    return fn();
  } catch (e) {
    if (e instanceof DomainError) return fail(e.message);
    throw e;
  }
}

export function assertCan(user: DemoUser, permission: Permission): void {
  if (!can(user.role, permission)) {
    throw new DomainError(`Il ruolo ${ROLE_LABELS[user.role]} non può eseguire questa operazione.`);
  }
}

export function assertSiteAccess(db: DemoDatabase, user: DemoUser, siteId: ID | null): void {
  if (!canAccessSite(db, user, siteId)) {
    throw new DomainError("Non hai accesso a questo cantiere.");
  }
}

export function iso(now: Date): string {
  return now.toISOString();
}

/** Arrotonda le quantità a 3 decimali evitando errori di virgola mobile. */
export function roundQty(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

export function nextNumber(db: DemoDatabase, key: string, prefix: string, now: Date): [DemoDatabase, string] {
  const year = now.getFullYear();
  const counterKey = `${key}:${year}`;
  const next = (db.counters[counterKey] ?? 0) + 1;
  const number = `${prefix}-${year}-${String(next).padStart(3, "0")}`;
  return [{ ...db, counters: { ...db.counters, [counterKey]: next } }, number];
}

export function addAudit(
  db: DemoDatabase,
  ctx: ActionContext,
  entry: { action: string; entityType: string; entityId: ID; summary: string },
): DemoDatabase {
  const log: AuditLog = { id: ctx.newId(), at: iso(ctx.now), userId: ctx.user.id, ...entry };
  const logs = [log, ...db.auditLogs];
  // Nella demo si conservano gli ultimi 500 eventi; in produzione la tabella è append-only.
  return { ...db, auditLogs: logs.slice(0, 500) };
}

export function addNotification(
  db: DemoDatabase,
  ctx: Pick<ActionContext, "now" | "newId">,
  n: Omit<AppNotification, "id" | "createdAt" | "readBy" | "dedupeKey"> & { dedupeKey?: string | null; readBy?: ID[] },
): DemoDatabase {
  if (n.dedupeKey && db.notifications.some((x) => x.dedupeKey === n.dedupeKey)) return db;
  const notification: AppNotification = {
    id: ctx.newId(),
    createdAt: iso(ctx.now),
    readBy: n.readBy ?? [],
    dedupeKey: n.dedupeKey ?? null,
    type: n.type,
    title: n.title,
    message: n.message,
    href: n.href,
    audience: n.audience,
    siteId: n.siteId,
  };
  return { ...db, notifications: [notification, ...db.notifications].slice(0, 300) };
}

export function findOrThrow<T extends { id: ID }>(list: T[], id: ID, what: string): T {
  const item = list.find((x) => x.id === id);
  if (!item) {
    // Accordo del participio con il primo nome: "Attività non trovata", "Cantiere non trovato".
    const feminine = /(a|à|ione)$/i.test(what.split(" ")[0]);
    throw new DomainError(`${what} non ${feminine ? "trovata" : "trovato"}.`);
  }
  return item;
}

export function replaceById<T extends { id: ID }>(list: T[], item: T): T[] {
  return list.map((x) => (x.id === item.id ? item : x));
}

export function userName(db: DemoDatabase, userId: ID | null | undefined): string {
  if (!userId) return "—";
  if (userId === "system") return "Sistema";
  return db.users.find((u) => u.id === userId)?.fullName ?? db.people?.find((p) => p.profileId === userId)?.displayName ?? "Utente sconosciuto";
}

export function employeeName(db: DemoDatabase, employeeId: ID | null | undefined): string {
  if (!employeeId) return "—";
  const e = db.employees.find((x) => x.id === employeeId);
  if (e) return `${e.firstName} ${e.lastName}`;
  // Modalità Supabase: chi non è titolare non legge tutti i dipendenti, il nome arriva da `people_directory()`.
  return db.people?.find((p) => p.employeeId === employeeId)?.displayName ?? "—";
}
