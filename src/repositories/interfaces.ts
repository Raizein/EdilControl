import type { DemoDatabase } from "@/types/domain";

/**
 * Contratto di persistenza dei dati strutturati.
 * - Demo: `LocalStorageRepository` (un documento JSON versionato).
 * - Produzione: `SupabaseRepository` (tabelle PostgreSQL + RLS, operazioni critiche via RPC).
 *
 * La UI non accede mai direttamente a localStorage o Supabase: passa dallo store,
 * che usa questo contratto.
 */
export interface DataRepository {
  readonly kind: "local" | "supabase";
  load(): Promise<LoadResult>;
  save(db: DemoDatabase): Promise<void>;
  clear(): Promise<void>;
  /** Byte occupati (stima), se disponibile. */
  usageBytes(): number | null;
}

export type LoadResult =
  | { status: "ok"; db: DemoDatabase; migratedFrom?: number }
  | { status: "empty" }
  | { status: "invalid"; reason: string };

/** Archivio dei file binari (foto, documenti). Demo: IndexedDB. Produzione: Supabase Storage. */
export interface BlobRepository {
  put(id: string, blob: Blob): Promise<void>;
  get(id: string): Promise<Blob | null>;
  delete(id: string): Promise<void>;
  clear(): Promise<void>;
  stats(): Promise<{ count: number; bytes: number }>;
}
