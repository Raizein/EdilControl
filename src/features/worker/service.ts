import type { DemoDatabase, ID, PhotoRecord } from "@/types/domain";
import {
  type Action,
  type ActionContext,
  DomainError,
  addAudit,
  assertCan,
  assertSiteAccess,
  findOrThrow,
  guard,
  iso,
  ok,
} from "@/lib/domain/core";
import { applyMovements, type MovementDraft } from "@/lib/domain/inventory";
import { updateActivityProgress } from "@/features/activities/service";
import type { PhotoMeta } from "@/features/reports/service";

/**
 * Operazioni semplici dell'operaio di cantiere.
 *
 * Usano solo i permessi che l'operaio ha già (`activities.update`, `inventory.consume`,
 * `photos.upload`): non concedono il rapportino giornaliero (`reports.create`), che resta
 * a capocantiere e titolare come previsto anche dalle policy del database.
 */

function photoRecords(ctx: ActionContext, siteId: ID, photos: PhotoMeta[], caption: string): PhotoRecord[] {
  return photos.map((p) => ({
    id: p.id,
    siteId,
    reportId: null,
    issueId: null,
    caption: (p.caption || caption).slice(0, 200),
    fileName: p.fileName,
    sizeBytes: p.sizeBytes,
    width: p.width,
    height: p.height,
    storage: "indexeddb",
    uploadedBy: ctx.user.id,
    takenAt: p.takenAt,
    createdAt: iso(ctx.now),
  }));
}

function assertPhotos(db: DemoDatabase, ctx: ActionContext, photos: PhotoMeta[]) {
  if (!photos.length) return;
  assertCan(ctx.user, "photos.upload");
  if (photos.length > 12) throw new DomainError("Puoi aggiungere al massimo 12 foto per volta.");
  if (photos.some((p) => db.photos.some((x) => x.id === p.id))) throw new DomainError("Alcune foto risultano già salvate.");
}

/** Foto di cantiere senza rapportino né segnalazione (es. stato dei lavori). */
export const addSitePhotos: Action<{ siteId: ID; caption: string; photos: PhotoMeta[] }, { count: number }> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "photos.upload");
    assertSiteAccess(db, ctx.user, input.siteId);
    const site = findOrThrow(db.sites, input.siteId, "Cantiere");
    if (!input.photos.length) throw new DomainError("Scatta o scegli almeno una foto.");
    assertPhotos(db, ctx, input.photos);
    const caption = input.caption.trim() || "Foto di cantiere";
    let next: DemoDatabase = { ...db, photos: [...db.photos, ...photoRecords(ctx, site.id, input.photos, caption)] };
    next = addAudit(next, ctx, {
      action: "foto.caricate",
      entityType: "site",
      entityId: site.id,
      summary: `${input.photos.length === 1 ? "Aggiunta 1 foto" : `Aggiunte ${input.photos.length} foto`} al cantiere ${site.name}: ${caption}`,
    });
    return ok(next, { count: input.photos.length });
  });

export interface WorkEntry {
  activityId: ID;
  /** Nuova percentuale di completamento (0–100). */
  progress: number;
  /** Ore lavorate oggi sull'attività (0–16). */
  hours: number;
  /** Cosa è stato fatto, con parole semplici. */
  description: string;
  /** Materiali presi dal magazzino e usati in cantiere. */
  materials: { productId: ID; quantity: number }[];
  /** Magazzino da cui sono stati presi i materiali. */
  warehouseId: ID | null;
  photos: PhotoMeta[];
  /** Identifica l'invio: un secondo invio con la stessa chiave non registra nulla. */
  operationKey: string;
}

/**
 * "Registra lavoro" dell'operaio, in un'unica operazione atomica:
 * avanzamento e ore dell'attività, materiali utilizzati (scarico verso il cantiere) e foto.
 * Se una parte non è consentita o non è possibile (es. giacenza insufficiente) non viene
 * salvato niente.
 */
