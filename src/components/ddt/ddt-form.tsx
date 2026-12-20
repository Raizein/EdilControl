"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PackageX, Plus, Save, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { Field, FormSection } from "@/components/shared/form-field";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Combobox } from "@/components/shared/combobox";
import { AccessDenied } from "@/components/shared/misc";
import { StickyActionBar } from "@/components/shared/sticky-action-bar";
import { PartyBox, TransportFields, emptyForm } from "./form-fields";
import { SiteProductsDialog } from "./site-products-dialog";
import { issueDdt, partiesError, saveDdtDraft, type DdtFormFields } from "@/features/ddt/service";
import { unitLabel } from "@/features/ddt/format";
import { useActions, useAppState, useDb, usePermission } from "@/store/hooks";
import { useOperationKey } from "@/hooks/use-operation-key";
import { useOnline } from "@/hooks/use-online";
import { uuid } from "@/lib/utils/id";
import type { DdtDocument, DdtDraftLine } from "@/types/domain";
import { formatDecimalInput, parseDecimal } from "@/lib/utils/decimal";

type LineDraft = { key: string; productId: string | null; code: string; description: string; quantity: string; unit: string };

const toLineDraft = (l: DdtDraftLine): LineDraft => ({ key: uuid(), productId: l.productId, code: l.code, description: l.description, quantity: formatDecimalInput(l.quantity), unit: l.unit });
const blankLine = (): LineDraft => ({ key: uuid(), productId: null, code: "", description: "", quantity: "", unit: "" });

