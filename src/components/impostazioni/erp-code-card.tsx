"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/shared/section-card";
import { Field } from "@/components/shared/form-field";
import { appStore } from "@/store/app-store";
import { usePermission } from "@/store/hooks";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { rpcMessage } from "./erp-settings";

/**
 * Codice ERP nella scheda di una persona (codice operatore) o di un cantiere (codice commessa).
 * Solo titolare e solo con il database aziendale: serve agli scarichi inviati dall'ERP (0027).
 */
export function ErpCodeCard({ kind, id }: { kind: "employee" | "site"; id: string }) {
  const can = usePermission();
  const enabled = appStore.isRemote && can("settings.manage");
  const [saved, setSaved] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    void getSupabaseBrowserClient().rpc("erp_codes").then(({ data }) => {
      const map = (data as { employees?: Record<string, string>; sites?: Record<string, string> } | null)?.[kind === "employee" ? "employees" : "sites"] ?? {};
      setSaved(map[id] ?? "");
      setValue(map[id] ?? "");
    });
  }, [enabled, kind, id]);

  if (!enabled) return null;
  const label = kind === "employee" ? "Codice operatore ERP" : "Codice commessa ERP";
  const save = async () => {
    setBusy(true);
    const fn = kind === "employee" ? "set_employee_erp_code" : "set_site_erp_code";
    const { data, error } = await getSupabaseBrowserClient().rpc(fn, { p: { operation_key: crypto.randomUUID(), id, erp_code: value } });
    setBusy(false);
    if (error) { toast.error(rpcMessage(error, "Salvataggio non riuscito.")); return; }
    const code = (data as { erp_code?: string | null } | null)?.erp_code ?? "";
    setSaved(code);
    setValue(code);
    toast.success(code ? `${label}: ${code}` : `${label} tolto`);
  };
  return (
    <SectionCard title="Integrazione ERP" description="Usato dall'ERP per indicare questo dato negli scarichi dei lavori.">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <Field label={label} htmlFor={`erp-${kind}-${id}`} hint="Lettere, cifre, punto e trattini; vuoto per toglierlo" className="flex-1">
          <Input id={`erp-${kind}-${id}`} value={value} maxLength={30} autoCapitalize="characters" onChange={(e) => setValue(e.target.value.toUpperCase())} disabled={saved === null} />
        </Field>
        <Button className="min-h-11" disabled={busy || saved === null || value.trim() === saved} onClick={() => void save()}>Salva</Button>
      </div>
    </SectionCard>
  );
}
