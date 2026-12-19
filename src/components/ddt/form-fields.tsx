"use client";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field, FormSection } from "@/components/shared/form-field";
import { SuggestInput } from "./suggest-input";
import { useFieldSuggestions, usePartySuggestions } from "./use-suggestions";
import { companyParty, normTaxId, TAX_ID_LABEL, type DdtTextField } from "@/features/ddt/format";
import type { DdtFormFields } from "@/features/ddt/service";
import type { DdtParty, DemoDatabase } from "@/types/domain";

const NONE = "__nessuno__";

/** Campi vuoti del modulo; il mittente parte dall'azienda (modificabile). */
export function emptyForm(db: DemoDatabase, extra: Partial<DdtFormFields> = {}): DdtFormFields {
  return {
    sender: companyParty(db.organization),
    recipient: { name: "", address: "", vat: "", place: "" },
    causale: "",
    transportBy: "",
    carrier: "",
    goodsAppearance: "",
    packages: null,
    weightKg: null,
    port: "",
    transportStartDate: null,
    transportStartTime: null,
    notes: "",
    siteId: null,
    jobRef: "",
    ...extra,
  };
}

/** Mittente o destinatario: ragione sociale con suggerimenti (compila tutto il riquadro), indirizzo, P.IVA / C.F. e luogo. */
export function PartyBox({
  role,
  value,
  onChange,
  error,
  idPrefix,
  title: titleOverride,
  description,
}: {
  role: "mittente" | "destinatario";
  value: DdtParty;
  onChange: (p: DdtParty) => void;
  error?: string | null;
  idPrefix: string;
  /** Titolo e descrizione del riquadro, se diversi da quelli predefiniti (es. DDT del cliente). */
  title?: string;
  description?: string | null;
}) {
  const suggestions = usePartySuggestions(role, value.name);
  const title = titleOverride ?? (role === "mittente" ? "Mittente / Luogo di carico" : "Destinatario");
  const placeLabel = role === "mittente" ? "Luogo di carico" : "Luogo di destinazione";
  return (
    <FormSection title={title} description={description !== undefined ? (description ?? undefined) : role === "mittente" ? "Proposto dai dati dell'azienda: puoi cambiare tutto." : undefined}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Ragione sociale" required htmlFor={`${idPrefix}-name`} error={error ?? undefined} className="sm:col-span-2">
          <SuggestInput
            id={`${idPrefix}-name`}
            value={value.name}
            maxLength={150}
            invalid={Boolean(error)}
            onChange={(name) => onChange({ ...value, name })}
            suggestions={suggestions
              .filter((s) => s.name !== value.name || s.address !== value.address)
              .map((s) => ({ key: `${s.name}|${s.address}`, label: s.name, detail: [s.source === "azienda" ? "La tua azienda" : null, s.address].filter(Boolean).join(" · "), value: s }))}
            onPick={(s) => onChange({ name: s.value.name, address: s.value.address, vat: normTaxId(s.value.vat), place: s.value.place })}
            placeholder="Scrivi o scegli tra quelli già usati"
          />
        </Field>
        <Field label="Indirizzo" required htmlFor={`${idPrefix}-address`} className="sm:col-span-2">
          <Input id={`${idPrefix}-address`} value={value.address} maxLength={250} onChange={(e) => onChange({ ...value, address: e.target.value })} placeholder="Via, numero, CAP, città" />
        </Field>
        <Field label={TAX_ID_LABEL} htmlFor={`${idPrefix}-vat`}>
          <Input id={`${idPrefix}-vat`} value={value.vat} onChange={(e) => onChange({ ...value, vat: normTaxId(e.target.value) })} inputMode="text" autoCapitalize="characters" autoComplete="off" spellCheck={false} />
        </Field>
        <Field label={placeLabel} htmlFor={`${idPrefix}-place`} hint={role === "destinatario" ? "Resta nei dati, non si stampa." : undefined}>
          <Input id={`${idPrefix}-place`} value={value.place} maxLength={250} onChange={(e) => onChange({ ...value, place: e.target.value })} />
        </Field>
      </div>
    </FormSection>
  );
}

function FreeText({ field, id, label, value, onChange, max }: { field: DdtTextField; id: string; label: string; value: string; onChange: (v: string) => void; max: number }) {
  const suggestions = useFieldSuggestions(field, value);
  return (
    <Field label={label} htmlFor={id}>
      <SuggestInput
        id={id}
        value={value}
        maxLength={max}
        onChange={onChange}
        suggestions={suggestions.filter((s) => s !== value).map((s) => ({ key: s, label: s, value: s }))}
        onPick={(s) => onChange(s.value)}
      />
    </Field>
  );
}

const intOrNull = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));

