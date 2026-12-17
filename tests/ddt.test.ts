import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import type { Action, ActionContext } from "@/lib/domain/core";
import type { DdtDocument, DemoDatabase } from "@/types/domain";
import {
  cancelDdt,
  issueDdt,
  receiveOrderWithDdt,
  registerIncomingDdt,
  returnToSupplier,
  saveDdtDraft,
  setDdtCreditNote,
  updateCompanyProfile,
  type DdtFormFields,
} from "@/features/ddt/service";
import {
  PRINT_ROWS_SINGLE,
  companyParty,
  deliveriesWithoutDdt,
  fieldSuggestions,
  formatDdtNumber,
  formatDdtRef,
  formatDocDate,
  normSupplierNumber,
  normTaxId,
  taxIdFrom,
  paginateLines,
  partySuggestions,
  returnableOf,
  romeDate,
} from "@/features/ddt/format";
import { can } from "@/lib/permissions";
import { REMOTE_COMMANDS, draftPayload, receiveWithDdtPayload, remoteCommandFor, returnPayload } from "@/store/remote-commands";
import { ddtFromRows } from "@/repositories/supabase/mappers";

const NOW = new Date("2026-12-16T09:00:00Z");
const base = createDemoDatabase(NOW);
const admin = base.users.find((u) => u.role === "admin")!;
const foreman = base.users.find((u) => u.role === "capocantiere")!;
const worker = base.users.find((u) => u.role === "operaio")!;

let n = 0;
const ctxOf = (user = admin, now = NOW): ActionContext => ({ user, now, newId: () => randomUUID() });
function must<I, T>(db: DemoDatabase, action: Action<I, T>, input: I, now = NOW) {
  const res = action(db, input, ctxOf(admin, now));
  if (!res.ok) throw new Error(res.error);
  return { db: res.db, value: res.value };
}
function fails<I, T>(db: DemoDatabase, action: Action<I, T>, input: I, user = admin, now = NOW): string {
  const res = action(db, input, ctxOf(user, now));
  if (res.ok) throw new Error("doveva fallire");
  return res.error;
}
const key = () => `k-${++n}-${randomUUID()}`;

const order = base.purchaseOrders.find((o) => ["inviato", "confermato"].includes(o.status) && o.items.some((i) => i.quantity - i.quantityReceived >= 10))!;
const item = order.items.find((i) => i.quantity - i.quantityReceived >= 10)!;
const wh = base.warehouses.find((w) => w.kind === "principale")!;
const party = (): Pick<DdtFormFields, "sender" | "recipient"> => ({
  sender: { name: "Impresa di prova S.r.l.", address: "Via Prova 1", vat: "", place: "" },
  recipient: { name: "Fornitore di prova", address: "Via Fornitore 2", vat: "", place: "" },
});
const form = (extra: Partial<DdtFormFields> = {}): DdtFormFields => ({
  ...party(), causale: "Conto lavorazione", transportBy: "Mittente", carrier: "", goodsAppearance: "Scatole", packages: 1, weightKg: null,
  port: "Franco", transportStartDate: null, transportStartTime: null, notes: "", siteId: null, jobRef: "", ...extra,
});

function received(db = base) {
  const opKey = key();
  const r = must(db, receiveOrderWithDdt, { id: order.id, warehouseId: wh.id, ddtNumber: "F-1/26", ddtDate: "2026-12-15", attachmentPath: null, lines: [{ itemId: item.id, quantity: 6 }], note: "", operationKey: opKey });
  const doc = r.db.ddtDocuments!.find((d) => d.id === r.value.id)!;
  return { db: r.db, doc, opKey };
}

