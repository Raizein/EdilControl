import { describe, expect, it } from "vitest";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import type { Action, ActionContext } from "@/lib/domain/core";
import type { DemoDatabase } from "@/types/domain";
import type { EquipmentInput, SupplierInput } from "@/lib/validation/schemas";
import { supplierSchema } from "@/lib/validation/schemas";
import { createEquipment, createSupplier, setEquipmentActive, setSupplierActive, updateEquipment, updateSupplier } from "@/features/misc/service";
import { registerAssignment } from "@/features/equipment/assignments";
import { createWarehouse } from "@/features/inventory/warehouses";
import { ibanError, maskIban, vatError, vatKey } from "@/lib/validation/fiscal";
import { equipmentPayload, remoteCommandFor, supplierPayload } from "@/store/remote-commands";
import { fromRows } from "@/repositories/supabase/mappers";
import { migrateStoredDatabase } from "@/repositories/local/local-storage-repository";
import { seedToReadRows } from "./helpers/supabase-rows";

// Dati inventati: partite IVA con cifra di controllo corretta ma fittizie; IBAN d'esempio della documentazione bancaria.
const VAT = "12345678903";
const IBAN = "IT60X0542811101000000123456";
const NOW = new Date("2026-12-17T09:00:00Z");
const base = createDemoDatabase(NOW);
const admin = base.users.find((u) => u.role === "admin")!;
const foreman = base.users.find((u) => u.role === "capocantiere")!;
const worker = base.users.find((u) => u.role === "operaio")!;
const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let n = 0;
const ctxOf = (user = admin): ActionContext => ({ user, now: NOW, newId: () => `id-anb-${++n}` });
function must<I, T>(db: DemoDatabase, action: Action<I, T>, input: I, user = admin) {
  const res = action(db, input, ctxOf(user));
  if (!res.ok) throw new Error(res.error);
  return { db: res.db, value: res.value };
}
function fails<I, T>(db: DemoDatabase, action: Action<I, T>, input: I, user = admin): string {
  const res = action(db, input, ctxOf(user));
  if (res.ok) throw new Error("doveva fallire");
  return res.error;
}

const supplierInput = (extra: Partial<SupplierInput> = {}): SupplierInput => ({
  name: "Fornitore prova 0024", contactName: "", phone: "", email: "", address: "", city: "Torino", vatNumber: VAT, code: "for-001",
  categories: ["laterizi"], paymentTerms: "Bonifico 60 gg", iban: IBAN, notes: "", ...extra,
});
const equipmentInput = (extra: Partial<EquipmentInput> = {}): EquipmentInput => ({
  code: "ver24-01", name: "Attrezzatura prova", category: "utensili", status: "in_uso", siteId: null, responsibleId: null,
  purchaseDate: "2026-01-10", nextMaintenance: null, dailyCost: 10, notes: "", ...extra,
});

describe("partita IVA e IBAN (stesse regole di _vat_check / _iban_check, 0024)", () => {
  it("partita IVA italiana con cifra di controllo, prefisso IT facoltativo; UE con prefisso", () => {
    expect(vatError(VAT)).toBeNull();
    expect(vatError(`IT ${VAT}`)).toBeNull();
    expect(vatError("12345678901")).toMatch(/11 cifre/);
    expect(vatError("de 123456789")).toBeNull();
    expect(vatError("US123456789")).toMatch(/prefisso UE/);
    expect(vatError("")).toBeNull();
    expect(vatKey(`IT ${VAT}`)).toBe(vatKey(VAT));
  });

  it("IBAN: formato, lunghezza italiana e controllo mod 97; mascherato con le ultime 4 cifre", () => {
    expect(ibanError(IBAN)).toBeNull();
    expect(ibanError("it60 x054 2811 1010 0000 0123 456")).toBeNull();
    expect(ibanError("IT60X0542811101000000123457")).toMatch(/controllo/);
    expect(ibanError("IT60X05428111010000001234")).toMatch(/lunghezza/);
    expect(maskIban(IBAN)).toBe("•••• 3456");
    expect(supplierSchema.safeParse(supplierInput({ iban: "IT00" })).success).toBe(false);
  });
});

