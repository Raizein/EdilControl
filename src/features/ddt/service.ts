/**
 * Documenti di trasporto (0025), versione demo e validazione locale.
 *
 * Stesse regole delle funzioni server (`supabase/migrations/20261217000025_ddt.sql`):
 * - solo il titolare (`ddt.manage`; dati dell'azienda: `settings.manage`);
 * - numero dei DDT in uscita all'emissione: 1, 2, 3… per serie e anno di Roma, nessun buco (il contatore si
 *   incrementa solo se tutto riesce), l'annullato tiene il numero; data = giorno di emissione a Roma;
 * - DDT generico: non modifica il magazzino, serve la conferma esplicita;
 * - reso: scarico con `registerStockOperation` (reso_fornitore) + DDT numerato collegato all'arrivo; per riga al
 *   massimo ricevuto − già reso;
 * - annullamento del reso = «merce non partita»: rettifica in aumento registrata, nota di credito «non dovuta».
 * In modalità Supabase queste azioni girano solo come validazione: scrive il server (`remote-commands.ts`).
 */
import type { DdtDocument, DdtDraftLine, DdtLine, DdtParty, DdtReturnReason, DemoDatabase, ID } from "@/types/domain";
import { type Action, type ActionContext, DomainError, addAudit, assertCan, findOrThrow, guard, iso, ok } from "@/lib/domain/core";
import { receiveOrder } from "@/features/procurement/orders";
import { registerStockOperation } from "@/features/inventory/operations";
import {
  DDT_SERIES,
  companyParty,
  taxIdFrom,
  TAX_ID_LABEL,
  TAX_ID_MAX,
  ddtList,
  formatDdtRef,
  formatDocDate,
  incomingOfDelivery,
  normSupplierNumber,
  returnableOf,
  romeDate,
} from "@/features/ddt/format";

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

/** Campi del modulo comuni (mittente, destinatario, trasporto, note, rif. commessa). */
export interface DdtFormFields {
  sender: DdtParty;
  recipient: DdtParty;
  causale: string;
  transportBy: string;
  carrier: string;
  goodsAppearance: string;
  packages: number | null;
  weightKg: number | null;
  port: string;
  transportStartDate: string | null;
  transportStartTime: string | null;
  notes: string;
  siteId: ID | null;
  jobRef: string;
}

export interface CompanyProfileInput {
  legalName: string;
  vatNumber: string;
  fiscalCode: string;
  legalAddress: string;
  operatingAddress: string;
  phone: string;
  email: string;
  logoPath: string | null;
  operationKey: string;
}

export interface ReceiveWithDdtInput {
  id: ID;
  warehouseId: ID;
  ddtNumber: string;
  ddtDate: string;
  attachmentPath: string | null;
  lines: { itemId: ID; quantity: number }[];
  note: string;
  operationKey: string;
}

export interface RegisterIncomingInput {
  deliveryId: ID;
  ddtNumber: string;
  ddtDate: string;
  attachmentPath: string | null;
  operationKey: string;
}

export interface SaveDraftInput extends DdtFormFields {
  id: ID;
  lines: DdtDraftLine[];
  operationKey: string;
}

export interface ReturnInput extends Omit<DdtFormFields, "causale"> {
  originalDdtId: ID;
  lines: { originalLineId: ID; quantity: number }[];
  returnReason: DdtReturnReason | "";
  returnReasonText: string;
  operationKey: string;
}

export interface DdtResult {
  id: ID;
  number: number | null;
  year: number | null;
  docDate: string | null;
  duplicate: boolean;
}

// ---------------------------------------------------------------------------
// Aiuti
// ---------------------------------------------------------------------------

const MAX = { name: 150, address: 250, place: 250, causale: 100, transportBy: 60, carrier: 250, goods: 100, port: 60, notes: 1000, jobRef: 150 };

function text(v: string | null | undefined, label: string, max: number): string {
  const t = (v ?? "").trim();
  if (t.length > max) throw new DomainError(`${label}: al massimo ${max} caratteri.`);
  return t;
}

