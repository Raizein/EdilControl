/**
 * Account degli utenti (migrazione 0021): collegamento di una persona a un account di Authentication, cambio di
 * ruolo, disattivazione. Solo titolare. Stesse regole del server (link_account, set_profile_role, set_profile_active):
 * - l'e-mail si confronta senza maiuscole; un'e-mail già usata da un profilo è rifiutata;
 * - il ruolo titolare richiede una conferma esplicita (registrata nell'audit);
 * - nessuno cambia il proprio ruolo né disattiva sé stesso; resta sempre almeno un titolare attivo.
 * Nessuna password: l'account nasce in Supabase → Authentication. Nella demo l'account è simulato.
 */
import type { AppRole, DemoDatabase, DemoUser, ID } from "@/types/domain";
import { type Action, DomainError, addAudit, assertCan, findOrThrow, guard, ok, replaceById } from "@/lib/domain/core";
import { availabilityOf } from "@/lib/domain/people";
import { ROLE_LABELS } from "@/config/labels";

export const ACCOUNT_ROLES: AppRole[] = ["operaio", "capocantiere", "admin"];
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export interface LinkAccountInput {
  employeeId: ID;
  email: string;
  role: AppRole;
  /** Obbligatoria per il ruolo titolare. */
  confirmAdmin?: boolean;
  operationKey: string;
}
export interface SetRoleInput {
  profileId: ID;
  role: AppRole;
  confirmAdmin?: boolean;
  operationKey: string;
}
export interface SetActiveInput {
  profileId: ID;
  active: boolean;
  operationKey: string;
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
const isActive = (u: DemoUser) => u.active !== false;

function keepAnotherAdmin(db: DemoDatabase, profileId: ID) {
  if (!db.users.some((u) => u.role === "admin" && isActive(u) && u.id !== profileId)) {
    throw new DomainError("Serve almeno un altro titolare attivo: l'organizzazione non può restare senza titolare.");
  }
}
function requireAdminConfirm(role: AppRole, confirm?: boolean) {
  if (role === "admin" && confirm !== true) {
    throw new DomainError("Il ruolo titolare dà accesso a tutti i dati: conferma esplicitamente.");
  }
}

export const linkAccount: Action<LinkAccountInput, ID> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "settings.manage");
    const email = normalizeEmail(input.email);
    if (!ACCOUNT_ROLES.includes(input.role)) throw new DomainError("Ruolo non valido.");
    requireAdminConfirm(input.role, input.confirmAdmin);
    if (!EMAIL_RE.test(email)) throw new DomainError("Email non valida: controlla di averla scritta per intero.");
    const emp = findOrThrow(db.employees, input.employeeId, "Persona");
    if (availabilityOf(emp) === "non_attivo") throw new DomainError("La persona non è attiva: riattivala prima di collegare l'account.");
    if (db.users.some((u) => u.employeeId === emp.id)) throw new DomainError("Questa persona ha già un account collegato.");
    if (db.users.some((u) => normalizeEmail(u.email) === email)) throw new DomainError("Questa email è già usata da un altro profilo.");
    const user: DemoUser = {
      id: ctx.newId(), fullName: `${emp.firstName} ${emp.lastName}`.trim(), email, role: input.role, employeeId: emp.id, title: emp.jobTitle, active: true,
    };
    let next: DemoDatabase = { ...db, users: [...db.users, user] };
    next = addAudit(next, ctx, { action: "account.collegato", entityType: "profile", entityId: user.id, summary: `Account ${email} collegato a ${user.fullName} (${ROLE_LABELS[input.role]})` });
    if (input.role === "admin") {
      next = addAudit(next, ctx, { action: "account.titolare_concesso", entityType: "profile", entityId: user.id, summary: `Ruolo titolare concesso a ${user.fullName}, confermato esplicitamente` });
    }
    return ok(next, user.id);
  });

export const setProfileRole: Action<SetRoleInput> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "settings.manage");
    if (!ACCOUNT_ROLES.includes(input.role)) throw new DomainError("Ruolo non valido.");
    const user = findOrThrow(db.users, input.profileId, "Account");
    if (user.role === input.role) throw new DomainError("Nessun cambiamento: il ruolo è già questo.");
    if (user.id === ctx.user.id) throw new DomainError("Non puoi cambiare il tuo ruolo: chiedi a un altro titolare.");
    requireAdminConfirm(input.role, input.confirmAdmin);
    if (user.role === "admin" && isActive(user)) keepAnotherAdmin(db, user.id);
    let next: DemoDatabase = { ...db, users: replaceById(db.users, { ...user, role: input.role }) };
    next = addAudit(next, ctx, {
      action: input.role === "admin" ? "account.titolare_concesso" : "account.ruolo", entityType: "profile", entityId: user.id,
      summary: `Ruolo di ${user.fullName}: ${ROLE_LABELS[user.role]} → ${ROLE_LABELS[input.role]}`,
    });
    return ok(next, undefined);
  });

export const setProfileActive: Action<SetActiveInput> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "settings.manage");
    const user = findOrThrow(db.users, input.profileId, "Account");
    if (isActive(user) === input.active) throw new DomainError("Nessun cambiamento.");
    if (user.id === ctx.user.id) throw new DomainError("Non puoi disattivare il tuo account: chiedi a un altro titolare.");
    if (!input.active && user.role === "admin") keepAnotherAdmin(db, user.id);
    if (input.active && user.employeeId) {
      const emp = db.employees.find((e) => e.id === user.employeeId);
      if (emp && availabilityOf(emp) === "non_attivo") throw new DomainError("La persona collegata non è attiva: riattivala prima.");
    }
    let next: DemoDatabase = { ...db, users: replaceById(db.users, { ...user, active: input.active }) };
    next = addAudit(next, ctx, {
      action: input.active ? "account.riattivato" : "account.disattivato", entityType: "profile", entityId: user.id,
      summary: `Account di ${user.fullName} ${input.active ? "riattivato" : "disattivato"}`,
    });
    return ok(next, undefined);
  });
