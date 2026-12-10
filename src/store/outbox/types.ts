import type { QueuedCommandName } from "./commands";

/**
 * Stato di una voce in coda:
 * - `in_attesa`: non ancora confermata dal server; si reinvia da sola;
 * - `attenzione`: dopo 5 errori non riconosciuti resta in coda (si reinvia comunque) ma va guardata: in rosso;
 * - `rifiutata`: rifiutata dal server (nulla registrato); non si reinvia mai da sola, resta visibile finché
 *   l'utente non la corregge o la annulla.
 */
export type OutboxStatus = "in_attesa" | "attenzione" | "rifiutata";

export type OutboxArea = "magazzino" | "rapportini";

export interface OutboxEntry {
  /** Chiave di idempotenza (UUID): la stessa per ogni reinvio. Chiave primaria della coda. */
  operationKey: string;
  /** Profilo dell'utente che l'ha registrata: la invia solo una sessione dello stesso utente. */
  userId: string;
  /** Comando del registro `QUEUED_COMMANDS`. */
  command: QueuedCommandName;
  /** Payload della RPC, costruito alla registrazione. */
  payload: Record<string, unknown>;
  /** Comando di dominio (`RemoteCommand.name`) e input del modulo: validazione delle voci successive e «Correggi». */
  action: string;
  input: unknown;
  /** Testo per le liste («Consumo · 4 pz Cemento → Villa Rossi»). */
  summary: string;
  area: OutboxArea;
  /** Voci collegate (id del rapportino): una rifiutata blocca le successive dello stesso gruppo. */
  group: string | null;
  /** Ora della registrazione sul dispositivo (inviata come `client_recorded_at` dove il server la accetta). */
  clientRecordedAt: string;
  /** Posizione nella coda: le voci partono in quest'ordine. */
  order: number;
  attempts: number;
  /** Errori non riconosciuti consecutivi (5 → `attenzione`). */
  unknownFailures: number;
  lastAttemptAt: string | null;
  lastError: string | null;
  lastErrorCode: string | null;
  status: OutboxStatus;
}

/** Voce da inserire: ordine, tentativi e stato li assegna la coda. */
export type NewOutboxEntry = Omit<OutboxEntry, "order" | "attempts" | "unknownFailures" | "lastAttemptAt" | "lastError" | "lastErrorCode" | "status">;

/** Archivio della coda (IndexedDB nel browser; finto nei test). */
export interface OutboxStorage {
  /** Voci dell'utente in ordine di registrazione. */
  list(userId: string): Promise<OutboxEntry[]>;
  get(operationKey: string): Promise<OutboxEntry | undefined>;
  /**
   * Inserisce una voce nuova (ordine assegnato nella stessa transazione) oppure, con una chiave già presente,
   * la sostituisce mantenendone la posizione (correzione di una rifiutata).
   */
  add(entry: NewOutboxEntry): Promise<OutboxEntry>;
  put(entry: OutboxEntry): Promise<void>;
  remove(operationKey: string): Promise<void>;
}
