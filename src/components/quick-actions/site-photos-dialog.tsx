"use client";

import { useState } from "react";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/shared/form-field";
import { PhotoPicker, type PickedPhoto } from "@/components/shared/photos";
import { addSitePhotos } from "@/features/worker/service";
import { blobRepository } from "@/repositories/local/indexeddb-blob-repository";
import { useActions, useDb, useVisibleSiteIds } from "@/store/hooks";

/** Foto dello stato dei lavori, senza rapportino: scatta, controlla, salva. */
export function SitePhotosDialog({ defaultSiteId, trigger }: { defaultSiteId?: string | null; trigger?: React.ReactNode }) {
  const db = useDb();
  const siteIds = useVisibleSiteIds();
  const { run } = useActions();
  const sites = db.sites.filter((s) => !s.deletedAt && s.status !== "archiviato" && (siteIds === null || siteIds.has(s.id)));
  const [open, setOpen] = useState(false);
  const [siteId, setSiteId] = useState(defaultSiteId ?? sites[0]?.id ?? "");
  const [caption, setCaption] = useState("");
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [tried, setTried] = useState(false);

  const discard = async () => {
    await Promise.all(photos.filter((p) => p.isNew).map((p) => blobRepository.delete(p.id).catch(() => undefined)));
    setPhotos([]);
    setCaption("");
    setTried(false);
  };

  const save = () => {
    setTried(true);
    if (!photos.length) return;
    const res = run(addSitePhotos, { siteId, caption, photos }, { success: (v) => (v.count === 1 ? "Foto salvata nel cantiere" : `${v.count} foto salvate nel cantiere`) });
    if (res.ok) {
      setPhotos([]);
      setCaption("");
      setTried(false);
      setOpen(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) void discard();
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline">
            <Camera /> Aggiungi foto
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Aggiungi fotografie</DialogTitle>
          <DialogDescription>Fotografa lo stato dei lavori. Le foto finiscono nella scheda del cantiere.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4">
          {sites.length > 1 && (
            <Field htmlFor="site-photo-cantiere" label="Cantiere" required>
              <Select value={siteId} onValueChange={setSiteId}>
                <SelectTrigger id="site-photo-cantiere" className="w-full" aria-label="Cantiere">
                  <SelectValue placeholder="Seleziona il cantiere" />
                </SelectTrigger>
                <SelectContent position="popper">
                  {sites.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          <Field label="Foto" required error={tried && !photos.length ? "Scatta o scegli almeno una foto." : undefined}>
            <PhotoPicker value={photos} onChange={setPhotos} max={12} />
          </Field>
          <Field label="Cosa mostrano? (facoltativo)">
            <Input value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={200} placeholder="Es. tramezzi piano terra finiti" />
          </Field>
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            type="button"
            onClick={() => {
              void discard();
              setOpen(false);
            }}
          >
            Annulla
          </Button>
          <Button type="button" onClick={save} disabled={!siteId}>
            Salva foto
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