function taxId(v: string | null | undefined, who: "Mittente" | "Destinatario"): string {
  const t = (v ?? "").trim();
  if (t.length > TAX_ID_MAX) throw new DomainError(`${who}: ${TAX_ID_LABEL} al massimo ${TAX_ID_MAX} caratteri.`);
  if (!/^[A-Z0-9]*$/.test(t)) throw new DomainError(`${who}: ${TAX_ID_LABEL} solo lettere maiuscole e cifre, senza spazi.`);
  return t;
}

function cleanParty(p: DdtParty, who: "Mittente" | "Destinatario"): DdtParty {
  return {
    name: text(p.name, `${who}: ragione sociale`, MAX.name),
    address: text(p.address, `${who}: indirizzo`, MAX.address),
    vat: taxId(p.vat, who),
    place: text(p.place, who === "Mittente" ? "Luogo di carico" : "Luogo di destinazione", MAX.place),
  };
}

export function cleanFields(db: DemoDatabase, f: DdtFormFields): DdtFormFields {
  if (f.siteId && !db.sites.some((s) => s.id === f.siteId && !s.deletedAt)) throw new DomainError("Cantiere non valido: scegline uno dall'elenco.");
  if (f.packages !== null && (!Number.isInteger(f.packages) || f.packages < 0 || f.packages > 99999)) {
    throw new DomainError("Numero totale colli: inserisci un numero intero.");
  }
  if (f.weightKg !== null && (!Number.isFinite(f.weightKg) || f.weightKg < 0)) throw new DomainError("Peso: inserisci un numero.");
  if (f.transportStartTime && !/^\d{2}:\d{2}(:\d{2})?$/.test(f.transportStartTime)) throw new DomainError("Ora di inizio trasporto non valida.");
  if (f.transportStartDate && !/^\d{4}-\d{2}-\d{2}$/.test(f.transportStartDate)) throw new DomainError("Data di inizio trasporto non valida.");
  return {
    sender: cleanParty(f.sender, "Mittente"),
    recipient: cleanParty(f.recipient, "Destinatario"),
    causale: text(f.causale, "Causale del trasporto", MAX.causale),
    transportBy: text(f.transportBy, "Trasporto a cura di", MAX.transportBy),
    carrier: text(f.carrier, "Dati del vettore", MAX.carrier),
    goodsAppearance: text(f.goodsAppearance, "Aspetto esteriore dei beni", MAX.goods),
    packages: f.packages,
    weightKg: f.weightKg === null ? null : Math.round(f.weightKg * 1000) / 1000,
    port: text(f.port, "Porto", MAX.port),
    transportStartDate: f.transportStartDate || null,
    transportStartTime: f.transportStartTime || null,
    notes: text(f.notes, "Note", MAX.notes),
    siteId: f.siteId || null,
    jobRef: text(f.jobRef, "Rif. commessa", MAX.jobRef),
  };
}

/** Mittente e destinatario obbligatori all'emissione (stesso messaggio di `_ddt_require_parties`). */
export function partiesError(f: Pick<DdtFormFields, "sender" | "recipient">): string | null {
  if (!f.sender.name.trim() || !f.sender.address.trim()) return "Indica ragione sociale e indirizzo del mittente.";
  if (!f.recipient.name.trim() || !f.recipient.address.trim()) return "Indica ragione sociale e indirizzo del destinatario.";
  return null;
}

function requireParties(f: Pick<DdtFormFields, "sender" | "recipient">) {
  const e = partiesError(f);
  if (e) throw new DomainError(e);
}

/** Idempotenza della demo: stessa chiave e stesso contenuto = stesso risultato; contenuto diverso = errore. */
export function ddtReplay(db: DemoDatabase, key: string, kind: string, hash: string): ID | null {
  const r = db.ddtOperations?.[key];
  if (!r) return null;
  if (r.kind !== kind || r.hash !== hash) throw new DomainError("Questa operazione risulta già registrata con dati diversi: nulla è stato modificato.");
  return r.id;
}
export function ddtRecord(db: DemoDatabase, key: string, kind: string, hash: string, id: ID): DemoDatabase {
  return { ...db, ddtOperations: { ...(db.ddtOperations ?? {}), [key]: { kind, hash, id } } };
}
export function ddtHash(input: object): string {
  const { operationKey: _k, ...rest } = input as Record<string, unknown>;
  void _k;
  return JSON.stringify(rest);
}

