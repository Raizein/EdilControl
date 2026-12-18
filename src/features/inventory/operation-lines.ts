import type { DemoDatabase, DemoUser, ID, ReturnDestination, StockOperationKind, Warehouse } from "@/types/domain";
import { roundQty } from "@/lib/domain/core";
import { canUseTemporaryWarehouse, isPermanentWarehouse, stockFromIndex, type StockIndex } from "@/lib/domain/inventory";
import { can, stockOperationPermission } from "@/lib/permissions";
import { STOCK_OPERATION_KIND } from "@/config/labels";

/**
 * Logica pura del modulo «Operazione di magazzino» (righe, disponibilità, magazzini ammessi). Nessun DOM:
 * testata in tests/operation-lines.test.ts. I controlli definitivi restano in `registerStockOperation` e sul server.
 */

export interface DraftLine {
  /** Chiave stabile della riga nel modulo (non è la chiave dell'operazione). */
  key: string;
  productId: ID;
  /** NaN finché l'utente non scrive la quantità. */
  quantity: number;
}

const qty = (n: number) => (Number.isFinite(n) ? n : 0);

/**
 * Aggiunge un articolo. Se è già presente, la quantità si somma alla riga esistente (una riga per articolo,
 * come richiede il server) e `merged` è vero.
 */
export function addLine(lines: DraftLine[], productId: ID, quantity: number, key: string): { lines: DraftLine[]; merged: boolean } {
  const existing = lines.find((l) => l.productId === productId);
  if (existing) {
    const sum = Number.isFinite(quantity) || Number.isFinite(existing.quantity) ? roundQty(qty(existing.quantity) + qty(quantity)) : Number.NaN;
    return { lines: lines.map((l) => (l.key === existing.key ? { ...l, quantity: sum } : l)), merged: true };
  }
  return { lines: [...lines, { key, productId, quantity }], merged: false };
}

/** Cambia l'articolo di una riga: se l'articolo è già in un'altra riga, le due righe si uniscono. */
export function changeLineProduct(lines: DraftLine[], key: string, productId: ID): { lines: DraftLine[]; merged: boolean } {
  const line = lines.find((l) => l.key === key);
  if (!line || line.productId === productId) return { lines, merged: false };
  const other = lines.find((l) => l.key !== key && l.productId === productId);
  if (!other) return { lines: lines.map((l) => (l.key === key ? { ...l, productId } : l)), merged: false };
  const merged = addLine(removeLine(lines, key), productId, line.quantity, key);
  return { lines: merged.lines, merged: true };
}

export function removeLine(lines: DraftLine[], key: string): DraftLine[] {
  return lines.filter((l) => l.key !== key);
}

export function setLineQuantity(lines: DraftLine[], key: string, quantity: number): DraftLine[] {
  return lines.map((l) => (l.key === key ? { ...l, quantity } : l));
}

export interface LineAvailability {
  /** Giacenza attuale nel magazzino di origine. */
  available: number;
  /** Quantità richiesta dalla riga. */
  requested: number;
  /** Vero se la riga chiede più di quanto disponibile. */
  short: boolean;
}

/**
 * Disponibilità per riga nel magazzino di origine. `null` se l'operazione non preleva da un magazzino
 * (carico, acquisto, reso da cantiere, rettifica in aumento).
 */
export function lineAvailability(index: StockIndex, fromWarehouseId: ID | null, lines: DraftLine[]): Map<string, LineAvailability> | null {
  if (!fromWarehouseId) return null;
  const out = new Map<string, LineAvailability>();
  for (const l of lines) {
    const available = stockFromIndex(index, l.productId, fromWarehouseId);
    const requested = qty(l.quantity);
    out.set(l.key, { available, requested, short: requested > available });
  }
  return out;
}

/** Tipi di operazione che l'utente può registrare, nell'ordine del menu. */
export function allowedOperationKinds(user: Pick<DemoUser, "role">): StockOperationKind[] {
  return (Object.keys(STOCK_OPERATION_KIND) as StockOperationKind[]).filter((k) => can(user.role, stockOperationPermission(k)));
}

/**
 * Destinazione di reso o rientro vista come magazzino, con SOLO id, nome e tipo: nessun indirizzo, responsabile,
 * giacenza o contenuto. Non entra mai in `db.warehouses`.
 */
export function destinationStub(d: ReturnDestination): Warehouse {
  return {
    id: d.id, name: d.name, code: "", address: "", isMain: d.kind === "principale", kind: d.kind, active: true, closedAt: null,
    createdAt: "", responsibleEmployeeId: null, plate: null, siteId: null, equipmentId: null,
  };
}

export interface OperationWarehouseOptions {
  /** Magazzini di origine ammessi; `null` se il tipo non ha origine. */
  from: Warehouse[] | null;
  /** Magazzini di destinazione ammessi; `null` se il tipo non ha destinazione. */
  to: Warehouse[] | null;
}

/**
 * Magazzini proponibili per tipo e ruolo, secondo la tabella di `operations.ts`. Usa solo i magazzini presenti nel
 * database dell'utente (per chi non è titolare sono già filtrati da `can_access_warehouse`): un magazzino non
 * visibile non compare e non produce errori. Solo magazzini aperti.
 */
export function operationWarehouseOptions(db: DemoDatabase, user: DemoUser, kind: StockOperationKind): OperationWarehouseOptions {
  const open = db.warehouses.filter((w) => w.active);
  const permanent = open.filter(isPermanentWarehouse).sort((a, b) => Number(b.isMain) - Number(a.isMain) || a.name.localeCompare(b.name, "it"));
  const temporary = open.filter((w) => !isPermanentWarehouse(w) && canUseTemporaryWarehouse(db, user, w)).sort((a, b) => a.name.localeCompare(b.name, "it"));
  // 0031: chi non è titolare non vede i magazzini fissi; per rendere sceglie tra `returnDestinations` (solo nomi).
  const returnTargets = user.role === "admin" || !db.returnDestinations ? permanent : db.returnDestinations.map(destinationStub);
  switch (kind) {
    case "carico":
    case "acquisto":
      return { from: null, to: permanent };
    case "reso_cantiere":
      return { from: null, to: returnTargets };
    case "reso_fornitore":
      return { from: permanent, to: null };
    case "trasferimento":
      return { from: permanent, to: permanent };
    case "affidamento":
      return { from: permanent, to: temporary };
    case "rientro":
      return { from: temporary, to: returnTargets };
    case "consumo":
      return { from: temporary, to: null };
    case "rettifica":
      return { from: [...permanent, ...temporary], to: null };
  }
}

/** Il magazzino di origine da cui si preleva (per la disponibilità): per la rettifica solo in diminuzione. */
export function withdrawalWarehouse(kind: StockOperationKind, fromWarehouseId: ID | null, adjustment: "aumento" | "diminuzione" | null): ID | null {
  if (kind === "rettifica") return adjustment === "diminuzione" ? fromWarehouseId : null;
  return ["trasferimento", "affidamento", "rientro", "consumo", "reso_fornitore"].includes(kind) ? fromWarehouseId : null;
}

/** «DDT 123 del 05/12/2026»: numero e data del documento del fornitore nel riferimento dell'operazione (max 100). */
export function supplierDocumentRef(number: string, date: string): string {
  const n = number.trim();
  const d = date ? date.split("-").reverse().join("/") : "";
  if (!n && !d) return "";
  return `DDT${n ? ` ${n}` : ""}${d ? ` del ${d}` : ""}`.slice(0, 100);
}
