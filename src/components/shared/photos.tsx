"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, ImageIcon, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { blobRepository } from "@/repositories/local/indexeddb-blob-repository";
import { compressImage } from "@/lib/utils/image";
import { formatBytes, formatDateTime } from "@/lib/utils/format";
import { uuid } from "@/lib/utils/id";
import { cn } from "@/lib/utils";
import type { PhotoRecord } from "@/types/domain";
import type { PhotoMeta } from "@/features/reports/service";

/** URL temporaneo (object URL) di un file salvato in IndexedDB. */
export function useBlobUrl(id: string | null, enabled = true): { url: string | null; missing: boolean } {
  const [state, setState] = useState<{ url: string | null; missing: boolean }>({ url: null, missing: false });
  useEffect(() => {
    if (!id || !enabled) return;
    let url: string | null = null;
    let cancelled = false;
    blobRepository
      .get(id)
      .then((blob) => {
        if (cancelled) return;
        if (!blob) return setState({ url: null, missing: true });
        url = URL.createObjectURL(blob);
        setState({ url, missing: false });
      })
      .catch(() => !cancelled && setState({ url: null, missing: true }));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, enabled]);
  return state;
}

type PhotoLike = Pick<PhotoRecord, "id" | "caption" | "storage"> & Partial<Pick<PhotoRecord, "takenAt" | "fileName">>;

/** Miniatura foto: immagine reale da IndexedDB o segnaposto per le foto dimostrative. */
export function PhotoThumb({ photo, className, onClick }: { photo: PhotoLike; className?: string; onClick?: () => void }) {
  const isPlaceholder = photo.storage === "placeholder";
  const { url, missing } = useBlobUrl(photo.id, !isPlaceholder);
  const Comp = onClick ? "button" : "div";
  return (
    <Comp
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn("group relative aspect-[4/3] w-full overflow-hidden rounded-md border bg-muted text-left", onClick && "cursor-zoom-in", className)}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={photo.caption || "Foto di cantiere"} className="size-full object-cover" />
      ) : (
        <div className="flex size-full flex-col items-center justify-center gap-1 bg-[repeating-linear-gradient(135deg,#eef1f4_0,#eef1f4_10px,#e6eaee_10px,#e6eaee_20px)] p-2 text-center">
          <ImageIcon className="size-5 text-muted-foreground" aria-hidden />
          <span className="text-xs font-medium tracking-wide text-neutral-ink uppercase">
            {isPlaceholder ? "Foto dimostrativa" : missing ? "Foto non disponibile su questo dispositivo" : "Caricamento…"}
          </span>
        </div>
      )}
      {photo.caption && (
        <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/60 to-transparent px-2 pt-4 pb-1 text-xs text-white">
          {photo.caption}
        </span>
      )}
    </Comp>
  );
}

