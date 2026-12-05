import { z } from "zod";
import type { DemoDatabase } from "@/types/domain";
import type { DataRepository, LoadResult } from "@/repositories/interfaces";
import { SCHEMA_VERSION } from "@/lib/seed/demo-seed";

export const STORAGE_KEY = "edilcontrol:db";

/**
 * Validazione strutturale minima del documento salvato: verifica che tutte le
 * collezioni esistano e siano array. (La validazione di dettaglio avviene nei servizi.)
 */
const collection = z.array(z.object({ id: z.string() }).loose());
const storedSchema = z
  .object({
    schemaVersion: z.number().int(),
    seededAt: z.string(),
    organization: z.object({ id: z.string(), name: z.string() }).loose(),
    users: collection,
    employees: collection,
    siteAssignments: collection,
    sites: collection,
    issues: collection,
    activities: collection,
    dailyReports: collection,
    workEntries: collection,
    photos: collection,
    warehouses: collection,
    products: collection,
    movements: collection,
    materialRequests: collection,
    suppliers: collection,
    purchaseOrders: collection,
    equipment: collection,
    equipmentAssignments: collection,
    documents: collection,
    expenses: collection,
    notifications: collection,
    auditLogs: collection,
    counters: z.record(z.string(), z.number()),
  })
  .loose();

/**
 * Migrazioni dello schema demo: chiave = versione di partenza.
 * v1 → v2: aggiunta la collezione dei lavori registrati dagli operai (dati esistenti conservati).
 */
const MIGRATIONS: Record<number, (db: Record<string, unknown>) => Record<string, unknown>> = {
  1: (db) => ({ ...db, schemaVersion: 2, workEntries: Array.isArray(db.workEntries) ? db.workEntries : [] }),
};

function migrate(raw: Record<string, unknown>): { db: Record<string, unknown>; from?: number } {
  let version = Number(raw.schemaVersion);
  const from = version;
  let db = raw;
  while (version < SCHEMA_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) throw new Error(`Nessuna migrazione disponibile dalla versione ${version}`);
    db = step(db);
    version = Number(db.schemaVersion);
  }
  return { db, from: from !== SCHEMA_VERSION ? from : undefined };
}

export class LocalStorageRepository implements DataRepository {
  readonly kind = "local" as const;

  async load(): Promise<LoadResult> {
    if (typeof window === "undefined") return { status: "empty" };
    const text = window.localStorage.getItem(STORAGE_KEY);
    if (!text) return { status: "empty" };
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (Number(parsed.schemaVersion) > SCHEMA_VERSION) {
        return { status: "invalid", reason: "i dati sono stati salvati da una versione più recente dell'app" };
      }
      const { db, from } = migrate(parsed);
      const check = storedSchema.safeParse(db);
      if (!check.success) return { status: "invalid", reason: "i dati salvati sono danneggiati" };
      return { status: "ok", db: db as unknown as DemoDatabase, migratedFrom: from };
    } catch {
      return { status: "invalid", reason: "i dati salvati sono danneggiati" };
    }
  }

  async save(db: DemoDatabase): Promise<void> {
    this.saveSync(db);
  }

  /** Salvataggio sincrono: lo store lo usa per garantire l'atomicità stato ↔ storage. */
  saveSync(db: DemoDatabase): void {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  }

  async clear(): Promise<void> {
    window.localStorage.removeItem(STORAGE_KEY);
  }

  usageBytes(): number | null {
    if (typeof window === "undefined") return null;
    const text = window.localStorage.getItem(STORAGE_KEY);
    return text ? new Blob([text]).size : 0;
  }
}
