import type { DemoDatabase } from "@/types/domain";
import { buildStockIndex } from "./inventory";
import { roundQty } from "./core";

/**
 * Controlli di integrità referenziale (equivalenti alle FOREIGN KEY e ai vincoli
 * UNIQUE / CHECK del database). Restituisce l'elenco dei problemi trovati.
 */
export function validateDatabaseIntegrity(db: DemoDatabase): string[] {
  const errors: string[] = [];
  const ids = (list: { id: string }[]) => new Set(list.map((x) => x.id));
  const sites = ids(db.sites);
  const employees = ids(db.employees);
  const users = ids(db.users);
  const products = ids(db.products);
  const warehouses = ids(db.warehouses);
  const suppliers = ids(db.suppliers);
  const reports = ids(db.dailyReports);
  const movements = ids(db.movements);
  const activities = ids(db.activities);

  const ref = (ok: boolean, msg: string) => {
    if (!ok) errors.push(msg);
  };
  const unique = (values: string[], what: string) => {
    const seen = new Set<string>();
    for (const v of values) {
      if (seen.has(v)) errors.push(`${what} duplicato: ${v}`);
      seen.add(v);
    }
  };

  unique(
    Object.entries(db)
      .filter(([, v]) => Array.isArray(v))
      .flatMap(([, v]) => (v as { id?: string }[]).map((x) => x.id ?? ""))
      .filter(Boolean),
    "ID",
  );
  unique(db.sites.map((s) => s.code), "Codice cantiere");
  unique(db.products.map((p) => p.sku), "SKU");
  unique(db.dailyReports.map((r) => r.number), "Numero rapportino");
  unique(db.materialRequests.map((r) => r.number), "Numero richiesta");
  unique(db.purchaseOrders.map((o) => o.number), "Numero ordine");
  unique(db.movements.map((m) => m.operationKey), "Chiave operazione movimento");

  for (const s of db.sites) {
    ref(!s.foremanId || employees.has(s.foremanId), `Cantiere ${s.code}: capocantiere inesistente`);
    ref(s.progress >= 0 && s.progress <= 100, `Cantiere ${s.code}: avanzamento fuori intervallo`);
    ref(s.budget >= 0, `Cantiere ${s.code}: budget negativo`);
  }
  for (const e of db.employees) ref(!e.siteId || sites.has(e.siteId), `Dipendente ${e.lastName}: cantiere inesistente`);
  for (const a of db.activities) {
    ref(sites.has(a.siteId), `Attività ${a.title}: cantiere inesistente`);
    ref(!a.assigneeId || employees.has(a.assigneeId), `Attività ${a.title}: responsabile inesistente`);
  }
  for (const r of db.dailyReports) {
    ref(sites.has(r.siteId), `Rapportino ${r.number}: cantiere inesistente`);
    ref(users.has(r.authorId), `Rapportino ${r.number}: autore inesistente`);
    for (const w of r.workers) ref(employees.has(w.employeeId), `Rapportino ${r.number}: dipendente inesistente`);
    for (const w of r.works) ref(!w.activityId || activities.has(w.activityId), `Rapportino ${r.number}: attività inesistente`);
    for (const m of r.materials) {
      ref(products.has(m.productId), `Rapportino ${r.number}: prodotto inesistente`);
      ref(!m.movementId || movements.has(m.movementId), `Rapportino ${r.number}: movimento inesistente`);
    }
  }
  unique(db.workEntries.map((w) => w.number), "Numero registrazione lavoro");
  const photoIds = ids(db.photos);
  for (const w of db.workEntries) {
    ref(sites.has(w.siteId), `Lavoro ${w.number}: cantiere inesistente`);
    ref(activities.has(w.activityId), `Lavoro ${w.number}: attività inesistente`);
    ref(employees.has(w.employeeId), `Lavoro ${w.number}: dipendente inesistente`);
    ref(users.has(w.authorId), `Lavoro ${w.number}: autore inesistente`);
    for (const m of w.materials) ref(products.has(m.productId) && m.quantity > 0, `Lavoro ${w.number}: materiale non valido`);
    for (const pid of w.photoIds) ref(photoIds.has(pid), `Lavoro ${w.number}: foto inesistente`);
    ref(!w.reportId || reports.has(w.reportId), `Lavoro ${w.number}: rapportino inesistente`);
    ref(!w.reportId || w.status === "verificato", `Lavoro ${w.number}: usato in un rapportino senza conferma`);
    ref(!w.reportId || Boolean(db.dailyReports.find((r) => r.id === w.reportId)?.workEntryIds?.includes(w.id)), `Lavoro ${w.number}: collegamento al rapportino incoerente`);
  }
  for (const r of db.dailyReports) {
    for (const wid of r.workEntryIds ?? []) ref(db.workEntries.find((w) => w.id === wid)?.reportId === r.id, `Rapportino ${r.number}: registrazione ${wid} non collegata`);
  }
  for (const p of db.photos) {
    ref(sites.has(p.siteId), `Foto ${p.id}: cantiere inesistente`);
    ref(!p.reportId || reports.has(p.reportId), `Foto ${p.id}: rapportino inesistente`);
  }
  for (const p of db.products) ref(!p.supplierId || suppliers.has(p.supplierId), `Prodotto ${p.sku}: fornitore inesistente`);
  for (const m of db.movements) {
    ref(products.has(m.productId), `Movimento ${m.id}: prodotto inesistente`);
    ref(m.quantity > 0, `Movimento ${m.id}: quantità non positiva`);
    ref(!m.fromWarehouseId || warehouses.has(m.fromWarehouseId), `Movimento ${m.id}: magazzino origine inesistente`);
    ref(!m.toWarehouseId || warehouses.has(m.toWarehouseId), `Movimento ${m.id}: magazzino destinazione inesistente`);
    ref(!m.siteId || sites.has(m.siteId), `Movimento ${m.id}: cantiere inesistente`);
  }
  for (const r of db.materialRequests) {
    ref(sites.has(r.siteId), `Richiesta ${r.number}: cantiere inesistente`);
    for (const it of r.items) {
      ref(products.has(it.productId), `Richiesta ${r.number}: prodotto inesistente`);
      ref(it.quantityDelivered <= (it.quantityApproved ?? 0) || it.quantityDelivered === 0, `Richiesta ${r.number}: consegnato oltre l'approvato`);
      ref(roundQty(it.quantityDelivered + (it.quantityClosed ?? 0)) <= (it.quantityApproved ?? 0) || !it.quantityClosed, `Richiesta ${r.number}: consegnato più chiuso oltre l'approvato`);
    }
    for (const d of r.deliveries) for (const l of d.lines) ref(movements.has(l.movementId), `Richiesta ${r.number}: movimento consegna inesistente`);
  }
  for (const o of db.purchaseOrders) {
    ref(suppliers.has(o.supplierId), `Ordine ${o.number}: fornitore inesistente`);
    ref(!o.siteId || sites.has(o.siteId), `Ordine ${o.number}: cantiere inesistente`);
    for (const it of o.items) {
      ref(it.quantityReceived <= it.quantity, `Ordine ${o.number}: ricevuto oltre l'ordinato`);
      ref(roundQty(it.quantityReceived + (it.quantityClosed ?? 0)) <= it.quantity, `Ordine ${o.number}: ricevuto più chiuso oltre l'ordinato`);
    }
    for (const d of o.deliveries) for (const l of d.lines) ref(movements.has(l.movementId), `Ordine ${o.number}: movimento ricevimento inesistente`);
  }
  for (const e of db.equipment) ref(!e.siteId || sites.has(e.siteId), `Attrezzatura ${e.code}: cantiere inesistente`);
  for (const d of db.documents) ref(!d.siteId || sites.has(d.siteId), `Documento ${d.name}: cantiere inesistente`);
  for (const x of db.expenses) ref(sites.has(x.siteId), `Costo ${x.description}: cantiere inesistente`);

  const index = buildStockIndex(db.movements);
  for (const [productId, byWh] of index) {
    for (const [wh, q] of byWh) if (q < 0) errors.push(`Giacenza negativa: prodotto ${productId} in ${wh}`);
  }
  return errors;
}