describe("numero e date dei DDT", () => {
  const out = (number: number | null, docDate: string | null, series = "U") =>
    ({ number, docDate, series, year: docDate ? Number(docDate.slice(0, 4)) : null, direction: "uscita", supplierNumber: "" }) as Pick<DdtDocument, "number" | "docDate" | "series" | "year" | "direction" | "supplierNumber">;
  it("«N del gg/mm/aaaa» e «N/AAAA»; bozza senza numero", () => {
    expect(formatDdtNumber(out(31, "2026-05-29"))).toBe("31 del 29/05/2026");
    expect(formatDdtRef(out(31, "2026-05-29"))).toBe("31/2026");
    expect(formatDdtNumber(out(null, null))).toBe("Bozza");
    expect(formatDdtNumber(out(4, "2027-01-02", "R"))).toBe("4/R del 02/01/2027");
    expect(formatDocDate("2026-01-09")).toBe("09/01/2026");
  });
  it("DDT del fornitore: numero del fornitore e data", () => {
    expect(formatDdtNumber({ number: null, docDate: "2026-12-15", series: "U", direction: "entrata", supplierNumber: "F-1/26" })).toBe("F-1/26 del 15/12/2026");
  });
  it("data di Roma: 31/12 23:10 UTC è già il 1/1 a Roma", () => {
    expect(romeDate(new Date("2026-12-31T22:30:00Z"))).toBe("2026-12-31");
    expect(romeDate(new Date("2026-12-31T23:10:00Z"))).toBe("2027-01-01");
    expect(romeDate(new Date("2026-06-30T22:30:00Z"))).toBe("2026-07-01"); // ora legale
  });
  it("numero del fornitore: maiuscole e spazi non contano", () => {
    expect(normSupplierNumber(" 1234 / a ")).toBe("1234/A");
  });
});

describe("DDT in entrata (ricevimento)", () => {
  it("numero e data obbligatori, data non futura; crea il DDT collegato al ricevimento", () => {
    const body = { id: order.id, warehouseId: wh.id, ddtNumber: "F-9", ddtDate: "2026-12-15", attachmentPath: null, lines: [{ itemId: item.id, quantity: 1 }], note: "" };
    expect(fails(base, receiveOrderWithDdt, { ...body, ddtNumber: " ", operationKey: key() })).toMatch(/numero del DDT/);
    expect(fails(base, receiveOrderWithDdt, { ...body, ddtDate: "", operationKey: key() })).toMatch(/data del DDT/);
    expect(fails(base, receiveOrderWithDdt, { ...body, ddtDate: "2026-12-17", operationKey: key() })).toMatch(/futuro/);
    const { db, doc } = received();
    expect(doc).toMatchObject({ direction: "entrata", status: "emesso", supplierNumber: "F-1/26", docDate: "2026-12-15", year: 2026, warehouseId: wh.id });
    expect(doc.lines).toHaveLength(1);
    expect(doc.lines[0].quantity).toBe(6);
    expect(deliveriesWithoutDdt(db).some((d) => d.deliveryId === doc.deliveryId)).toBe(false);
  });
  it("stesso numero del fornitore nello stesso anno (scritto diverso) rifiutato", () => {
    const { db } = received();
    const e = fails(db, receiveOrderWithDdt, { id: order.id, warehouseId: wh.id, ddtNumber: "f-1 / 26", ddtDate: "2026-12-10", attachmentPath: null, lines: [{ itemId: item.id, quantity: 1 }], note: "", operationKey: key() });
    expect(e).toMatch(/già registrato/);
  });
  it("allegato: solo percorso {org}/ddt/{anno}/{uuid}.pdf|jpg", () => {
    const body = { id: order.id, warehouseId: wh.id, ddtNumber: "F-77", ddtDate: "2026-12-15", lines: [{ itemId: item.id, quantity: 1 }], note: "" };
    expect(fails(base, receiveOrderWithDdt, { ...body, attachmentPath: `altra-org/ddt/2026/${randomUUID()}.pdf`, operationKey: key() })).toMatch(/Allegato non valido/);
    expect(must(base, receiveOrderWithDdt, { ...body, attachmentPath: `${base.organization.id}/ddt/2026/${randomUUID()}.pdf`, operationKey: key() }).value.id).toBeTruthy();
  });
  it("«DDT non registrato»: si registra dopo, una sola volta", () => {
    const missing = deliveriesWithoutDdt(base);
    expect(missing.length).toBeGreaterThan(0);
    const r = must(base, registerIncomingDdt, { deliveryId: missing[0].deliveryId, ddtNumber: "S-1", ddtDate: "2026-06-13", attachmentPath: null, operationKey: key() });
    expect(fails(r.db, registerIncomingDdt, { deliveryId: missing[0].deliveryId, ddtNumber: "S-2", ddtDate: "2026-06-13", attachmentPath: null, operationKey: key() })).toMatch(/già un DDT/);
  });
});