export function ddtResult(db: DemoDatabase, id: ID, duplicate: boolean): DdtResult {
  const d = ddtList(db).find((x) => x.id === id);
  return { id, number: d?.number ?? null, year: d?.year ?? null, docDate: d?.docDate ?? null, duplicate };
}

export function ddtPut(db: DemoDatabase, doc: DdtDocument): DemoDatabase {
  const list = ddtList(db);
  return { ...db, ddtDocuments: list.some((d) => d.id === doc.id) ? list.map((d) => (d.id === doc.id ? doc : d)) : [doc, ...list] };
}

/** Numero all'emissione: contatore per serie e anno di Roma. Restituisce lo stato col contatore incrementato. */
export function takeDdtNumber(db: DemoDatabase, now: Date, series = DDT_SERIES): [DemoDatabase, { year: number; number: number; date: string }] {
  const date = romeDate(now);
  const year = Number(date.slice(0, 4));
  const key = `ddt:${series}:${year}`;
  const number = (db.counters[key] ?? 0) + 1;
  return [{ ...db, counters: { ...db.counters, [key]: number } }, { year, number, date }];
}

export function newDdtBase(ctx: ActionContext, id: ID): Omit<DdtDocument, "direction" | "kind" | "status" | "sender" | "recipient"> {
  const now = iso(ctx.now);
  return {
    id, series: DDT_SERIES, year: null, number: null, supplierNumber: "", docDate: null, causale: "", returnReason: null, returnReasonText: "",
    transportBy: "", carrier: "", goodsAppearance: "", packages: null, weightKg: null, port: "", transportStartDate: null, transportStartTime: null,
    notes: "", siteId: null, jobRef: "", supplierId: null, originalDdtId: null, purchaseOrderId: null, deliveryId: null, warehouseId: null,
    operationId: null, attachmentPath: null, draftLines: [], lines: [], creditNote: null, cancelReason: "", cancelOperationId: null,
    issuedAt: null, issuedBy: null, cancelledAt: null, cancelledBy: null, createdBy: ctx.user.id, createdAt: now, updatedAt: now,
  };
}

function checkAttachment(db: DemoDatabase, path: string | null): string | null {
  if (!path) return null;
  const ok = new RegExp(`^${db.organization.id}/ddt/\\d{4}/[0-9a-f-]{36}\\.(pdf|jpg|jpeg|png|webp)$`, "i").test(path);
  if (!ok) throw new DomainError("Allegato non valido: carica di nuovo il file.");
  return path;
}

