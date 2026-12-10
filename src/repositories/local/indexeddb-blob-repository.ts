import type { BlobRepository } from "@/repositories/interfaces";
import { ReadOnlyBlobRepository } from "@/repositories/read-only-blob-repository";
import { isAuthEnabled } from "@/config/env";

export const BLOB_DB_NAME = "edilcontrol-files";
const DB_NAME = BLOB_DB_NAME;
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

  /** Tutti i file salvati (per la copia dei dati locali prima della cancellazione). */
  async entries(): Promise<{ id: string; blob: Blob; type: string; createdAt: string }[]> {
    const all = (await this.tx("readonly", (s) => s.getAll())) as StoredFile[];
    return all.map((f) => ({ id: f.id, blob: f.blob, type: f.type, createdAt: f.createdAt }));
  }
}

/** Elimina l'intero archivio file del browser (dati locali di prova, modalità Supabase). */
export function deleteBlobDatabase(): Promise<void> {
  if (typeof indexedDB === "undefined") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onblocked = () => resolve();
    req.onerror = () => reject(new Error(FAILED, { cause: req.error }));
  });
}

/**
 * Archivio file usato dall'app. In modalità Supabase (sola lettura) nessun file viene salvato nel browser:
 * il caricamento risponde «Disponibile a breve» e IndexedDB non viene aperto.
 */
export const blobRepository: BlobRepository = isAuthEnabled ? new ReadOnlyBlobRepository() : new IndexedDbBlobRepository();