/** Causale, trasporto, colli, peso, inizio trasporto, note e rif. commessa. */
export function TransportFields({
  db,
  value,
  onChange,
  fixedCausale,
  idPrefix,
}: {
  db: DemoDatabase;
  value: DdtFormFields;
  onChange: (patch: Partial<DdtFormFields>) => void;
  /** Reso: causale fissa «Reso a fornitore». */
  fixedCausale?: string;
  idPrefix: string;
}) {
  const sites = db.sites.filter((s) => !s.deletedAt).sort((a, b) => a.code.localeCompare(b.code));
  return (
    <>
      <FormSection title="Trasporto">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {fixedCausale ? (
            <Field label="Causale del trasporto" htmlFor={`${idPrefix}-causale`}>
              <Input id={`${idPrefix}-causale`} value={fixedCausale} readOnly aria-readonly className="bg-muted" />
            </Field>
          ) : (
            <FreeText field="causale" id={`${idPrefix}-causale`} label="Causale del trasporto *" value={value.causale} onChange={(causale) => onChange({ causale })} max={100} />
          )}
          <FreeText field="goodsAppearance" id={`${idPrefix}-goods`} label="Aspetto esteriore dei beni" value={value.goodsAppearance} onChange={(goodsAppearance) => onChange({ goodsAppearance })} max={100} />
          <Field label="Numero totale colli" htmlFor={`${idPrefix}-packages`}>
            <Input
              id={`${idPrefix}-packages`}
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={value.packages ?? ""}
              onChange={(e) => onChange({ packages: intOrNull(e.target.value) })}
            />
          </Field>
          <Field label="Peso (kg)" htmlFor={`${idPrefix}-weight`} hint="Resta nei dati, non si stampa.">
            <Input
              id={`${idPrefix}-weight`}
              type="number"
              inputMode="decimal"
              min={0}
              step="0.001"
              value={value.weightKg ?? ""}
              onChange={(e) => onChange({ weightKg: intOrNull(e.target.value) })}
            />
          </Field>
          <FreeText field="port" id={`${idPrefix}-port`} label="Porto" value={value.port} onChange={(port) => onChange({ port })} max={60} />
          <FreeText field="transportBy" id={`${idPrefix}-by`} label="Trasporto a cura di" value={value.transportBy} onChange={(transportBy) => onChange({ transportBy })} max={60} />
          <div className="sm:col-span-2">
            <FreeText field="carrier" id={`${idPrefix}-carrier`} label="Dati dell'eventuale vettore" value={value.carrier} onChange={(carrier) => onChange({ carrier })} max={250} />
          </div>
          <Field label="Inizio trasporto: data" htmlFor={`${idPrefix}-start-date`}>
            <Input id={`${idPrefix}-start-date`} type="date" value={value.transportStartDate ?? ""} onChange={(e) => onChange({ transportStartDate: e.target.value || null })} />
          </Field>
          <Field label="Inizio trasporto: ora" htmlFor={`${idPrefix}-start-time`}>
            <Input id={`${idPrefix}-start-time`} type="time" value={value.transportStartTime ?? ""} onChange={(e) => onChange({ transportStartTime: e.target.value || null })} />
          </Field>
        </div>
      </FormSection>
      <FormSection title="Note e commessa">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Note" htmlFor={`${idPrefix}-notes`} className="sm:col-span-2">
            <Textarea id={`${idPrefix}-notes`} rows={3} maxLength={1000} value={value.notes} onChange={(e) => onChange({ notes: e.target.value })} placeholder="Testo libero stampato nel riquadro note" />
          </Field>
          <Field htmlFor="form-field-rif-commessa-cantiere" label="Rif. commessa: cantiere">
            <Select value={value.siteId ?? NONE} onValueChange={(v) => onChange({ siteId: v === NONE ? null : v })}>
              <SelectTrigger id="form-field-rif-commessa-cantiere" className="w-full" aria-label="Cantiere della commessa"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Nessun cantiere</SelectItem>
                {sites.map((s) => <SelectItem key={s.id} value={s.id}>{s.code} · {s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Rif. commessa: testo" htmlFor={`${idPrefix}-jobref`} hint="Se non è un cantiere dell'elenco.">
            <Input id={`${idPrefix}-jobref`} value={value.jobRef} maxLength={150} onChange={(e) => onChange({ jobRef: e.target.value })} />
          </Field>
        </div>
      </FormSection>
    </>
  );
}

/** Testo del riferimento commessa per la stampa: cantiere (codice e nome) e/o testo libero. */
export function jobRefText(db: DemoDatabase, siteId: string | null, jobRef: string): string {
  const s = siteId ? db.sites.find((x) => x.id === siteId) : undefined;
  return [s ? `${s.code} – ${s.name}` : null, jobRef.trim() || null].filter(Boolean).join(" · ");
}
