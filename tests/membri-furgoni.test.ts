import { describe, expect, it } from "vitest";
import type { DemoDatabase, DemoUser, Warehouse } from "@/types/domain";
import type { Action, ActionContext } from "@/lib/domain/core";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { addWarehouseMember, canManageWarehouseMembers, removeWarehouseMember } from "@/features/inventory/warehouses";
import { registerStockOperation } from "@/features/inventory/operations";
import { canConsumeFrom, consumptionScope, materialSources, sourceOptions } from "@/lib/domain/allowed-sources";
import { canUseTemporaryWarehouse } from "@/lib/domain/inventory";
import type { StockOperationInput } from "@/lib/validation/schemas";
import { EMP, SITE, USER, WH, p } from "@/lib/seed/ids";

/**
 * Membri di furgoni e squadre (0030), stessa regola delle funzioni SQL add/remove_warehouse_member e
 * _consume_allowed. Dati inventati: due squadre di prova con responsabile Andrea, una su Condominio (cantiere di
 * Andrea) e una su Villa (cantiere di Luca). Giuseppe è operaio di Villa.
 */
const NOW = new Date("2026-12-20T09:00:00.000Z");
const SQ_COND = "sq-membri-condominio";
const SQ_VILLA = "sq-membri-villa";
const cement = p(1);
let counter = 0;

function squad(id: string, siteId: string): Warehouse {
  return {
    id, name: `Squadra ${id}`, code: id.toUpperCase().slice(0, 10), address: "", isMain: false, kind: "squadra", active: true,
    closedAt: null, createdAt: NOW.toISOString(), responsibleEmployeeId: EMP.andrea, plate: null, siteId, equipmentId: null,
  };
}

function harness() {
  let db: DemoDatabase = createDemoDatabase(NOW);
  db = { ...db, warehouses: [...db.warehouses, squad(SQ_COND, SITE.condominio), squad(SQ_VILLA, SITE.villa)] };
  const user = (id: string) => db.users.find((u) => u.id === id) as DemoUser;
  const ctx = (userId: string): ActionContext => ({ user: user(userId), now: NOW, newId: () => `mb-test-${++counter}` });
  const h = {
    get db() {
      return db;
    },
    user,
    wh: (id: string) => db.warehouses.find((w) => w.id === id)!,
    run<I, T>(action: Action<I, T>, input: I, userId: string = USER.admin) {
      const res = action(db, input, ctx(userId));
      if (res.ok) db = res.db;
      return res;
    },
    affida(to: string, qty: number) {
      const values: StockOperationInput = {
        kind: "affidamento", fromWarehouseId: WH.central, toWarehouseId: to, siteId: null, supplierId: null, employeeId: null, adjustment: null,
        note: "", reason: "", documentRef: "", lines: [{ productId: cement, quantity: qty }],
      };
      return h.run(registerStockOperation, { values, operationKey: `aff-${++counter}` });
    },
  };
  return h;
}

