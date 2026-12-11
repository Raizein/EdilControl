import type { DemoDatabase, DemoUser, ID, StockOperation, StockOperationKind, Warehouse } from "@/types/domain";
import { stockOperationSchema, type StockOperationInput } from "@/lib/validation/schemas";
import { type Action, DomainError, addAudit, assertCan, guard, iso, nextNumber, ok, roundQty } from "@/lib/domain/core";
import { applyMovements, canUseTemporaryWarehouse, isPermanentWarehouse, isTemporaryWarehouse, siteReturnError, type MovementDraft } from "@/lib/domain/inventory";
import { parseInput } from "@/lib/domain/parse";
import { canAccessSite, stockOperationPermission } from "@/lib/permissions";
import { STOCK_OPERATION_KIND } from "@/config/labels";
import { availabilityOf, knownEmployee } from "@/lib/domain/people";
import { ensureSiteWarehouse } from "./temporary";

/**
 * Operazioni di magazzino (testata + righe). Ogni riga diventa un movimento del tipo previsto per l'operazione;
 * non esiste un'uscita generica. Regole per tipo (magazzini ammessi):
 *
 * | Operazione      | Da                 | A                          | Obbligatorio                         |
 * |-----------------|--------------------|----------------------------|--------------------------------------|
 * | carico          | —                  | permanente                 |                                      |
 * | acquisto        | —                  | permanente                 | fornitore                            |
 * | trasferimento   | permanente         | permanente (diverso)       |                                      |
 * | affidamento     | permanente         | temporaneo attivo          | responsabile (a chi è affidato)      |
 * | rientro         | temporaneo         | permanente                 |                                      |
 * | consumo         | temporaneo         | — (cantiere)               | cantiere dell'operazione             |
 * | rettifica       | un solo magazzino  |                            | motivo, verso (aumento/diminuzione)  |
 * | reso_fornitore  | permanente         | —                          | fornitore                            |
 * | reso_cantiere   | — (cantiere)       | permanente                 | cantiere, entro il netto consegnato  |
 *
 * Permessi: un permesso per tipo (`stock.<tipo>`), poi i controlli sui magazzini e sui cantieri dell'utente
 * (`assertOperationScope`). La giacenza resta derivata dai soli movimenti.
 */

export interface StockOperationResult {
  operationId: ID;
  number: string;
  duplicate: boolean;
}

/**
 * Chiavi dell'operazione, identiche a quelle del server (register_stock_operation): il client genera solo un UUID,
 * la testata è `op:{uuid}` e le righe, ordinate per articolo, `op:{uuid}:line:{n}` (n da 1).
 */
export function operationHeaderKey(operationKey: string): string {
  return `op:${operationKey}`;
}
export function operationLineKey(operationKey: string, lineNumber: number): string {
  return `${operationHeaderKey(operationKey)}:line:${lineNumber}`;
}

interface ResolvedHeader {
  from: ID | null;
  to: ID | null;
}

/** Origine e destinazione dell'operazione in base al tipo (la rettifica usa un solo magazzino). */
function resolveWarehouses(v: StockOperationInput): ResolvedHeader {
  switch (v.kind) {
    case "carico":
    case "acquisto":
    case "reso_cantiere":
      return { from: null, to: v.toWarehouseId };
    case "consumo":
    case "reso_fornitore":
      return { from: v.fromWarehouseId, to: null };
    case "trasferimento":
    case "affidamento":
    case "rientro":
      return { from: v.fromWarehouseId, to: v.toWarehouseId };
    case "rettifica": {
      const wh = v.fromWarehouseId ?? v.toWarehouseId;
      if (v.fromWarehouseId && v.toWarehouseId && v.fromWarehouseId !== v.toWarehouseId) {
        throw new DomainError("Rettifica: si registra su un solo magazzino.");
      }
      if (!v.adjustment) throw new DomainError("Rettifica: indica se la quantità aumenta o diminuisce.");
      return v.adjustment === "aumento" ? { from: null, to: wh } : { from: wh, to: null };
    }
  }
}

function warehouseOrThrow(db: DemoDatabase, id: ID | null, what: string): Warehouse {
  if (!id) throw new DomainError(`Indica ${what}.`);
  const w = db.warehouses.find((x) => x.id === id);
  if (!w) throw new DomainError("Magazzino non valido: scegline uno dall'elenco.");
  if (!w.active) throw new DomainError(`${w.name} è chiuso: scegli un altro magazzino.`);
  return w;
}