function checkSupplierDate(date: string, now: Date): string {
  if (!date) throw new DomainError("Indica la data del DDT del fornitore.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new DomainError("Data del DDT del fornitore non valida.");
  if (date > romeDate(now)) throw new DomainError("La data del DDT del fornitore non può essere nel futuro.");
  if (date < "2000-01-01") throw new DomainError("Data del DDT del fornitore non valida.");
  return date;
}

/** Crea il DDT in entrata di un ricevimento (stesse regole di `_ddt_create_incoming`). */
function createIncoming(db: DemoDatabase, ctx: ActionContext, deliveryId: ID, number: string, date: string, attachment: string | null): [DemoDatabase, ID] {
  const n = number.trim();
  if (!n) throw new DomainError("Indica il numero del DDT del fornitore.");
  if (n.length > 40) throw new DomainError("Numero del DDT: al massimo 40 caratteri.");
  checkSupplierDate(date, ctx.now);
  const order = db.purchaseOrders.find((o) => o.deliveries.some((d) => d.id === deliveryId));
  const delivery = order?.deliveries.find((d) => d.id === deliveryId);
  if (!order || !delivery) throw new DomainError("Ricevimento non trovato.");
  if (incomingOfDelivery(db, deliveryId)) throw new DomainError("Questo ricevimento ha già un DDT registrato.");
  const supplier = db.suppliers.find((s) => s.id === order.supplierId);
  const year = Number(date.slice(0, 4));
  const norm = normSupplierNumber(n);
  const dup = ddtList(db).find(
    (d) => d.direction === "entrata" && d.status !== "annullato" && d.supplierId === order.supplierId && d.year === year && normSupplierNumber(d.supplierNumber) === norm,
  );
  if (dup) throw new DomainError(`Il DDT n. ${dup.supplierNumber} del ${formatDocDate(dup.docDate)} di ${supplier?.name ?? "questo fornitore"} è già registrato.`);
  const co = companyParty(db.organization);
  const lines: DdtLine[] = delivery.lines.map((l, i) => {
    const item = order.items.find((it) => it.id === l.itemId);
    const p = item ? db.products.find((x) => x.id === item.productId) : undefined;
    return { id: ctx.newId(), position: i + 1, productId: p?.id ?? null, code: p?.sku ?? "", description: p?.name ?? "Articolo", quantity: l.quantity, unit: p?.unit ?? "", originalLineId: null, deliveryItemId: l.itemId };
  });
  if (lines.length === 0) throw new DomainError("Il ricevimento non ha righe.");
  const id = ctx.newId();
  const doc: DdtDocument = {
    ...newDdtBase(ctx, id),
    direction: "entrata", kind: "entrata", status: "emesso", year, supplierNumber: n, docDate: date,
    sender: { name: supplier?.name ?? "", address: [supplier?.address, supplier?.city].map((x) => x?.trim()).filter(Boolean).join(", "), vat: taxIdFrom(supplier?.vatNumber), place: "" },
    recipient: co,
    supplierId: order.supplierId, purchaseOrderId: order.id, deliveryId, warehouseId: delivery.warehouseId, attachmentPath: attachment,
    lines, issuedAt: iso(ctx.now), issuedBy: ctx.user.id,
  };
  return [ddtPut(db, doc), id];
}

// ---------------------------------------------------------------------------
// Azioni
// ---------------------------------------------------------------------------

/** Dati dell'azienda (Impostazioni › Azienda, solo titolare). */
export const updateCompanyProfile: Action<CompanyProfileInput, { duplicate: boolean }> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "settings.manage");
    const hash = ddtHash(input);
    if (ddtReplay(db, input.operationKey, "company_profile", hash)) return ok(db, { duplicate: true as boolean }, { duplicate: true });
    const legalName = text(input.legalName, "Ragione sociale", 150);
    if (!legalName) throw new DomainError("Ragione sociale: campo obbligatorio.");
    const email = text(input.email, "E-mail", 120);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new DomainError("E-mail non valida.");
    if (input.logoPath && !new RegExp(`^${db.organization.id}/azienda/logo-[0-9a-f-]{36}\\.(png|jpg|jpeg|webp)$`, "i").test(input.logoPath)) {
      throw new DomainError("Logo non valido: caricalo di nuovo.");
    }
    let next: DemoDatabase = {
      ...db,
      organization: {
        ...db.organization,
        legalName,
        vatNumber: text(input.vatNumber, "P.IVA", 30),
        fiscalCode: text(input.fiscalCode, "Codice fiscale", 20).toUpperCase(),
        legalAddress: text(input.legalAddress, "Sede legale", 250),
        operatingAddress: text(input.operatingAddress, "Sede operativa", 250),
        phone: text(input.phone, "Telefono", 40),
        email,
        logoPath: input.logoPath || null,
      },
    };
    next = ddtRecord(next, input.operationKey, "company_profile", hash, db.organization.id);
    next = addAudit(next, ctx, { action: "azienda.dati", entityType: "organization", entityId: db.organization.id, summary: "Dati dell'azienda aggiornati" });
    return ok(next, { duplicate: false });
  });

/** Ricevimento merce con il DDT del fornitore (numero e data obbligatori, allegato facoltativo). */
export const receiveOrderWithDdt: Action<ReceiveWithDdtInput, DdtResult & { movements: number }> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "ddt.manage");
    const hash = ddtHash(input);
    const prev = ddtReplay(db, input.operationKey, "ddt_receive", hash);
    if (prev) return ok(db, { ...ddtResult(db, prev, true), movements: 0 }, { duplicate: true });
    if (!input.ddtNumber.trim()) throw new DomainError("Indica il numero del DDT del fornitore.");
    checkSupplierDate(input.ddtDate, ctx.now);
    const attachment = checkAttachment(db, input.attachmentPath);
    const received = receiveOrder(db, { id: input.id, warehouseId: input.warehouseId, ddtNumber: input.ddtNumber, lines: input.lines, note: input.note, operationKey: input.operationKey }, ctx);
    if (!received.ok) return received;
    if (received.value.duplicate) throw new DomainError("Ricevimento già registrato senza DDT: registra il DDT dall'elenco «DDT non registrato».");
    // Nella demo l'id del ricevimento è la chiave del modulo.
    const [withDdt, id] = createIncoming(received.db, ctx, input.operationKey, input.ddtNumber, input.ddtDate, attachment);
    let next = ddtRecord(withDdt, input.operationKey, "ddt_receive", hash, id);
    next = addAudit(next, ctx, { action: "ddt.registrato", entityType: "ddt", entityId: id, summary: `DDT del fornitore n. ${input.ddtNumber.trim()} del ${formatDocDate(input.ddtDate)} registrato con il ricevimento` });
    return ok(next, { ...ddtResult(next, id, false), movements: received.value.movements });
  });