describe("reso al fornitore", () => {
  it("scarica la giacenza ed emette il DDT 1, collegato all'arrivo; massimo ricevuto − già reso", () => {
    const { db, doc } = received();
    const lineId = doc.lines[0].id;
    const ret = (qty: number) => ({ ...form(), originalDdtId: doc.id, lines: [{ originalLineId: lineId, quantity: qty }], returnReason: "difettoso" as const, returnReasonText: "", operationKey: key() });
    expect(fails(db, returnToSupplier, ret(7))).toMatch(/al massimo 6/);
    const movesBefore = db.movements.length;
    const r1 = must(db, returnToSupplier, ret(2));
    expect(r1.value.number).toBe(1);
    const d1 = r1.db.ddtDocuments!.find((d) => d.id === r1.value.id)!;
    expect(d1).toMatchObject({ kind: "reso_fornitore", originalDdtId: doc.id, causale: "Reso a fornitore", docDate: "2026-12-16" });
    expect(d1.creditNote?.status).toBe("attesa");
    expect(r1.db.movements.length).toBe(movesBefore + 1);
    expect(r1.db.movements.find((m) => m.operationId === d1.operationId)?.type).toBe("reso_fornitore");
    expect(returnableOf(r1.db, doc, doc.lines[0])).toBe(4);
    const r2 = must(r1.db, returnToSupplier, ret(4));
    expect(r2.value.number).toBe(2);
    expect(fails(r2.db, returnToSupplier, ret(0.001))).toMatch(/al massimo 0/);
  });
  it("motivo obbligatorio; «altro» con testo; mittente e destinatario obbligatori", () => {
    const { db, doc } = received();
    const base = { ...form(), originalDdtId: doc.id, lines: [{ originalLineId: doc.lines[0].id, quantity: 1 }], returnReasonText: "" };
    expect(fails(db, returnToSupplier, { ...base, returnReason: "", operationKey: key() })).toMatch(/motivo del reso/);
    expect(fails(db, returnToSupplier, { ...base, returnReason: "altro", operationKey: key() })).toMatch(/descrivi/);
    expect(fails(db, returnToSupplier, { ...base, returnReason: "eccedenza", recipient: { name: "", address: "", vat: "", place: "" }, operationKey: key() })).toMatch(/destinatario/);
  });
  it("stessa chiave = stesso DDT (nessun secondo scarico); contenuto diverso = errore", () => {
    const { db, doc } = received();
    const k = key();
    const input = { ...form(), originalDdtId: doc.id, lines: [{ originalLineId: doc.lines[0].id, quantity: 1 }], returnReason: "difettoso" as const, returnReasonText: "", operationKey: k };
    const r1 = must(db, returnToSupplier, input);
    const r2 = must(r1.db, returnToSupplier, input);
    expect(r2.value).toMatchObject({ id: r1.value.id, duplicate: true, number: 1 });
    expect(r2.db.movements.length).toBe(r1.db.movements.length);
    expect(fails(r1.db, returnToSupplier, { ...input, lines: [{ originalLineId: doc.lines[0].id, quantity: 2 }] })).toMatch(/dati diversi/);
  });
  it("annullamento = merce non partita: rettifica in aumento, nota non dovuta, numero conservato, quantità di nuovo restituibili", () => {
    const { db, doc } = received();
    const r = must(db, returnToSupplier, { ...form(), originalDdtId: doc.id, lines: [{ originalLineId: doc.lines[0].id, quantity: 6 }], returnReason: "difettoso", returnReasonText: "", operationKey: key() });
    expect(fails(r.db, cancelDdt, { id: r.value.id, reason: " ", operationKey: key() })).toMatch(/motivo/);
    const c = must(r.db, cancelDdt, { id: r.value.id, reason: "Il corriere non è passato", operationKey: key() });
    const d = c.db.ddtDocuments!.find((x) => x.id === r.value.id)!;
    expect(d).toMatchObject({ status: "annullato", number: 1 });
    expect(d.creditNote?.status).toBe("non_dovuta");
    const comp = c.db.movements.find((m) => m.operationId === d.cancelOperationId)!;
    expect(comp).toMatchObject({ type: "rettifica", quantity: 6, toWarehouseId: wh.id });
    expect(c.db.movements.length).toBe(r.db.movements.length + 1); // nessun movimento tolto
    expect(returnableOf(c.db, doc, doc.lines[0])).toBe(6);
    // Il prossimo reso prende il 2, non riusa l'1.
    const again = must(c.db, returnToSupplier, { ...form(), originalDdtId: doc.id, lines: [{ originalLineId: doc.lines[0].id, quantity: 1 }], returnReason: "eccedenza", returnReasonText: "", operationKey: key() });
    expect(again.value.number).toBe(2);
  });
  it("nota di credito ricevuta: il reso non si annulla più", () => {
    const { db, doc } = received();
    const r = must(db, returnToSupplier, { ...form(), originalDdtId: doc.id, lines: [{ originalLineId: doc.lines[0].id, quantity: 1 }], returnReason: "difettoso", returnReasonText: "", operationKey: key() });
    expect(fails(r.db, setDdtCreditNote, { ddtId: r.value.id, status: "ricevuta", number: "", date: "", amount: null, note: "", operationKey: key() })).toMatch(/numero e data/);
    const cn = must(r.db, setDdtCreditNote, { ddtId: r.value.id, status: "ricevuta", number: "NC-1", date: "2026-12-16", amount: 10, note: "", operationKey: key() });
    expect(fails(cn.db, cancelDdt, { id: r.value.id, reason: "Ripensamento", operationKey: key() })).toMatch(/già ricevuta/);
  });
  it("DDT di arrivo con resi emessi non si annulla", () => {
    const { db, doc } = received();
    const r = must(db, returnToSupplier, { ...form(), originalDdtId: doc.id, lines: [{ originalLineId: doc.lines[0].id, quantity: 1 }], returnReason: "difettoso", returnReasonText: "", operationKey: key() });
    expect(fails(r.db, cancelDdt, { id: doc.id, reason: "Numero errato", operationKey: key() })).toMatch(/annulla prima i resi/);
  });
});

