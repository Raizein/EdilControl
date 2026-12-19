import type { Activity, ActivityStatus, DemoDatabase, ID } from "@/types/domain";
import { activitySchema, type ActivityInput } from "@/lib/validation/schemas";
import {
  type Action,
  DomainError,
  addAudit,
  assertCan,
  assertSiteAccess,
  findOrThrow,
  guard,
  iso,
  ok,
  replaceById,
} from "@/lib/domain/core";
import { parseInput } from "@/lib/domain/parse";
import { ACTIVITY_STATUS } from "@/config/labels";
import { canBeAssignee } from "@/lib/domain/people";

/** L'assegnatario deve lavorare nel cantiere dell'attività o esserne il capocantiere (altrimenti non la vedrebbe). */
function assertAssignee(db: DemoDatabase, assigneeId: ID, siteId: ID) {
  findOrThrow(db.employees, assigneeId, "Responsabile");
  if (!canBeAssignee(db, assigneeId, siteId)) {
    throw new DomainError("L'assegnatario deve lavorare nel cantiere dell'attività o esserne il capocantiere.");
  }
}

export const createActivity: Action<ActivityInput, ID> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "activities.manage");
    const v = parseInput(activitySchema, input);
    assertSiteAccess(db, ctx.user, v.siteId);
    if (v.assigneeId) assertAssignee(db, v.assigneeId, v.siteId);
    const activity: Activity = { id: ctx.newId(), ...v, createdAt: iso(ctx.now), updatedAt: iso(ctx.now) };
    let next = { ...db, activities: [...db.activities, activity] };
    next = addAudit(next, ctx, { action: "attivita.creata", entityType: "activity", entityId: activity.id, summary: `Creata l'attività «${v.title}»` });
    return ok(next, activity.id);
  });

export const updateActivity: Action<{ id: ID; values: ActivityInput }> = (db, { id, values }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "activities.manage");
    const v = parseInput(activitySchema, values);
    const current = findOrThrow(db.activities, id, "Attività");
    assertSiteAccess(db, ctx.user, current.siteId);
    assertSiteAccess(db, ctx.user, v.siteId);
    // Regola dell'assegnatario solo se cambiano assegnatario o cantiere (come il trigger della 0011).
    if (v.assigneeId && (v.assigneeId !== current.assigneeId || v.siteId !== current.siteId)) assertAssignee(db, v.assigneeId, v.siteId);
    const progress = v.status === "completata" ? 100 : v.progress;
    let next = { ...db, activities: replaceById(db.activities, { ...current, ...v, progress, updatedAt: iso(ctx.now) }) };
    next = addAudit(next, ctx, { action: "attivita.modificata", entityType: "activity", entityId: id, summary: `Aggiornata l'attività «${v.title}»` });
    return ok(next, undefined);
  });

/** Aggiornamento rapido di stato/avanzamento: disponibile anche agli operai sulle proprie attività. */
export const updateActivityProgress: Action<{ id: ID; status: ActivityStatus; progress: number; addHours?: number }> = (
  db,
  input,
  ctx,
) =>
  guard(() => {
    assertCan(ctx.user, "activities.update");
    const current = findOrThrow(db.activities, input.id, "Attività");
    assertSiteAccess(db, ctx.user, current.siteId);
    if (ctx.user.role === "operaio" && current.assigneeId !== ctx.user.employeeId) {
      throw new DomainError("Puoi aggiornare solo le attività assegnate a te.");
    }
    if (!Number.isFinite(input.progress) || input.progress < 0 || input.progress > 100) {
      throw new DomainError("Avanzamento: inserisci un valore tra 0 e 100.");
    }
    const addHours = input.addHours ?? 0;
    if (!Number.isFinite(addHours) || addHours < 0 || addHours > 24) throw new DomainError("Ore da aggiungere: inserisci un valore tra 0 e 24.");
    // Stato e percentuale devono essere coerenti: una richiesta "completata al 80%" non viene
    // più forzata in silenzio a 100% (con messaggio di successo), ma rifiutata con un errore chiaro.
    const requested = Math.round(input.progress);
    if (input.status === "completata" && requested < 100) {
      throw new DomainError("Un'attività completata è al 100%. Per indicare un avanzamento inferiore imposta lo stato «In corso».");
    }
    const progress = input.status === "completata" ? 100 : requested;
    const status: ActivityStatus = progress === 100 && input.status !== "bloccata" ? "completata" : input.status;
    const updated: Activity = {
      ...current,
      status,
      progress,
      actualHours: Math.round((current.actualHours + addHours) * 10) / 10,
      updatedAt: iso(ctx.now),
    };
    let next = { ...db, activities: replaceById(db.activities, updated) };
    next = addAudit(next, ctx, {
      action: "attivita.avanzamento",
      entityType: "activity",
      entityId: current.id,
      summary: `«${current.title}»: ${ACTIVITY_STATUS[status].label}, ${progress}%${addHours ? `, +${addHours} h` : ""}`,
    });
    return ok(next, undefined);
  });

export const deleteActivity: Action<{ id: ID }> = (db, { id }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "activities.manage");
    const current = findOrThrow(db.activities, id, "Attività");
    assertSiteAccess(db, ctx.user, current.siteId);
    const linked = db.dailyReports.some((r) => r.works.some((w) => w.activityId === id));
    if (linked) throw new DomainError("L'attività è collegata a dei rapportini: impostala come completata invece di eliminarla.");
    // Come il server (work_entries.activity_id «on delete restrict», 0018): niente lavori degli operai orfani.
    if (db.workEntries.some((w) => w.activityId === id)) {
      throw new DomainError("L'attività ha lavori registrati dagli operai: impostala come completata invece di eliminarla.");
    }
    let next = { ...db, activities: db.activities.filter((a) => a.id !== id) };
    next = addAudit(next, ctx, { action: "attivita.eliminata", entityType: "activity", entityId: id, summary: `Eliminata l'attività «${current.title}»` });
    return ok(next, undefined);
  });
