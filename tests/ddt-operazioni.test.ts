import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import type { Action, ActionContext } from "@/lib/domain/core";
import type { DemoDatabase } from "@/types/domain";
import type { StockOperationInput } from "@/lib/validation/schemas";
import { registerStockOperation } from "@/features/inventory/operations";
import { cancelDdt, type DdtFormFields } from "@/features/ddt/service";
import {
  CLIENT_RETURN_REASON,
  activeDdtOfOperation,
  clientLoadsWithoutDdt,
  ddtShownForOperation,
  issueOperationDdt,
  operationDdtDefaults,
  operationLikeOf,
  registerOperationClientDdt,
  registerOperationWithDdt,
  saveOperationDdt,
  siteProducts,
} from "@/features/ddt/operations";
import { REMOTE_COMMANDS, operationDdtPayload, registerWithDdtPayload, remoteCommandFor } from "@/store/remote-commands";

const NOW = new Date("2026-12-16T09:00:00Z");
const base = createDemoDatabase(NOW);
const admin = base.users.find((u) => u.role === "admin")!;
const foreman = base.users.find((u) => u.role === "capocantiere")!;
const worker = base.users.find((u) => u.role === "operaio")!;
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
const key = () => randomUUID();

const central = base.warehouses.find((w) => w.kind === "principale")!;
const deposit = base.warehouses.find((w) => w.kind === "deposito")!;
const van = base.warehouses.find((w) => w.kind === "furgone")!;
const site = base.sites.find((s) => s.code === "CNT-001")!;
const supplier = base.suppliers[0];
// Due articoli con giacenza nel magazzino centrale.
const stockOf = (pid: string) =>
  base.movements.reduce((t, m) => (m.productId !== pid ? t : t + (m.toWarehouseId === central.id ? m.quantity : 0) - (m.fromWarehouseId === central.id ? m.quantity : 0)), 0);
const [P1, P2] = base.products.filter((p) => stockOf(p.id) >= 10).map((p) => p.id);

const op = (values: Partial<StockOperationInput>, db = base, now = NOW) => {
  const v: StockOperationInput = {
    kind: "affidamento", fromWarehouseId: central.id, toWarehouseId: null, siteId: site.id, supplierId: null, employeeId: null, adjustment: null,
    note: "", reason: "", documentRef: "", lines: [{ productId: P1, quantity: 3 }, { productId: P2, quantity: 2 }], ...values,
  };
  const r = must(db, registerStockOperation, { values: v, operationKey: key() }, now);
  return { db: r.db, op: r.db.stockOperations.find((o) => o.id === r.value.operationId)! };
};
const form = (_db: DemoDatabase, extra: Partial<DdtFormFields> = {}): DdtFormFields => {
  const company = { name: "Impresa di prova S.r.l.", address: "Via Prova 1", vat: "", place: "" };
  return {
    sender: company, recipient: company, causale: "Consegna a cantiere/commessa", transportBy: "Mittente", carrier: "", goodsAppearance: "", packages: null,
    weightKg: null, port: "", transportStartDate: null, transportStartTime: null, notes: "", siteId: null, jobRef: "", ...extra,
  };
};