/** DDT del fornitore per un ricevimento già registrato («DDT non registrato»). */
export const registerIncomingDdt: Action<RegisterIncomingInput, DdtResult> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "ddt.manage");
    const hash = ddtHash(input);
    const prev = ddtReplay(db, input.operationKey, "ddt_incoming", hash);
    if (prev) return ok(db, ddtResult(db, prev, true), { duplicate: true });
    const [withDdt, id] = createIncoming(db, ctx, input.deliveryId, input.ddtNumber, input.ddtDate, checkAttachment(db, input.attachmentPath));
    let next = ddtRecord(withDdt, input.operationKey, "ddt_incoming", hash, id);
    next = addAudit(next, ctx, { action: "ddt.registrato", entityType: "ddt", entityId: id, summary: `DDT del fornitore n. ${input.ddtNumber.trim()} registrato per un ricevimento esistente` });
    return ok(next, ddtResult(next, id, false));
  });

/** Allegato del DDT del fornitore aggiunto dopo (una volta sola). */
export const setDdtAttachment: Action<{ id: ID; attachmentPath: string; operationKey: string }, DdtResult> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "ddt.manage");
    const hash = ddtHash(input);
    const prev = ddtReplay(db, input.operationKey, "ddt_attachment", hash);
    if (prev) return ok(db, ddtResult(db, prev, true), { duplicate: true });
    const d = findOrThrow(ddtList(db), input.id, "DDT");
    if (d.direction !== "entrata" || d.status !== "emesso") throw new DomainError("L'allegato si aggiunge solo al DDT del fornitore registrato.");
    if (d.attachmentPath) throw new DomainError("Il DDT ha già un allegato.");
    const path = checkAttachment(db, input.attachmentPath);
    if (!path) throw new DomainError("Scegli il file da allegare.");
    let next = ddtPut(db, { ...d, attachmentPath: path, updatedAt: iso(ctx.now) });
    next = ddtRecord(next, input.operationKey, "ddt_attachment", hash, d.id);
    next = addAudit(next, ctx, { action: "ddt.allegato", entityType: "ddt", entityId: d.id, summary: `Allegato aggiunto al DDT del fornitore n. ${d.supplierNumber}` });
    return ok(next, ddtResult(next, d.id, false));
  });

/** Bozza di DDT in uscita generico (si modifica finché non viene emessa). */
export const saveDdtDraft: Action<SaveDraftInput, DdtResult> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "ddt.manage");
    const hash = ddtHash(input);
    const prev = ddtReplay(db, input.operationKey, "ddt_draft", hash);
    if (prev) return ok(db, ddtResult(db, prev, true), { duplicate: true });
    const f = cleanFields(db, input);
    if (input.lines.length > 200) throw new DomainError("Al massimo 200 righe per DDT.");
    const lines: DdtDraftLine[] = input.lines.map((l, i) => {
      if (!l.description.trim()) throw new DomainError(`Riga ${i + 1}: scrivi la descrizione dei beni.`);
      if (!(l.quantity > 0)) throw new DomainError(`Riga ${i + 1}: la quantità deve essere un numero maggiore di zero.`);
      if (Math.round(l.quantity * 1000) / 1000 !== l.quantity) throw new DomainError(`Riga ${i + 1}: la quantità ammette al massimo 3 decimali.`);
      if (l.productId && !db.products.some((p) => p.id === l.productId)) throw new DomainError(`Riga ${i + 1}: articolo non trovato.`);
      return {
        productId: l.productId || null,
        code: text(l.code, `Riga ${i + 1}: codice`, 60),
        description: text(l.description, `Riga ${i + 1}: descrizione`, 300),
        quantity: l.quantity,
        unit: text(l.unit, `Riga ${i + 1}: unità di misura`, 20),
      };
    });
    const existing = ddtList(db).find((d) => d.id === input.id);
    if (existing && (existing.status !== "bozza" || existing.kind !== "generico")) throw new DomainError("Il DDT è già emesso o annullato: non si modifica.");
    const doc: DdtDocument = {
      ...(existing ?? { ...newDdtBase(ctx, input.id), direction: "uscita" as const, kind: "generico" as const, status: "bozza" as const }),
      ...f,
      draftLines: lines,
      updatedAt: iso(ctx.now),
    };
    let next = ddtPut(db, doc);
    next = ddtRecord(next, input.operationKey, "ddt_draft", hash, input.id);
    next = addAudit(next, ctx, { action: "ddt.bozza", entityType: "ddt", entityId: input.id, summary: "Bozza di DDT salvata" });
    return ok(next, ddtResult(next, input.id, false));
  });

