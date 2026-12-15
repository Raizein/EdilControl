"use client";

import { useId, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const NONE = "__none__";

export interface CascadeOption {
  id: string;
  name: string;
}

/**
 * Menu con «+ Nuova» in linea: il pulsante apre un campo per creare una voce che viene subito selezionata.
 * Usato per categoria › sottocategoria e per i livelli delle ubicazioni (fino a 6).
 */
export function SelectWithCreate({
  label,
  value,
  options,
  onChange,
  onCreate,
  disabled,
  disabledHint,
  emptyLabel = "Nessuna",
  maxLength,
  busy,
}: {
  label: string;
  value: string | null;
  options: CascadeOption[];
  onChange: (id: string | null) => void;
  /** Crea la voce e ne restituisce l'id (null se non creata). Assente = niente «+ Nuova». */
  onCreate?: (name: string) => Promise<string | null>;
  disabled?: boolean;
  /** Testo al posto del menu quando è disattivato (es. «Scegli prima la categoria»). */
  disabledHint?: string;
  emptyLabel?: string;
  maxLength?: number;
  busy?: boolean;
}) {
  const id = useId();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const create = async () => {
    const trimmed = name.trim();
    if (!trimmed || !onCreate) return;
    setSaving(true);
    try {
      const created = await onCreate(trimmed);
      if (created) {
        onChange(created);
        setCreating(false);
        setName("");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={creating ? `${id}-new` : id} className="text-sm font-medium text-foreground">{label}</label>
      {creating ? (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id={`${id}-new`}
            autoFocus
            value={name}
            maxLength={maxLength}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void create();
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setCreating(false);
              }
            }}
            placeholder={`Nome ${label.toLocaleLowerCase("it-IT")}`}
            className="min-w-0 flex-1 basis-40"
          />
          <div className="flex gap-2">
            <Button type="button" size="sm" onClick={() => void create()} disabled={saving || busy || !name.trim()}>
              {saving ? "Creo…" : "Crea"}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setCreating(false)} disabled={saving}>
              Annulla
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <Select value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)} disabled={disabled}>
            <SelectTrigger id={id} className="min-w-0 flex-1">
              <SelectValue placeholder={disabled && disabledHint ? disabledHint : emptyLabel} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{disabled && disabledHint ? disabledHint : emptyLabel}</SelectItem>
              {options.map((o) => (
                <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {onCreate && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => {
                setName("");
                setCreating(true);
              }}
              disabled={disabled || busy}
              aria-label={`Nuova voce: ${label}`}
            >
              <Plus className="size-4" aria-hidden />
              Nuova
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** Due livelli collegati: il secondo si sceglie solo dopo il primo e si azzera quando il primo cambia. */
export function CascadeSelect({
  first,
  second,
}: {
  first: Omit<Parameters<typeof SelectWithCreate>[0], "onChange"> & { onChange: (id: string | null) => void };
  second: Omit<Parameters<typeof SelectWithCreate>[0], "onChange" | "disabled"> & { onChange: (id: string | null) => void };
}) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
      <SelectWithCreate {...first} />
      <SelectWithCreate {...second} disabled={!first.value} />
    </div>
  );
}
