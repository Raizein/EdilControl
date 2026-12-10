import type { DailyReport, DemoDatabase, ID, PhotoRecord } from "@/types/domain";
import { reportDraftSchema, reportSchema, type ReportInput } from "@/lib/validation/schemas";
import {
  type Action,
  type ActionContext,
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
import { applyMovements, type MovementDraft } from "@/lib/domain/inventory";
import { parseInput } from "@/lib/domain/parse";
import { assertQuantity } from "@/lib/domain/quantity";
import { availabilityOf, knownEmployee } from "@/lib/domain/people";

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

/** Prefisso della chiave operazione dei movimenti di una riga materiali. */
const lineKey = (reportId: ID, lineId: ID) => `report:${reportId}:line:${lineId}`;

export interface PostedLine {
  productId: ID;
  warehouseId: ID;
  /** Quantità netta scaricata finora (scarichi − resi di rettifica). */
  net: number;
  /** Numero di movimenti già registrati per la riga (primo scarico + rettifiche). */
  count: number;
}

/**
 * Quantità già movimentate per ogni riga materiali di un rapportino, ricavate dai
 * movimenti di magazzino (unica fonte di verità): primo scarico più eventuali rettifiche.
 */
export function postedLines(db: DemoDatabase, reportId: ID): Map<ID, PostedLine> {
  const out = new Map<ID, PostedLine>();
  const prefix = `report:${reportId}:line:`;
  for (const m of db.movements) {
    if (!m.operationKey.startsWith(prefix)) continue;
    const lineId = m.operationKey.slice(prefix.length).split(":")[0];
    const sign = m.type === "reso_cantiere" ? -1 : 1;
    const cur = out.get(lineId) ?? {
      productId: m.productId,
      warehouseId: (m.fromWarehouseId ?? m.toWarehouseId) as ID,
      net: 0,
      count: 0,
    };
    cur.net = Math.round((cur.net + sign * m.quantity) * 1000) / 1000;
    cur.count += 1;
    out.set(lineId, cur);
  }
  return out;
}

/**
 * Collega al rapportino le registrazioni confermate degli operai usate per compilarlo e
 * scollega quelle tolte. Ogni registrazione può stare in un solo rapportino: il riferimento
 * impedisce importazioni duplicate (e quindi consumi o ore contati due volte).
 * Il collegamento non genera movimenti: gli scarichi avvengono solo all'invio del rapportino,
 * dalle righe materiali del rapportino stesso.
 */
function linkWorkEntries(db: DemoDatabase, report: DailyReport, ids: ID[], ctx: ActionContext): DemoDatabase {
  const wanted = [...new Set(ids)];
  if (wanted.length > 50) throw new DomainError("Troppi lavori collegati allo stesso rapportino.");
  for (const wid of wanted) {
    const entry = findOrThrow(db.workEntries, wid, "Registrazione dell'operaio");
    if (entry.reportId && entry.reportId !== report.id) {
      const other = db.dailyReports.find((r) => r.id === entry.reportId);
      throw new DomainError(`Il lavoro ${entry.number} è già stato usato nel rapportino ${other?.number ?? ""}.`.replace(" .", "."));
    }
    if (entry.status !== "verificato") throw new DomainError(`Il lavoro ${entry.number} non è confermato: confermalo prima di usarlo nel rapportino.`);
    if (entry.siteId !== report.siteId) throw new DomainError(`Il lavoro ${entry.number} riguarda un altro cantiere.`);
  }
  const now = iso(ctx.now);
  const keep = new Set(wanted);
  const workEntries = db.workEntries.map((w) => {
    if (keep.has(w.id) && w.reportId !== report.id) {
      return { ...w, reportId: report.id, updatedAt: now, reviews: [...w.reviews, { at: now, userId: ctx.user.id, action: "usata_nel_rapportino" as const, note: report.number }] };
    }
    if (!keep.has(w.id) && w.reportId === report.id) {
      return { ...w, reportId: null, updatedAt: now, reviews: [...w.reviews, { at: now, userId: ctx.user.id, action: "scollegata_dal_rapportino" as const, note: report.number }] };
    }
    return w;
  });
  const linked = { ...report, workEntryIds: wanted };
  return { ...db, workEntries, dailyReports: replaceById(db.dailyReports, linked) };
}

/**
 * Salva (crea o aggiorna) un rapportino in bozza. Delle righe materiali già scaricate
 * in un invio precedente restano bloccati prodotto, origine e magazzino; la quantità
 * può cambiare (o la riga essere rimossa): la differenza verrà registrata all'invio
 * come rettifica tracciabile, mai come secondo scarico.
 * Restituisce l'id del rapportino e gli id delle foto rimosse (da cancellare dallo storage).
 */
export const saveReportDraft: Action<
  {
    id?: ID;
    values: ReportInput;
    photos: PhotoMeta[];
    /**
     * Registrazioni degli operai usate per compilare il rapportino (elenco completo).
     * Assente = collegamenti invariati.
     */
    workEntryIds?: ID[];
    /**
     * Id del nuovo rapportino generato all'apertura del modulo (UUID). Un reinvio dopo un errore di rete usa lo
     * stesso id: se il rapportino esiste già (salvato dal server) diventa un aggiornamento, mai un doppione.
     */
    newId?: ID;
  },
  { id: ID; removedPhotoIds: ID[] }
> = (db, { id: givenId, values, photos, workEntryIds, newId }, ctx) =>
  guard(() => {
    const id = givenId ?? (newId && db.dailyReports.some((r) => r.id === newId) ? newId : undefined);
    assertCan(ctx.user, "reports.create");
    const v: ReportInput = parseInput(reportDraftSchema, values);
    assertSiteAccess(db, ctx.user, v.siteId);
    // Anche persone di altri cantieri (prestito) dall'elenco dei nomi: attività e organizzazione le verifica il server.
    for (const w of v.workers) {
      const known = knownEmployee(db, w.employeeId);
      if (!known) throw new DomainError("Dipendente non trovato: sceglilo dall'elenco.");
      if (known.employee && availabilityOf(known.employee) === "non_attivo") throw new DomainError(`${known.name} non è attivo: toglilo dai presenti.`);
    }
    // Materiali dal magazzino o già in cantiere: stessa precisione per unità dei movimenti.
    for (const m of v.materials) assertQuantity(m.quantity, findOrThrow(db.products, m.productId, "Prodotto"), { what: "La quantità usata" });

    let next = db;
    const now = iso(ctx.now);
    let report: DailyReport;

    if (id) {
      const current = findOrThrow(db.dailyReports, id, "Rapportino");
      ensureEditable(db, current, ctx.user);
      if (current.siteId !== v.siteId && current.materials.some((m) => m.movementId)) {
        throw new DomainError("Il cantiere non può essere cambiato: alcuni materiali sono già stati scaricati.");
      }
      // Delle righe già movimentate si può cambiare solo la quantità (o rimuoverle)
      for (const posted of current.materials.filter((m) => m.movementId)) {
        const same = v.materials.find((m) => m.id === posted.id);
        if (same && (same.productId !== posted.productId || same.source !== posted.source || same.warehouseId !== posted.warehouseId)) {
          throw new DomainError("Di un materiale già scaricato si può modificare solo la quantità: prodotto e magazzino restano quelli dello scarico.");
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
        id: newId ?? ctx.newId(),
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

    if (workEntryIds) next = linkWorkEntries(next, report, workEntryIds, ctx);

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
/** Messaggio di conferma dell'invio, con scarichi e rettifiche registrati. */
export function submittedMessage(v: { movements: number; corrections: number }): string {
  const parts = [
    v.movements ? (v.movements === 1 ? "1 scarico di magazzino" : `${v.movements} scarichi di magazzino`) : "",
    v.corrections ? (v.corrections === 1 ? "1 rettifica dei consumi" : `${v.corrections} rettifiche dei consumi`) : "",
  ].filter(Boolean);
  return parts.length ? `Rapportino inviato · ${parts.join(" e ")} registrat${v.movements + v.corrections === 1 ? (v.movements ? "o" : "a") : "i"}` : "Rapportino inviato.";
}

export const submitReport: Action<{ id: ID }, { movements: number; corrections: number }> = (db, { id }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "reports.create");
    const report = findOrThrow(db.dailyReports, id, "Rapportino");
    ensureEditable(db, report, ctx.user);
    parseInput(reportSchema, report);
    const site = findOrThrow(db.sites, report.siteId, "Cantiere");
    for (const m of report.materials) assertQuantity(m.quantity, findOrThrow(db.products, m.productId, "Prodotto"), { what: "La quantità usata" });

    const stock = report.materials.filter((m) => m.source === "magazzino");
    for (const m of stock) if (!m.warehouseId) throw new DomainError("Indica il magazzino di prelievo per ogni materiale.");

    // Confronto con quanto già scaricato: si registra solo la differenza.
    const posted = postedLines(db, report.id);
    const drafts: MovementDraft[] = [];
    const base = {
      siteId: report.siteId,
      documentRef: report.number,
      sourceType: "rapportino" as const,
      sourceId: report.id,
    };
    const wanted = new Map(stock.map((m) => [m.id, m]));
    for (const lineId of new Set([...wanted.keys(), ...posted.keys()])) {
      const line = wanted.get(lineId);
      const prev = posted.get(lineId);
      const delta = Math.round(((line?.quantity ?? 0) - (prev?.net ?? 0)) * 1000) / 1000;
      if (delta === 0) continue;
      if (!prev) {
        drafts.push({ ...base, productId: line!.productId, quantity: delta, type: "scarico_cantiere", fromWarehouseId: line!.warehouseId, reason: `Materiali da rapportino ${report.number}`, operationKey: lineKey(report.id, lineId) });
        continue;
      }
      const key = `${lineKey(report.id, lineId)}:rettifica:${prev.count}`;
      drafts.push(
        delta > 0
          ? { ...base, productId: prev.productId, quantity: delta, type: "scarico_cantiere", fromWarehouseId: prev.warehouseId, reason: `Rettifica rapportino ${report.number}: +${delta}`, operationKey: key }
          : { ...base, productId: prev.productId, quantity: -delta, type: "reso_cantiere", toWarehouseId: prev.warehouseId, reason: `Rettifica rapportino ${report.number}: reso di ${-delta}`, operationKey: key },
      );
    }

    const res = applyMovements(db, drafts, ctx);
    if (!res.ok) return res;
    let next = res.db;
    const corrections = res.value.created.filter((mv) => mv.operationKey.includes(":rettifica:")).length;
    const all = [...res.value.created, ...res.value.skipped];
    const updated: DailyReport = {
      ...report,
      materials: report.materials.map((m) => {
        if (m.movementId) return m;
        const mv = all.find((x) => x.operationKey === lineKey(report.id, m.id));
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
      summary: `Inviato il rapportino ${report.number}${res.value.created.length - corrections ? ` (scarichi di magazzino: ${res.value.created.length - corrections})` : ""}`,
    });
    if (corrections) {
      next = addAudit(next, ctx, {
        action: "rapportino.rettifica_consumi",
        entityType: "daily_report",
        entityId: report.id,
        summary: `Rettifica dei consumi del rapportino ${report.number}: ${corrections} moviment${corrections === 1 ? "o" : "i"} di correzione`,
      });
    }
    return ok(next, { movements: res.value.created.length - corrections, corrections });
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
      message: "Il rapportino è stato approvato.",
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
    if (report.materials.some((m) => m.movementId)) throw new DomainError("Impossibile eliminare: il rapportino ha movimenti di magazzino collegati.");
    ensureEditable(db, report, ctx.user);
    const removedPhotoIds = db.photos.filter((p) => p.reportId === id).map((p) => p.id);
    let next: DemoDatabase = {
      ...db,
      dailyReports: db.dailyReports.filter((r) => r.id !== id),
      photos: db.photos.filter((p) => p.reportId !== id),
      // Le registrazioni degli operai tornano disponibili per un altro rapportino
      workEntries: db.workEntries.map((w) =>
        w.reportId === id ? { ...w, reportId: null, updatedAt: iso(ctx.now), reviews: [...w.reviews, { at: iso(ctx.now), userId: ctx.user.id, action: "scollegata_dal_rapportino" as const, note: report.number }] } : w,
      ),
    };
    next = addAudit(next, ctx, { action: "rapportino.eliminato", entityType: "daily_report", entityId: id, summary: `Eliminata la bozza ${report.number}` });
    return ok(next, { removedPhotoIds });
  });

/** Un rapportino incidente è visibile solo a titolare e autore. */
export function canSeeIncident(report: DailyReport, user: { id: ID; role: string }): boolean {
  return user.role === "admin" || report.authorId === user.id;
}
