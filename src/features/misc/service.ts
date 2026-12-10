/**
 * Servizi di dominio per fornitori, attrezzature, documenti, costi, segnalazioni e notifiche.
 */
import type {
  DemoDatabase,
  DocumentRecord,
  Equipment,
  Expense,
  ID,
  PhotoRecord,
  SiteIssue,
  Supplier,
} from "@/types/domain";
import {
  documentSchema,
  equipmentSchema,
  expenseSchema,
  issueSchema,
  supplierSchema,
  type DocumentInput,
  type EquipmentInput,
  type ExpenseInput,
  type IssueInput,
  type SupplierInput,
} from "@/lib/validation/schemas";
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
  ok,
  replaceById,
  userName,
} from "@/lib/domain/core";
import { ISSUE_SEVERITY } from "@/config/labels";
import { parseInput } from "@/lib/domain/parse";
import { toISODate } from "@/lib/utils/dates";
import { formatCurrency } from "@/lib/utils/format";
import type { PhotoMeta } from "@/features/reports/service";
import type { ProductCategory } from "@/types/domain";

// ---------------------------------------------------------------------------
// Fornitori
// ---------------------------------------------------------------------------

export const createSupplier: Action<SupplierInput, ID> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "suppliers.manage");
    const v = parseInput(supplierSchema, input);
    if (db.suppliers.some((s) => s.name.trim().toLowerCase() === v.name.trim().toLowerCase())) {
      throw new DomainError("Esiste già un fornitore con questa ragione sociale.");
    }
    const supplier: Supplier = {
      id: ctx.newId(),
      ...v,
      categories: v.categories as ProductCategory[],
      active: true,
      createdAt: iso(ctx.now),
      updatedAt: iso(ctx.now),
    };
    let next = { ...db, suppliers: [...db.suppliers, supplier] };
    next = addAudit(next, ctx, { action: "fornitore.creato", entityType: "supplier", entityId: supplier.id, summary: `Creato il fornitore ${v.name}` });
    return ok(next, supplier.id);
  });

export const updateSupplier: Action<{ id: ID; values: SupplierInput; active?: boolean }> = (db, { id, values, active }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "suppliers.manage");
    const v = parseInput(supplierSchema, values);
    const current = findOrThrow(db.suppliers, id, "Fornitore");
    if (db.suppliers.some((s) => s.id !== id && s.name.trim().toLowerCase() === v.name.trim().toLowerCase())) {
      throw new DomainError("Esiste già un fornitore con questa ragione sociale.");
    }
    let next = {
      ...db,
      suppliers: replaceById(db.suppliers, {
        ...current,
        ...v,
        categories: v.categories as ProductCategory[],
        active: active ?? current.active,
        updatedAt: iso(ctx.now),
      }),
    };
    next = addAudit(next, ctx, { action: "fornitore.modificato", entityType: "supplier", entityId: id, summary: `Aggiornato il fornitore ${v.name}` });
    return ok(next, undefined);
  });

// ---------------------------------------------------------------------------
// Mezzi e attrezzature
// ---------------------------------------------------------------------------

export const createEquipment: Action<EquipmentInput, ID> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "equipment.manage");
    const v = parseInput(equipmentSchema, input);
    if (db.equipment.some((e) => e.code.toUpperCase() === v.code.toUpperCase())) throw new DomainError(`Codice ${v.code} già utilizzato.`);
    const eq: Equipment = { id: ctx.newId(), ...v, code: v.code.toUpperCase(), createdAt: iso(ctx.now), updatedAt: iso(ctx.now) };
    let next: DemoDatabase = { ...db, equipment: [...db.equipment, eq] };
    if (v.siteId) {
      next = {
        ...next,
        equipmentAssignments: [
          ...next.equipmentAssignments,
          { id: ctx.newId(), equipmentId: eq.id, siteId: v.siteId, responsibleId: v.responsibleId, startDate: toISODate(ctx.now), endDate: null, note: "Assegnazione iniziale", createdBy: ctx.user.id },
        ],
      };
    }
    next = addAudit(next, ctx, { action: "attrezzatura.creata", entityType: "equipment", entityId: eq.id, summary: `Creata l'attrezzatura ${eq.code} – ${eq.name}` });
    return ok(next, eq.id);
  });

export const updateEquipment: Action<{ id: ID; values: EquipmentInput }> = (db, { id, values }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "equipment.manage");
    const v = parseInput(equipmentSchema, values);
    const current = findOrThrow(db.equipment, id, "Attrezzatura");
    if (db.equipment.some((e) => e.id !== id && e.code.toUpperCase() === v.code.toUpperCase())) throw new DomainError(`Codice ${v.code} già utilizzato.`);
    // L'assegnazione cambia solo tramite "Assegna / trasferisci" per mantenere lo storico
    let next = {
      ...db,
      equipment: replaceById(db.equipment, { ...current, ...v, code: v.code.toUpperCase(), siteId: current.siteId, responsibleId: current.responsibleId, updatedAt: iso(ctx.now) }),
    };
    next = addAudit(next, ctx, { action: "attrezzatura.modificata", entityType: "equipment", entityId: id, summary: `Aggiornata l'attrezzatura ${v.code}` });
    return ok(next, undefined);
  });