/** Emissione di una bozza generica: numero, data, testi definitivi. Non modifica il magazzino (conferma esplicita). */
export const issueDdt: Action<{ id: ID; confirmNoStock: boolean; operationKey: string }, DdtResult> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "ddt.manage");
    const hash = ddtHash(input);
    const prev = ddtReplay(db, input.operationKey, "ddt_issue", hash);
    if (prev) return ok(db, ddtResult(db, prev, true), { duplicate: true });
    const d = findOrThrow(ddtList(db), input.id, "DDT");
    if (d.status !== "bozza") throw new DomainError("Il DDT è già emesso o annullato.");
    if (d.kind !== "generico") throw new DomainError("Questo DDT si emette dal suo percorso (reso al fornitore).");
    if (input.confirmNoStock !== true) throw new DomainError("Conferma che questo DDT non modifica il magazzino.");
    requireParties(d);
    if (!d.causale.trim()) throw new DomainError("Indica la causale del trasporto.");
    if (d.draftLines.length === 0) throw new DomainError("Aggiungi almeno una riga.");
    const [counted, n] = takeDdtNumber(db, ctx.now, d.series);
    const lines: DdtLine[] = d.draftLines.map((l, i) => ({ id: ctx.newId(), position: i + 1, ...l, originalLineId: null, deliveryItemId: null }));
    let next = ddtPut(counted, { ...d, status: "emesso", year: n.year, number: n.number, docDate: n.date, issuedAt: iso(ctx.now), issuedBy: ctx.user.id, draftLines: [], lines, updatedAt: iso(ctx.now) });
    next = ddtRecord(next, input.operationKey, "ddt_issue", hash, d.id);
    next = addAudit(next, ctx, { action: "ddt.emesso", entityType: "ddt", entityId: d.id, summary: `DDT ${n.number} del ${formatDocDate(n.date)} emesso (non modifica il magazzino)` });
    return ok(next, ddtResult(next, d.id, false));
  });