describe("DDT generico", () => {
  const draftInput = (id: string, extra: Partial<DdtFormFields> = {}) => ({ id, ...form(extra), lines: [{ productId: null, code: "P1", description: "Ponteggio", quantity: 3, unit: "pz" }], operationKey: key() });
  it("bozza senza numero; emissione con conferma esplicita; non modifica il magazzino", () => {
    const id = randomUUID();
    const s = must(base, saveDdtDraft, draftInput(id));
    expect(s.db.ddtDocuments![0]).toMatchObject({ status: "bozza", number: null });
    expect(fails(s.db, issueDdt, { id, confirmNoStock: false, operationKey: key() })).toMatch(/non modifica il magazzino/);
    const i = must(s.db, issueDdt, { id, confirmNoStock: true, operationKey: key() });
    expect(i.value).toMatchObject({ number: 1, year: 2026, docDate: "2026-12-16" });
    expect(i.db.movements).toEqual(base.movements);
    expect(fails(i.db, saveDdtDraft, draftInput(id))).toMatch(/già emesso/);
    expect(i.db.auditLogs[0].summary).toMatch(/non modifica il magazzino/);
  });
  it("emissione senza destinatario rifiutata", () => {
    const id = randomUUID();
    const s = must(base, saveDdtDraft, draftInput(id, { recipient: { name: "", address: "", vat: "", place: "" } }));
    expect(fails(s.db, issueDdt, { id, confirmNoStock: true, operationKey: key() })).toMatch(/destinatario/);
  });
  it("numerazione annuale: riparte da 1 al cambio d'anno a Roma; l'annullato tiene il numero", () => {
    let db = base;
    const issue = (now: Date) => {
      const id = randomUUID();
      db = must(db, saveDdtDraft, draftInput(id), now).db;
      const r = must(db, issueDdt, { id, confirmNoStock: true, operationKey: key() }, now);
      db = r.db;
      return r.value;
    };
    expect(issue(new Date("2026-12-31T22:30:00Z"))).toMatchObject({ number: 1, year: 2026, docDate: "2026-12-31" });
    const second = issue(new Date("2026-12-31T22:50:00Z"));
    expect(second.number).toBe(2);
    db = must(db, cancelDdt, { id: second.id, reason: "Errore di prova", operationKey: key() }).db;
    expect(issue(new Date("2026-12-31T22:55:00Z")).number).toBe(3);
    expect(issue(new Date("2026-12-31T23:10:00Z"))).toMatchObject({ number: 1, year: 2027, docDate: "2027-01-01" });
  });
});