describe("proposte del DDT per tipo di operazione", () => {
  it("affidamento al cantiere: consegna a cantiere, destinatario azienda, luogo = cantiere, committente nel rif. commessa", () => {
    const { db, op: o } = op({});
    const d = operationDdtDefaults(db, operationLikeOf(db, o), NOW);
    expect(d).toMatchObject({ eligible: true, direction: "uscita", causale: "Consegna a cantiere/commessa", siteId: site.id, late: false });
    expect(d.recipient.place).toBe(`${site.address}, ${site.city}`);
    expect(d.jobRef).toBe(`Committente: ${site.client}`);
    expect(d.lines.map((l) => l.quantity).sort()).toEqual([2, 3]);
  });
  it("furgone (targa nel vettore), trasferimento, reso a fornitore, carico cliente, rettifiche", () => {
    const toVan = op({ toWarehouseId: van.id, siteId: null });
    expect(operationDdtDefaults(toVan.db, operationLikeOf(toVan.db, toVan.op), NOW)).toMatchObject({ causale: "Trasferimento a furgone/squadra" });
    expect(operationDdtDefaults(toVan.db, operationLikeOf(toVan.db, toVan.op), NOW).carrier).toContain(van.plate!);
    const tr = op({ kind: "trasferimento", toWarehouseId: deposit.id, siteId: null });
    expect(operationDdtDefaults(tr.db, operationLikeOf(tr.db, tr.op), NOW).causale).toBe("Trasferimento tra magazzini");
    const reso = op({ kind: "reso_fornitore", siteId: null, supplierId: supplier.id });
    expect(operationDdtDefaults(reso.db, operationLikeOf(reso.db, reso.op), NOW).recipient.name).toBe(supplier.name);
    const load = op({ kind: "carico", fromWarehouseId: null, toWarehouseId: central.id, siteId: null });
    expect(operationDdtDefaults(load.db, operationLikeOf(load.db, load.op), NOW).direction).toBe("entrata");
    const anyRect = op({ kind: "rettifica", adjustment: "diminuzione", siteId: null, reason: "Differenza da inventario" });
    expect(operationDdtDefaults(anyRect.db, operationLikeOf(anyRect.db, anyRect.op), NOW).eligible).toBe(false);
    const clientRet = op({ kind: "rettifica", adjustment: "diminuzione", siteId: null, reason: `${CLIENT_RETURN_REASON} – Famiglia Rossi` });
    expect(operationDdtDefaults(clientRet.db, operationLikeOf(clientRet.db, clientRet.op), NOW)).toMatchObject({ eligible: true, causale: CLIENT_RETURN_REASON });
  });
});

describe("interfaccia: DDT proposto solo con una parte esterna all'azienda", () => {
  const like = (kind: StockOperationInput["kind"], extra: Partial<{ fromWarehouseId: string | null; toWarehouseId: string | null; reason: string; documentRef: string }> = {}) => ({
    kind, fromWarehouseId: central.id, toWarehouseId: null, reason: "", documentRef: "", ...extra,
  });
  it("sì: reso a fornitore, carico cliente, rettifica in diminuzione «Reso al cliente»", () => {
    expect(ddtShownForOperation(like("reso_fornitore"))).toBe(true);
    expect(ddtShownForOperation(like("carico", { fromWarehouseId: null, toWarehouseId: central.id, documentRef: "DDT n. 7" }))).toBe(true);
    expect(ddtShownForOperation(like("rettifica", { reason: `${CLIENT_RETURN_REASON} – Famiglia Rossi` }))).toBe(true);
  });
  it("no: affidamento, trasferimento, rientro, consumo, altre rettifiche, inventario iniziale, acquisto", () => {
    for (const k of ["affidamento", "trasferimento", "rientro", "consumo", "reso_cantiere", "acquisto"] as const) expect(ddtShownForOperation(like(k))).toBe(false);
    expect(ddtShownForOperation(like("rettifica", { reason: "Rotto" }))).toBe(false);
    expect(ddtShownForOperation(like("rettifica", { fromWarehouseId: null, toWarehouseId: central.id, reason: CLIENT_RETURN_REASON }))).toBe(false);
    expect(ddtShownForOperation(like("carico", { fromWarehouseId: null, toWarehouseId: central.id, documentRef: "Inventario iniziale" }))).toBe(false);
  });
  it("la regola è solo dell'interfaccia: il dominio (come il database) genera ancora il DDT di un affidamento per il titolare", () => {
    const { db, op: o } = op({});
    expect(ddtShownForOperation(o)).toBe(false);
    const id = randomUUID();
    const s = must(db, saveOperationDdt, { id, operationId: o.id, ...form(db), lines: [{ productId: P1, quantity: 1 }], operationKey: key() });
    expect(s.value.id).toBe(id);
  });
});