/** Reso al fornitore: scarico della giacenza + DDT in uscita numerato collegato a quello di arrivo. */
export const returnToSupplier: Action<ReturnInput, DdtResult> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "ddt.manage");
    const hash = ddtHash(input);
    const prev = ddtReplay(db, input.operationKey, "ddt_return", hash);
    if (prev) return ok(db, ddtResult(db, prev, true), { duplicate: true });
    const original = findOrThrow(ddtList(db), input.originalDdtId, "DDT di arrivo");
    if (original.direction !== "entrata" || original.status !== "emesso") throw new DomainError("Il reso parte da un DDT del fornitore registrato e non annullato.");
    if (!original.warehouseId || !original.supplierId) throw new DomainError("DDT di arrivo senza magazzino o fornitore.");
    if (!input.returnReason) throw new DomainError("Indica il motivo del reso (difettoso, non conforme, eccedenza, altro).");
    const reasonText = text(input.returnReasonText, "Motivo del reso", 300);
    if (input.returnReason === "altro" && reasonText.length < 3) throw new DomainError("Motivo «altro»: descrivi il motivo del reso.");
    const f = cleanFields(db, { ...input, causale: "Reso a fornitore" });
    requireParties(f);
    const picked = input.lines.filter((l) => l.quantity > 0);
    if (picked.length === 0) throw new DomainError("Indica almeno una quantità da restituire.");
    if (new Set(picked.map((l) => l.originalLineId)).size !== picked.length) throw new DomainError("Una riga compare due volte.");
    const rows = picked.map((l) => {
      const ol = original.lines.find((x) => x.id === l.originalLineId);
      if (!ol) throw new DomainError("Riga non appartenente al DDT di arrivo.");
      if (!ol.productId) throw new DomainError(`${ol.description}: riga senza articolo, non restituibile.`);
      const max = returnableOf(db, original, ol);
      if (l.quantity > max) {
        throw new DomainError(`${ol.description}: puoi restituire al massimo ${String(max).replace(".", ",")} ${ol.unit} (ricevuto ${String(ol.quantity).replace(".", ",")}).`);
      }
      return { ol, quantity: l.quantity };
    });
    const id = ctx.newId();
    const [counted, n] = takeDdtNumber(db, ctx.now);
    const ref = `DDT ${n.number}/${n.year}`;
    const reasonLabel = input.returnReason === "altro" ? reasonText : input.returnReason.replace("_", " ");
    const byProduct = new Map<ID, number>();
    for (const r of rows) byProduct.set(r.ol.productId!, Math.round(((byProduct.get(r.ol.productId!) ?? 0) + r.quantity) * 1000) / 1000);
    const op = registerStockOperation(
      counted,
      {
        values: {
          kind: "reso_fornitore", fromWarehouseId: original.warehouseId, toWarehouseId: null, siteId: null, supplierId: original.supplierId,
          employeeId: null, adjustment: null, note: "", reason: `Reso a fornitore (${reasonLabel}) – ${ref}`.slice(0, 300), documentRef: ref,
          lines: [...byProduct].map(([productId, quantity]) => ({ productId, quantity })),
        },
        operationKey: `ddt-reso-${id}`,
      },
      ctx,
    );
    if (!op.ok) return op;
    const lines: DdtLine[] = rows.map((r, i) => ({
      id: ctx.newId(), position: i + 1, productId: r.ol.productId, code: r.ol.code, description: r.ol.description, quantity: r.quantity, unit: r.ol.unit,
      originalLineId: r.ol.id, deliveryItemId: r.ol.deliveryItemId,
    }));
    const doc: DdtDocument = {
      ...newDdtBase(ctx, id), ...f,
      direction: "uscita", kind: "reso_fornitore", status: "emesso", year: n.year, number: n.number, docDate: n.date,
      returnReason: input.returnReason, returnReasonText: reasonText,
      supplierId: original.supplierId, originalDdtId: original.id, purchaseOrderId: original.purchaseOrderId, deliveryId: original.deliveryId,
      warehouseId: original.warehouseId, operationId: op.value.operationId, lines,
      creditNote: { status: "attesa", number: "", date: null, amount: null, note: "", updatedAt: iso(ctx.now) },
      issuedAt: iso(ctx.now), issuedBy: ctx.user.id,
    };
    let next = ddtPut(op.db, doc);
    next = ddtRecord(next, input.operationKey, "ddt_return", hash, id);
    next = addAudit(next, ctx, {
      action: "ddt.reso", entityType: "ddt", entityId: id,
      summary: `Reso a fornitore: DDT ${n.number} del ${formatDocDate(n.date)}, riferito al DDT n. ${original.supplierNumber} del ${formatDocDate(original.docDate)}`,
    });
    return ok(next, ddtResult(next, id, false));
  });