export const assignEquipment: Action<{ id: ID; siteId: ID | null; responsibleId: ID | null; note: string }> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "equipment.manage");
    const eq = findOrThrow(db.equipment, input.id, "Attrezzatura");
    if (input.siteId) {
      const site = findOrThrow(db.sites, input.siteId, "Cantiere");
      if (site.status === "archiviato" || site.status === "completato") throw new DomainError("Il cantiere è completato o archiviato: non puoi assegnargli mezzi o attrezzature.");
      if (eq.status === "fuori_servizio" || eq.status === "manutenzione") throw new DomainError("Il mezzo non è disponibile: è in manutenzione o fuori servizio.");
    }
    const today = toISODate(ctx.now);
    const assignments = db.equipmentAssignments.map((a) => (a.equipmentId === eq.id && a.endDate === null ? { ...a, endDate: today } : a));
    if (input.siteId) {
      assignments.push({ id: ctx.newId(), equipmentId: eq.id, siteId: input.siteId, responsibleId: input.responsibleId, startDate: today, endDate: null, note: input.note, createdBy: ctx.user.id });
    }
    const status = input.siteId ? "in_uso" : eq.status === "in_uso" ? "disponibile" : eq.status;
    let next: DemoDatabase = {
      ...db,
      equipmentAssignments: assignments,
      equipment: replaceById(db.equipment, { ...eq, siteId: input.siteId, responsibleId: input.responsibleId, status, updatedAt: iso(ctx.now) }),
    };
    const siteName = db.sites.find((s) => s.id === input.siteId)?.name ?? "magazzino";
    next = addAudit(next, ctx, { action: "attrezzatura.assegnata", entityType: "equipment", entityId: eq.id, summary: `Trasferimento: ${eq.code} → ${siteName}` });
    return ok(next, undefined);
  });

// ---------------------------------------------------------------------------
// Documenti
// ---------------------------------------------------------------------------

export const createDocument: Action<{ values: DocumentInput; file: { id: ID; fileName: string; mimeType: string; sizeBytes: number } }, ID> = (
  db,
  { values, file },
  ctx,
) =>
  guard(() => {
    assertCan(ctx.user, "documents.manage");
    const v = parseInput(documentSchema, values);
    if (v.siteId) findOrThrow(db.sites, v.siteId, "Cantiere");
    if (file.sizeBytes <= 0) throw new DomainError("Il file selezionato è vuoto.");
    if (file.sizeBytes > 10 * 1024 * 1024) throw new DomainError("Il file supera i 10 MB consentiti nella demo.");
    if (db.documents.some((d) => d.id === file.id)) throw new DomainError("Documento già caricato.");
    const doc: DocumentRecord = {
      id: file.id,
      ...v,
      authorId: ctx.user.id,
      fileName: file.fileName,
      mimeType: file.mimeType || "application/octet-stream",
      sizeBytes: file.sizeBytes,
      storage: "indexeddb",
      createdAt: iso(ctx.now),
      updatedAt: iso(ctx.now),
      deletedAt: null,
    };
    let next = { ...db, documents: [...db.documents, doc] };
    next = addAudit(next, ctx, { action: "documento.caricato", entityType: "document", entityId: doc.id, summary: `Caricato il documento «${v.name}»` });
    return ok(next, doc.id);
  });

export const updateDocument: Action<{ id: ID; values: DocumentInput }> = (db, { id, values }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "documents.manage");
    const v = parseInput(documentSchema, values);
    const current = findOrThrow(db.documents, id, "Documento");
    if (current.deletedAt) throw new DomainError("Il documento è stato eliminato.");
    if (v.siteId) findOrThrow(db.sites, v.siteId, "Cantiere");
    let next = { ...db, documents: replaceById(db.documents, { ...current, ...v, updatedAt: iso(ctx.now) }) };
    next = addAudit(next, ctx, { action: "documento.modificato", entityType: "document", entityId: id, summary: `Aggiornato il documento «${v.name}»` });
    return ok(next, undefined);
  });

/** Eliminazione logica (soft delete): il record resta per l'audit, il file viene rimosso. */
export const deleteDocument: Action<{ id: ID }> = (db, { id }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "documents.manage");
    const current = findOrThrow(db.documents, id, "Documento");
    if (current.deletedAt) throw new DomainError("Il documento è già stato eliminato.");
    let next = { ...db, documents: replaceById(db.documents, { ...current, deletedAt: iso(ctx.now), updatedAt: iso(ctx.now) }) };
    next = addAudit(next, ctx, { action: "documento.eliminato", entityType: "document", entityId: id, summary: `Eliminato il documento «${current.name}»` });
    return ok(next, undefined);
  });

