"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Copy, KeyRound, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Field } from "@/components/shared/form-field";
import { InlineNote } from "@/components/shared/inline-note";
import { AccessDenied, Mono } from "@/components/shared/misc";
import { appStore } from "@/store/app-store";
import { usePermission } from "@/store/hooks";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { createApiKeyAction } from "@/features/erp-api/actions";
import { formatDateTime } from "@/lib/utils/format";

type KeyRow = { id: string; name: string; prefix: string; scopes: string[]; expires_at: string | null; revoked_at: string | null; created_at: string; last_used_at: string | null };
type CallRow = { created_at: string; endpoint: string; status: number; error_code: string | null; event_id: string | null; key_prefix: string | null };
type Overview = { writes_enabled: boolean; keys: KeyRow[]; recent_calls: CallRow[] };

const SCOPE_LABEL: Record<string, string> = { read: "lettura", write: "scrittura", "commesse:write": "commesse in bozza" };

/** Messaggio leggibile da un errore del database («EC_X: testo» → «Testo»). */
export function rpcMessage(error: { message?: string } | null, fallback: string): string {
  const m = /^EC_[A-Z]+: (.*)$/.exec(error?.message ?? "")?.[1];
  return m ? m.charAt(0).toUpperCase() + m.slice(1) : fallback;
}

function keyState(k: KeyRow): { label: string; tone: "success" | "neutral" | "danger" } {
  if (k.revoked_at) return { label: "Revocata", tone: "danger" };
  if (k.expires_at && new Date(k.expires_at) <= new Date()) return { label: "Scaduta", tone: "neutral" };
  return { label: "Attiva", tone: "success" };
}

/** Impostazioni → Integrazione ERP (solo titolare, solo con il database aziendale). */
export function ErpSettings() {
  const can = usePermission();
  const remote = appStore.isRemote;
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [version, setVersion] = useState(0);
  const load = useCallback(async () => setVersion((v) => v + 1), []);
  const allowed = remote && can("settings.manage");

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    void getSupabaseBrowserClient().rpc("api_overview").then(({ data: d, error: e }) => {
      if (cancelled) return;
      if (e) setError(rpcMessage(e, "Impossibile leggere le impostazioni dell'integrazione."));
      else { setError(null); setData(d as unknown as Overview); }
    });
    return () => { cancelled = true; };
  }, [allowed, version]);

  if (!can("settings.manage")) return <AccessDenied message="Solo il titolare gestisce l'integrazione con l'ERP." />;

  return (
    <div className="space-y-4">
      <PageHeader title="Integrazione ERP" description="Chiavi per i sistemi esterni e scarichi dei lavori dall'ERP." back={{ href: "/impostazioni", label: "Impostazioni" }} />
      {!remote ? (
        <InlineNote>Disponibile solo con il database aziendale: nella demo non ci sono chiavi né chiamate.</InlineNote>
      ) : error ? (
        <InlineNote tone="danger">{error}</InlineNote>
      ) : !data ? (
        <p className="text-sm text-muted-foreground">Caricamento…</p>
      ) : (
        <>
          <WritesCard enabled={data.writes_enabled} onChange={load} />
          <KeysCard keys={data.keys} onChange={load} />
          <CallsCard calls={data.recent_calls} />
          <SectionCard title="Istruzioni per chi collega l'ERP">
            <p className="text-sm text-muted-foreground">
              Indirizzi, esempi e codici di errore sono nella{" "}
              <Link className="underline" href="/api/v1/openapi.json" target="_blank">specifica OpenAPI</Link>{" "}
              e in <Mono>docs/api-erp.md</Mono>. Per gli scarichi servono il codice commessa ERP nella scheda del cantiere e il codice operatore ERP nella scheda della persona.
            </p>
          </SectionCard>
        </>
      )}
    </div>
  );
}

