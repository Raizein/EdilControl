import type { BlobRepository } from "@/repositories/interfaces";

const DB_NAME = "edilcontrol-files";
const STORE = "files";

/** Messaggi per l'utente (gli errori del browser sono tecnici e spesso in inglese). */
const UNAVAILABLE = "Questo browser non permette di salvare foto e documenti sul dispositivo (ad esempio in navigazione privata).";
const FAILED = "Impossibile salvare o leggere il file sul dispositivo: la memoria del browser potrebbe essere piena. Libera spazio e riprova.";

interface StoredFile {
  id: string;
  blob: Blob;
  size: number;
  type: string;
  createdAt: string;
}

/**
 * Archivio file della demo basato su IndexedDB (foto e documenti caricati).
 * Le immagini NON vengono salvate in localStorage per limiti di spazio.
 * In produzione questo ruolo è svolto da Supabase Storage con bucket privati.
 */
export class IndexedDbBlobRepository implements BlobRepository {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    if (typeof indexedDB === "undefined") return Promise.reject(new Error(UNAVAILABLE));
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "id" });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(new Error(UNAVAILABLE, { cause: req.error }));
      });
    }
    return this.dbPromise;
  }

  private async tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.open();
    return new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new Error(FAILED, { cause: req.error }));
    });
  }

  async put(id: string, blob: Blob): Promise<void> {
    const file: StoredFile = { id, blob, size: blob.size, type: blob.type, createdAt: new Date().toISOString() };
    await this.tx("readwrite", (s) => s.put(file));
  }

  async get(id: string): Promise<Blob | null> {
    const file = (await this.tx("readonly", (s) => s.get(id))) as StoredFile | undefined;
    return file?.blob ?? null;
  }

  async delete(id: string): Promise<void> {
    await this.tx("readwrite", (s) => s.delete(id));
  }

  async clear(): Promise<void> {
    await this.tx("readwrite", (s) => s.clear());
  }

  async stats(): Promise<{ count: number; bytes: number }> {
    const all = (await this.tx("readonly", (s) => s.getAll())) as StoredFile[];
    return { count: all.length, bytes: all.reduce((sum, f) => sum + (f.size ?? 0), 0) };
  }
}

export const blobRepository = new IndexedDbBlobRepository();