describe("P.IVA / C.F. nei riquadri", () => {
  const draftInput = (id: string, extra: Partial<DdtFormFields> = {}) => ({ id, ...form(extra), lines: [{ productId: null, code: "", description: "X", quantity: 1, unit: "" }], operationKey: key() });
  const withVat = (vat: string) => ({ recipient: { name: "Cliente di prova", address: "Via Prova 9", vat, place: "" } });
  it("facoltativo; P.IVA o codice fiscale, fino a 20 caratteri maiuscoli e cifre, senza cifra di controllo", () => {
    for (const vat of ["", "12345678901", "RSSMRA80A01H501U", "ABCDEFGHIJ0123456789", "00000000000"]) {
      const id = randomUUID();
      const s = must(base, saveDdtDraft, draftInput(id, withVat(vat)));
      expect(s.db.ddtDocuments!.find((d) => d.id === id)!.recipient.vat).toBe(vat);
    }
  });
  it("rifiuta minuscole, spazi, simboli e oltre 20 caratteri", () => {
    for (const vat of ["rssmra80a01h501u", "IT 12345678901", "IT-123", "ABCDEFGHIJ01234567890"]) {
      expect(fails(base, saveDdtDraft, draftInput(randomUUID(), withVat(vat)))).toMatch(/Destinatario: P\.IVA \/ C\.F\./);
    }
    expect(fails(base, saveDdtDraft, draftInput(randomUUID(), { sender: { name: "A", address: "B", vat: "a b", place: "" } }))).toMatch(/Mittente: P\.IVA \/ C\.F\./);
  });
  it("normalizzazione del modulo e dei dati copiati: maiuscole, solo lettere e cifre, max 20", () => {
    expect(normTaxId(" it 123-456.789 01 ")).toBe("IT12345678901");
    expect(normTaxId("rssmra80a01h501u")).toBe("RSSMRA80A01H501U");
    expect(normTaxId("A".repeat(25))).toHaveLength(20);
    expect(normTaxId(undefined)).toBe("");
    expect(taxIdFrom("IT00000000000 (fittizia)")).toBe("IT00000000000");
    expect(taxIdFrom("it 012.345-678/90")).toBe("IT01234567890");
    expect(taxIdFrom("P.IVA: 0123")).toBe("");
    expect(taxIdFrom("A".repeat(21))).toBe("");
  });
  it("mittente proposto: P.IVA dell'azienda, altrimenti codice fiscale", () => {
    const org = base.organization;
    expect(companyParty({ ...org, vatNumber: "IT 01234567890", fiscalCode: "X" }).vat).toBe("IT01234567890");
    expect(companyParty({ ...org, vatNumber: "", fiscalCode: "rssmra80a01h501u" }).vat).toBe("RSSMRA80A01H501U");
    expect(companyParty({ ...org, vatNumber: "", fiscalCode: "" }).vat).toBe("");
    expect(companyParty({ ...org, vatNumber: "IT00000000000 (fittizia)", fiscalCode: "" }).vat).toBe("IT00000000000");
  });
  it("i suggerimenti compilano anche P.IVA / C.F.", () => {
    const id = randomUUID();
    let db = must(base, saveDdtDraft, draftInput(id, withVat("RSSMRA80A01H501U"))).db;
    db = must(db, issueDdt, { id, confirmNoStock: true, operationKey: key() }).db;
    expect(partySuggestions(db, "destinatario", "cliente di")[0]).toMatchObject({ name: "Cliente di prova", vat: "RSSMRA80A01H501U" });
  });
});

