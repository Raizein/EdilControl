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
import { normalizeIban, normalizeVat, vatError, vatKey } from "@/lib/validation/fiscal";
import { parseInput } from "@/lib/domain/parse";
import { formatCurrency } from "@/lib/utils/format";
import type { PhotoMeta } from "@/features/reports/service";
import type { ProductCategory } from "@/types/domain";

// ---------------------------------------------------------------------------
// Fornitori
// ---------------------------------------------------------------------------

/** Stati degli ordini ancora aperti: un fornitore con ordini aperti non si disattiva (come `set_supplier_active`, 0024). */
const OPEN_ORDER_STATUSES = new Set(["bozza", "inviato", "confermato", "parzialmente_consegnato"]);

/**
 * Regole comuni a creazione e modifica (stesse di `_sup_fields`, 0024): ragione sociale, codice e partita IVA univoci;
 * partita IVA controllata solo se nuova o cambiata (i valori già presenti, anche dimostrativi, restano); IBAN formale.
 */
function supplierValues(db: DemoDatabase, v: SupplierInput, exceptId: ID | null, oldVat: string | null) {
  const name = v.name.trim();
  const code = v.code.trim().toUpperCase();
  let vatNumber = v.vatNumber.trim();
  if (oldVat === null || vatKey(vatNumber) !== vatKey(oldVat)) {
    const err = vatError(vatNumber);
    if (err) throw new DomainError(`${err}.`);
    vatNumber = normalizeVat(vatNumber);
  }
  const others = db.suppliers.filter((s) => s.id !== exceptId);
  if (others.some((s) => s.name.trim().toLowerCase() === name.toLowerCase())) {
    throw new DomainError("Esiste già un fornitore con questa ragione sociale.");
  }
  if (code && others.some((s) => s.code && s.code.toUpperCase() === code)) {
    throw new DomainError(`Il codice ${code} è già usato da un altro fornitore.`);
  }
  if (vatNumber && others.some((s) => s.vatNumber && vatKey(s.vatNumber) === vatKey(vatNumber))) {
    throw new DomainError("Esiste già un fornitore con questa partita IVA.");
  }
  return {
    name,
    code,
    contactName: v.contactName.trim(),
    phone: v.phone.trim(),
    email: v.email.trim().toLowerCase(),
    address: v.address.trim(),
    city: v.city.trim(),
    vatNumber,
    categories: [...new Set(v.categories)] as ProductCategory[],
    paymentTerms: v.paymentTerms.trim(),
    iban: normalizeIban(v.iban),
    notes: v.notes.trim(),
  };
}

/** `operationKey` (UUID del modulo): usata solo in modalità Supabase per l'idempotenza (0024). */
export const createSupplier: Action<SupplierInput & { operationKey?: string }, ID> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "suppliers.manage");
    const v = parseInput(supplierSchema, input);
    const supplier: Supplier = {
      id: ctx.newId(),
      ...supplierValues(db, v, null, null),
      active: true,
      createdAt: iso(ctx.now),
      updatedAt: iso(ctx.now),
    };
    let next = { ...db, suppliers: [...db.suppliers, supplier] };
    next = addAudit(next, ctx, { action: "fornitore.creato", entityType: "supplier", entityId: supplier.id, summary: `Creato il fornitore ${supplier.name}` });
    return ok(next, supplier.id);
  });

export const updateSupplier: Action<{ id: ID; values: SupplierInput; operationKey?: string }> = (db, { id, values }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "suppliers.manage");
    const v = parseInput(supplierSchema, values);
    const current = findOrThrow(db.suppliers, id, "Fornitore");
    const fields = supplierValues(db, v, id, current.vatNumber);
    // Riservati non leggibili (null): restano come sono, mai azzerati per omissione.
    const paymentTerms = current.paymentTerms === null && fields.paymentTerms === "" ? null : fields.paymentTerms;
    const iban = current.iban === null && fields.iban === "" ? null : fields.iban;
    const changes = [
      ...(paymentTerms !== current.paymentTerms ? ["condizioni di pagamento modificate"] : []),
      ...(iban !== current.iban ? [`IBAN modificato (${iban ? `…${iban.slice(-4)}` : "nessuno"})`] : []),
    ];
    let next = { ...db, suppliers: replaceById(db.suppliers, { ...current, ...fields, paymentTerms, iban, updatedAt: iso(ctx.now) }) };
    next = addAudit(next, ctx, {
      action: "fornitore.modificato", entityType: "supplier", entityId: id,
      summary: `Aggiornato il fornitore ${fields.name}${changes.length ? `: ${changes.join(", ")}` : ""}`,
    });
    return ok(next, undefined);
  });

/** Disattiva o riattiva un fornitore (mai cancellato). Con ordini aperti non si disattiva. */
export const setSupplierActive: Action<{ id: ID; active: boolean; operationKey?: string }> = (db, { id, active }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "suppliers.manage");
    const current = findOrThrow(db.suppliers, id, "Fornitore");
    if (current.active === active) throw new DomainError("Nessun cambiamento.");
    if (!active) {
      const open = db.purchaseOrders.filter((o) => o.supplierId === id && OPEN_ORDER_STATUSES.has(o.status)).length;
      if (open > 0) throw new DomainError(`${current.name} ha ${open} ordini aperti: chiudili o annullali prima di disattivarlo.`);
    }
    let next = { ...db, suppliers: replaceById(db.suppliers, { ...current, active, updatedAt: iso(ctx.now) }) };
    next = addAudit(next, ctx, {
      action: active ? "fornitore.riattivato" : "fornitore.disattivato", entityType: "supplier", entityId: id,
      summary: `Fornitore ${current.name} ${active ? "riattivato" : "disattivato"}`,
    });
    return ok(next, undefined);
  });