function WritesCard({ enabled, onChange }: { enabled: boolean; onChange: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const toggle = async (next: boolean) => {
    setBusy(true);
    const { error } = await getSupabaseBrowserClient().rpc("set_api_writes", { p: { operation_key: crypto.randomUUID(), enabled: next } });
    setBusy(false);
    if (error) toast.error(rpcMessage(error, "Modifica non riuscita."));
    else toast.success(next ? "Scarichi dall'ERP attivati" : "Scarichi dall'ERP disattivati");
    await onChange();
  };
  return (
    <SectionCard title="Scarichi dall'ERP" description="Unico interruttore: vale per tutte le chiavi dell'azienda, qualunque sia la strada della chiamata.">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <Label htmlFor="erp-writes" className="text-sm">{enabled ? "Attivi: l'ERP può registrare scarichi" : "Spenti: l'ERP può solo leggere"}</Label>
        <Switch id="erp-writes" checked={enabled} disabled={busy} onCheckedChange={(v) => void toggle(v)} />
      </div>
    </SectionCard>
  );
}

function KeysCard({ keys, onChange }: { keys: KeyRow[]; onChange: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [read, setRead] = useState(true);
  const [write, setWrite] = useState(false);
  const [sites, setSites] = useState(false);
  const [expires, setExpires] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    const scopes = [...(read ? ["read"] : []), ...(write ? ["write"] : []), ...(sites ? ["commesse:write"] : [])];
    const r = await createApiKeyAction({ name, scopes, expiresAt: expires || null });
    setBusy(false);
    if (!r.ok) { toast.error(r.message); return; }
    setCreated(r.key);
    setName("");
    await onChange();
  };
  const revoke = async (id: string) => {
    const { error } = await getSupabaseBrowserClient().rpc("revoke_api_key", { p: { operation_key: crypto.randomUUID(), id } });
    if (error) toast.error(rpcMessage(error, "Revoca non riuscita."));
    else toast.success("Chiave revocata");
    await onChange();
  };

  return (
    <SectionCard title={<span className="flex items-center gap-2"><KeyRound className="size-4" /> Chiavi API</span>} description="Una chiave per sistema. Si vede una sola volta: conservala nel gestore delle password dell'ERP.">
      {created && (
        <div className="mb-4 space-y-2 rounded-md border border-warning/40 bg-warning/10 p-3" role="status">
          <p className="text-sm font-medium">Copia ora la chiave: non verrà più mostrata.</p>
          <Mono className="block break-all text-xs">{created}</Mono>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className="min-h-11" onClick={() => { void navigator.clipboard.writeText(created).then(() => toast.success("Chiave copiata")); }}>
              <Copy className="size-4" /> Copia
            </Button>
            <Button size="sm" variant="ghost" className="min-h-11" onClick={() => setCreated(null)}>Ho salvato la chiave</Button>
          </div>
        </div>
      )}

      <div className="space-y-3">
        <Field label="Nome" htmlFor="erp-key-name" hint="Es. «ERP aziendale»">
          <Input id="erp-key-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </Field>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Ambiti</legend>
          <label className="flex min-h-11 items-center gap-2 text-sm"><Checkbox checked={read} onCheckedChange={(v) => setRead(v === true)} /> Lettura (articoli, magazzini, cantieri, giacenze, movimenti)</label>
          <label className="flex min-h-11 items-center gap-2 text-sm"><Checkbox checked={write} onCheckedChange={(v) => setWrite(v === true)} /> Scrittura (scarichi dei lavori)</label>
          <label className="flex min-h-11 items-center gap-2 text-sm"><Checkbox checked={sites} onCheckedChange={(v) => setSites(v === true)} /> Commesse in bozza (solo creazione, non legge e non scarica)</label>
        </fieldset>
        <Field label="Scadenza (facoltativa)" htmlFor="erp-key-exp">
          <Input id="erp-key-exp" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
        </Field>
        <Button className="min-h-11 w-full sm:w-auto" disabled={busy || !name.trim() || (!read && !write && !sites)} onClick={() => void create()}>
          <Plus className="size-4" /> Crea chiave
        </Button>
      </div>

      <ul className="mt-5 divide-y border-t">
        {keys.length === 0 && <li className="py-3 text-sm text-muted-foreground">Nessuna chiave.</li>}
        {keys.map((k) => {
          const st = keyState(k);
          return (
            <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{k.name} <Mono className="text-xs">ec_{k.prefix}_…</Mono></p>
                <p className="text-xs text-muted-foreground">
                  {k.scopes.map((s) => SCOPE_LABEL[s] ?? s).join(" e ")} · ultimo uso {k.last_used_at ? formatDateTime(k.last_used_at) : "mai"}
                  {k.expires_at ? ` · scade ${formatDateTime(k.expires_at)}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge tone={st.tone} label={st.label} />
                {!k.revoked_at && (
                  <ConfirmDialog
                    trigger={<Button size="sm" variant="outline" className="min-h-11">Revoca</Button>}
                    title={`Revocare «${k.name}»?`}
                    description="Il sistema che la usa non potrà più leggere né scrivere. Non si può annullare: servirà una chiave nuova."
                    confirmLabel="Revoca"
                    destructive
                    onConfirm={() => revoke(k.id)}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}

function CallsCard({ calls }: { calls: CallRow[] }) {
  return (
    <SectionCard title="Ultime chiamate" description="Solo esito ed event_id: nessun dato inviato viene conservato.">
      {calls.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nessuna chiamata registrata.</p>
      ) : (
        <ul className="divide-y">
          {calls.map((c, i) => (
            <li key={i} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm">
              <span className="min-w-0"><Mono className="text-xs">{c.endpoint}</Mono>{c.event_id ? <span className="ml-2 text-xs text-muted-foreground break-all">{c.event_id}</span> : null}</span>
              <span className="text-xs text-muted-foreground">
                <StatusBadge tone={c.status < 300 ? "success" : c.status >= 500 ? "danger" : "warning"} label={String(c.status)} />{" "}
                {c.error_code ?? ""} · {formatDateTime(c.created_at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