/**
 * Persona collegata all'operazione (responsabile del magazzino temporaneo, chi consuma o restituisce). Chi non è
 * titolare legge solo il personale dei suoi cantieri: le persone di altri cantieri arrivano dall'elenco dei nomi e
 * la loro attività la verifica il server (`_active_employee`).
 */
function activeEmployee(db: DemoDatabase, id: ID): void {
  const known = knownEmployee(db, id);
  if (!known) throw new DomainError("Dipendente non trovato: scegline uno dall'elenco.");
  if (known.employee && availabilityOf(known.employee) === "non_attivo") throw new DomainError(`${known.name} non è attivo: scegli un'altra persona.`);
}

export { canUseTemporaryWarehouse };

/** Controlli sui magazzini e sui cantieri dell'utente, dopo il permesso per tipo. */
function assertOperationScope(db: DemoDatabase, user: DemoUser, kind: StockOperationKind, from: Warehouse | null, to: Warehouse | null, siteId: ID | null) {
  if (user.role === "admin") return;
  const label = STOCK_OPERATION_KIND[kind].label;
  const temp = kind === "affidamento" ? to : kind === "consumo" || kind === "rientro" ? from : null;
  if (temp && !canUseTemporaryWarehouse(db, user, temp)) {
    throw new DomainError(`${label}: puoi usare solo i magazzini temporanei di cui sei responsabile o dei tuoi cantieri.`);
  }
  if (siteId && !canAccessSite(db, user, siteId)) throw new DomainError("Non hai accesso a questo cantiere.");
}

/** Stesso contenuto (testata e righe) di un'operazione già registrata con la stessa chiave. */
function sameOperation(db: DemoDatabase, op: StockOperation, v: StockOperationInput, header: ResolvedHeader): boolean {
  if (op.kind !== v.kind || op.fromWarehouseId !== header.from || op.toWarehouseId !== header.to) return false;
  if ((v.kind === "consumo" || v.kind === "reso_cantiere") && op.siteId !== v.siteId) return false;
  const lines = db.movements.filter((m) => m.operationId === op.id);
  if (lines.length !== v.lines.length) return false;
  return v.lines.every((l) => lines.some((m) => m.productId === l.productId && m.quantity === roundQty(l.quantity)));
}

/**
 * Registra un'operazione di magazzino con più righe. Atomica (o tutte le righe o nessuna, tramite
 * `applyMovements`) e idempotente: la stessa `operationKey` inviata di nuovo non crea nulla; con un contenuto
 * diverso è un errore. Articoli duplicati nella stessa operazione rifiutati.
 */
export const registerStockOperation: Action<{ values: StockOperationInput; operationKey: string }, StockOperationResult> = (
  db,
  { values, operationKey },
  ctx,
) =>
  guard(() => {
    const parsed = parseInput(stockOperationSchema, values);
    assertCan(ctx.user, stockOperationPermission(parsed.kind));
    // Magazzino di cantiere: se manca per un affidamento (o un consumo) indicato col solo cantiere, lo crea il
    // sistema, come `_site_warehouse` sul server. Il server riceve comunque il solo cantiere.
    const autoSite =
      parsed.siteId && ((parsed.kind === "affidamento" && !parsed.toWarehouseId) || (parsed.kind === "consumo" && !parsed.fromWarehouseId));
    if (!autoSite) return registerOperation(db, { values: parsed, operationKey }, ctx);
    const site = ensureSiteWarehouse(db, parsed.siteId!, ctx);
    const resolved: StockOperationInput =
      parsed.kind === "affidamento" ? { ...parsed, toWarehouseId: site.id, siteId: parsed.siteId } : { ...parsed, fromWarehouseId: site.id };
    const res = registerOperation(site.db, { values: resolved, operationKey }, ctx);
    // Operazione non registrata (errore o duplicato): il magazzino creato non resta.
    if (!res.ok || res.value.duplicate) return res.ok ? ok(db, res.value, { duplicate: res.value.duplicate }) : res;
    return res;
  });