// ---------------------------------------------------------------------------
// Mezzi e attrezzature
// ---------------------------------------------------------------------------

const VEHICLE_CATEGORIES = new Set(["veicoli", "mezzi_movimento_terra", "sollevamento"]);

/** «In uso» non si sceglie: deriva dalla commessa, come `register_assignment` (0020) e `_eq_fields` (0024). */
function derivedStatus(status: Equipment["status"], siteId: ID | null): Equipment["status"] {
  if (status === "disponibile" || status === "in_uso") return siteId ? "in_uso" : "disponibile";
  return status;
}

/** Motivo per cui il mezzo non si può disattivare (o cambiare tra mezzo e attrezzatura), oppure `null`. */
export function equipmentLinkError(db: DemoDatabase, eq: Equipment): string | null {
  if (eq.responsibleId || eq.siteId || eq.vehicleId) return `${eq.code} è assegnato a una persona, a una commessa o a un mezzo: prima riassegna o restituisci.`;
  if (db.equipment.some((x) => x.vehicleId === eq.id)) return `Su ${eq.code} ci sono attrezzature: prima riassegna o restituisci.`;
  if (db.warehouses.some((w) => w.equipmentId === eq.id && w.active)) {
    return `${eq.code} ha un magazzino-furgone aperto (materiale affidato): prima restituisci il materiale e chiudi il magazzino.`;
  }
  return null;
}

/** `operationKey` (UUID del modulo): usata solo in modalità Supabase per l'idempotenza (0024). */
export const createEquipment: Action<EquipmentInput & { operationKey?: string }, ID> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "equipment.manage");
    const v = parseInput(equipmentSchema, input);
    if (db.equipment.some((e) => e.code.toUpperCase() === v.code.toUpperCase())) throw new DomainError(`Codice ${v.code} già utilizzato.`);
    // Nasce in deposito, senza responsabile né mezzo: l'assegnazione si registra poi nel registro ASS (0020).
    const eq: Equipment = {
      id: ctx.newId(), ...v, status: derivedStatus(v.status, null), siteId: null, responsibleId: null, vehicleId: null,
      code: v.code.toUpperCase(), active: true, createdAt: iso(ctx.now), updatedAt: iso(ctx.now),
    };
    let next: DemoDatabase = { ...db, equipment: [...db.equipment, eq] };
    next = addAudit(next, ctx, { action: "attrezzatura.creata", entityType: "equipment", entityId: eq.id, summary: `Creata l'attrezzatura ${eq.code} – ${eq.name}` });
    return ok(next, eq.id);
  });

export const updateEquipment: Action<{ id: ID; values: EquipmentInput; operationKey?: string }> = (db, { id, values }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "equipment.manage");
    const v = parseInput(equipmentSchema, values);
    const current = findOrThrow(db.equipment, id, "Attrezzatura");
    if (!current.active) throw new DomainError(`${current.code} non è attivo: riattivalo prima di modificarlo.`);
    if (db.equipment.some((e) => e.id !== id && e.code.toUpperCase() === v.code.toUpperCase())) throw new DomainError(`Codice ${v.code} già utilizzato.`);
    const kindChanged = VEHICLE_CATEGORIES.has(v.category) !== VEHICLE_CATEGORIES.has(current.category)
      || (v.category !== current.category && current.category === "veicoli");
    if (kindChanged && equipmentLinkError(db, current)) {
      throw new DomainError("Categoria: il mezzo è assegnato o collegato a un furgone: prima riassegna o restituisci.");
    }
    // Responsabile, commessa e mezzo cambiano solo con una nuova assegnazione (registro ASS)
    let next = {
      ...db,
      equipment: replaceById(db.equipment, {
        ...current, ...v, status: derivedStatus(v.status, current.siteId), code: v.code.toUpperCase(),
        siteId: current.siteId, responsibleId: current.responsibleId, vehicleId: current.vehicleId, active: current.active, updatedAt: iso(ctx.now),
      }),
    };
    next = addAudit(next, ctx, { action: "attrezzatura.modificata", entityType: "equipment", entityId: id, summary: `Aggiornata l'attrezzatura ${v.code.toUpperCase()}` });
    return ok(next, undefined);
  });

/** Disattiva (dismette) o riattiva un mezzo; mai cancellato. Bloccato se assegnato o con un furgone aperto. */
export const setEquipmentActive: Action<{ id: ID; active: boolean; operationKey?: string }> = (db, { id, active }, ctx) =>
  guard(() => {
    assertCan(ctx.user, "equipment.manage");
    const current = findOrThrow(db.equipment, id, "Attrezzatura");
    if (current.active === active) throw new DomainError("Nessun cambiamento.");
    if (!active) {
      const err = equipmentLinkError(db, current);
      if (err) throw new DomainError(err);
    }
    let next = { ...db, equipment: replaceById(db.equipment, { ...current, active, updatedAt: iso(ctx.now) }) };
    next = addAudit(next, ctx, {
      action: active ? "attrezzatura.riattivata" : "attrezzatura.disattivata", entityType: "equipment", entityId: id,
      summary: `${current.code} – ${current.name} ${active ? "riattivato" : "disattivato"}`,
    });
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
