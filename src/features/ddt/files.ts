"use client";

/**
 * File dei DDT (allegato del fornitore) e logo dell'azienda.
 * - Supabase: bucket privato `documents`, percorsi `{org}/ddt/{anno}/{uuid}.{pdf|jpg}` e `{org}/azienda/logo-{uuid}.{ext}`
 *   (le policy di Storage li riservano al titolare della propria azienda); lettura con URL firmati di 60 secondi.
 * - Demo locale: archivio file del browser (IndexedDB), stessa chiave.
 * Le foto si ridimensionano prima del caricamento (lato lungo 1600 px, JPEG).
 */
import { compressImage } from "@/lib/utils/image";
import { blobRepository } from "@/repositories/local/indexeddb-blob-repository";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { StoreMode } from "@/store/app-store";

export const MAX_DDT_FILE_BYTES = 10 * 1024 * 1024;
const SIGNED_URL_SECONDS = 60;

export class DdtFileError extends Error {}

/** Prepara il file: PDF così com'è (max 10 MB), foto ridimensionata in JPEG. */
export async function prepareAttachment(file: File): Promise<{ blob: Blob; ext: "pdf" | "jpg" }> {
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    if (file.size > MAX_DDT_FILE_BYTES) throw new DdtFileError("PDF troppo grande (massimo 10 MB).");
    return { blob: file, ext: "pdf" };
  }
  if (file.type.startsWith("image/")) {
    const { blob } = await compressImage(file);
    return { blob, ext: "jpg" };
  }
  throw new DdtFileError("Scegli un PDF o una foto.");
}

/** Percorso dell'allegato: anno della data del DDT del fornitore. */
export function attachmentPath(orgId: string, ddtDate: string, ext: string): string {
  const year = /^\d{4}/.test(ddtDate) ? ddtDate.slice(0, 4) : String(new Date().getFullYear());
  return `${orgId}/ddt/${year}/${crypto.randomUUID()}.${ext}`;
}

export function logoPath(orgId: string, ext: string): string {
  return `${orgId}/azienda/logo-${crypto.randomUUID()}.${ext}`;
}

export async function uploadFile(mode: StoreMode, path: string, blob: Blob): Promise<void> {
  if (mode === "supabase") {
    const contentType = blob.type || (path.endsWith(".pdf") ? "application/pdf" : "image/jpeg");
    const { error } = await getSupabaseBrowserClient().storage.from("documents").upload(path, blob, { upsert: false, contentType });
    if (error) throw new DdtFileError("Caricamento del file non riuscito: controlla la connessione e riprova.");
    return;
  }
  await blobRepository.put(path, blob);
}

/**
 * URL temporaneo per vedere il file. Supabase: firmato, 60 secondi. Demo: URL locale da rilasciare con
 * `URL.revokeObjectURL` quando non serve più.
 */
export async function fileUrl(mode: StoreMode, path: string): Promise<string | null> {
  if (mode === "supabase") {
    const { data, error } = await getSupabaseBrowserClient().storage.from("documents").createSignedUrl(path, SIGNED_URL_SECONDS);
    return error || !data ? null : data.signedUrl;
  }
  const blob = await blobRepository.get(path).catch(() => null);
  return blob ? URL.createObjectURL(blob) : null;
}

/** Apre il file in una nuova scheda (URL a scadenza breve). */
export async function openFile(mode: StoreMode, path: string): Promise<boolean> {
  // La scheda si apre subito (gesto dell'utente), poi riceve l'indirizzo: i blocchi dei popup non intervengono.
  const tab = window.open("", "_blank");
  const url = await fileUrl(mode, path);
  if (!url) {
    tab?.close();
    return false;
  }
  if (tab) tab.location.href = url;
  else window.location.href = url;
  return true;
}