describe("gestione dei membri: chi può", () => {
  it("il titolare aggiunge e toglie su qualunque furgone o squadra; il reinvio non duplica", () => {
    const h = harness();
    const a = h.run(addWarehouseMember, { id: SQ_COND, employeeId: EMP.giuseppe });
    const again = h.run(addWarehouseMember, { id: SQ_COND, employeeId: EMP.giuseppe });
    expect(a.ok && a.value.duplicate).toBe(false);
    expect(again.ok && again.value.duplicate).toBe(true);
    expect(h.wh(SQ_COND).memberEmployeeIds).toEqual([EMP.giuseppe]);
    const r = h.run(removeWarehouseMember, { id: SQ_COND, employeeId: EMP.giuseppe });
    expect(r.ok && r.value.duplicate).toBe(false);
    expect(h.wh(SQ_COND).memberEmployeeIds).toBeUndefined();
  });

  it("il capocantiere gestisce i membri solo di furgoni e squadre dei suoi cantieri", () => {
    const h = harness();
    const villa = h.run(addWarehouseMember, { id: SQ_VILLA, employeeId: EMP.giuseppe }, USER.luca);
    expect(villa.ok).toBe(true);
    const other = h.run(addWarehouseMember, { id: SQ_COND, employeeId: EMP.giuseppe }, USER.luca);
    expect(other.ok).toBe(false);
    if (!other.ok) expect(other.error).toMatch(/solo furgoni e squadre dei tuoi cantieri/);
    const otherRemove = h.run(removeWarehouseMember, { id: SQ_COND, employeeId: EMP.giuseppe }, USER.luca);
    expect(otherRemove.ok).toBe(false);
    expect(h.run(addWarehouseMember, { id: WH.central, employeeId: EMP.giuseppe }, USER.luca).ok).toBe(false);
    expect(canManageWarehouseMembers(h.db, h.user(USER.luca), h.wh(WH.central))).toBe(false);
  });

  it("l'operaio non aggiunge né toglie membri, neanche sul suo cantiere", () => {
    const h = harness();
    expect(h.run(addWarehouseMember, { id: SQ_VILLA, employeeId: EMP.giuseppe }, USER.giuseppe).ok).toBe(false);
    h.run(addWarehouseMember, { id: SQ_VILLA, employeeId: EMP.giuseppe });
    expect(h.run(removeWarehouseMember, { id: SQ_VILLA, employeeId: EMP.giuseppe }, USER.giuseppe).ok).toBe(false);
    expect(h.wh(SQ_VILLA).memberEmployeeIds).toEqual([EMP.giuseppe]);
  });

  it("membri solo su furgoni e squadre aperti; il responsabile non si aggiunge", () => {
    const h = harness();
    expect(h.run(addWarehouseMember, { id: WH.central, employeeId: EMP.giuseppe }).ok).toBe(false);
    const resp = h.run(addWarehouseMember, { id: SQ_COND, employeeId: EMP.andrea });
    expect(resp.ok).toBe(false);
    if (!resp.ok) expect(resp.error).toMatch(/già il responsabile/);
  });
});

describe("scarico e visibilità del membro", () => {
  it("l'operaio scarica dalla squadra solo da membro, e la vede solo da membro", () => {
    const h = harness();
    expect(h.affida(SQ_COND, 3).ok).toBe(true);
    const giuseppe = h.user(USER.giuseppe);
    const scope = consumptionScope(giuseppe, SITE.villa);
    expect(canConsumeFrom(h.db, SQ_COND, scope)).toBe(false);
    expect(canUseTemporaryWarehouse(h.db, giuseppe, h.wh(SQ_COND))).toBe(false);

    h.run(addWarehouseMember, { id: SQ_COND, employeeId: EMP.giuseppe });
    expect(canConsumeFrom(h.db, SQ_COND, scope)).toBe(true);
    expect(canUseTemporaryWarehouse(h.db, giuseppe, h.wh(SQ_COND))).toBe(true);
    const rows = materialSources(h.db, scope).filter((s) => s.warehouseId === SQ_COND);
    expect(rows.length).toBe(1);
    expect(rows[0].isMember).toBe(true);
    expect(sourceOptions(rows, h.db.products)[0].detail).toMatch(/magazzino della tua squadra/);

    h.run(removeWarehouseMember, { id: SQ_COND, employeeId: EMP.giuseppe });
    expect(canConsumeFrom(h.db, SQ_COND, scope)).toBe(false);
  });

  it("il capocantiere vede da membro la squadra di un altro cantiere", () => {
    const h = harness();
    const luca = h.user(USER.luca);
    expect(canUseTemporaryWarehouse(h.db, luca, h.wh(SQ_COND))).toBe(false);
    h.run(addWarehouseMember, { id: SQ_COND, employeeId: EMP.luca });
    expect(canUseTemporaryWarehouse(h.db, luca, h.wh(SQ_COND))).toBe(true);
  });
});