describe("fornitori: regole demo allineate al server (0024)", () => {
  it("solo il titolare crea, modifica e disattiva", () => {
    for (const u of [foreman, worker]) {
      expect(fails(base, createSupplier, supplierInput(), u)).toBeTruthy();
      expect(fails(base, setSupplierActive, { id: base.suppliers[0].id, active: false }, u)).toBeTruthy();
    }
  });

  it("crea: codice maiuscolo, P.IVA e IBAN normalizzati; duplicati di P.IVA (scritta diversa), codice e nome rifiutati", () => {
    const { db, value } = must(base, createSupplier, supplierInput({ iban: "it60 x054 2811 1010 0000 0123 456" }));
    const s = db.suppliers.find((x) => x.id === value)!;
    expect(s).toMatchObject({ code: "FOR-001", vatNumber: VAT, iban: IBAN, paymentTerms: "Bonifico 60 gg", active: true });
    expect(fails(db, createSupplier, supplierInput({ name: "Altro", code: "", vatNumber: `IT ${VAT.slice(0, 5)} ${VAT.slice(5)}` }))).toMatch(/partita IVA/);
    expect(fails(db, createSupplier, supplierInput({ name: "Altro", code: "For-001", vatNumber: "" }))).toMatch(/codice FOR-001/);
    expect(fails(db, createSupplier, supplierInput({ name: " fornitore PROVA 0024", code: "", vatNumber: "" }))).toMatch(/ragione sociale/);
    expect(fails(base, createSupplier, supplierInput({ vatNumber: "12345678901" }))).toMatch(/Partita IVA non valida/);
  });

  it("audit senza IBAN né condizioni di pagamento in chiaro", () => {
    const { db, value } = must(base, createSupplier, supplierInput());
    const next = must(db, updateSupplier, { id: value, values: supplierInput({ paymentTerms: "RiBa 90 gg", iban: "" }) }).db;
    const text = next.auditLogs.map((a) => a.summary).join("\n");
    expect(text).not.toContain(IBAN);
    expect(text).not.toContain("RiBa");
    expect(text).not.toContain("Bonifico");
    expect(text).toMatch(/condizioni di pagamento modificate/);
    expect(text).toMatch(/IBAN modificato \(nessuno\)/);
  });

  it("fornitore del seed con P.IVA dimostrativa: si modifica senza toccarla; cambiarla con una non valida no", () => {
    const seedSup = base.suppliers[0];
    expect(vatError(seedSup.vatNumber)).not.toBeNull();
    const values = { ...supplierInput({ name: seedSup.name, code: "", vatNumber: seedSup.vatNumber }), notes: "nuova nota" };
    expect(must(base, updateSupplier, { id: seedSup.id, values }).db.suppliers.find((s) => s.id === seedSup.id)!.vatNumber).toBe(seedSup.vatNumber);
    expect(fails(base, updateSupplier, { id: seedSup.id, values: { ...values, vatNumber: "IT00000000102" } })).toMatch(/Partita IVA non valida/);
  });

  it("disattivazione: con ordini aperti no; senza ordini sì; stessa richiesta due volte = nessun cambiamento", () => {
    const withOrders = base.suppliers.find((s) => base.purchaseOrders.some((o) => o.supplierId === s.id && o.status !== "consegnato" && o.status !== "annullato"))!;
    expect(fails(base, setSupplierActive, { id: withOrders.id, active: false })).toMatch(/ordini aperti/);
    const { db, value } = must(base, createSupplier, supplierInput());
    const off = must(db, setSupplierActive, { id: value, active: false }).db;
    expect(off.suppliers.find((s) => s.id === value)!.active).toBe(false);
    expect(fails(off, setSupplierActive, { id: value, active: false })).toMatch(/Nessun cambiamento/);
  });
});