describe("permessi", () => {
  it("solo il titolare", () => {
    expect(can("admin", "ddt.manage")).toBe(true);
    expect(can("capocantiere", "ddt.manage")).toBe(false);
    expect(can("operaio", "ddt.manage")).toBe(false);
    const id = randomUUID();
    for (const u of [foreman, worker]) {
      expect(fails(base, saveDdtDraft, { id, ...form(), lines: [], operationKey: key() }, u)).toMatch(/non può/);
      expect(fails(base, updateCompanyProfile, { legalName: "X", vatNumber: "", fiscalCode: "", legalAddress: "", operatingAddress: "", phone: "", email: "", logoPath: null, operationKey: key() }, u)).toMatch(/non può/);
    }
  });
});

describe("suggerimenti", () => {
  it("mittente: prima l'azienda; destinatari senza doppioni (maiuscole e spazi), dal più recente, max 10", () => {
    let db = base;
    const at = (i: number) => new Date(Date.UTC(2026, 11, 1, 8, i));
    const issue = (name: string, address: string, i: number) => {
      const id = randomUUID();
      db = must(db, saveDdtDraft, { id, ...form({ recipient: { name, address, vat: "", place: "" } }), lines: [{ productId: null, code: "", description: "X", quantity: 1, unit: "" }], operationKey: key() }, at(i)).db;
      db = must(db, issueDdt, { id, confirmNoStock: true, operationKey: key() }, at(i)).db;
    };
    issue("CLIENTE di  Prova", "Via  Cliente 5", 1);
    issue("cliente di prova", "via cliente 5", 2);
    for (let i = 0; i < 11; i++) issue(`Destinatario ${String(i).padStart(2, "0")}`, `Via ${i}`, 10 + i);
    const all = partySuggestions(db, "destinatario");
    expect(all).toHaveLength(10);
    expect(all[0].name).toBe("Destinatario 10");
    const q = partySuggestions(db, "destinatario", "  CLIENTE   DI ");
    expect(q).toHaveLength(1);
    expect(q[0].name).toBe("cliente di prova");
    const s = partySuggestions(db, "mittente");
    expect(s[0]).toMatchObject({ source: "azienda", name: companyParty(db.organization).name });
    expect(fieldSuggestions(db, "port")).toEqual(["Franco", "Assegnato"]);
    expect(fieldSuggestions(db, "transportBy", "dest")).toEqual(["Destinatario"]);
  });
});

describe("stampa: impaginazione", () => {
  it("una pagina con righe vuote fino a riempire; oltre, più pagine con l'ultima che ha trasporto e firme", () => {
    const one = paginateLines(Array.from({ length: 3 }, (_, i) => i));
    expect(one).toEqual([{ lines: [0, 1, 2], filler: PRINT_ROWS_SINGLE - 3, last: true }]);
    const many = paginateLines(Array.from({ length: 60 }, (_, i) => i));
    expect(many.flatMap((p) => p.lines)).toEqual(Array.from({ length: 60 }, (_, i) => i));
    expect(many.filter((p) => p.last)).toHaveLength(1);
    expect(many[many.length - 1].last).toBe(true);
    expect(many[many.length - 1].lines.length).toBeGreaterThan(0);
  });
});

