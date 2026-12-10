import { describe, expect, it } from "vitest";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { defaultWarehouse } from "@/lib/domain/inventory";
import { REMOTE_COMMANDS, dailyReportPayload, manualMovementCall, productRow, remoteCommandFor, stockOperationPayload } from "@/store/remote-commands";
import { createProduct, registerConsumption, registerManualMovement, updateProduct } from "@/features/inventory/service";
import { saveReportDraft, submitReport } from "@/features/reports/service";
import { approveRequest } from "@/features/procurement/requests";
import { parseServerError } from "@/repositories/supabase/server-errors";
import type { ManualMovementInput } from "@/lib/validation/schemas";
import type { Action } from "@/lib/domain/core";

const db = createDemoDatabase(new Date("2026-12-10T08:00:00Z"));
const product = db.products.find((p) => p.active)!;
const mainWh = defaultWarehouse(db)!;
const otherWh = db.warehouses.find((w) => w.id !== mainWh.id && w.active && (w.kind === "deposito" || w.kind === "principale"))!;
const site = db.sites.find((s) => !s.deletedAt)!;
const supplier = db.suppliers[0];
const KEY = "0b7c4a3e-5d2f-4c1a-9e8b-1f2d3c4b5a69";

const manual = (patch: Partial<ManualMovementInput>): ManualMovementInput => ({
  type: "carico_iniziale", productId: product.id, quantity: 4, fromWarehouseId: null, toWarehouseId: mainWh.id,
  siteId: null, supplierId: null, adjustment: "aumento", reason: "", documentRef: "DDT 12", ...patch,
});

/** Nessun costo, autore o data nei payload dei movimenti; la chiave è solo l'UUID. */
function assertCleanMovementPayload(p: Record<string, unknown>) {
  const json = JSON.stringify(p);
  for (const key of ["unit_cost", "user_id", "occurred_at", "unitCost"]) expect(json).not.toContain(`"${key}"`);
  expect(p.operation_key).toBe(KEY);
}

