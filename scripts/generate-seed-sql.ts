/**
 * Genera `supabase/seed.sql` dagli stessi dati dimostrativi usati dalla demo
 * (src/lib/seed/demo-seed.ts), così database reale e demo restano coerenti.
 *
 * Uso:  npm run db:seed-sql
 *
 * Note:
 * - i profili dimostrativi vengono creati SENZA account (user_id NULL): non
 *   possono accedere. Per entrare, creare gli utenti in Supabase Auth e
 *   collegarli con `update profiles set user_id = '<uuid auth>' where email = ...`;
 * - le date sono relative al momento della generazione;
 * - i file (foto, documenti) non sono inclusi: solo i metadati.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createDemoDatabase } from "../src/lib/seed/demo-seed";
import type { DemoDatabase } from "../src/types/domain";

type Row = Record<string, unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const actor = (id: string | null | undefined) => (id && UUID.test(id) ? id : null);

class Json {
  constructor(public value: unknown) {}
}

function lit(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (v instanceof Json) return `${quote(JSON.stringify(v.value))}::jsonb`;
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error(`Numero non valido: ${v}`);
    return String(v);
  }
  if (Array.isArray(v)) return v.length ? `array[${v.map(lit).join(", ")}]::text[]` : "'{}'::text[]";
  if (typeof v === "string") return quote(v);
  throw new Error(`Tipo non supportato: ${typeof v}`);
}

function quote(s: string): string {
  return `'${s.replace(/'/g, "''")}'`;
}

function insert(table: string, rows: Row[]): string {
  if (rows.length === 0) return `-- ${table}: nessuna riga\n`;
  const cols = Object.keys(rows[0]);
  const values = rows.map((r) => `  (${cols.map((c) => lit(r[c])).join(", ")})`).join(",\n");
  return `insert into public.${table} (${cols.join(", ")}) values\n${values};\n`;
}

function build(db: DemoDatabase): string {
  const org = db.organization.id;
  const out: string[] = [];
  const add = (s: string) => out.push(s);

  add(`-- =============================================================================
-- EDILCONTROL — dati dimostrativi (generato da scripts/generate-seed-sql.ts)
-- Generato il ${new Date().toISOString()} · schema demo v${db.schemaVersion}
-- DATI FITTIZI: impresa, persone, partite IVA e importi sono inventati.
-- =============================================================================
begin;
-- Disattiva l'audit automatico durante il caricamento del seed
select set_config('edilcontrol.seeding', 'on', true);
`);

  add(insert("organizations", [{ id: org, name: db.organization.name, vat_number: db.organization.vatNumber, address: db.organization.address, city: db.organization.city, phone: db.organization.phone, email: db.organization.email }]));

  add(insert("employees", db.employees.map((e) => ({
    id: e.id, organization_id: org, first_name: e.firstName, last_name: e.lastName, job_title: e.jobTitle, phone: e.phone, email: e.email,
    site_id: null, status: e.status, hire_date: e.hireDate, skills: e.skills, hourly_cost: e.hourlyCost, notes: e.notes,
    created_at: e.createdAt, updated_at: e.updatedAt,
  }))));

  add(insert("profiles", db.users.map((u) => ({
    id: u.id, user_id: null, organization_id: org, full_name: u.fullName, email: u.email, role: u.role, employee_id: u.employeeId, title: u.title, active: true,
  }))));

  add(insert("sites", db.sites.map((s) => ({
    id: s.id, organization_id: org, code: s.code, name: s.name, client: s.client, address: s.address, city: s.city, description: s.description,
    start_date: s.startDate, expected_end_date: s.expectedEndDate, budget: s.budget, contract_value: s.contractValue, foreman_id: s.foremanId,
    status: s.status, progress: s.progress, notes: s.notes, created_at: s.createdAt, updated_at: s.updatedAt, deleted_at: s.deletedAt,
  }))));

  for (const e of db.employees.filter((x) => x.siteId)) {
    add(`update public.employees set site_id = ${lit(e.siteId)} where id = ${lit(e.id)};\n`);
  }

  add(insert("site_assignments", db.siteAssignments.map((a) => ({
    id: a.id, organization_id: org, employee_id: a.employeeId, site_id: a.siteId, start_date: a.startDate, end_date: a.endDate, note: a.note, created_by: actor(a.createdBy),
  }))));

  // Mezzi prima dei magazzini: un furgone è collegato al suo veicolo.
  add(insert("equipment", db.equipment.map((e) => ({
    id: e.id, organization_id: org, code: e.code, name: e.name, category: e.category, status: e.status, site_id: e.siteId, responsible_id: e.responsibleId,
    purchase_date: e.purchaseDate, next_maintenance: e.nextMaintenance, daily_cost: e.dailyCost, notes: e.notes, created_at: e.createdAt, updated_at: e.updatedAt,
  }))));

  // Magazzini v3: permanenti e temporanei (furgone FUR-01 con targa, responsabile e mezzo).
  add(insert("warehouses", db.warehouses.map((w) => ({
    id: w.id, organization_id: org, name: w.name, code: w.code, address: w.address, is_main: w.isMain, kind: w.kind, active: w.active,
    closed_at: w.closedAt, created_at: w.createdAt, responsible_employee_id: w.responsibleEmployeeId, plate: w.plate, site_id: w.siteId,
    equipment_id: w.equipmentId,
  }))));
  // Ubicazioni: prima quelle di primo livello, poi le figlie.
  add(insert("warehouse_locations", [...db.locations].sort((a, b) => Number(a.parentId !== null) - Number(b.parentId !== null)).map((l) => ({
    id: l.id, organization_id: org, warehouse_id: l.warehouseId, parent_id: l.parentId, name: l.name, active: l.active, created_at: l.createdAt,
  }))));

  add(insert("suppliers", db.suppliers.map((s) => ({
    id: s.id, organization_id: org, name: s.name, contact_name: s.contactName, phone: s.phone, email: s.email, address: s.address, city: s.city,
    vat_number: s.vatNumber, categories: s.categories, notes: s.notes, active: s.active, created_at: s.createdAt, updated_at: s.updatedAt,
  }))));

  add(insert("products", db.products.map((p) => ({
    id: p.id, organization_id: org, sku: p.sku, name: p.name, category: p.category, description: p.description, unit: p.unit, min_stock: p.minStock,
    unit_cost: p.unitCost, supplier_id: p.supplierId, location: p.location, active: p.active, created_at: p.createdAt, updated_at: p.updatedAt,
  }))));

  add(insert("product_locations", db.productLocations.map((pl) => ({
    organization_id: org, product_id: pl.productId, warehouse_id: pl.warehouseId, location_id: pl.locationId,
  }))));

  add(insert("stock_operations", db.stockOperations.map((o) => ({
    id: o.id, organization_id: org, number: o.number, kind: o.kind, from_warehouse_id: o.fromWarehouseId, to_warehouse_id: o.toWarehouseId,
    site_id: o.siteId, supplier_id: o.supplierId, employee_id: o.employeeId, plate_snapshot: o.plateSnapshot, note: o.note, reason: o.reason,
    document_ref: o.documentRef, user_id: actor(o.userId), operation_key: o.operationKey, occurred_at: o.occurredAt, created_at: o.createdAt,
  }))));

  add(insert("activities", db.activities.map((a) => ({
    id: a.id, organization_id: org, site_id: a.siteId, title: a.title, category: a.category, description: a.description, assignee_id: a.assigneeId,
    start_date: a.startDate, due_date: a.dueDate, status: a.status, priority: a.priority, progress: a.progress, planned_hours: a.plannedHours,
    actual_hours: a.actualHours, notes: a.notes, created_at: a.createdAt, updated_at: a.updatedAt,
  }))));

  add(insert("stock_movements", [...db.movements].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt)).map((m) => ({
    id: m.id, organization_id: org, product_id: m.productId, quantity: m.quantity, type: m.type, occurred_at: m.occurredAt, user_id: actor(m.userId),
    from_warehouse_id: m.fromWarehouseId, to_warehouse_id: m.toWarehouseId, site_id: m.siteId, supplier_id: m.supplierId, reason: m.reason,
    document_ref: m.documentRef, unit_cost: m.unitCost, source_type: m.sourceType, source_id: actor(m.sourceId), operation_key: m.operationKey, created_at: m.createdAt,
    operation_id: m.operationId ?? null, employee_id: m.employeeId ?? null,
  }))));

  add(insert("daily_reports", db.dailyReports.map((r) => ({
    id: r.id, organization_id: org, number: r.number, site_id: r.siteId, date: r.date, author_id: actor(r.authorId), weather: r.weather, temperature: r.temperature,
    problems: r.problems, delays: r.delays, notes: r.notes, status: r.status, rejection_reason: r.rejectionReason, submitted_at: r.submittedAt,
    reviewed_at: r.reviewedAt, reviewed_by: actor(r.reviewedBy), created_at: r.createdAt, updated_at: r.updatedAt,
  }))));
  add(insert("daily_report_incidents", db.dailyReports.filter((r) => r.incident.occurred || r.incident.description).map((r) => ({
    report_id: r.id, organization_id: org, occurred: r.incident.occurred, description: r.incident.description,
  }))));
  add(insert("daily_report_workers", db.dailyReports.flatMap((r) => r.workers.map((w) => ({ report_id: r.id, employee_id: w.employeeId, organization_id: org, hours: w.hours })))));
  add(insert("daily_report_works", db.dailyReports.flatMap((r) => r.works.map((w, i) => ({
    id: w.id, report_id: r.id, organization_id: org, position: i, description: w.description, activity_id: w.activityId, quantity: w.quantity, unit: w.unit,
  })))));
  add(insert("daily_report_materials", db.dailyReports.flatMap((r) => r.materials.map((m) => ({
    id: m.id, report_id: r.id, organization_id: org, product_id: m.productId, quantity: m.quantity, source: m.source, warehouse_id: m.warehouseId, movement_id: m.movementId,
  })))));

  add(insert("site_issues", db.issues.map((i) => ({
    id: i.id, organization_id: org, site_id: i.siteId, title: i.title, description: i.description, severity: i.severity, status: i.status,
    reported_by: actor(i.reportedBy), report_id: i.reportId, created_at: i.createdAt, resolved_at: i.resolvedAt, resolved_by: actor(i.resolvedBy), resolution_note: i.resolutionNote,
  }))));

  add(insert("photos", db.photos.map((p) => ({
    id: p.id, organization_id: org, site_id: p.siteId, report_id: p.reportId, issue_id: p.issueId, caption: p.caption, file_name: p.fileName,
    storage_path: "", size_bytes: p.sizeBytes, width: p.width, height: p.height, uploaded_by: actor(p.uploadedBy), taken_at: p.takenAt, created_at: p.createdAt,
  }))));

  add(insert("purchase_orders", db.purchaseOrders.map((o) => ({
    id: o.id, organization_id: org, number: o.number, supplier_id: o.supplierId, site_id: o.siteId, request_id: null, order_date: o.orderDate,
    expected_date: o.expectedDate, status: o.status, notes: o.notes, created_by: actor(o.createdBy), created_at: o.createdAt, updated_at: o.updatedAt,
  }))));
  add(insert("purchase_order_items", db.purchaseOrders.flatMap((o) => o.items.map((it) => ({
    id: it.id, order_id: o.id, organization_id: org, product_id: it.productId, quantity: it.quantity, unit_price: it.unitPrice, quantity_received: it.quantityReceived,
  })))));
  add(insert("purchase_order_deliveries", db.purchaseOrders.flatMap((o) => o.deliveries.map((d) => ({
    id: d.id, order_id: o.id, organization_id: org, delivered_at: d.date, ddt_number: d.ddtNumber, warehouse_id: d.warehouseId, user_id: actor(d.userId), note: d.note,
  })))));
  add(insert("purchase_order_delivery_lines", db.purchaseOrders.flatMap((o) => o.deliveries.flatMap((d) => d.lines.map((l) => ({
    delivery_id: d.id, item_id: l.itemId, organization_id: org, quantity: l.quantity, movement_id: l.movementId,
  }))))));

  add(insert("material_requests", db.materialRequests.map((r) => ({
    id: r.id, organization_id: org, number: r.number, site_id: r.siteId, requester_id: actor(r.requesterId), request_date: r.requestDate, needed_by: r.neededBy,
    priority: r.priority, status: r.status, notes: r.notes, rejection_reason: r.rejectionReason, purchase_order_id: r.purchaseOrderId,
    created_at: r.createdAt, updated_at: r.updatedAt,
  }))));
  for (const o of db.purchaseOrders.filter((x) => x.requestId)) {
    add(`update public.purchase_orders set request_id = ${lit(o.requestId)} where id = ${lit(o.id)};\n`);
  }
  add(insert("material_request_items", db.materialRequests.flatMap((r) => r.items.map((it) => ({
    id: it.id, request_id: r.id, organization_id: org, product_id: it.productId, quantity_requested: it.quantityRequested,
    quantity_approved: it.quantityApproved, quantity_delivered: it.quantityDelivered, note: it.note,
  })))));
  add(insert("material_request_deliveries", db.materialRequests.flatMap((r) => r.deliveries.map((d) => ({
    id: d.id, request_id: r.id, organization_id: org, delivered_at: d.date, warehouse_id: d.warehouseId, user_id: actor(d.userId), note: d.note,
  })))));
  add(insert("material_request_delivery_lines", db.materialRequests.flatMap((r) => r.deliveries.flatMap((d) => d.lines.map((l) => ({
    delivery_id: d.id, item_id: l.itemId, organization_id: org, quantity: l.quantity, movement_id: l.movementId,
  }))))));
  add(insert("procurement_events", [
    ...db.materialRequests.flatMap((r) => r.history.map((h) => ({ organization_id: org, request_id: r.id, order_id: null, at: h.at, user_id: actor(h.userId), label: h.label }))),
    ...db.purchaseOrders.flatMap((o) => o.history.map((h) => ({ organization_id: org, request_id: null, order_id: o.id, at: h.at, user_id: actor(h.userId), label: h.label }))),
  ]));

  add(insert("equipment_assignments", db.equipmentAssignments.map((a) => ({
    id: a.id, organization_id: org, equipment_id: a.equipmentId, site_id: a.siteId, responsible_id: a.responsibleId, start_date: a.startDate, end_date: a.endDate,
    note: a.note, created_by: actor(a.createdBy),
  }))));

  add(insert("documents", db.documents.map((d) => ({
    id: d.id, organization_id: org, name: d.name, category: d.category, site_id: d.siteId, date: d.date, author_id: actor(d.authorId), status: d.status,
    expiry_date: d.expiryDate, file_name: d.fileName, mime_type: d.mimeType, size_bytes: d.sizeBytes, storage_path: "", notes: d.notes,
    created_at: d.createdAt, updated_at: d.updatedAt, deleted_at: d.deletedAt,
  }))));

  add(insert("expenses", db.expenses.map((e) => ({
    id: e.id, organization_id: org, site_id: e.siteId, category: e.category, nature: e.nature, description: e.description, amount: e.amount, date: e.date,
    supplier_id: e.supplierId, document_ref: e.documentRef, created_by: actor(e.createdBy), created_at: e.createdAt,
  }))));

  add(insert("notifications", db.notifications.map((n) => ({
    id: n.id, organization_id: org, type: n.type, title: n.title, message: n.message, href: n.href, audience: n.audience, site_id: n.siteId,
    dedupe_key: n.dedupeKey, created_at: n.createdAt,
  }))));
  add(insert("notification_reads", db.notifications.flatMap((n) => n.readBy.filter((u) => UUID.test(u)).map((u) => ({ notification_id: n.id, profile_id: u })))));

  add(insert("audit_logs", db.auditLogs.map((l) => ({
    organization_id: org, at: l.at, profile_id: actor(l.userId), action: l.action, entity_type: l.entityType, entity_id: actor(l.entityId), summary: l.summary,
  }))));

  add(insert("document_counters", Object.entries(db.counters).flatMap(([k, value]) => {
    const [key, year] = k.split(":");
    return year && /^\d{4}$/.test(year) ? [{ organization_id: org, key, year: Number(year), value }] : [];
  })));

  add("select set_config('edilcontrol.seeding', 'off', true);\ncommit;\n");
  return out.join("\n");
}

const target = resolve(process.cwd(), process.argv[2] ?? "supabase/seed.sql");
mkdirSync(dirname(target), { recursive: true });
const sql = build(createDemoDatabase(new Date()));
writeFileSync(target, sql, "utf8");
console.log(`Seed SQL scritto in ${target} (${(sql.length / 1024).toFixed(1)} KB)`);