/** Galleria con anteprima ingrandita. */
export function PhotoGallery({ photos, empty }: { photos: PhotoRecord[]; empty?: React.ReactNode }) {
  const [open, setOpen] = useState<PhotoRecord | null>(null);
  const { url } = useBlobUrl(open?.id ?? null, open?.storage === "indexeddb");
  // L'anteprima non ha un DialogTrigger: alla chiusura il fuoco torna alla miniatura aperta.
  const grid = useRef<HTMLDivElement>(null);
  const openedIndex = useRef(-1);
  if (photos.length === 0) return <>{empty ?? null}</>;
  return (
    <>
      <div ref={grid} className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {photos.map((p, i) => (
          <PhotoThumb
            key={p.id}
            photo={p}
            onClick={() => {
              openedIndex.current = i;
              setOpen(p);
            }}
          />
        ))}
      </div>
      <Dialog open={Boolean(open)} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent
          className="sm:max-w-3xl"
          onCloseAutoFocus={(e) => {
            const thumb = grid.current?.children[openedIndex.current];
            if (thumb instanceof HTMLElement) {
              e.preventDefault();
              thumb.focus();
            }
          }}
        >
          <DialogTitle className="pr-8">{open?.caption || "Foto"}</DialogTitle>
          {open?.storage === "placeholder" ? (
            <PhotoThumb photo={open} className="aspect-video" />
          ) : url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={open?.caption ?? ""} className="max-h-[70vh] w-full rounded-md object-contain" />
          ) : open ? (
            // Durante la chiusura `open` è già null: niente anteprima (prima andava in errore la pagina).
            <PhotoThumb photo={open} className="aspect-video" />
          ) : null}
          {open && (
            <p className="text-xs text-muted-foreground">
              {formatDateTime(open.takenAt)} · {open.fileName}
              {open.sizeBytes > 0 && ` · ${formatBytes(open.sizeBytes)}`}
            </p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

export interface PickedPhoto extends PhotoMeta {
  storage: "indexeddb" | "placeholder";
  /** true se caricata in questa sessione di modifica (eliminabile subito dallo storage) */
  isNew: boolean;
}

/**
 * Selettore foto per i form: scatto da fotocamera (su smartphone), compressione,
 * salvataggio in IndexedDB, anteprima e rimozione prima dell'invio.
 */
export function PhotoPicker({
  value,
  onChange,
  max = 12,
  disabled,
}: {
  value: PickedPhoto[];
  onChange: (photos: PickedPhoto[]) => void;
  max?: number;
  disabled?: boolean;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const room = max - value.length;
    if (room <= 0) {
      toast.error(`Hai già ${max} foto, il massimo consentito. Rimuovine una per aggiungerne altre.`);
      return;
    }
    setBusy(true);
    const added: PickedPhoto[] = [];
    for (const file of Array.from(files).slice(0, room)) {
      try {
        const { blob, width, height } = await compressImage(file);
        const id = uuid();
        await blobRepository.put(id, blob);
        added.push({
          id,
          fileName: file.name || `foto-${id.slice(0, 8)}.jpg`,
          sizeBytes: blob.size,
          width,
          height,
          caption: "",
          takenAt: new Date(file.lastModified || Date.now()).toISOString(),
          storage: "indexeddb",
          isNew: true,
        });
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Impossibile aggiungere la foto. Riprova o scegline un'altra.");
      }
    }
    if (files.length > room) toast.warning(`${room === 1 ? "Aggiunta" : "Aggiunte"} solo ${room} foto: il massimo è ${max}.`);
    onChange([...value, ...added]);
    setBusy(false);
    if (added.length) toast.success(added.length === 1 ? "Foto aggiunta." : `${added.length} foto aggiunte.`);
    if (cameraRef.current) cameraRef.current.value = "";
    if (galleryRef.current) galleryRef.current.value = "";
  };

  const remove = async (p: PickedPhoto) => {
    if (p.isNew) await blobRepository.delete(p.id).catch(() => undefined);
    onChange(value.filter((x) => x.id !== p.id));
  };

  return (
    <div className="grid grid-cols-1 gap-3">
      {value.length > 0 && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {value.map((p) => (
            <li key={p.id} className="grid grid-cols-1 gap-1.5">
              <div className="relative">
                <PhotoThumb photo={{ ...p, caption: "" }} />
                <Button
                  type="button"
                  size="icon"
                  variant="secondary"
                  className="absolute top-1 right-1 size-11 border bg-white/95 md:size-9"
                  onClick={() => remove(p)}
                  disabled={disabled}
                  aria-label={`Rimuovi foto ${p.fileName}`}
                >
                  <Trash2 className="text-danger" />
                </Button>
              </div>
              <input
                value={p.caption}
                onChange={(e) => onChange(value.map((x) => (x.id === p.id ? { ...x, caption: e.target.value } : x)))}
                placeholder="Didascalia (facoltativa)"
                aria-label={`Didascalia della foto ${p.fileName}`}
                maxLength={120}
                disabled={disabled}
                className="h-10 rounded-md border border-input bg-white px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/70 md:h-8 md:text-xs"
              />
            </li>
          ))}
        </ul>
      )}
      {/* Fotocamera posteriore (smartphone / app installata) e galleria: due ingressi distinti. */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => void onFiles(e.target.files)}
        disabled={disabled || busy}
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => void onFiles(e.target.files)}
        disabled={disabled || busy}
      />
      <div className="grid grid-cols-2 gap-2 sm:flex">
        <Button type="button" variant="outline" onClick={() => cameraRef.current?.click()} disabled={disabled || busy || value.length >= max}>
          {busy ? <Loader2 className="animate-spin" /> : <Camera />}
          {busy ? "Preparazione foto…" : "Scatta foto"}
        </Button>
        <Button type="button" variant="outline" onClick={() => galleryRef.current?.click()} disabled={disabled || busy || value.length >= max}>
          <ImageIcon /> Dalla galleria
        </Button>
      </div>
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {value.length === 0 ? "Nessuna foto." : `${value.length} ${value.length === 1 ? "foto pronta" : "foto pronte"} (massimo ${max}).`} Le foto vengono ridotte e salvate su questo dispositivo.
      </p>
    </div>
  );
}
