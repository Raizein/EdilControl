import type { DailyReport, DemoDatabase, ID, PhotoRecord } from "@/types/domain";
import { reportDraftSchema, reportSchema, type ReportInput } from "@/lib/validation/schemas";
import {
  type Action,
  DomainError,
  addAudit,
  addNotification,
  assertCan,
  assertSiteAccess,
  findOrThrow,
  guard,
  iso,
  nextNumber,
  ok,
  replaceById,
  userName,
} from "@/lib/domain/core";
import { applyMovements } from "@/lib/domain/inventory";
import { parseInput } from "@/lib/domain/parse";

/** Metadati di una foto allegata nel form (il file è già in IndexedDB). */
export interface PhotoMeta {
  id: ID;
  fileName: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  caption: string;
  takenAt: string;
}

const EDITABLE: DailyReport["status"][] = ["bozza", "respinto"];

function ensureEditable(db: DemoDatabase, report: DailyReport, user: Parameters<Action<unknown>>[2]["user"]) {
  if (!EDITABLE.includes(report.status)) {
    throw new DomainError("Il rapportino è già stato inviato: non è più modificabile.");
  }
  if (user.role !== "admin" && report.authorId !== user.id) {
    throw new DomainError("Solo l'autore può modificare il rapportino.");
  }
  assertSiteAccess(db, user, report.siteId);
}

/**
 * Salva (crea o aggiorna) un rapportino in bozza. Le righe materiali già scaricate
 * dal magazzino in un invio precedente sono bloccate per evitare incoerenze.
 * Restituisce l'id del rapportino e gli id delle foto rimosse (da cancellare dallo storage).
 */
export const saveReportDraft: Action<
  { id?: ID; values: ReportInput; photos: PhotoMeta[] },
  { id: ID; removedPhotoIds: ID[] }
> = (db, { id, values, photos }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "reports.create");
    const v: ReportInput = parseInput(reportDraftSchema, values);
    assertSiteAccess(db, ctx.user, v.siteId);
    for (const w of v.workers) findOrThrow(db.employees, w.employeeId, "Dipendente");
    for (const m of v.materials) findOrThrow(db.products, m.productId, "Prodotto");

    let next = db;
    const now = iso(ctx.now);
    let report: DailyReport;

    if (id) {
      const current = findOrThrow(db.dailyReports, id, "Rapportino");
      ensureEditable(db, current, ctx.user);
      if (current.siteId !== v.siteId && current.materials.some((m) => m.movementId)) {
        throw new DomainError("Il cantiere non può essere cambiato: alcuni materiali sono già stati scaricati.");
      }
      // Le righe già movimentate devono restare invariate
      for (const posted of current.materials.filter((m) => m.movementId)) {
        const same = v.materials.find((m) => m.id === posted.id);
        if (!same || same.productId !== posted.productId || same.quantity !== posted.quantity || same.source !== posted.source || same.warehouseId !== posted.warehouseId) {
          throw new DomainError("Le righe materiali già scaricate dal magazzino non possono essere modificate o rimosse: registra un reso da cantiere.");
        }
      }
      report = {
        ...current,
        ...v,
        materials: v.materials.map((m) => ({
          ...m,
          warehouseId: m.source === "magazzino" ? m.warehouseId : null,
          movementId: current.materials.find((c) => c.id === m.id)?.movementId ?? null,
        })),
        photoIds: photos.map((p) => p.id),
        updatedAt: now,
      };
      next = { ...next, dailyReports: replaceById(next.dailyReports, report) };
    } else {
      let number: string;
      [next, number] = nextNumber(next, "rap", "RAP", ctx.now);
      report = {
        id: ctx.newId(),
        number,
        ...v,
        materials: v.materials.map((m) => ({ ...m, warehouseId: m.source === "magazzino" ? m.warehouseId : null, movementId: null })),
        authorId: ctx.user.id,
        photoIds: photos.map((p) => p.id),
        status: "bozza",
        rejectionReason: "",
        submittedAt: null,
        reviewedAt: null,
        reviewedBy: null,
        createdAt: now,
        updatedAt: now,
      };
      next = { ...next, dailyReports: [...next.dailyReports, report] };
    }

    // Sincronizza i metadati delle foto
    const keep = new Set(photos.map((p) => p.id));
    const removedPhotoIds = next.photos.filter((p) => p.reportId === report.id && !keep.has(p.id)).map((p) => p.id);
    const existing = new Map(next.photos.map((p) => [p.id, p]));
    const upserts: PhotoRecord[] = photos.map((p) => {
      const old = existing.get(p.id);
      return old
        ? { ...old, caption: p.caption, siteId: report.siteId }
        : {
            id: p.id,
            siteId: report.siteId,
            reportId: report.id,
            issueId: null,
            caption: p.caption,
            fileName: p.fileName,
            sizeBytes: p.sizeBytes,
            width: p.width,
            height: p.height,
            storage: "indexeddb",
            uploadedBy: ctx.user.id,
            takenAt: p.takenAt,
            createdAt: now,
          };
    });
    const upsertIds = new Set(upserts.map((p) => p.id));
    next = {
      ...next,
      photos: [...next.photos.filter((p) => !upsertIds.has(p.id) && !removedPhotoIds.includes(p.id)), ...upserts],
    };

    next = addAudit(next, ctx, {
      action: id ? "rapportino.modificato" : "rapportino.creato",
      entityType: "daily_report",
      entityId: report.id,
      summary: `${id ? "Aggiornata" : "Creata"} la bozza del rapportino ${report.number}`,
    });
    return ok(next, { id: report.id, removedPhotoIds });
  });