// ---------------------------------------------------------------------------
// Costi
// ---------------------------------------------------------------------------

export const createExpense: Action<ExpenseInput, ID> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "costs.manage");
    const v = parseInput(expenseSchema, input);
    findOrThrow(db.sites, v.siteId, "Cantiere");
    const expense: Expense = { id: ctx.newId(), ...v, createdBy: ctx.user.id, createdAt: iso(ctx.now) };
    let next = { ...db, expenses: [...db.expenses, expense] };
    next = addAudit(next, ctx, { action: "costo.registrato", entityType: "expense", entityId: expense.id, summary: `Registrato il costo «${v.description}» (${formatCurrency(v.amount)})` });
    return ok(next, expense.id);
  });

export const deleteExpense: Action<{ id: ID }> = (db, { id }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "costs.manage");
    const current = findOrThrow(db.expenses, id, "Costo");
    let next = { ...db, expenses: db.expenses.filter((x) => x.id !== id) };
    next = addAudit(next, ctx, { action: "costo.eliminato", entityType: "expense", entityId: id, summary: `Eliminato il costo «${current.description}»` });
    return ok(next, undefined);
  });

// ---------------------------------------------------------------------------
// Segnalazioni
// ---------------------------------------------------------------------------

export const createIssue: Action<{ values: IssueInput; photos: PhotoMeta[] }, ID> = (db, { values, photos }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "issues.create");
    const v = parseInput(issueSchema, values);
    assertSiteAccess(db, ctx.user, v.siteId);
    const site = findOrThrow(db.sites, v.siteId, "Cantiere");
    if (photos.length && !["admin", "capocantiere", "operaio"].includes(ctx.user.role)) throw new DomainError("Il tuo ruolo non può aggiungere foto.");
    const issue: SiteIssue = {
      id: ctx.newId(),
      siteId: v.siteId,
      title: v.title,
      description: v.description,
      severity: v.severity,
      status: "aperta",
      reportedBy: ctx.user.id,
      reportId: null,
      photoIds: photos.map((p) => p.id),
      createdAt: iso(ctx.now),
      resolvedAt: null,
      resolvedBy: null,
      resolutionNote: "",
    };
    const photoRecords: PhotoRecord[] = photos.map((p) => ({
      id: p.id,
      siteId: v.siteId,
      reportId: null,
      issueId: issue.id,
      caption: p.caption || v.title,
      fileName: p.fileName,
      sizeBytes: p.sizeBytes,
      width: p.width,
      height: p.height,
      storage: "indexeddb",
      uploadedBy: ctx.user.id,
      takenAt: p.takenAt,
      createdAt: iso(ctx.now),
    }));
    let next: DemoDatabase = { ...db, issues: [...db.issues, issue], photos: [...db.photos, ...photoRecords] };
    next = addNotification(next, ctx, {
      type: "segnalazione",
      title: `Segnalazione: ${v.title}`,
      message: `${site.name} · gravità ${ISSUE_SEVERITY[v.severity].label.toLowerCase()} · da ${userName(db, ctx.user.id)}`,
      href: `/cantieri/${site.id}?tab=panoramica`,
      audience: ["admin", "capocantiere"],
      siteId: site.id,
    });
    next = addAudit(next, ctx, { action: "segnalazione.creata", entityType: "site_issue", entityId: issue.id, summary: `Aperta segnalazione: ${v.title}` });
    return ok(next, issue.id);
  });

export const resolveIssue: Action<{ id: ID; note: string }> = (db, { id, note }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "issues.resolve");
    const issue = findOrThrow(db.issues, id, "Segnalazione");
    assertSiteAccess(db, ctx.user, issue.siteId);
    if (issue.status === "risolta") throw new DomainError("La segnalazione è già risolta.");
    if (note.trim().length < 3) throw new DomainError("Descrivi brevemente come è stata risolta (almeno 3 caratteri).");
    let next = {
      ...db,
      issues: replaceById(db.issues, { ...issue, status: "risolta" as const, resolvedAt: iso(ctx.now), resolvedBy: ctx.user.id, resolutionNote: note.trim() }),
    };
    next = addAudit(next, ctx, { action: "segnalazione.risolta", entityType: "site_issue", entityId: id, summary: `Risolta segnalazione: ${issue.title}` });
    return ok(next, undefined);
  });

// ---------------------------------------------------------------------------
// Notifiche
// ---------------------------------------------------------------------------

export const markNotificationsRead: Action<{ ids: ID[] }> = (db, { ids }, ctx) =>
  ok(
    {
      ...db,
      notifications: db.notifications.map((n) =>
        ids.includes(n.id) && !n.readBy.includes(ctx.user.id) ? { ...n, readBy: [...n.readBy, ctx.user.id] } : n,
      ),
    },
    undefined,
  );