describe("mezzi e attrezzature: regole demo allineate al server (0024)", () => {
  it("crea senza assegnazioni, «in uso» diventa disponibile; solo titolare", () => {
    const { db, value } = must(base, createEquipment, equipmentInput());
    expect(db.equipment.find((e) => e.id === value)).toMatchObject({ code: "VER24-01", status: "disponibile", active: true, siteId: null, responsibleId: null });
    expect(fails(base, createEquipment, equipmentInput(), foreman)).toBeTruthy();
  });

  it("non si disattiva se assegnato o con un magazzino-furgone aperto; disattivato non si modifica né si assegna", () => {
    const assigned = base.equipment.find((e) => e.responsibleId || e.siteId)!;
    expect(fails(base, setEquipmentActive, { id: assigned.id, active: false })).toMatch(/prima riassegna o restituisci/);
    const van = base.equipment.find((e) => base.warehouses.some((w) => w.active && w.equipmentId === e.id))!;
    expect(fails(base, setEquipmentActive, { id: van.id, active: false })).toMatch(/(magazzino-furgone|prima riassegna)/);

    const { db, value } = must(base, createEquipment, equipmentInput({ code: "VER24-VAN", category: "veicoli", status: "disponibile" }));
    const off = must(db, setEquipmentActive, { id: value, active: false }).db;
    expect(fails(off, updateEquipment, { id: value, values: equipmentInput({ code: "VER24-VAN", category: "veicoli" }) })).toMatch(/non è attivo/);
    const emp = base.employees.find((e) => e.status === "attivo")!;
    expect(fails(off, registerAssignment, { equipmentId: value, responsibleId: emp.id, vehicleId: null, siteId: null, note: "", operationKey: UUID(1) })).toMatch(/non è attivo/);
    expect(fails(off, createWarehouse, { name: "Furgone prova", code: "FUR-V24", address: "", kind: "furgone", responsibleEmployeeId: emp.id, plate: null, siteId: null, equipmentId: value }))
      .toMatch(/non è attivo/);
    const on = must(off, setEquipmentActive, { id: value, active: true }).db;
    expect(on.equipment.find((e) => e.id === value)!.active).toBe(true);
  });
});

describe("comandi remoti e letture (0024)", () => {
  it("sei comandi nella lista bianca, tutti solo online (nessuna coda)", () => {
    for (const a of [createSupplier, updateSupplier, setSupplierActive, createEquipment, updateEquipment, setEquipmentActive]) {
      const cmd = remoteCommandFor(a as never);
      expect(cmd).not.toBeNull();
      expect(cmd!.queue).toBeFalsy();
    }
  });

  it("payload del fornitore: dati normalizzati; riservati non inviati se non leggibili", () => {
    const p = supplierPayload(supplierInput({ iban: "it60 x054 2811 1010 0000 0123 456" }), UUID(2));
    expect(p).toMatchObject({ operation_key: UUID(2), code: "FOR-001", vat_number: VAT, iban: IBAN, payment_terms: "Bonifico 60 gg" });
    const hidden = supplierPayload(supplierInput(), UUID(3), { paymentTerms: false, iban: false });
    expect(hidden).not.toHaveProperty("iban");
    expect(hidden).not.toHaveProperty("payment_terms");
  });

  it("payload del mezzo: mai responsabile, commessa o mezzo", () => {
    const p = equipmentPayload(equipmentInput({ siteId: "x", responsibleId: "y" }), UUID(4));
    expect(p).toMatchObject({ operation_key: UUID(4), code: "VER24-01", daily_cost: 10 });
    for (const k of ["site_id", "responsible_id", "vehicle_id", "active"]) expect(p).not.toHaveProperty(k);
  });

  it("lettura: senza supplier_private (non titolare) condizioni e IBAN sono null; il titolare li legge", () => {
    const { rows, costs } = seedToReadRows(base);
    const asAdmin = fromRows(rows, { loadedAt: NOW.toISOString(), costs });
    expect(asAdmin.suppliers.every((s) => s.paymentTerms === "" && s.iban === "")).toBe(true);
    const asOther = fromRows(rows, { loadedAt: NOW.toISOString(), costs: null });
    expect(asOther.suppliers.every((s) => s.paymentTerms === null && s.iban === null)).toBe(true);
  });

  it("dati locali v7 → v8: fornitori con campi nuovi vuoti, mezzi attivi; nient'altro cambia", () => {
    const v7 = structuredClone(base) as unknown as Record<string, unknown>;
    v7.schemaVersion = 7;
    for (const s of v7.suppliers as Record<string, unknown>[]) {
      delete s.code;
      delete s.paymentTerms;
      delete s.iban;
    }
    for (const e of v7.equipment as Record<string, unknown>[]) delete e.active;
    const { db } = migrateStoredDatabase(v7);
    expect(db.schemaVersion).toBe(8);
    expect(db.suppliers.every((s) => s.code === "" && s.paymentTerms === "" && s.iban === "")).toBe(true);
    expect(db.equipment.every((e) => e.active)).toBe(true);
    expect(db.movements).toEqual(base.movements);
  });
});