describe("DDT da un'operazione registrata", () => {
  it("bozza ed emissione senza movimenti; numero 1; un solo DDT attivo; dopo l'annullamento si rigenera", () => {
    const { db: d0, op: o } = op({});
    const id = randomUUID();
    const s = must(d0, saveOperationDdt, { id, operationId: o.id, ...form(d0), lines: [{ productId: P1, quantity: 3 }], operationKey: key() });
    const i = must(s.db, issueOperationDdt, { id, confirmLate: false, operationKey: key() });
    expect(i.value).toMatchObject({ number: 1, year: 2026 });
    expect(i.db.movements).toEqual(d0.movements);
    expect(activeDdtOfOperation(i.db, o.id)?.id).toBe(id);
    expect(fails(i.db, saveOperationDdt, { id: randomUUID(), operationId: o.id, ...form(d0), lines: [{ productId: P1, quantity: 1 }], operationKey: key() })).toMatch(/ha già un DDT/);
    const c = must(i.db, cancelDdt, { id, reason: "Errore di prova", operationKey: key() });
    expect(c.db.movements).toEqual(d0.movements);
    expect(activeDdtOfOperation(c.db, o.id)).toBeNull();
    must(c.db, saveOperationDdt, { id: randomUUID(), operationId: o.id, ...form(d0), lines: [{ productId: P1, quantity: 1 }], operationKey: key() });
  });
  it("quantità oltre l'operazione, articolo estraneo, doppio articolo, nessuna riga → errore", () => {
    const { db, op: o } = op({});
    const other = base.products.find((p) => p.id !== P1 && p.id !== P2)!.id;
    const save = (lines: { productId: string; quantity: number }[]) => fails(db, saveOperationDdt, { id: randomUUID(), operationId: o.id, ...form(db), lines, operationKey: key() });
    expect(save([{ productId: P1, quantity: 3.001 }])).toMatch(/al massimo 3/);
    expect(save([{ productId: other, quantity: 1 }])).toMatch(/non presente nell'operazione/);
    expect(save([{ productId: P1, quantity: 1 }, { productId: P1, quantity: 1 }])).toMatch(/due volte/);
    expect(save([])).toMatch(/almeno una riga/);
  });
  it("idempotenza: stessa chiave = stesso DDT; contenuto diverso = errore", () => {
    const { db, op: o } = op({});
    const k = key();
    const id = randomUUID();
    const input = { id, operationId: o.id, ...form(db), lines: [{ productId: P1, quantity: 2 }], operationKey: k };
    const a = must(db, saveOperationDdt, input);
    const b = must(a.db, saveOperationDdt, input);
    expect(b.value.duplicate).toBe(true);
    expect(fails(a.db, saveOperationDdt, { ...input, notes: "diverso" })).toMatch(/dati diversi/);
  });
  it("operazione di un giorno precedente: senza conferma l'avviso, con conferma emesso e annotato nell'audit", () => {
    const yesterday = new Date("2026-12-14T09:00:00Z");
    const { db, op: o } = op({}, base, yesterday);
    const id = randomUUID();
    const s = must(db, saveOperationDdt, { id, operationId: o.id, ...form(db), lines: [{ productId: P1, quantity: 1 }], operationKey: key() });
    expect(fails(s.db, issueOperationDdt, { id, confirmLate: false, operationKey: key() })).toMatch(/generarlo dopo la partenza può non essere regolare/);
    const i = must(s.db, issueOperationDdt, { id, confirmLate: true, operationKey: key() });
    expect(i.db.auditLogs[0].summary).toMatch(/dopo la partenza, confermato/);
  });
  it("rettifica qualsiasi: niente DDT; carico: si registra il DDT del cliente, non uno in uscita", () => {
    const r = op({ kind: "rettifica", adjustment: "diminuzione", siteId: null, reason: "Rotto" });
    expect(fails(r.db, saveOperationDdt, { id: randomUUID(), operationId: r.op.id, ...form(r.db), lines: [{ productId: P1, quantity: 1 }], operationKey: key() })).toMatch(/solo con il motivo «Reso al cliente»/);
    const l = op({ kind: "carico", fromWarehouseId: null, toWarehouseId: central.id, siteId: null });
    expect(clientLoadsWithoutDdt(l.db).some((x) => x.id === l.op.id)).toBe(true);
    expect(fails(l.db, saveOperationDdt, { id: randomUUID(), operationId: l.op.id, ...form(l.db), lines: [{ productId: P1, quantity: 1 }], operationKey: key() })).toMatch(/DDT del cliente/);
    const c = { ddtNumber: "CL-1", ddtDate: "2026-12-15", attachmentPath: null, sender: { name: "Cliente di prova", address: "Via Cliente 1", vat: "", place: "" }, siteId: site.id, jobRef: "", notes: "" };
    const ok = must(l.db, registerOperationClientDdt, { ...c, operationId: l.op.id, operationKey: key() });
    const d = ok.db.ddtDocuments!.find((x) => x.id === ok.value.id)!;
    expect(d).toMatchObject({ direction: "entrata", supplierId: null, operationId: l.op.id, supplierNumber: "CL-1" });
    expect(clientLoadsWithoutDdt(ok.db).some((x) => x.id === l.op.id)).toBe(false);
    expect(fails(ok.db, registerOperationClientDdt, { ...c, ddtNumber: "CL-2", operationId: l.op.id, operationKey: key() })).toMatch(/ha già un DDT/);
  });
});

describe("operazione + DDT insieme", () => {
  const values = (extra: Partial<StockOperationInput> = {}): StockOperationInput => ({
    kind: "reso_fornitore", fromWarehouseId: central.id, toWarehouseId: null, siteId: null, supplierId: supplier.id, employeeId: null, adjustment: null,
    note: "", reason: "", documentRef: "", lines: [{ productId: P1, quantity: 1 }], ...extra,
  });
  it("reso a fornitore emesso subito: un'operazione, un DDT numerato, ripetizione = duplicato", () => {
    const input = { values: values(), stockOperationKey: key(), ddt: { ...form(base, { causale: "Reso a fornitore" }), lines: [{ productId: P1, quantity: 1 }] }, client: null, issue: true, operationKey: key() };
    const a = must(base, registerOperationWithDdt, input);
    expect(a.value.number).toBe(1);
    expect(a.db.stockOperations.length).toBe(base.stockOperations.length + 1);
    const b = must(a.db, registerOperationWithDdt, input);
    expect(b.value.duplicate).toBe(true);
    expect(b.db.movements.length).toBe(a.db.movements.length);
  });
  it("tutto o niente: DDT non valido → nessuna operazione", () => {
    const err = fails(base, registerOperationWithDdt, {
      values: values(), stockOperationKey: key(), ddt: { ...form(base), lines: [{ productId: P1, quantity: 2 }] }, client: null, issue: false, operationKey: key(),
    });
    expect(err).toMatch(/al massimo 1/);
  });
  it("solo il titolare", () => {
    for (const u of [foreman, worker]) {
      expect(fails(base, registerOperationWithDdt, { values: values(), stockOperationKey: key(), ddt: { ...form(base), lines: [] }, client: null, issue: false, operationKey: key() }, u)).toMatch(/non può/);
    }
  });
});

describe("articoli della commessa", () => {
  it("consegnati al cantiere proposti, con la quantità consegnata", () => {
    const { db } = op({});
    const rows = siteProducts(db, site.id);
    const p1 = rows.find((r) => r.productId === P1)!;
    expect(p1.delivered).toBeGreaterThanOrEqual(3);
  });
});

describe("comandi verso Supabase", () => {
  it("le quattro azioni sono nella lista bianca, solo online", () => {
    expect(REMOTE_COMMANDS.size).toBe(62);
    for (const a of [saveOperationDdt, issueOperationDdt, registerOperationClientDdt, registerOperationWithDdt] as Action<never, unknown>[]) {
      const c = remoteCommandFor(a)!;
      expect(c).toBeTruthy();
      expect("send" in c).toBe(true);
    }
  });
  it("payload: righe con quantità > 0; operazione con la sua chiave; DDT del cliente", () => {
    const p = operationDdtPayload({ id: "d", operationId: "o", ...form(base), lines: [{ productId: P1, quantity: 2 }, { productId: P2, quantity: 0 }], operationKey: "k" });
    expect(p).toMatchObject({ id: "d", operation_id: "o", lines: [{ product_id: P1, quantity: 2 }], operation_key: "k" });
    const r = registerWithDdtPayload({
      values: { kind: "reso_fornitore", fromWarehouseId: central.id, toWarehouseId: null, siteId: null, supplierId: supplier.id, employeeId: null, adjustment: null, note: "", reason: "", documentRef: "", lines: [{ productId: P1, quantity: 1 }] },
      stockOperationKey: "op-k", ddt: null, issue: false, operationKey: "k",
      client: { ddtNumber: " CL-1 ", ddtDate: "2026-12-15", attachmentPath: null, sender: { name: "Cliente", address: "Via", vat: "", place: "" }, siteId: null, jobRef: "", notes: "" },
    });
    expect(r).toMatchObject({ operation: { kind: "reso_fornitore", operation_key: "op-k" }, ddt: { ddt_number: "CL-1", sender_name: "Cliente" }, issue: false, operation_key: "k" });
  });
});
