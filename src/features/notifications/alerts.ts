import type { DemoDatabase } from "@/types/domain";
import { addNotification } from "@/lib/domain/core";
import { lowStockProducts, stockIndexOf } from "@/lib/domain/inventory";
import { daysUntil, isPastDate } from "@/lib/utils/dates";
import { formatDate, formatQty } from "@/lib/utils/format";

/**
 * Genera gli avvisi derivati dallo stato dei dati (non da un'azione puntuale):
 * attività in ritardo, documenti in scadenza, consegne previste, prodotti sotto scorta.
 * Ogni avviso ha una `dedupeKey`, quindi l'esecuzione ripetuta non crea duplicati.
 */
export function syncAlerts(db: DemoDatabase, ctx: { now: Date; newId: () => string }): DemoDatabase {
  let next = db;
  const siteName = (id: string | null) => db.sites.find((s) => s.id === id)?.name ?? "";

  for (const a of db.activities) {
    if (a.status === "completata" || !isPastDate(a.dueDate, ctx.now)) continue;
    next = addNotification(next, ctx, {
      type: "attivita_ritardo",
      title: `Attività in ritardo: ${a.title}`,
      message: `${siteName(a.siteId)} · doveva finire il ${formatDate(a.dueDate)}`,
      href: `/attivita?attivita=${a.id}`,
      audience: ["admin", "capocantiere"],
      siteId: a.siteId,
      dedupeKey: `attivita_ritardo:${a.id}:${a.dueDate}`,
    });
  }

  for (const d of db.documents) {
    if (!d.expiryDate || d.deletedAt || d.status === "archiviato") continue;
    const days = daysUntil(d.expiryDate, ctx.now);
    if (days > 30) continue;
    next = addNotification(next, ctx, {
      type: "documento_scadenza",
      title: days < 0 ? `Documento scaduto: ${d.name}` : `Documento in scadenza: ${d.name}`,
      // Testo salvato una volta sola: solo date assolute, mai «oggi» o «domani».
      message: days < 0 ? `Scaduto il ${formatDate(d.expiryDate)}` : `Scade il ${formatDate(d.expiryDate)}`,
      href: `/documenti?documento=${d.id}`,
      audience: ["admin"],
      siteId: d.siteId,
      dedupeKey: `documento_scadenza:${d.id}:${d.expiryDate}:${days < 0 ? "scaduto" : "scadenza"}`,
    });
  }

  for (const o of db.purchaseOrders) {
    if (!["inviato", "confermato", "parzialmente_consegnato"].includes(o.status)) continue;
    const days = daysUntil(o.expectedDate, ctx.now);
    if (days < 0 || days > 7) continue;
    const supplier = db.suppliers.find((s) => s.id === o.supplierId)?.name ?? "";
    next = addNotification(next, ctx, {
      type: "consegna_prevista",
      title: `Consegna prevista: ordine ${o.number}`,
      message: `${supplier} · prevista il ${formatDate(o.expectedDate)}`,
      href: `/acquisti/${o.id}`,
      audience: ["admin"],
      siteId: o.siteId,
      dedupeKey: `consegna_prevista:${o.id}:${o.expectedDate}`,
    });
  }

  const index = stockIndexOf(db);
  for (const { product, stock } of lowStockProducts(db, index)) {
    const already = next.notifications.some((n) => n.dedupeKey?.startsWith(`scorta_bassa:${product.id}`));
    if (already) continue;
    next = addNotification(next, ctx, {
      type: "scorta_bassa",
      title: `Sotto scorta: ${product.name}`,
      message: `Giacenza nei magazzini fissi ${formatQty(stock, product.unit)}, scorta minima ${formatQty(product.minStock, product.unit)}.`,
      href: `/magazzino/${product.id}`,
      audience: ["admin"],
      siteId: null,
      dedupeKey: `scorta_bassa:${product.id}`,
    });
  }

  return next;
}