describe("Payload delle scritture verso Supabase", () => {
  it("movimento manuale: lo scarico a cantiere usa register_stock_movement (modalità manuale)", () => {
    const call = manualMovementCall(manual({ type: "scarico_cantiere", fromWarehouseId: mainWh.id, toWarehouseId: null, siteId: site.id }), KEY);
    expect(call.rpc).toBe("register_stock_movement");
    const p = (call.args as { p_movement: Record<string, unknown> }).p_movement;
    expect(p).toMatchObject({ mode: "manuale", type: "scarico_cantiere", product_id: product.id, quantity: 4, from_warehouse_id: mainWh.id, site_id: site.id });
    assertCleanMovementPayload(p);
  });

  it.each([
    ["carico_iniziale", "carico", { toWarehouseId: mainWh.id }, { from_warehouse_id: null, to_warehouse_id: mainWh.id }],
    ["acquisto", "acquisto", { toWarehouseId: mainWh.id, supplierId: supplier.id }, { to_warehouse_id: mainWh.id, supplier_id: supplier.id }],
    ["trasferimento", "trasferimento", { fromWarehouseId: mainWh.id, toWarehouseId: otherWh.id }, { from_warehouse_id: mainWh.id, to_warehouse_id: otherWh.id }],
    ["rettifica", "rettifica", { fromWarehouseId: mainWh.id, toWarehouseId: null, adjustment: "diminuzione", reason: "Sacchi rotti" }, { from_warehouse_id: mainWh.id, to_warehouse_id: null, adjustment: "diminuzione" }],
    ["reso_fornitore", "reso_fornitore", { fromWarehouseId: mainWh.id, toWarehouseId: null, supplierId: supplier.id }, { from_warehouse_id: mainWh.id, supplier_id: supplier.id, to_warehouse_id: null }],
    ["reso_cantiere", "reso_cantiere", { toWarehouseId: mainWh.id, siteId: site.id }, { to_warehouse_id: mainWh.id, site_id: site.id, from_warehouse_id: null }],
  ] as const)("movimento manuale «%s» → register_stock_operation (%s)", (type, kind, patch, expected) => {
    const call = manualMovementCall(manual({ type, ...patch } as Partial<ManualMovementInput>), KEY);
    expect(call.rpc).toBe("register_stock_operation");
    const p = (call.args as { p_operation: Record<string, unknown> }).p_operation;
    expect(p).toMatchObject({ kind, ...expected, lines: [{ product_id: product.id, quantity: 4 }] });
    if (kind !== "rettifica") expect(p.adjustment).toBeNull();
    if (kind !== "acquisto" && kind !== "reso_fornitore") expect(p.supplier_id).toBeNull();
    assertCleanMovementPayload(p);
  });

  it("operazione di magazzino: chiave senza prefisso (op: lo aggiunge il server)", () => {
    const p = stockOperationPayload(
      { kind: "trasferimento", fromWarehouseId: mainWh.id, toWarehouseId: otherWh.id, siteId: null, supplierId: null, employeeId: null, adjustment: "aumento", note: "", reason: "", documentRef: "", lines: [{ productId: product.id, quantity: 2 }] },
      KEY,
    );
    expect(p.operation_key).toBe(KEY);
    expect(p.adjustment).toBeNull();
    assertCleanMovementPayload(p);
  });

  it("articolo: il costo anagrafico si invia solo se noto (scheda del titolare)", () => {
    expect(productRow(db, product.id)).toMatchObject({ sku: product.sku, unit_cost: product.unitCost });
    const hidden = { ...db, products: db.products.map((p) => (p.id === product.id ? { ...p, unitCost: null } : p)) };
    expect(productRow(hidden, product.id)).not.toHaveProperty("unit_cost");
  });

  it("rapportino: testata e righe con gli id del client, nessuna foto né stato", () => {
    const report = db.dailyReports.find((r) => r.materials.length > 0 && r.works.length > 0)!;
    const p = dailyReportPayload(db, report.id);
    expect(p).toMatchObject({ id: report.id, site_id: report.siteId, date: report.date, weather: report.weather });
    expect(p).not.toHaveProperty("status");
    expect(p).not.toHaveProperty("number");
    expect(p).not.toHaveProperty("author_id");
    expect(p).not.toHaveProperty("photo_ids");
    const materials = p.materials as { id: string; source: string; warehouse_id: string | null }[];
    expect(materials.map((m) => m.id)).toEqual(report.materials.map((m) => m.id));
    for (const m of materials) if (m.source === "cantiere") expect(m.warehouse_id).toBeNull();
    expect((p.works as { id: string }[]).map((w) => w.id)).toEqual(report.works.map((w) => w.id));
  });

  it("lista bianca: solo magazzino, ubicazioni e rapportino", () => {
    expect(REMOTE_COMMANDS.size).toBe(11);
    for (const a of [createProduct, updateProduct, registerManualMovement, registerConsumption, saveReportDraft, submitReport] as Action<never, unknown>[]) {
      expect(remoteCommandFor(a)).not.toBeNull();
    }
    expect(remoteCommandFor(approveRequest)).toBeNull();
  });

  it("errori di permesso e duplicati senza codice EC_*: messaggi comprensibili", () => {
    expect(parseServerError({ message: "new row violates row-level security policy", code: "42501" })?.message).toBe("Non hai i permessi per questa operazione.");
    expect(parseServerError({ message: "duplicate key value", code: "23505" })?.message).toContain("Esiste già");
  });
});

describe("saveReportDraft con id generato dal modulo", () => {
  const user = db.users.find((u) => u.role === "capocantiere")!;
  const ctx = { user, now: new Date("2026-12-10T08:00:00Z"), newId: () => "non-usato" };
  const siteId = db.sites.find((s) => !s.deletedAt && s.foremanId === user.employeeId)!.id;
  const values = {
    siteId, date: "2026-12-10", weather: "sereno" as const, temperature: null, workers: [], works: [], materials: [],
    problems: "", delays: "", incident: { occurred: false, description: "" }, notes: "", photoIds: [],
  };
  const draftId = "6b1f9d0e-7a2c-4e3b-8c5d-0e1f2a3b4c5d";

  it("crea il rapportino con l'id del modulo; un reinvio dopo il salvataggio è un aggiornamento", () => {
    const first = saveReportDraft(db, { values, photos: [], newId: draftId }, ctx);
    expect(first.ok && first.value.id).toBe(draftId);
    if (!first.ok) return;
    const again = saveReportDraft(first.db, { values: { ...values, notes: "Seconda volta" }, photos: [], newId: draftId }, ctx);
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.db.dailyReports.filter((r) => r.id === draftId)).toHaveLength(1);
    expect(again.db.dailyReports.find((r) => r.id === draftId)?.notes).toBe("Seconda volta");
  });
});
