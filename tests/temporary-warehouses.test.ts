import { beforeEach, describe, expect, it } from "vitest";
import type { DemoDatabase, DemoUser, StockOperationKind } from "@/types/domain";
import type { Action, ActionContext } from "@/lib/domain/core";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { getStock, stockIndexOf } from "@/lib/domain/inventory";
import { validateDatabaseIntegrity } from "@/lib/domain/integrity";
import { registerStockOperation } from "@/features/inventory/operations";
import { closeWarehouse } from "@/features/inventory/warehouses";
import {
  canCountWarehouse,
  countLineError,
  pendingForWarehouse,
  registerStockCount,
  residualLines,
  returnPlan,
  shortageSummary,
  topUpPlan,
  visibleTemporaryWarehouses,
} from "@/features/inventory/temporary";
import type { StockCountInput, StockOperationInput } from "@/lib/validation/schemas";
import { EMP, SITE, USER, WH, p } from "@/lib/seed/ids";

/** Dati inventati: il furgone demo FUR-01 (responsabile Giuseppe, operaio) e un secondo operaio di prova. */
const NOW = new Date("2026-12-11T17:00:00.000Z");
const OTHER_WORKER = "u-operaio-prova";
const cement = p(1); // 125 sacchi nel Centrale
const sand = p(2);
let counter = 0;

function harness() {
  let db: DemoDatabase = createDemoDatabase(NOW);
  db = {
    ...db,
    users: [...db.users, { id: OTHER_WORKER, fullName: "Operaio Di Prova", email: "prova@example.invalid", role: "operaio", employeeId: EMP.matteo, title: "Manovale" }],
  };
  const user = (id: string) => db.users.find((u) => u.id === id) as DemoUser;
  const ctx = (userId: string): ActionContext => ({ user: user(userId), now: NOW, newId: () => `tw-test-${++counter}` });
  const h = {
    get db() {
      return db;
    },
    user,
    run<I, T>(action: Action<I, T>, input: I, userId: string = USER.admin) {
      const res = action(db, input, ctx(userId));
      if (res.ok) db = res.db;
      return res;
    },
    op(kind: StockOperationKind, values: Partial<StockOperationInput>, userId: string = USER.admin, key = `k-${++counter}`) {
      const full: StockOperationInput = {
        kind, fromWarehouseId: null, toWarehouseId: null, siteId: null, supplierId: null, employeeId: null, adjustment: null,
        note: "", reason: "", documentRef: "", lines: [{ productId: cement, quantity: 1 }], ...values,
      };
      return h.run(registerStockOperation, { values: full, operationKey: key }, userId);
    },
    count(lines: StockCountInput["lines"], userId: string = USER.giuseppe, key = `c-${++counter}`) {
      return h.run(registerStockCount, { values: { warehouseId: WH.furgone, lines }, countKey: key }, userId);
    },
    totalStock: (productId: string) => db.warehouses.reduce((s, w) => s + getStock(db, productId, w.id), 0),
  };
  return h;
}

const error = (res: { ok: true } | { ok: false; error: string }) => (res.ok ? "" : res.error);