const registerOperation: Action<{ values: StockOperationInput; operationKey: string }, StockOperationResult> = (db, { values, operationKey }, ctx) =>
  guard(() => {
    const v = parseInput(stockOperationSchema, values);
    assertCan(ctx.user, stockOperationPermission(v.kind));
    if (!operationKey) throw new DomainError("Errore interno: operazione non registrata. Riprova.");
    const label = STOCK_OPERATION_KIND[v.kind].label;
    const header = resolveWarehouses(v);

    // Idempotenza a livello di operazione (stessa chiave della testata sul server: op:{uuid}).
    const headerKey = operationHeaderKey(operationKey);
    const existing = db.stockOperations.find((o) => o.operationKey === headerKey);
    if (existing) {
      if (!sameOperation(db, existing, v, header)) {
        throw new DomainError("Questa operazione risulta già registrata con dati diversi: nulla è stato modificato. Ricarica la pagina e controlla i movimenti prima di ripetere.");
      }
      return ok(db, { operationId: existing.id, number: existing.number, duplicate: true as boolean }, { duplicate: true });
    }

    // Righe: un articolo una sola volta.
    const seen = new Set<ID>();
    for (const l of v.lines) {
      if (seen.has(l.productId)) {
        const name = db.products.find((p) => p.id === l.productId)?.name ?? "un articolo";
        throw new DomainError(`«${name}» compare due volte: unisci le righe in una sola.`);
      }
      seen.add(l.productId);
    }

    // Magazzini ammessi per tipo.
    const from = header.from ? warehouseOrThrow(db, header.from, "il magazzino di origine") : null;
    const to = header.to ? warehouseOrThrow(db, header.to, "il magazzino di destinazione") : null;
    if (v.kind === "rettifica" && !from && !to) throw new DomainError("Rettifica: indica il magazzino.");
    const mustBePermanent = (w: Warehouse | null, role: string) => {
      if (!w) throw new DomainError(`${label}: indica ${role}.`);
      if (!isPermanentWarehouse(w)) throw new DomainError(`${label}: ${role} deve essere un magazzino fisso (principale o deposito), non ${w.name}.`);
      return w;
    };
    const mustBeTemporary = (w: Warehouse | null, role: string) => {
      if (!w) throw new DomainError(`${label}: indica ${role}.`);
      if (!isTemporaryWarehouse(w)) throw new DomainError(`${label}: ${role} deve essere un furgone, una squadra o un magazzino di cantiere, non ${w.name}.`);
      return w;
    };
    switch (v.kind) {
      case "carico":
      case "acquisto":
      case "reso_cantiere":
        mustBePermanent(to, "il magazzino di destinazione");
        break;
      case "reso_fornitore":
        mustBePermanent(from, "il magazzino di origine");
        break;
      case "trasferimento":
        mustBePermanent(from, "il magazzino di origine");
        mustBePermanent(to, "il magazzino di destinazione");
        if (from!.id === to!.id) throw new DomainError("Trasferimento: origine e destinazione devono essere diverse.");
        break;
      case "affidamento":
        mustBePermanent(from, "il magazzino di origine");
        mustBeTemporary(to, "il magazzino di destinazione");
        break;
      case "rientro":
        mustBeTemporary(from, "il magazzino di origine");
        mustBePermanent(to, "il magazzino di destinazione");
        break;
      case "consumo":
        mustBeTemporary(from, "il magazzino da cui prendi il materiale");
        break;
      case "rettifica":
        break;
    }

    // Cantiere: indicato dall'operazione per consumo e reso; per affidamento e rientro è quello del magazzino temporaneo.
    let siteId: ID | null = null;
    if (v.kind === "consumo" || v.kind === "reso_cantiere") {
      if (!v.siteId) throw new DomainError(`${label}: indica il cantiere.`);
      const site = db.sites.find((s) => s.id === v.siteId && !s.deletedAt);
      if (!site) throw new DomainError("Seleziona un cantiere valido.");
      siteId = site.id;
      if (v.kind === "consumo" && from?.kind === "cantiere" && from.siteId !== siteId) {
        throw new DomainError(`${label}: il materiale di ${from.name} si usa solo nel suo cantiere.`);
      }
    } else {
      const derived = v.kind === "affidamento" ? to?.siteId ?? null : v.kind === "rientro" ? from?.siteId ?? null : null;
      if (v.siteId && v.siteId !== derived) {
        throw new DomainError(derived ? `${label}: il cantiere è quello del magazzino scelto.` : `${label}: questa operazione non riguarda un cantiere.`);
      }
      siteId = derived;
    }

    // Fornitore: obbligatorio per acquisto e reso a fornitore, non previsto altrove.
    let supplierId: ID | null = null;
    if (v.kind === "acquisto" || v.kind === "reso_fornitore") {
      if (!v.supplierId) throw new DomainError(`${label}: indica il fornitore.`);
      const supplier = db.suppliers.find((s) => s.id === v.supplierId);
      if (!supplier) throw new DomainError("Fornitore non trovato: scegline uno dall'elenco.");
      if (v.kind === "acquisto" && !supplier.active) throw new DomainError(`${supplier.name} non è attivo: scegli un altro fornitore.`);
      supplierId = supplier.id;
    } else if (v.supplierId) {
      throw new DomainError("Il fornitore si indica solo per acquisti e resi a fornitore.");
    }

    // Persona: a chi è affidato (affidamento, predefinito il responsabile) o chi ha usato (consumo, predefinito chi registra).
    let employeeId: ID | null = v.employeeId ?? null;
    if (v.kind === "affidamento") employeeId = employeeId ?? to!.responsibleEmployeeId;
    if (v.kind === "consumo") employeeId = employeeId ?? ctx.user.employeeId ?? null;
    if (v.kind === "affidamento" && !employeeId) throw new DomainError(`${label}: ${to!.name} non ha un responsabile. Indicalo prima di affidare materiale.`);
    if (employeeId) activeEmployee(db, employeeId);
    if (ctx.user.role === "operaio" && employeeId !== ctx.user.employeeId) {
      throw new DomainError("Puoi registrare solo il materiale che hai usato tu.");
    }

    if (v.kind === "rettifica" && v.reason.trim().length < 3) {
      throw new DomainError("Rettifica: scrivi il motivo (ad esempio «differenza da inventario fisico»).");
    }

    assertOperationScope(db, ctx.user, v.kind, from, to, siteId);

    if (v.kind === "reso_cantiere") {
      for (const l of v.lines) {
        const error = siteReturnError(db, siteId!, l.productId, l.quantity);
        if (error) throw new DomainError(error);
      }
    }

    // Testata e righe: la numerazione e i movimenti entrano nello stesso nuovo stato, o niente.
    const [numbered, number] = nextNumber(db, "operazioni", "MOV", ctx.now);
    const operationId = ctx.newId();
    const furgone = [from, to].find((w) => w?.kind === "furgone");
    const op: StockOperation = {
      id: operationId,
      number,
      kind: v.kind,
      fromWarehouseId: from?.id ?? null,
      toWarehouseId: to?.id ?? null,
      siteId,
      supplierId,
      employeeId,
      plateSnapshot: furgone?.plate ?? null,
      note: v.note.trim(),
      reason: v.reason.trim(),
      documentRef: v.documentRef.trim(),
      userId: ctx.user.id,
      operationKey: headerKey,
      occurredAt: iso(ctx.now),
      createdAt: iso(ctx.now),
      countId: null,
      adjustmentReason: null,
    };
    const movementType = STOCK_OPERATION_KIND[v.kind].movement;
    // Righe ordinate per articolo, numerate da 1: stesso ordine e stesse chiavi del server.
    const sortedLines = [...v.lines].sort((a, b) => (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0));
    const drafts: MovementDraft[] = sortedLines.map((l, i) => ({
      productId: l.productId,
      quantity: l.quantity,
      type: movementType,
      fromWarehouseId: op.fromWarehouseId,
      toWarehouseId: op.toWarehouseId,
      siteId,
      supplierId,
      employeeId,
      reason: op.reason || op.note || `${label} ${number}`,
      documentRef: op.documentRef || number,
      sourceType: "operazione",
      sourceId: operationId,
      operationId,
      operationKey: operationLineKey(operationKey, i + 1),
      occurredAt: op.occurredAt,
    }));

    const res = applyMovements(numbered, drafts, ctx);
    if (!res.ok) return res;
    if (res.value.skipped.length > 0) {
      // Righe già registrate senza la loro testata: stato incoerente, meglio fermarsi che registrare a metà.
      throw new DomainError("Errore interno: righe dell'operazione già presenti. Ricarica la pagina e controlla i movimenti.");
    }
    let next: DemoDatabase = { ...res.db, stockOperations: [...res.db.stockOperations, op] };
    next = addAudit(next, ctx, {
      action: "magazzino.operazione",
      entityType: "stock_operation",
      entityId: operationId,
      summary: `${label} ${number}: ${v.lines.length} ${v.lines.length === 1 ? "articolo" : "articoli"}`,
    });
    return ok(next, { operationId, number, duplicate: false });
  });