export const registerWork: Action<WorkEntry, { duplicate: boolean; movements: number; photos: number }> = (db, input, ctx) =>
  guard(() => {
    const marker = `lavoro:${input.operationKey}`;
    if (db.auditLogs.some((a) => a.action === "lavoro.registrato" && a.summary.endsWith(`[${marker}]`))) {
      return ok(db, { duplicate: true as boolean, movements: 0, photos: 0 }, { duplicate: true });
    }
    const description = input.description.trim();
    if (description.length < 3) throw new DomainError("Scrivi in poche parole cosa hai fatto.");
    if (description.length > 1000) throw new DomainError("La descrizione è troppo lunga (massimo 1000 caratteri).");
    if (!Number.isFinite(input.hours) || input.hours < 0 || input.hours > 16) throw new DomainError("Ore lavorate: valore tra 0 e 16.");

    const activity = findOrThrow(db.activities, input.activityId, "Attività");
    const status = input.progress >= 100 ? "completata" : activity.status === "bloccata" ? "bloccata" : "in_corso";
    const progressRes = updateActivityProgress(db, { id: activity.id, status, progress: input.progress, addHours: input.hours }, ctx);
    if (!progressRes.ok) return progressRes;
    let next = progressRes.db;

    const lines = input.materials.filter((m) => m.productId);
    let movements = 0;
    if (lines.length) {
      assertCan(ctx.user, "inventory.consume");
      if (!input.warehouseId) throw new DomainError("Indica da quale magazzino hai preso il materiale.");
      for (const m of lines) {
        if (!Number.isFinite(m.quantity) || m.quantity <= 0) throw new DomainError("Indica una quantità maggiore di zero per ogni materiale.");
      }
      const drafts: MovementDraft[] = lines.map((m, i) => ({
        productId: m.productId,
        quantity: m.quantity,
        type: "scarico_cantiere",
        fromWarehouseId: input.warehouseId,
        siteId: activity.siteId,
        reason: `Materiale utilizzato: ${activity.title}`,
        sourceType: "consumo",
        operationKey: `${marker}:materiale:${i}`,
      }));
      const res = applyMovements(next, drafts, ctx);
      if (!res.ok) return res;
      next = res.db;
      movements = res.value.created.length;
    }

    assertPhotos(next, ctx, input.photos);
    if (input.photos.length) {
      next = { ...next, photos: [...next.photos, ...photoRecords(ctx, activity.siteId, input.photos, `${activity.title}: ${description}`)] };
    }

    next = addAudit(next, ctx, {
      action: "lavoro.registrato",
      entityType: "activity",
      entityId: activity.id,
      summary: `"${activity.title}": ${description}${input.hours ? ` · ${input.hours} h` : ""}${movements ? ` · ${movements} ${movements === 1 ? "materiale" : "materiali"}` : ""}${input.photos.length ? ` · ${input.photos.length} foto` : ""} [${marker}]`,
    });
    return ok(next, { duplicate: false, movements, photos: input.photos.length });
  });

export interface WorkLogEntry {
  id: ID;
  at: string;
  activityId: ID;
  hours: number;
  summary: string;
}

/** Lavori registrati da un utente (dal registro operazioni), dal più recente. */
export function workLog(db: DemoDatabase, userId: ID): WorkLogEntry[] {
  return db.auditLogs
    .filter((a) => a.action === "lavoro.registrato" && a.userId === userId)
    .map((a) => {
      // Le ore sono l'ultimo dato prima di materiali, foto e marcatore: si legge dalla fine del testo.
      const hours = Number(/ · (\d+(?:\.\d+)?) h(?: · \d+ materiale| · \d+ materiali)?(?: · \d+ foto)? \[lavoro:[^\]]*\]$/.exec(a.summary)?.[1] ?? 0);
      const summary = a.summary.replace(/ \[lavoro:[^\]]*\]$/, "");
      return { id: a.id, at: a.at, activityId: a.entityId, hours, summary };
    })
    .sort((x, y) => y.at.localeCompare(x.at));
}
