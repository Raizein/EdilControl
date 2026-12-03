"use client";

import { toast } from "sonner";
import { blobRepository } from "@/repositories/local/indexeddb-blob-repository";
import { downloadBlob } from "@/lib/utils/csv";
import type { DocumentRecord } from "@/types/domain";

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

export const ACCEPTED_DOCUMENTS = [
  ".pdf",
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".odt",
  ".ods",
  ".txt",
  ".csv",
].join(",");

const ALLOWED_EXT = new Set(ACCEPTED_DOCUMENTS.split(",").map((e) => e.slice(1)));

/** Controlli lato client sul file (gli stessi limiti sono ripetuti nel servizio). */
export function validateDocumentFile(file: File): string | null {
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  if (!ALLOWED_EXT.has(ext)) return "Formato non supportato: usa PDF, immagini, documenti Office/OpenDocument, TXT o CSV.";
  if (file.size === 0) return "Il file selezionato è vuoto.";
  if (file.size > MAX_DOCUMENT_BYTES) return "Il file supera i 10 MB consentiti nella demo.";
  return null;
}

/** Scarica il file salvato in IndexedDB. I documenti del seed non hanno un file reale. */
export async function downloadDocument(doc: DocumentRecord): Promise<void> {
  if (doc.storage !== "indexeddb") {
    toast.info("Documento dimostrativo: file non disponibile.");
    return;
  }
  try {
    const blob = await blobRepository.get(doc.id);
    if (!blob) {
      toast.error("File non trovato in questo browser: i file caricati nella demo restano solo sul dispositivo in cui sono stati caricati.");
      return;
    }
    downloadBlob(doc.fileName, blob);
  } catch (e) {
    toast.error(e instanceof Error ? e.message : "Impossibile leggere il file.");
  }
}
