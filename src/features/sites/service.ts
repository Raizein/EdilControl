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
import { stockIndexOf } from "@/lib/domain/inventory";

function ensureUniqueCode(db: DemoDatabase, code: string, exceptId?: ID) {
  const clash = db.sites.find((s) => s.code.toUpperCase() === code.toUpperCase() && s.id !== exceptId);
  if (clash) throw new DomainError(`Il codice ${code} è già usato dal cantiere «${clash.name}».`);
}

/**
 * Archiviazione (stesse regole di set_site_status, 0021): rifiutata se il cantiere ha un magazzino ancora aperto
 * (affidamenti in corso) o con giacenza.
 */
export function assertSiteArchivable(db: DemoDatabase, siteId: ID) {
  const index = stockIndexOf(db);
  const site = db.sites.find((x) => x.id === siteId);
  for (const w of db.warehouses.filter((x) => x.siteId === siteId)) {
    let stock = false;
    for (const byWh of index.values()) if ((byWh.get(w.id) ?? 0) > 0) stock = true;
    if (w.active || stock) {
      throw new DomainError(`Il cantiere ${site?.code ?? ""} ha ancora materiale in affidamento o in giacenza (${w.name}): chiudi prima gli affidamenti.`);
    }
  }
}

/** Regole di stato comuni a scheda e dialogo (0021): completare, archiviare e riaprire solo il titolare. */
function checkStatusChange(db: DemoDatabase, role: string, site: Site, status: SiteStatus, progress: number) {
  const closed = (x: SiteStatus) => x === "completato" || x === "archiviato";
  if (role !== "admin" && (closed(status) || closed(site.status))) {
    throw new DomainError("Solo il titolare completa, archivia o riapre un cantiere.");
  }
  if (!Number.isFinite(progress) || progress < 0 || progress > 100) {
    throw new DomainError("Avanzamento: inserisci un valore tra 0 e 100.");
  }
  if (status === "archiviato" && site.status !== "archiviato") assertSiteArchivable(db, site.id);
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

/** `operationKey` (UUID del modulo): usata solo in modalità Supabase per l'idempotenza (0021). */
export const createSite: Action<SiteInput & { operationKey?: string }, ID> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "sites.create");
    const v = parseInput(siteSchema, input);
    ensureUniqueCode(db, v.code);
    if (v.foremanId) findOrThrow(db.employees, v.foremanId, "Capocantiere");
    if (v.status === "completato" || v.status === "archiviato") {
      throw new DomainError("Un cantiere nuovo parte in pianificazione, attivo, sospeso o in ritardo.");
    }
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

export const updateSite: Action<{ id: ID; values: SiteInput; operationKey?: string }> = (db, { id, values }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "sites.edit");
    const v = parseInput(siteSchema, values);
    const current = findOrThrow(db.sites, id, "Cantiere");
    if (current.status === "archiviato") throw new DomainError("Il cantiere è archiviato: riaprilo prima di modificarlo.");
    ensureUniqueCode(db, v.code, id);
    if (v.status !== current.status || v.progress !== current.progress) checkStatusChange(db, ctx.user.role, current, v.status, v.progress);
    const { workerIds, ...rest } = v;
    let next: DemoDatabase = {
      ...db,
      sites: replaceById(db.sites, { ...current, ...rest, code: v.code.toUpperCase(), updatedAt: iso(ctx.now) }),
    };
    next = syncWorkers(next, ctx, id, workerIds);
    next = addAudit(next, ctx, { action: "cantiere.modificato", entityType: "site", entityId: id, summary: `Aggiornato il cantiere ${v.code}` });
    return ok(next, undefined);
  });

export const updateSiteStatus: Action<{ id: ID; status: SiteStatus; progress: number; operationKey?: string }> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "sites.status");
    assertSiteAccess(db, ctx.user, input.id);
    const site = findOrThrow(db.sites, input.id, "Cantiere");
    checkStatusChange(db, ctx.user.role, site, input.status, input.progress);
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
