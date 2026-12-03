export const MAX_INPUT_IMAGE_BYTES = 15 * 1024 * 1024;

/**
 * Ridimensiona e comprime un'immagine nel browser prima di salvarla
 * (lato lungo max 1600 px, JPEG qualità 0,8). Riduce lo spazio occupato in IndexedDB
 * e, in produzione, il traffico verso Supabase Storage.
 */
export async function compressImage(
  file: File,
  maxDim = 1600,
  quality = 0.8,
): Promise<{ blob: Blob; width: number; height: number }> {
  if (!file.type.startsWith("image/")) throw new Error("Il file selezionato non è un'immagine.");
  if (file.size > MAX_INPUT_IMAGE_BYTES) throw new Error("Immagine troppo grande (massimo 15 MB).");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("Formato immagine non supportato da questo browser.");
  });
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Impossibile elaborare l'immagine.");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Compressione non riuscita."))), "image/jpeg", quality),
  );
  return { blob, width, height };
}