describe("Magazzini temporanei", () => {
  let h: ReturnType<typeof harness>;
  beforeEach(() => {
    h = harness();
  });

  it("la somma delle giacenze di tutti i magazzini non cambia con affidamento e rientro", () => {
    const before = h.totalStock(cement);
    expect(error(h.op("affidamento", { fromWarehouseId: WH.central, toWarehouseId: WH.furgone, lines: [{ productId: cement, quantity: 10 }] }))).toBe("");
    expect(h.totalStock(cement)).toBe(before);
    expect(getStock(h.db, cement, WH.furgone)).toBe(10);
    expect(error(h.op("rientro", { fromWarehouseId: WH.furgone, toWarehouseId: WH.central, lines: [{ productId: cement, quantity: 4 }] }))).toBe("");
    expect(h.totalStock(cement)).toBe(before);
    expect(getStock(h.db, cement, WH.furgone)).toBe(6);
  });

  it("rabbocco «porta a»: residuo 3, obiettivo 10 → affida 7; chi è già sopra l'obiettivo non entra", () => {
    const plan = topUpPlan(
      [{ productId: cement, quantity: 3 }, { productId: sand, quantity: 12 }],
      [{ productId: cement, target: 10 }, { productId: sand, target: 10 }, { productId: p(3), target: 5 }],
    );
    expect(plan.lines).toEqual([{ productId: cement, quantity: 7 }, { productId: p(3), quantity: 5 }]);
    expect(plan.rows.find((r) => r.productId === sand)).toMatchObject({ toAssign: 0, excess: 2 });
  });

  it("rientro: tutto il residuo o una parte, mai oltre il residuo", () => {
    const residuals = [{ productId: cement, quantity: 3 }, { productId: sand, quantity: 2 }];
    expect(returnPlan(residuals).lines).toEqual(residuals);
    expect(returnPlan(residuals, { [cement]: 1 }).lines).toEqual([{ productId: cement, quantity: 1 }]);
    expect(returnPlan(residuals, { [cement]: 4 }).errors).toHaveLength(1);
  });

  it("chiusura rifiutata se c'è giacenza; riuscita dopo il rientro di tutto", () => {
    h.op("affidamento", { fromWarehouseId: WH.central, toWarehouseId: WH.furgone, lines: [{ productId: cement, quantity: 2 }] });
    expect(error(h.run(closeWarehouse, { id: WH.furgone }))).toMatch(/contiene ancora 1 articolo/);
    const lines = returnPlan(residualLines(h.db, stockIndexOf(h.db), WH.furgone)).lines;
    expect(error(h.op("rientro", { fromWarehouseId: WH.furgone, toWarehouseId: WH.central, lines }))).toBe("");
    expect(error(h.run(closeWarehouse, { id: WH.furgone }))).toBe("");
    expect(h.db.warehouses.find((w) => w.id === WH.furgone)?.active).toBe(false);
  });

  it("conta: le differenze diventano rettifiche per motivo, con il responsabile come persona", () => {
    h.op("affidamento", { fromWarehouseId: WH.central, toWarehouseId: WH.furgone, lines: [{ productId: cement, quantity: 10 }, { productId: sand, quantity: 5 }] });
    const res = h.count([
      { productId: cement, expected: 10, counted: 8, reason: "rotto" },
      { productId: sand, expected: 5, counted: 6, reason: "eccedenza" },
    ]);
    expect(error(res)).toBe("");
    if (!res.ok) return;
    expect(res.value).toMatchObject({ differences: 2, duplicate: false });
    expect(res.value.operations.map((o) => o.reason)).toEqual(["rotto", "eccedenza"]);
    const ops = h.db.stockOperations.filter((o) => o.countId === res.value.countId);
    expect(ops).toHaveLength(2);
    for (const o of ops) expect(o).toMatchObject({ kind: "rettifica", employeeId: EMP.giuseppe });
    const broken = ops.find((o) => o.adjustmentReason === "rotto")!;
    expect(broken).toMatchObject({ fromWarehouseId: WH.furgone, toWarehouseId: null });
    const lines = h.db.movements.filter((m) => m.operationId === broken.id);
    expect(lines).toEqual([expect.objectContaining({ productId: cement, quantity: 2, type: "rettifica", employeeId: EMP.giuseppe })]);
    expect(getStock(h.db, cement, WH.furgone)).toBe(8);
    expect(getStock(h.db, sand, WH.furgone)).toBe(6);
    expect(h.db.stockCounts).toHaveLength(1);
    expect(validateDatabaseIntegrity(h.db)).toEqual([]);
  });

  it("conta: motivo obbligatorio e coerente, nessuna differenza = nessun movimento, ripetizione = duplicato", () => {
    h.op("affidamento", { fromWarehouseId: WH.central, toWarehouseId: WH.furgone, lines: [{ productId: cement, quantity: 10 }] });
    expect(countLineError({ expected: 10, counted: 9, reason: null })).toMatch(/motivo/);
    expect(countLineError({ expected: 10, counted: 9, reason: "eccedenza" })).toMatch(/ammanco, rotto o smarrito/);
    expect(countLineError({ expected: 10, counted: 11, reason: "ammanco" })).toMatch(/eccedenza/);
    expect(countLineError({ expected: 10, counted: 10, reason: null })).toBeNull();
    expect(error(h.count([{ productId: cement, expected: 10, counted: 9, reason: null }]))).toMatch(/motivo/);

    const movementsBefore = h.db.movements.length;
    const same = h.count([{ productId: cement, expected: 10, counted: 10, reason: null }], USER.giuseppe, "conta-uguale");
    expect(same.ok && same.value.differences).toBe(0);
    expect(h.db.movements.length).toBe(movementsBefore);
    const again = h.count([{ productId: cement, expected: 10, counted: 10, reason: null }], USER.giuseppe, "conta-uguale");
    expect(again.ok && again.value.duplicate).toBe(true);
    expect(h.db.stockCounts).toHaveLength(1);
    expect(error(h.count([{ productId: cement, expected: 10, counted: 9, reason: "ammanco" }], USER.giuseppe, "conta-uguale"))).toMatch(/dati diversi/);
  });

  it("conta: rifiutata se la giacenza è cambiata dall'inizio della conta", () => {
    h.op("affidamento", { fromWarehouseId: WH.central, toWarehouseId: WH.furgone, lines: [{ productId: cement, quantity: 10 }] });
    h.op("consumo", { fromWarehouseId: WH.furgone, siteId: SITE.villa, lines: [{ productId: cement, quantity: 3 }] }, USER.giuseppe);
    const before = h.db.movements.length;
    expect(error(h.count([{ productId: cement, expected: 10, counted: 6, reason: "ammanco" }]))).toMatch(/è cambiata/);
    expect(h.db.movements.length).toBe(before);
    expect(h.db.stockCounts).toHaveLength(0);
  });

  it("conta: solo il titolare o il responsabile del magazzino", () => {
    h.op("affidamento", { fromWarehouseId: WH.central, toWarehouseId: WH.furgone, lines: [{ productId: cement, quantity: 1 }] });
    const line = [{ productId: cement, expected: 1, counted: 1, reason: null }];
    expect(error(h.count(line, OTHER_WORKER))).toMatch(/titolare o il responsabile/);
    expect(error(h.count(line, USER.luca))).toMatch(/titolare o il responsabile/);
    expect(error(h.count(line, USER.admin))).toBe("");
    expect(canCountWarehouse(h.user(USER.giuseppe), { responsibleEmployeeId: EMP.giuseppe })).toBe(true);
  });

  it("un operaio responsabile del furgone lo vede con la sua giacenza; un altro operaio no", () => {
    h.op("affidamento", { fromWarehouseId: WH.central, toWarehouseId: WH.furgone, lines: [{ productId: cement, quantity: 10 }] });
    const giuseppe = visibleTemporaryWarehouses(h.db, h.user(USER.giuseppe));
    expect(giuseppe.map((w) => w.id)).toEqual([WH.furgone]);
    expect(residualLines(h.db, stockIndexOf(h.db), WH.furgone)).toEqual([{ productId: cement, quantity: 10 }]);
    expect(visibleTemporaryWarehouses(h.db, h.user(OTHER_WORKER))).toEqual([]);
    // L'altro operaio non può nemmeno consumarne il materiale.
    expect(error(h.op("consumo", { fromWarehouseId: WH.furgone, siteId: SITE.villa, employeeId: EMP.matteo }, OTHER_WORKER))).not.toBe("");
  });

  it("scenario: affida 10, consumo 7, rabbocca a 10, conta, rientro", () => {
    const total = h.totalStock(cement);
    h.op("affidamento", { fromWarehouseId: WH.central, toWarehouseId: WH.furgone, lines: [{ productId: cement, quantity: 10 }] });
    expect(error(h.op("consumo", { fromWarehouseId: WH.furgone, siteId: SITE.villa, lines: [{ productId: cement, quantity: 7 }] }, USER.giuseppe))).toBe("");
    const residual = residualLines(h.db, stockIndexOf(h.db), WH.furgone);
    expect(residual).toEqual([{ productId: cement, quantity: 3 }]);
    const plan = topUpPlan(residual, [{ productId: cement, target: 10 }]);
    expect(plan.lines).toEqual([{ productId: cement, quantity: 7 }]);
    expect(error(h.op("affidamento", { fromWarehouseId: WH.central, toWarehouseId: WH.furgone, note: "Rabbocco", lines: plan.lines }))).toBe("");
    expect(getStock(h.db, cement, WH.furgone)).toBe(10);
    expect(error(h.count([{ productId: cement, expected: 10, counted: 9, reason: "ammanco" }]))).toBe("");
    expect(getStock(h.db, cement, WH.furgone)).toBe(9);
    const back = returnPlan(residualLines(h.db, stockIndexOf(h.db), WH.furgone)).lines;
    expect(error(h.op("rientro", { fromWarehouseId: WH.furgone, toWarehouseId: WH.central, lines: back }))).toBe("");
    expect(getStock(h.db, cement, WH.furgone)).toBe(0);
    // Usati 7 in cantiere, 1 ammanco: il resto è tornato.
    expect(h.totalStock(cement)).toBe(total - 7 - 1);
    expect(validateDatabaseIntegrity(h.db)).toEqual([]);

    const summary = shortageSummary(h.db, "tutto", true);
    expect(summary).toHaveLength(1);
    expect(summary[0]).toMatchObject({ employeeId: EMP.giuseppe, counts: 1 });
    expect(summary[0].byReason.ammanco).toMatchObject({ lines: 1, quantity: -1 });
    expect(summary[0].netValue).toBeLessThan(0);
    expect(shortageSummary(h.db, "tutto", false)[0].netValue).toBeNull();
  });

  it("affidamento al cantiere senza magazzino: il magazzino di cantiere si crea una sola volta", () => {
    const opened = () => h.db.warehouses.filter((w) => w.kind === "cantiere" && w.siteId === SITE.villa && w.active);
    expect(opened()).toHaveLength(0);
    expect(error(h.op("affidamento", { fromWarehouseId: WH.central, siteId: SITE.villa, lines: [{ productId: cement, quantity: 2 }] }))).toBe("");
    expect(opened()).toHaveLength(1);
    const wh = opened()[0];
    expect(wh.code).toMatch(/^CANT-/);
    expect(wh.responsibleEmployeeId).toBe(h.db.sites.find((s) => s.id === SITE.villa)!.foremanId);
    expect(error(h.op("affidamento", { fromWarehouseId: WH.central, siteId: SITE.villa, lines: [{ productId: cement, quantity: 1 }] }))).toBe("");
    expect(opened()).toHaveLength(1);
    expect(getStock(h.db, cement, wh.id)).toBe(3);
  });

  it("coda: le voci non inviate che toccano il magazzino si contano", () => {
    const entries = [
      { status: "in_attesa", payload: { from_warehouse_id: WH.furgone } },
      { status: "rifiutata", payload: { to_warehouse_id: WH.furgone } },
      { status: "in_attesa", payload: { warehouse_id: WH.central } },
    ];
    expect(pendingForWarehouse(entries, WH.furgone)).toBe(1);
  });
});