/** Annullamento con motivo (mai cancellazione). Reso = merce non partita: rettifica in aumento, nota «non dovuta». */
export const cancelDdt: Action<{ id: ID; reason: string; operationKey: string }, DdtResult> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "ddt.manage");
    const hash = ddtHash(input);
    const prev = ddtReplay(db, input.operationKey, "ddt_cancel", hash);
    if (prev) return ok(db, ddtResult(db, prev, true), { duplicate: true });
    const reason = text(input.reason, "Motivo dell'annullamento", 500);
    if (reason.length < 3) throw new DomainError("Scrivi il motivo dell'annullamento.");
    const d = findOrThrow(ddtList(db), input.id, "DDT");
    if (d.status === "annullato") throw new DomainError("Il DDT è già annullato.");
    if (d.direction === "entrata" && ddtList(db).some((r) => r.originalDdtId === d.id && r.kind === "reso_fornitore" && r.status === "emesso")) {
      throw new DomainError("Questo DDT ha resi al fornitore emessi: annulla prima i resi.");
    }
    let base = db;
    let cancelOperationId: ID | null = null;
    let creditNote = d.creditNote;
    if (d.kind === "reso_fornitore" && d.status === "emesso") {
      if (d.creditNote?.status === "ricevuta") throw new DomainError("Nota di credito già ricevuta: la merce è partita, il reso non si annulla.");
      const byProduct = new Map<ID, number>();
      for (const l of d.lines) if (l.productId) byProduct.set(l.productId, Math.round(((byProduct.get(l.productId) ?? 0) + l.quantity) * 1000) / 1000);
      const ref = `DDT ${formatDdtRef(d)}`;
      const op = registerStockOperation(
        db,
        {
          values: {
            kind: "rettifica", fromWarehouseId: d.warehouseId, toWarehouseId: null, siteId: null, supplierId: null, employeeId: null, adjustment: "aumento",
            note: "", reason: `Annullamento ${ref} (reso non partito): ${reason}`.slice(0, 300), documentRef: ref,
            lines: [...byProduct].map(([productId, quantity]) => ({ productId, quantity })),
          },
          operationKey: `ddt-annullo-${d.id}`,
        },
        ctx,
      );
      if (!op.ok) return op;
      base = op.db;
      cancelOperationId = op.value.operationId;
      if (creditNote?.status === "attesa") creditNote = { ...creditNote, status: "non_dovuta", note: `${creditNote.note} Reso annullato: ${reason}`.trim().slice(0, 500), updatedAt: iso(ctx.now) };
    }
    let next = ddtPut(base, { ...d, status: "annullato", cancelReason: reason, cancelOperationId, creditNote, cancelledAt: iso(ctx.now), cancelledBy: ctx.user.id, updatedAt: iso(ctx.now) });
    next = ddtRecord(next, input.operationKey, "ddt_cancel", hash, d.id);
    next = addAudit(next, ctx, { action: "ddt.annullato", entityType: "ddt", entityId: d.id, summary: `${d.status === "bozza" ? "Bozza di DDT" : `DDT ${formatDdtRef(d)}`} annullato: ${reason}` });
    return ok(next, ddtResult(next, d.id, false));
  });

/** Nota di credito del reso: ricevuta (numero e data) o non dovuta. Poi non cambia più. */
export const setDdtCreditNote: Action<
  { ddtId: ID; status: "ricevuta" | "non_dovuta"; number: string; date: string; amount: number | null; note: string; operationKey: string },
  DdtResult
> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "ddt.manage");
    const hash = ddtHash(input);
    const prev = ddtReplay(db, input.operationKey, "ddt_credit", hash);
    if (prev) return ok(db, ddtResult(db, prev, true), { duplicate: true });
    const d = findOrThrow(ddtList(db), input.ddtId, "DDT");
    if (!d.creditNote) throw new DomainError("Nota di credito non trovata.");
    if (d.creditNote.status !== "attesa") throw new DomainError("Nota di credito già chiusa.");
    if (input.amount !== null && (!Number.isFinite(input.amount) || input.amount < 0)) throw new DomainError("Importo non valido.");
    const number = text(input.number, "Numero della nota di credito", 40);
    if (input.status === "ricevuta" && (!number || !input.date)) throw new DomainError("Nota di credito ricevuta: indica numero e data.");
    let next = ddtPut(db, {
      ...d,
      creditNote: { status: input.status, number, date: input.date || null, amount: input.amount === null ? null : Math.round(input.amount * 100) / 100, note: text(input.note, "Nota", 500), updatedAt: iso(ctx.now) },
    });
    next = ddtRecord(next, input.operationKey, "ddt_credit", hash, d.id);
    next = addAudit(next, ctx, { action: "ddt.nota_credito", entityType: "ddt", entityId: d.id, summary: `Nota di credito: ${input.status.replace("_", " ")}` });
    return ok(next, ddtResult(next, d.id, false));
  });