/**
 * Invia il rapportino al titolare. In un'unica operazione atomica:
 * 1) valida il contenuto completo;
 * 2) scarica dal magazzino le righe "da magazzino" non ancora movimentate
 *    (chiave di idempotenza per riga: un nuovo invio non riscarica);
 * 3) aggiorna lo stato e notifica il titolare.
 */
export const submitReport: Action<{ id: ID }, { movements: number }> = (db, { id }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "reports.create");
    const report = findOrThrow(db.dailyReports, id, "Rapportino");
    ensureEditable(db, report, ctx.user);
    parseInput(reportSchema, report);
    const site = findOrThrow(db.sites, report.siteId, "Cantiere");

    const pending = report.materials.filter((m) => m.source === "magazzino" && !m.movementId);
    for (const m of pending) if (!m.warehouseId) throw new DomainError("Indica il magazzino di prelievo per ogni materiale.");

    const res = applyMovements(
      db,
      pending.map((m) => ({
        productId: m.productId,
        quantity: m.quantity,
        type: "scarico_cantiere" as const,
        fromWarehouseId: m.warehouseId,
        siteId: report.siteId,
        reason: `Materiali da rapportino ${report.number}`,
        documentRef: report.number,
        sourceType: "rapportino" as const,
        sourceId: report.id,
        operationKey: `report:${report.id}:line:${m.id}`,
      })),
      ctx,
    );
    if (!res.ok) return res;
    let next = res.db;
    const all = [...res.value.created, ...res.value.skipped];
    const updated: DailyReport = {
      ...report,
      materials: report.materials.map((m) => {
        const mv = all.find((x) => x.operationKey === `report:${report.id}:line:${m.id}`);
        return mv ? { ...m, movementId: mv.id } : m;
      }),
      status: "inviato",
      rejectionReason: "",
      submittedAt: iso(ctx.now),
      updatedAt: iso(ctx.now),
    };
    next = { ...next, dailyReports: replaceById(next.dailyReports, updated) };
    next = addNotification(next, ctx, {
      type: "nuovo_rapportino",
      title: `Nuovo rapportino ${report.number}`,
      message: `${site.name} · inviato da ${userName(db, ctx.user.id)}`,
      href: `/rapportini/${report.id}`,
      audience: ["admin"],
      siteId: report.siteId,
    });
    next = addAudit(next, ctx, {
      action: "rapportino.inviato",
      entityType: "daily_report",
      entityId: report.id,
      summary: `Inviato il rapportino ${report.number}${res.value.created.length ? ` (${res.value.created.length} scarichi di magazzino)` : ""}`,
    });
    return ok(next, { movements: res.value.created.length });
  });

