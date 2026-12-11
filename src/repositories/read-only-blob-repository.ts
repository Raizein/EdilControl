import type { BlobRepository } from "@/repositories/interfaces";

/** Messaggio per ogni scrittura in modalità Supabase finché le scritture non sono collegate. */
export const READ_ONLY_MESSAGE = "Disponibile a breve: con il database aziendale, per ora, si registrano solo magazzino e rapportini.";

/**
 * Archivio file della modalità Supabase in sola lettura: non salva nulla nel browser (nessun IndexedDB).
 * I file su Supabase Storage arriveranno con le scritture.
 */
export class ReadOnlyBlobRepository implements BlobRepository {
  async put(): Promise<void> {
    throw new Error(READ_ONLY_MESSAGE);
  }

  async get(): Promise<Blob | null> {
    return null;
  }

  async delete(): Promise<void> {
    throw new Error(READ_ONLY_MESSAGE);
  }

  async clear(): Promise<void> {
    /* nessun file locale */
  }

  async stats(): Promise<{ count: number; bytes: number }> {
    return { count: 0, bytes: 0 };
  }
}
