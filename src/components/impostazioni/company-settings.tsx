"use client";

import { useEffect, useRef, useState } from "react";
import { Building, ImageUp, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SectionCard, InfoItem } from "@/components/shared/section-card";
import { Field } from "@/components/shared/form-field";
import { updateCompanyProfile } from "@/features/ddt/service";
import { fileUrl, logoPath, uploadFile } from "@/features/ddt/files";
import { compressImage } from "@/lib/utils/image";
import { useActions, useAppState, useDb, usePermission } from "@/store/hooks";
import { useOperationKey } from "@/hooks/use-operation-key";
import { useOnline } from "@/hooks/use-online";

function useLogoUrl(path: string | null | undefined) {
  const { mode } = useAppState();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    let local: string | null = null;
    fileUrl(mode, path).then((u) => {
      if (!alive) return;
      if (mode === "local") local = u;
      setUrl(u);
    });
    return () => {
      alive = false;
      if (local) URL.revokeObjectURL(local);
    };
  }, [mode, path]);
  return path ? url : null;
}

/**
 * Dati dell'azienda per i documenti (DDT): ragione sociale, P.IVA, codice fiscale, sede legale e operativa,
 * telefono, e-mail, logo. Li modifica solo il titolare; il logo compare nelle stampe solo se caricato.
 */
export function CompanySettingsCard() {
  const db = useDb();
  const can = usePermission();
  const org = db.organization;
  const logo = useLogoUrl(org.logoPath);
  const canManage = can("settings.manage");
  return (
    <SectionCard
      className="min-w-0"
      title={<span className="flex items-center gap-2"><Building className="size-4" /> Azienda</span>}
      description="Dati stampati sui documenti di trasporto."
      action={canManage ? <CompanyDialog /> : undefined}
    >
      <dl className="grid grid-cols-1 gap-3">
        <InfoItem label="Ragione sociale">{org.legalName?.trim() || org.name}</InfoItem>
        <InfoItem label="P.IVA · Codice fiscale">{[org.vatNumber, org.fiscalCode].filter(Boolean).join(" · ")}</InfoItem>
        <InfoItem label="Sede legale">{org.legalAddress?.trim() || [org.address, org.city].filter(Boolean).join(", ")}</InfoItem>
        <InfoItem label="Sede operativa / magazzino">{org.operatingAddress}</InfoItem>
        <InfoItem label="Contatti">{[org.phone, org.email].filter(Boolean).join(" · ")}</InfoItem>
        <InfoItem label="Logo">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element -- URL firmato a scadenza breve.
            <img src={logo} alt="Logo dell'azienda" className="h-12 w-auto max-w-40 object-contain" />
          ) : org.logoPath ? "Caricato" : "Nessun logo"}
        </InfoItem>
      </dl>
    </SectionCard>
  );
}

function CompanyDialog() {
  const db = useDb();
  const org = db.organization;
  const { mode } = useAppState();
  const online = useOnline();
  const { runAsync, pending } = useActions();
  const [opKey, renewKey] = useOperationKey();
  const fileInput = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const initial = () => ({
    legalName: org.legalName?.trim() || org.name,
    vatNumber: org.vatNumber ?? "",
    fiscalCode: org.fiscalCode ?? "",
    legalAddress: org.legalAddress?.trim() || [org.address, org.city].filter(Boolean).join(", "),
    operatingAddress: org.operatingAddress ?? "",
    phone: org.phone ?? "",
    email: org.email ?? "",
  });
  const [v, setV] = useState(initial);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blockedOffline = mode === "supabase" && !online;
  const set = (k: keyof ReturnType<typeof initial>) => (e: React.ChangeEvent<HTMLInputElement>) => setV((s) => ({ ...s, [k]: e.target.value }));

  const save = async () => {
    if (!v.legalName.trim()) {
      setError("Ragione sociale: campo obbligatorio.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      let path: string | null = removeLogo ? null : (org.logoPath ?? null);
      if (logoFile) {
        const png = logoFile.type === "image/png";
        const blob = png ? logoFile : (await compressImage(logoFile, 800, 0.9)).blob;
        if (blob.size > 2 * 1024 * 1024) throw new Error("Logo troppo grande (massimo 2 MB).");
        path = logoPath(org.id, png ? "png" : "jpg");
        await uploadFile(mode, path, blob);
      }
      const res = await runAsync(updateCompanyProfile, { ...v, logoPath: path, operationKey: opKey }, { success: "Dati dell'azienda salvati" });
      if (res.ok) {
        renewKey();
        setOpen(false);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Salvataggio non riuscito.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setV(initial());
          setLogoFile(null);
          setRemoveLogo(false);
          setError(null);
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm"><Pencil /> Modifica</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Dati dell&apos;azienda</DialogTitle>
          <DialogDescription>Compaiono nell&apos;intestazione dei DDT e come mittente proposto. Solo il titolare li modifica.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Ragione sociale" required htmlFor="co-name" error={error ?? undefined} className="sm:col-span-2">
            <Input id="co-name" value={v.legalName} maxLength={150} onChange={set("legalName")} />
          </Field>
          <Field label="P.IVA" htmlFor="co-vat"><Input id="co-vat" value={v.vatNumber} maxLength={30} onChange={set("vatNumber")} /></Field>
          <Field label="Codice fiscale" htmlFor="co-cf"><Input id="co-cf" value={v.fiscalCode} maxLength={20} onChange={set("fiscalCode")} autoCapitalize="characters" /></Field>
          <Field label="Sede legale" htmlFor="co-legal" className="sm:col-span-2"><Input id="co-legal" value={v.legalAddress} maxLength={250} onChange={set("legalAddress")} /></Field>
          <Field label="Sede operativa / magazzino" htmlFor="co-op" className="sm:col-span-2"><Input id="co-op" value={v.operatingAddress} maxLength={250} onChange={set("operatingAddress")} /></Field>
          <Field label="Telefono" htmlFor="co-phone"><Input id="co-phone" type="tel" value={v.phone} maxLength={40} onChange={set("phone")} /></Field>
          <Field label="E-mail" htmlFor="co-email"><Input id="co-email" type="email" value={v.email} maxLength={120} onChange={set("email")} /></Field>
          <Field label="Logo (PNG o JPG)" className="sm:col-span-2" hint="Compare nelle stampe solo se caricato.">
            <div className="flex flex-wrap items-center gap-2">
              <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Scegli il logo" onChange={(e) => { setLogoFile(e.target.files?.[0] ?? null); setRemoveLogo(false); }} />
              <Button type="button" variant="outline" onClick={() => fileInput.current?.click()}><ImageUp /> {logoFile ? "Cambia immagine" : org.logoPath ? "Sostituisci logo" : "Carica logo"}</Button>
              {logoFile && <span className="min-w-0 truncate text-sm text-muted-foreground">{logoFile.name}</span>}
              {org.logoPath && !logoFile && !removeLogo && (
                <Button type="button" variant="ghost" onClick={() => setRemoveLogo(true)}><X /> Togli logo</Button>
              )}
              {removeLogo && <span className="text-sm text-muted-foreground">Il logo verrà tolto</span>}
            </div>
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
          <Button onClick={save} disabled={busy || pending || blockedOffline}>{busy || pending ? "Salvataggio…" : "Salva"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
