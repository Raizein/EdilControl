/**
 * ADATTATORE SUPABASE — SCHELETRO, NON ATTIVO NELLA DEMO.
 *
 * La demo usa `LocalStorageRepository` + `IndexedDbBlobRepository`. Questo file
 * mostra come la stessa interfaccia verrà collegata a Supabase nella versione
 * reale. Non è stato provato contro un progetto Supabase reale.
 *
 * Differenza di fondo rispetto alla demo:
 * - nella demo lo store salva l'intero documento JSON (`save(db)`);
 * - in produzione le scritture NON salvano un documento: ogni operazione
 *   rilevante passa da una funzione RPC transazionale (vedi `supabaseCommands`),
 *   che verifica permessi, organizzazione e giacenze lato server. Il ruolo
 *   salvato nel browser non è mai considerato affidabile.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BlobRepository, DataRepository, LoadResult } from "@/repositories/interfaces";
import type { Database, Json } from "@/types/database";
import type { DemoDatabase } from "@/types/domain";

type Client = SupabaseClient<Database>;

export class SupabaseNotWiredError extends Error {
  constructor(what: string) {
    super(`${what}: l'adattatore Supabase non è ancora collegato (versione dimostrativa).`);
    this.name = "SupabaseNotWiredError";
  }
}

export class SupabaseDataRepository implements DataRepository {
  readonly kind = "supabase" as const;

  constructor(private readonly client: Client) {}

  /**
   * Da implementare: lettura delle tabelle visibili all'utente (le policy RLS
   * filtrano organizzazione e cantieri) e conversione snake_case → modello di
   * dominio. Il mapping inverso è in `scripts/generate-seed-sql.ts`.
   */
  async load(): Promise<LoadResult> {
    void this.client;
    throw new SupabaseNotWiredError("load");
  }

  /** In produzione non esiste un salvataggio "a documento": usare `supabaseCommands`. */
  async save(_db: DemoDatabase): Promise<void> {
    void _db;
    throw new SupabaseNotWiredError("save");
  }

  async clear(): Promise<void> {
    throw new SupabaseNotWiredError("clear");
  }

  usageBytes(): number | null {
    return null;
  }
}

/**
 * Comandi transazionali lato server. Firme tipizzate da `src/types/database.ts`
 * (generato dalle migrazioni). Ogni RPC solleva un errore se l'utente non ha i
 * permessi o se la giacenza andrebbe sotto zero.
 */
export function supabaseCommands(client: Client) {
  return {
    registerStockMovement: (movement: Json) =>
      client.rpc("register_stock_movement", { p_movement: movement }),
    submitDailyReport: (reportId: string) =>
      client.rpc("submit_daily_report", { p_report: reportId }),
    reviewDailyReport: (reportId: string, decision: "revisione" | "approva" | "respingi", reason = "") =>
      client.rpc("review_daily_report", { p_report: reportId, p_decision: decision, p_reason: reason }),
    updateSiteStatus: (siteId: string, status: string, progress: number) =>
      client.rpc("update_site_status", { p_site: siteId, p_status: status, p_progress: progress }),
    updateActivityProgress: (activityId: string, status: string, progress: number, addHours = 0) =>
      client.rpc("update_activity_progress", {
        p_activity: activityId,
        p_status: status,
        p_progress: progress,
        p_add_hours: addHours,
      }),
    deliverMaterialRequest: (args: {
      requestId: string;
      warehouseId: string;
      lines: { item_id: string; quantity: number }[];
      note: string;
      operationKey: string;
    }) =>
      client.rpc("deliver_material_request", {
        p_request: args.requestId,
        p_warehouse: args.warehouseId,
        p_lines: args.lines,
        p_note: args.note,
        p_operation_key: args.operationKey,
      }),
    receivePurchaseOrder: (args: {
      orderId: string;
      warehouseId: string;
      ddt: string;
      lines: { item_id: string; quantity: number }[];
      note: string;
      operationKey: string;
    }) =>
      client.rpc("receive_purchase_order", {
        p_order: args.orderId,
        p_warehouse: args.warehouseId,
        p_ddt: args.ddt,
        p_lines: args.lines,
        p_note: args.note,
        p_operation_key: args.operationKey,
      }),
    stockLevels: () => client.rpc("stock_levels"),
  };
}

/**
 * Archivio file su Supabase Storage (bucket privati `site-photos` e `documents`).
 * Il percorso deve iniziare con `{organization_id}/{site_id|generale}/`: le policy
 * di Storage lo verificano. I file si scaricano con URL firmati a scadenza breve.
 */
export class SupabaseBlobRepository implements BlobRepository {
  constructor(
    private readonly client: Client,
    private readonly bucket: "site-photos" | "documents",
  ) {}

  async put(path: string, blob: Blob): Promise<void> {
    const { error } = await this.client.storage.from(this.bucket).upload(path, blob, { upsert: false });
    if (error) throw error;
  }

  async get(path: string): Promise<Blob | null> {
    const { data, error } = await this.client.storage.from(this.bucket).download(path);
    if (error) return null;
    return data;
  }

  async delete(path: string): Promise<void> {
    const { error } = await this.client.storage.from(this.bucket).remove([path]);
    if (error) throw error;
  }

  async clear(): Promise<void> {
    throw new SupabaseNotWiredError("clear (Storage)");
  }

  async stats(): Promise<{ count: number; bytes: number }> {
    throw new SupabaseNotWiredError("stats (Storage)");
  }
}
