import { toRows, emptyReadRows, type CostRows, type ReadRows } from "@/repositories/supabase/mappers";
import type { DemoDatabase } from "@/types/domain";

/**
 * Righe come le restituirebbe il database dopo aver caricato `supabase/seed.sql`: stesse righe del seed
 * (`toRows`), con gli aggiornamenti differiti applicati e le colonne generate dal server (`seq`, id dell'audit,
 * id degli eventi e delle ubicazioni articolo, `read_at`). `withCosts: false` toglie le colonne dei costi, come
 * per `authenticated`.
 */
export function seedToReadRows(db: DemoDatabase): { rows: ReadRows; costs: CostRows } {
  const seed = toRows(db);
  const employeeSite = new Map(seed.employeeSites.map((e) => [e.id, e.site_id]));
  const orderRequest = new Map(seed.orderRequests.map((o) => [o.id, o.request_id]));
  const rows = emptyReadRows() as unknown as Record<string, Record<string, unknown>[]>;
  for (const key of Object.keys(rows)) {
    const list = (seed as unknown as Record<string, Record<string, unknown>[]>)[key];
    if (list) rows[key] = list.map((r) => ({ ...r }));
  }
  rows.employees = rows.employees.map((e) => ({ ...e, site_id: employeeSite.get(e.id as string) ?? null }));
  rows.purchase_orders = rows.purchase_orders.map((o) => ({ ...o, request_id: orderRequest.get(o.id as string) ?? null }));
  rows.stock_movements = rows.stock_movements.map((m, i) => ({ ...m, seq: i + 1, client_recorded_at: null }));
  rows.audit_logs = rows.audit_logs.map((a, i) => ({ id: i + 1, ...a, details: null }));
  rows.procurement_events = rows.procurement_events.map((e, i) => ({ id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`, ...e }));
  rows.product_locations = rows.product_locations.map((p, i) => ({ id: `00000000-0000-4000-9000-${String(i + 1).padStart(12, "0")}`, ...p }));
  rows.notification_reads = rows.notification_reads.map((r) => ({ ...r, read_at: db.seededAt }));

  const costs: CostRows = {
    products: rows.products.map((p) => ({ product_id: p.id as string, unit_cost: p.unit_cost as number })),
    employees: rows.employees.map((e) => ({ employee_id: e.id as string, hourly_cost: e.hourly_cost as number })),
    movements: rows.stock_movements.map((m) => ({ movement_id: m.id as string, seq: m.seq as number, unit_cost: m.unit_cost as number })),
    sites: rows.sites.map((s) => ({ site_id: s.id as string, budget: s.budget as number, contract_value: s.contract_value as number | null })),
    equipment: rows.equipment.map((e) => ({ equipment_id: e.id as string, daily_cost: e.daily_cost as number })),
    employeePrivate: rows.employees.map((e) => ({
      employee_id: e.id as string, status: e.status as string, hire_date: e.hire_date as string | null, notes: e.notes as string,
    })),
    supplierPrivate: rows.suppliers.map((s) => ({ supplier_id: s.id as string, payment_terms: s.payment_terms as string, iban: s.iban as string })),
  };
  // 0024: condizioni di pagamento e IBAN non leggibili dalla tabella.
  for (const r of rows.suppliers) {
    delete r.payment_terms;
    delete r.iban;
  }
  // Come per `authenticated`: le colonne dei costi non sono leggibili dalle tabelle.
  for (const r of rows.products) delete r.unit_cost;
  for (const r of rows.stock_movements) delete r.unit_cost;
  for (const r of rows.employees) {
    delete r.hourly_cost;
    // 0011: stato, data di assunzione e note riservati; la disponibilità è una colonna generata dal server.
    const s = r.status as string;
    r.availability = s === "attivo" ? "attivo" : s === "non_attivo" ? "non_attivo" : "assente";
    delete r.status;
    delete r.notes;
    delete r.hire_date;
  }
  for (const r of rows.sites) {
    delete r.budget;
    delete r.contract_value;
  }
  for (const r of rows.equipment) delete r.daily_cost;
  return { rows: rows as unknown as ReadRows, costs };
}
