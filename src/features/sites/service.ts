import type { DemoDatabase, ID, Site, SiteStatus } from "@/types/domain";
import { siteSchema, type SiteInput } from "@/lib/validation/schemas";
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
import { assignEmployeeInternal } from "@/features/employees/service";
import { SITE_STATUS } from "@/config/labels";

function ensureUniqueCode(db: DemoDatabase, code: string, exceptId?: ID) {
  const clash = db.sites.find((s) => s.code.toUpperCase() === code.toUpperCase() && s.id !== exceptId && !s.deletedAt);
  if (clash) throw new DomainError(`Il codice ${code} è già usato dal cantiere «${clash.name}».`);
}

function syncWorkers(db: DemoDatabase, ctx: Parameters<Action<unknown>>[2], siteId: ID, workerIds: string[]): DemoDatabase {
  let next = db;
  for (const id of workerIds) next = assignEmployeeInternal(next, ctx, id, siteId, "Assegnato dalla scheda cantiere");
  for (const e of db.employees) {
    if (e.siteId === siteId && !workerIds.includes(e.id)) {
      next = assignEmployeeInternal(next, ctx, e.id, null, "Rimosso dalla scheda cantiere");
    }
  }
  return next;
}

export const createSite: Action<SiteInput, ID> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "sites.create");
    const v = parseInput(siteSchema, input);
    ensureUniqueCode(db, v.code);
    if (v.foremanId) findOrThrow(db.employees, v.foremanId, "Capocantiere");
    const { workerIds, ...rest } = v;
    const site: Site = {
      id: ctx.newId(),
      ...rest,
      code: v.code.toUpperCase(),
      createdAt: iso(ctx.now),
      updatedAt: iso(ctx.now),
      deletedAt: null,
    };
    let next: DemoDatabase = { ...db, sites: [...db.sites, site] };
    next = syncWorkers(next, ctx, site.id, workerIds);
    next = addAudit(next, ctx, { action: "cantiere.creato", entityType: "site", entityId: site.id, summary: `Creato il cantiere ${site.code} – ${site.name}` });
    return ok(next, site.id);
  });

export const updateSite: Action<{ id: ID; values: SiteInput }> = (db, { id, values }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "sites.edit");
    const v = parseInput(siteSchema, values);
    const current = findOrThrow(db.sites, id, "Cantiere");
    ensureUniqueCode(db, v.code, id);
    const { workerIds, ...rest } = v;
    let next: DemoDatabase = {
      ...db,
      sites: replaceById(db.sites, { ...current, ...rest, code: v.code.toUpperCase(), updatedAt: iso(ctx.now) }),
    };
    next = syncWorkers(next, ctx, id, workerIds);
    next = addAudit(next, ctx, { action: "cantiere.modificato", entityType: "site", entityId: id, summary: `Aggiornato il cantiere ${v.code}` });
    return ok(next, undefined);
  });

export const updateSiteStatus: Action<{ id: ID; status: SiteStatus; progress: number }> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "sites.status");
    assertSiteAccess(db, ctx.user, input.id);
    const site = findOrThrow(db.sites, input.id, "Cantiere");
    if (ctx.user.role !== "admin" && (input.status === "archiviato" || input.status === "completato" || site.status === "archiviato")) {
      throw new DomainError("Solo il titolare può completare o archiviare un cantiere.");
    }
    if (!Number.isFinite(input.progress) || input.progress < 0 || input.progress > 100) {
      throw new DomainError("Avanzamento: inserisci un valore tra 0 e 100.");
    }
    const progress = input.status === "completato" ? 100 : Math.round(input.progress);
    let next: DemoDatabase = {
      ...db,
      sites: replaceById(db.sites, { ...site, status: input.status, progress, updatedAt: iso(ctx.now) }),
    };
    const changes: string[] = [];
    if (site.status !== input.status) changes.push(`stato «${SITE_STATUS[input.status].label}»`);
    if (site.progress !== progress) changes.push(`avanzamento ${progress}%`);
    next = addAudit(next, ctx, {
      action: "cantiere.stato",
      entityType: "site",
      entityId: site.id,
      summary: `${site.name}: ${changes.join(", ") || "nessuna variazione"}`,
    });
    return ok(next, undefined);
  });
