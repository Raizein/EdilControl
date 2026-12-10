/**
 * Coda offline in IndexedDB, in un database separato (`edilcontrol-outbox`) da quello delle foto.
 *
 * - `operations`: le voci, con chiave `operationKey` e indice per utente;
 * - `meta`: il contatore dell'ordine, incrementato nella stessa transazione dell'inserimento (due schede che
 *   registrano insieme non ottengono la stessa posizione).
 * Nessuna voce si cancella se non dopo la conferma del server o l'annullamento esplicito dell'utente.
 */
import type { NewOutboxEntry, OutboxEntry, OutboxStorage } from "./types";

export const OUTBOX_DB_NAME = "edilcontrol-outbox";
const VERSION = 1;
const OPS = "operations";
const META = "meta";

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("Transazione annullata"));
  });
}

export class IdbOutboxStorage implements OutboxStorage {
  private db: Promise<IDBDatabase> | null = null;

  constructor(
    private readonly name: string = OUTBOX_DB_NAME,
    private readonly factory: () => IDBFactory = () => indexedDB,
  ) {}

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      let r: IDBOpenDBRequest;
      try {
        r = this.factory().open(this.name, VERSION);
      } catch (e) {
        reject(e);
        return;
      }
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains(OPS)) {
          const s = db.createObjectStore(OPS, { keyPath: "operationKey" });
          s.createIndex("byUser", "userId");
        }
        if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
      };
      r.onsuccess = () => {
        const db = r.result;
        // Un'altra scheda con una versione nuova: si chiude e si riapre alla prossima richiesta.
        db.onversionchange = () => {
          db.close();
          this.db = null;
        };
        resolve(db);
      };
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new Error("Archivio della coda bloccato da un'altra scheda"));
    }).catch((e) => {
      this.db = null;
      throw e;
    });
    return this.db;
  }

  async list(userId: string): Promise<OutboxEntry[]> {
    const db = await this.open();
    const tx = db.transaction(OPS, "readonly");
    const rows = await req(tx.objectStore(OPS).index("byUser").getAll(userId) as IDBRequest<OutboxEntry[]>);
    return rows.sort((a, b) => a.order - b.order);
  }

  async get(operationKey: string): Promise<OutboxEntry | undefined> {
    const db = await this.open();
    return req(db.transaction(OPS, "readonly").objectStore(OPS).get(operationKey) as IDBRequest<OutboxEntry | undefined>);
  }

  async add(entry: NewOutboxEntry): Promise<OutboxEntry> {
    const db = await this.open();
    const tx = db.transaction([OPS, META], "readwrite");
    const ops = tx.objectStore(OPS);
    const meta = tx.objectStore(META);
    const finished = done(tx);
    const existing = await req(ops.get(entry.operationKey) as IDBRequest<OutboxEntry | undefined>);
    if (existing && existing.userId !== entry.userId) {
      tx.abort();
      await finished.catch(() => undefined);
      throw new Error("Chiave di operazione già usata da un altro utente");
    }
    let order: number;
    if (existing) {
      order = existing.order;
    } else {
      const last = ((await req(meta.get("order") as IDBRequest<number | undefined>)) ?? 0) + 1;
      meta.put(last, "order");
      order = last;
    }
    const saved: OutboxEntry = { ...entry, order, attempts: 0, unknownFailures: 0, lastAttemptAt: null, lastError: null, lastErrorCode: null, status: "in_attesa" };
    ops.put(saved);
    await finished;
    return saved;
  }

  async put(entry: OutboxEntry): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(OPS, "readwrite");
    tx.objectStore(OPS).put(entry);
    await done(tx);
  }

  async remove(operationKey: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(OPS, "readwrite");
    tx.objectStore(OPS).delete(operationKey);
    await done(tx);
  }

  /** Solo test: chiude la connessione. */
  close() {
    void this.db?.then((d) => d.close()).catch(() => undefined);
    this.db = null;
  }
}