export const takeReportInReview: Action<{ id: ID }> = (db, { id }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "reports.review");
    const report = findOrThrow(db.dailyReports, id, "Rapportino");
    if (report.status !== "inviato") throw new DomainError("Solo un rapportino inviato può essere preso in revisione.");
    let next = { ...db, dailyReports: replaceById(db.dailyReports, { ...report, status: "da_revisionare" as const, updatedAt: iso(ctx.now) }) };
    next = addAudit(next, ctx, { action: "rapportino.in_revisione", entityType: "daily_report", entityId: id, summary: `Preso in revisione il rapportino ${report.number}` });
    return ok(next, undefined);
  });

export const approveReport: Action<{ id: ID }> = (db, { id }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "reports.review");
    const report = findOrThrow(db.dailyReports, id, "Rapportino");
    if (report.status !== "inviato" && report.status !== "da_revisionare") {
      throw new DomainError("Il rapportino non è in attesa di revisione.");
    }
    const updated: DailyReport = { ...report, status: "approvato", reviewedAt: iso(ctx.now), reviewedBy: ctx.user.id, updatedAt: iso(ctx.now) };
    let next = { ...db, dailyReports: replaceById(db.dailyReports, updated) };
    next = addNotification(next, ctx, {
      type: "rapportino_esito",
      title: `Rapportino ${report.number} approvato`,
      message: "Il rapportino è stato approvato e archiviato.",
      href: `/rapportini/${report.id}`,
      audience: ["capocantiere"],
      siteId: report.siteId,
    });
    next = addAudit(next, ctx, { action: "rapportino.approvato", entityType: "daily_report", entityId: id, summary: `Approvato il rapportino ${report.number}` });
    return ok(next, undefined);
  });

export const rejectReport: Action<{ id: ID; reason: string }> = (db, { id, reason }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "reports.review");
    if (reason.trim().length < 5) throw new DomainError("Indica una motivazione (almeno 5 caratteri).");
    const report = findOrThrow(db.dailyReports, id, "Rapportino");
    if (report.status !== "inviato" && report.status !== "da_revisionare") {
      throw new DomainError("Il rapportino non è in attesa di revisione.");
    }
    const updated: DailyReport = {
      ...report,
      status: "respinto",
      rejectionReason: reason.trim(),
      reviewedAt: iso(ctx.now),
      reviewedBy: ctx.user.id,
      updatedAt: iso(ctx.now),
    };
    let next = { ...db, dailyReports: replaceById(db.dailyReports, updated) };
    next = addNotification(next, ctx, {
      type: "rapportino_esito",
      title: `Rapportino ${report.number} respinto`,
      message: reason.trim(),
      href: `/rapportini/${report.id}`,
      audience: ["capocantiere"],
      siteId: report.siteId,
    });
    next = addAudit(next, ctx, { action: "rapportino.respinto", entityType: "daily_report", entityId: id, summary: `Respinto il rapportino ${report.number}` });
    return ok(next, undefined);
  });

export const deleteReportDraft: Action<{ id: ID }, { removedPhotoIds: ID[] }> = (db, { id }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "reports.create");
    const report = findOrThrow(db.dailyReports, id, "Rapportino");
    if (report.status !== "bozza") throw new DomainError("Si possono eliminare solo i rapportini in bozza.");
    if (report.materials.some((m) => m.movementId)) throw new DomainError("Il rapportino ha movimenti di magazzino collegati.");
    ensureEditable(db, report, ctx.user);
    const removedPhotoIds = db.photos.filter((p) => p.reportId === id).map((p) => p.id);
    let next: DemoDatabase = {
      ...db,
      dailyReports: db.dailyReports.filter((r) => r.id !== id),
      photos: db.photos.filter((p) => p.reportId !== id),
    };
    next = addAudit(next, ctx, { action: "rapportino.eliminato", entityType: "daily_report", entityId: id, summary: `Eliminata la bozza ${report.number}` });
    return ok(next, { removedPhotoIds });
  });

/** Un rapportino incidente è visibile solo a titolare e autore. */
export function canSeeIncident(report: DailyReport, user: { id: ID; role: string }): boolean {
  return user.role === "admin" || report.authorId === user.id;
}