describe("comandi verso Supabase", () => {
  it("tutte le azioni DDT sono nella lista bianca, solo online (nessuna coda)", () => {
    for (const a of [updateCompanyProfile, receiveOrderWithDdt, registerIncomingDdt, saveDdtDraft, issueDdt, returnToSupplier, cancelDdt, setDdtCreditNote]) {
      const cmd = remoteCommandFor(a as never);
      expect(cmd).not.toBeNull();
      expect(cmd!.queue).toBeFalsy();
    }
    expect(REMOTE_COMMANDS.size).toBe(62);
  });
  it("payload: numero/data/allegato del ricevimento; righe del reso con quantità > 0; campi della bozza", () => {
    const k = randomUUID();
    expect(receiveWithDdtPayload({ id: "o", warehouseId: "w", ddtNumber: " F-1 ", ddtDate: "2026-12-15", attachmentPath: null, lines: [{ itemId: "i", quantity: 2 }, { itemId: "j", quantity: 0 }], note: "", operationKey: k }))
      .toEqual({ order_id: "o", warehouse_id: "w", ddt_number: "F-1", ddt_date: "2026-12-15", attachment_path: null, lines: [{ item_id: "i", quantity: 2 }], note: "", operation_key: k });
    const rp = returnPayload({ ...form(), originalDdtId: "d", lines: [{ originalLineId: "l1", quantity: 1 }, { originalLineId: "l2", quantity: 0 }], returnReason: "difettoso", returnReasonText: "", operationKey: k });
    expect(rp).toMatchObject({ original_ddt_id: "d", lines: [{ original_line_id: "l1", quantity: 1 }], return_reason: "difettoso", recipient_name: "Fornitore di prova", operation_key: k });
    expect(rp).not.toHaveProperty("causale");
    const dp = draftPayload({ id: "x", ...form(), lines: [{ productId: null, code: " C ", description: " D ", quantity: 1, unit: "pz" }], operationKey: k });
    expect(dp).toMatchObject({ id: "x", causale: "Conto lavorazione", port: "Franco", lines: [{ product_id: null, code: "C", description: "D", quantity: 1, unit: "pz" }] });
  });
  it("lettura: righe SQL → DDT con righe ordinate e nota di credito", () => {
    const row = {
      id: "d1", direction: "uscita", kind: "reso_fornitore", status: "emesso", series: "U", year: 2026, number: 3, supplier_number: "", doc_date: "2026-12-16",
      causale: "Reso a fornitore", return_reason: "difettoso", return_reason_text: "", sender_name: "A", sender_address: "B", sender_vat: "", sender_place: "",
      recipient_name: "C", recipient_address: "D", recipient_vat: "", recipient_place: "Cantiere", transport_by: "", carrier: "", goods_appearance: "",
      packages: 2, weight_kg: "12.500", port: "", transport_start_date: null, transport_start_time: "08:30:00", notes: "", site_id: null, job_ref: "",
      supplier_id: null, original_ddt_id: "d0", purchase_order_id: null, purchase_order_delivery_id: null, warehouse_id: "w", operation_id: "op",
      attachment_path: null, draft_lines: [], cancel_reason: "", cancel_operation_id: null, issued_at: "2026-12-16T09:00:00Z", issued_by: null,
      cancelled_at: null, cancelled_by: null, created_by: null, created_at: "2026-12-16T09:00:00Z", updated_at: "2026-12-16T09:00:00Z",
    };
    const lines = [
      { id: "l2", ddt_id: "d1", position: 2, product_id: null, code: "", description: "Due", quantity: "1.000", unit: "pz", original_line_id: null, delivery_item_id: null },
      { id: "l1", ddt_id: "d1", position: 1, product_id: null, code: "", description: "Uno", quantity: "2.500", unit: "m", original_line_id: null, delivery_item_id: null },
    ];
    const d = ddtFromRows(row as never, lines as never, { id: "c", ddt_id: "d1", status: "attesa", number: "", date: null, amount: null, note: "", updated_at: "x" } as never);
    expect(d.lines.map((l) => l.description)).toEqual(["Uno", "Due"]);
    expect(d.lines[0].quantity).toBe(2.5);
    expect(d).toMatchObject({ weightKg: 12.5, transportStartTime: "08:30", creditNote: { status: "attesa" }, recipient: { place: "Cantiere" } });
  });
});