/** Modulo del DDT in uscita generico: bozza modificabile, poi emissione. Non modifica il magazzino. */
export function DdtForm({ draft }: { draft?: DdtDocument }) {
  const db = useDb();
  const can = usePermission();
  const router = useRouter();
  const { mode } = useAppState();
  const online = useOnline();
  const { runAsync, pending } = useActions();
  const [id] = useState(() => draft?.id ?? uuid());
  const [form, setForm] = useState<DdtFormFields>(() =>
    draft
      ? {
          sender: draft.sender, recipient: draft.recipient, causale: draft.causale, transportBy: draft.transportBy, carrier: draft.carrier,
          goodsAppearance: draft.goodsAppearance, packages: draft.packages, weightKg: draft.weightKg, port: draft.port,
          transportStartDate: draft.transportStartDate, transportStartTime: draft.transportStartTime, notes: draft.notes, siteId: draft.siteId, jobRef: draft.jobRef,
        }
      : emptyForm(db),
  );
  const [lines, setLines] = useState<LineDraft[]>(() => (draft && draft.draftLines.length > 0 ? draft.draftLines.map(toLineDraft) : [blankLine()]));
  const [saveKey, renewSave] = useOperationKey();
  const [issueKey, renewIssue] = useOperationKey();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [errors, setErrors] = useState<{ sender?: string; recipient?: string; causale?: string; lines?: string }>({});

  if (!can("ddt.manage")) return <AccessDenied />;
  const blockedOffline = mode === "supabase" && !online;
  const patch = (p: Partial<DdtFormFields>) => setForm((f) => ({ ...f, ...p }));
  const productOptions = db.products
    .filter((p) => p.active !== false)
    .map((p) => ({ value: p.id, label: `${p.sku} · ${p.name}`, keywords: [p.sku, p.name] }));

  const parsedLines = () =>
    lines
      .filter((l) => l.description.trim() || l.code.trim() || l.quantity.trim())
      .map((l) => ({ productId: l.productId, code: l.code, description: l.description, quantity: parseDecimal(l.quantity), unit: l.unit }));

  const save = async (): Promise<boolean> => {
    const res = await runAsync(saveDdtDraft, { id, ...form, lines: parsedLines(), operationKey: saveKey }, { success: "Bozza salvata", duplicate: "Bozza già salvata" });
    if (res.ok) renewSave();
    return res.ok;
  };

  const validateForIssue = (): boolean => {
    const e: typeof errors = {};
    const pe = partiesError(form);
    if (pe?.includes("mittente")) e.sender = pe;
    if (pe?.includes("destinatario")) e.recipient = pe;
    if (!form.causale.trim()) e.causale = "Indica la causale del trasporto.";
    const ls = parsedLines();
    if (ls.length === 0) e.lines = "Aggiungi almeno una riga.";
    else if (ls.some((l) => !l.description.trim() || !(l.quantity > 0))) e.lines = "Ogni riga ha descrizione e quantità maggiore di zero.";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const issue = async () => {
    if (!(await save())) return false;
    const res = await runAsync(issueDdt, { id, confirmNoStock: confirmed, operationKey: issueKey }, {
      success: (v) => `DDT ${v.number} emesso`,
      duplicate: "DDT già emesso",
    });
    if (!res.ok) return false;
    renewIssue();
    router.push(`/ddt/${id}`);
    return true;
  };

  return (
    <>
      <PageHeader
        back={{ href: "/ddt", label: "DDT" }}
        title={draft ? "Bozza di DDT" : "Nuovo DDT in uscita"}
        description="Il numero e la data si assegnano all'emissione. Finché è una bozza puoi modificare tutto. Dopo l'emissione il DDT non si modifica: si può solo annullare con un motivo."
      />
      <div className="mb-4 flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm text-foreground" role="note">
        <PackageX className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
        <p><strong>Questo DDT non modifica il magazzino.</strong> Per restituire merce al fornitore usa «Restituisci al fornitore» dal DDT di arrivo: scarica la giacenza ed emette il DDT di reso.</p>
      </div>
      <div className="grid grid-cols-1 gap-4 pb-28 lg:pb-0">
        <SectionCard contentClassName="grid grid-cols-1 gap-6 p-4 md:p-5">
          <PartyBox role="mittente" idPrefix="ddt-sender" value={form.sender} onChange={(sender) => patch({ sender })} error={errors.sender} />
          <PartyBox role="destinatario" idPrefix="ddt-recipient" value={form.recipient} onChange={(recipient) => patch({ recipient })} error={errors.recipient} />
        </SectionCard>
        <SectionCard contentClassName="p-4 md:p-5">
          <FormSection title="Beni trasportati" description="Codice, descrizione, quantità e unità di misura come andranno stampati. Puoi partire da un articolo del magazzino.">
            {errors.lines && <p className="text-xs font-medium text-danger" role="alert">{errors.lines}</p>}
            <ul className="grid grid-cols-1 gap-3">
              {lines.map((l, i) => (
                <li key={l.key} className="grid grid-cols-1 gap-2 rounded-md border bg-card p-3 sm:grid-cols-[1fr_1fr_6rem_6rem_auto] sm:items-end">
                  <Field label={`Riga ${i + 1}: articolo (facoltativo)`} className="sm:col-span-5">
                    <Combobox
                      ariaLabel={`Riga ${i + 1}: articolo`}
                      value={l.productId}
                      options={productOptions}
                      placeholder="Testo libero o scegli un articolo"
                      onChange={(pid) => {
                        const p = db.products.find((x) => x.id === pid);
                        setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, productId: pid, code: p?.sku ?? x.code, description: p?.name ?? x.description, unit: p ? unitLabel(p.unit) : x.unit } : x)));
                      }}
                    />
                  </Field>
                  <Field label="Cod. articolo" htmlFor={`ln-code-${l.key}`}>
                    <Input id={`ln-code-${l.key}`} value={l.code} maxLength={60} onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, code: e.target.value } : x)))} />
                  </Field>
                  <Field label="Descrizione dei beni" required htmlFor={`ln-desc-${l.key}`}>
                    <Input id={`ln-desc-${l.key}`} value={l.description} maxLength={300} onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, description: e.target.value } : x)))} />
                  </Field>
                  <Field label="Quantità" required htmlFor={`ln-qty-${l.key}`}>
                    <Input id={`ln-qty-${l.key}`} type="text" inputMode="decimal" min={0} step="0.001" value={l.quantity} onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, quantity: e.target.value } : x)))} />
                  </Field>
                  <Field label="U.M." htmlFor={`ln-unit-${l.key}`}>
                    <Input id={`ln-unit-${l.key}`} value={l.unit} maxLength={20} onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, unit: e.target.value } : x)))} />
                  </Field>
                  <Button
                    type="button"
                    variant="ghost"
                    className="justify-self-end"
                    disabled={lines.length === 1}
                    onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                    aria-label={`Togli la riga ${i + 1}`}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => setLines((ls) => [...ls, blankLine()])} disabled={lines.length >= 200}>
                <Plus /> Aggiungi riga
              </Button>
              {form.siteId ? (
                <SiteProductsDialog
                  siteId={form.siteId}
                  onAdd={(added) =>
                    setLines((ls) => [...ls.filter((l) => l.description.trim() || l.code.trim() || l.quantity.trim()), ...added.map(toLineDraft)].slice(0, 200))
                  }
                />
              ) : (
                <p className="self-center text-xs text-muted-foreground">Scegli il cantiere (Rif. commessa) per proporre gli articoli della commessa.</p>
              )}
            </div>
          </FormSection>
        </SectionCard>
        <SectionCard contentClassName="grid grid-cols-1 gap-6 p-4 md:p-5">
          <TransportFields db={db} idPrefix="ddt" value={form} onChange={patch} />
          {errors.causale && <p className="-mt-4 text-xs font-medium text-danger" role="alert">{errors.causale}</p>}
        </SectionCard>
      </div>

      {blockedOffline && <p className="mt-3 text-sm font-medium text-warning" role="status">Sei offline: il DDT si salva e si emette solo con la connessione.</p>}
      <StickyActionBar className="lg:mt-4">
        <Button variant="outline" className="flex-1 lg:flex-none" onClick={save} disabled={pending || blockedOffline}><Save /> Salva bozza</Button>
        <Button
          className="flex-1 lg:flex-none"
          onClick={() => {
            if (!validateForIssue()) return;
            setConfirmed(false);
            setConfirmOpen(true);
          }}
          disabled={pending || blockedOffline}
        >
          <Send /> Emetti DDT
        </Button>
      </StickyActionBar>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Emettere il DDT?"
        confirmLabel={confirmed ? "Emetti" : "Conferma prima"}
        description={
          <div className="grid gap-3">
            <p>Il server assegna il numero progressivo dell&apos;anno e la data di oggi. Dopo l&apos;emissione il DDT non si modifica e non si cancella: si può solo annullare con un motivo (il numero resta).</p>
            <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-2.5">
              <Checkbox id="ddt-confirm-stock" checked={confirmed} onCheckedChange={(v) => setConfirmed(v === true)} className="mt-0.5" />
              <Label htmlFor="ddt-confirm-stock" className="text-sm leading-snug font-normal text-foreground">
                Ho capito: <strong>questo DDT non modifica il magazzino</strong>.
              </Label>
            </div>
          </div>
        }
        onConfirm={async () => {
          if (!confirmed) return false;
          return issue();
        }}
      />
    </>
  );
}
