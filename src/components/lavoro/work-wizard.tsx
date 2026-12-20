"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Info, Minus, Plus, RefreshCw, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Combobox } from "@/components/shared/combobox";
import { PhotoPicker, type PickedPhoto } from "@/components/shared/photos";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { AccessDenied } from "@/components/shared/misc";
import { registerWork, updateWorkEntry } from "@/features/worker/service";
import { overAvailable, sourceKey, sourceOptions, sourcePlace, type MaterialSource } from "@/lib/domain/allowed-sources";
import { fitsUnitPrecision, precisionHint, quantityInputProps, unitDecimals } from "@/lib/domain/quantity";
import { blobRepository } from "@/repositories/local/indexeddb-blob-repository";
import { useActions, useCurrentUser, useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { useOperationKey } from "@/hooks/use-operation-key";
import { useOnline } from "@/hooks/use-online";
import { appStore } from "@/store/app-store";
import { KEY_CONFLICT_HELP, KEY_CONFLICT_TITLE, isKeyConflict, recoverFromKeyConflict } from "@/lib/domain/key-conflict";
import { ACTIVITY_STATUS, UNIT } from "@/config/labels";
import { formatDate, formatQty } from "@/lib/utils/format";
import { uuid } from "@/lib/utils/id";
import { cn } from "@/lib/utils";
import { formatDecimalInput, parseDecimal } from "@/lib/utils/decimal";

const STEPS = [
  { key: "attivita", title: "Su quale attività hai lavorato?" },
  { key: "descrizione", title: "Cosa hai fatto?" },
  { key: "quantita", title: "A che punto sei?" },
  { key: "materiali", title: "Materiali usati" },
  { key: "foto", title: "Fotografie" },
  { key: "riepilogo", title: "Controlla e invia" },
] as const;

const HOUR_CHIPS = [1, 2, 4, 6, 8];

interface MaterialLine {
  key: string;
  productId: string;
  /** Magazzino da cui è stato preso (scelto insieme all'articolo). */
  warehouseId: string;
  quantity: string;
}

const toNumber = (v: string) => parseDecimal(v);

const NO_SOURCES = "Nessun materiale affidato su questo cantiere. Chiedi al capocantiere di affidartelo.";

/**
 * "Registra lavoro" dell'operaio: un passo alla volta
 * (lavoro → descrizione e note → avanzamento e ore → materiali → foto → riepilogo → invio).
 * Gli errori compaiono solo quando si prova ad andare avanti. L'invio crea una registrazione
 * da verificare: il magazzino e le ore ufficiali non cambiano finché il capocantiere non la usa
 * nel rapportino giornaliero.
 * Con `?modifica=<id>` corregge una registrazione per cui il capocantiere ha chiesto una correzione.
 */
export function WorkWizard() {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const siteIds = useVisibleSiteIds();
  const router = useRouter();
  const params = useSearchParams();
  const { runAsync, pending: sending } = useActions();
  const [opKey, renewKey] = useOperationKey();
  // Chiave della correzione: una per modulo aperto, rinnovata solo dopo un esito positivo o un conflitto.
  const [editKey, renewEditKey] = useOperationKey();
  // Con il database le foto non si caricano ancora (archivio non collegato): il passo foto resta informativo.
  const remote = appStore.isRemote;
  const online = useOnline();
  const [conflict, setConflict] = useState(false);
  const [reloading, setReloading] = useState(false);

  const mine = useMemo(
    () =>
      db.activities
        .filter((a) => a.assigneeId === user.employeeId && a.assigneeId && a.status !== "completata" && (siteIds === null || siteIds.has(a.siteId)))
        .sort((a, b) => Number(b.status === "in_corso") - Number(a.status === "in_corso") || a.dueDate.localeCompare(b.dueDate)),
    [db.activities, user.employeeId, siteIds],
  );
  // Correzione di una registrazione esistente (solo propria e "da correggere")
  const editing = useMemo(() => {
    const id = params.get("modifica");
    const e = id ? db.workEntries.find((w) => w.id === id) : undefined;
    return e && e.authorId === user.id && e.status === "da_correggere" ? e : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- valutata solo all'apertura
  }, []);
  const editingActivity = editing ? db.activities.find((a) => a.id === editing.activityId) ?? null : null;
  const choices = editingActivity ? [editingActivity] : mine;
  const preset = editingActivity ?? mine.find((a) => a.id === params.get("attivita")) ?? null;

  const [step, setStep] = useState(preset ? 1 : 0);
  const [activityId, setActivityId] = useState<string | null>(preset?.id ?? null);
  const [description, setDescription] = useState(editing?.description ?? "");
  const [notes, setNotes] = useState(editing?.notes ?? "");
  const [progress, setProgress] = useState<number>(editing?.progressAfter ?? preset?.progress ?? 0);
  const [hours, setHours] = useState(editing ? formatDecimalInput(editing.hours) : "");
  const [usedMaterials, setUsedMaterials] = useState<boolean | null>(editing ? editing.materials.length > 0 : null);
  const [lines, setLines] = useState<MaterialLine[]>(() => (editing?.materials ?? []).map((m) => ({ key: uuid(), productId: m.productId, warehouseId: editing?.warehouseId ?? "", quantity: formatDecimalInput(m.quantity) })));
  // 0018/0022: solo il materiale con giacenza > 0 nei magazzini ammessi nel contesto «lavoro» (furgone/squadra
  // di cui fai parte, magazzino del cantiere). Demo: calcolato qui; Supabase: `report_material_sources`.
  const activitySiteId = db.activities.find((a) => a.id === activityId)?.siteId ?? null;
  const [sources, setSources] = useState<MaterialSource[] | null>(null);
  useEffect(() => {
    let live = true;
    if (!activitySiteId) return;
    appStore
      .materialSources(activitySiteId, null, false, true)
      .then((r) => live && setSources(r))
      .catch(() => live && setSources([]));
    return () => {
      live = false;
    };
  }, [activitySiteId, db.movements, db.stockLevels]);
  const [photos, setPhotos] = useState<PickedPhoto[]>(() =>
    (editing?.photoIds ?? []).flatMap((pid) => {
      const p = db.photos.find((x) => x.id === pid);
      return p ? [{ id: p.id, fileName: p.fileName, sizeBytes: p.sizeBytes, width: p.width, height: p.height, caption: p.caption, takenAt: p.takenAt, storage: p.storage, isNew: false }] : [];
    }),
  );
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ number: string; title: string; progress: number; hours: number; materials: number; photos: number; corrected: boolean } | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  // Foto caricate ma non inviate: si eliminano dal dispositivo quando si esce senza inviare.
  const pending = useRef<{ photos: PickedPhoto[]; sent: boolean }>({ photos: [], sent: false });
  useEffect(() => {
    pending.current.photos = photos;
  }, [photos]);
  useEffect(() => {
    const ref = pending.current;
    return () => {
      if (!ref.sent) for (const p of ref.photos) if (p.isNew) void blobRepository.delete(p.id).catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step, done]);

  const activity = choices.find((a) => a.id === activityId) ?? null;
  const site = activity ? db.sites.find((s) => s.id === activity.siteId) ?? null : null;
  const productOf = (id: string) => db.products.find((p) => p.id === id);
  const filledLines = lines.filter((l) => l.productId && l.warehouseId);
  const qtyLabel = (productId: string, q: number) => {
    const p = productOf(productId);
    return p ? formatQty(q, p.unit) : String(q);
  };
  const options = useMemo(() => sourceOptions(sources ?? [], db.products, qtyLabel), [sources, db.products]); // eslint-disable-line react-hooks/exhaustive-deps
  const optionOf = (l: MaterialLine) => options.find((o) => o.value === sourceKey(l.warehouseId, l.productId));
  const warehouseId = filledLines[0]?.warehouseId ?? "";
  const noSources = sources !== null && options.length === 0;

  if (!can("activities.update")) return <AccessDenied />;

  const validate = (s: number): string | null => {
    switch (STEPS[s].key) {
      case "attivita":
        return activity ? null : "Scegli l'attività su cui hai lavorato.";
      case "descrizione": {
        const t = description.trim();
        if (t.length < 3) return "Scrivi in poche parole cosa hai fatto (almeno 3 lettere).";
        if (t.length > 1000) return "Il testo è troppo lungo (massimo 1000 caratteri).";
        if (notes.trim().length > 1000) return "Le note sono troppo lunghe (massimo 1000 caratteri).";
        return null;
      }
      case "quantita": {
        if (hours.trim() === "") return "Indica quante ore hai lavorato oggi su questa attività.";
        const h = toNumber(hours);
        if (!Number.isFinite(h) || h < 0 || h > 16) return "Inserisci un numero di ore tra 0 e 16.";
        return null;
      }
      case "materiali": {
        if (usedMaterials === null) return "Rispondi: hai usato materiali del magazzino?";
        if (!usedMaterials) return null;
        if (!filledLines.length) return "Aggiungi almeno un materiale, oppure rispondi «No».";
        if (noSources) return NO_SOURCES;
        if (new Set(filledLines.map((l) => l.warehouseId)).size > 1) {
          return "Un lavoro usa materiale di un solo furgone o magazzino. Togli le righe dell'altro e registra un secondo lavoro per il materiale preso da lì.";
        }
        for (const l of filledLines) {
          const p = productOf(l.productId);
          const q = toNumber(l.quantity);
          if (!Number.isFinite(q) || q <= 0) return `Scrivi la quantità di ${p?.name ?? "materiale"} che hai usato.`;
          // Stessa regola del magazzino: pezzi, sacchi e confezioni interi; le altre unità con pochi decimali.
          if (p && !fitsUnitPrecision(q, p.unit)) {
            return unitDecimals(p.unit) === 0
              ? `${p.name} si conta in ${UNIT[p.unit].label.toLowerCase()} interi: scrivi un numero senza virgola.`
              : `${p.name}: scrivi al massimo ${unitDecimals(p.unit) === 1 ? "una cifra" : `${unitDecimals(p.unit)} cifre`} dopo la virgola.`;
          }
        }
        const over = overAvailable(filledLines.map((l) => ({ productId: l.productId, warehouseId: l.warehouseId, quantity: toNumber(l.quantity) })), sources ?? []);
        if (over.length) {
          const o = over[0];
          const s = (sources ?? []).find((x) => x.warehouseId === o.warehouseId);
          return o.available > 0
            ? `${productOf(o.productId)?.name ?? "Materiale"}: ti sono affidati solo ${qtyLabel(o.productId, o.available)}${s ? ` (${sourcePlace(s)})` : ""}. Riduci la quantità.`
            : `${productOf(o.productId)?.name ?? "Materiale"} non ti è più affidato qui: toglilo o chiedi al capocantiere.`;
        }
        return null;
      }
      default:
        return null;
    }
  };

  const next = () => {
    const e = validate(step);
    setError(e);
    if (!e) setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };
  const back = () => {
    setError(null);
    if (step === 0) router.push("/dashboard");
    else setStep((s) => s - 1);
  };

  const send = async () => {
    for (let s = 0; s < STEPS.length - 1; s++) {
      const e = validate(s);
      if (e) {
        setStep(s);
        setError(e);
        return;
      }
    }
    if (!activity) return;
    const h = toNumber(hours);
    const materials = usedMaterials ? filledLines.map((l) => ({ productId: l.productId, quantity: toNumber(l.quantity) })) : [];
    const content = { progress, hours: h, description, notes, materials, warehouseId: materials.length ? warehouseId : null, photos: remote ? [] : photos };
    if (sending) return;
    if (remote && !online) {
      setError("Serve la connessione: il lavoro non è stato inviato. I dati restano qui, riprova quando torna la rete.");
      return;
    }
    setConflict(false);
    if (editing) {
      const res = await runAsync(updateWorkEntry, { id: editing.id, ...content, operationKey: editKey }, { success: "Correzione inviata al capocantiere", duplicate: "Già inviato: nulla è stato registrato due volte." });
      if (!res.ok) {
        setConflict(isKeyConflict(res.error));
        setError(res.error);
        return;
      }
      pending.current.sent = true;
      renewEditKey();
      for (const pid of res.value.removedPhotoIds) void blobRepository.delete(pid).catch(() => undefined);
      setDone({ number: editing.number, title: activity.title, progress, hours: h, materials: materials.length, photos: content.photos.length, corrected: true });
      return;
    }
    // La stessa chiave a ogni nuovo tentativo dello stesso modulo: se il primo invio era arrivato, il server
    // risponde «già inviato» senza registrare un secondo lavoro.
    const res = await runAsync(registerWork, { activityId: activity.id, ...content, operationKey: opKey }, { success: "Lavoro inviato al capocantiere", duplicate: "Già inviato: nulla è stato registrato due volte." });
    if (!res.ok) {
      setConflict(isKeyConflict(res.error));
      setError(res.error);
      return;
    }
    pending.current.sent = true;
    renewKey();
    setDone({ number: res.value.number, title: activity.title, progress, hours: h, materials: materials.length, photos: content.photos.length, corrected: false });
  };

  const restart = () => {
    pending.current.sent = false;
    setDone(null);
    setActivityId(null);
    setDescription("");
    setNotes("");
    setHours("");
    setUsedMaterials(null);
    setLines([]);
    setPhotos([]);
    setError(null);
    setStep(0);
    router.replace("/lavoro");
  };

  if (done) {
    return (
      <div className="mx-auto max-w-xl">
        <div className="rounded-lg border bg-card shadow-xs p-6 text-center" role="status">
          <CheckCircle2 className="mx-auto size-12 text-success" aria-hidden />
          <h1 ref={headingRef} tabIndex={-1} className="mt-3 text-xl font-semibold text-navy outline-none">
            {done.corrected ? "Correzione inviata" : "Lavoro inviato"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Registrazione {done.number}. Ora il capocantiere la controlla: trovi lo stato in «I miei lavori registrati».
          </p>
          <dl className="mt-4 grid grid-cols-2 gap-2 text-left text-sm">
            <div className="col-span-2 rounded-md bg-muted/50 p-3">
              <dt className="text-xs text-muted-foreground-strong">Attività</dt>
              <dd className="font-medium">{done.title}</dd>
            </div>
            <div className="rounded-md bg-muted/50 p-3">
              <dt className="text-xs text-muted-foreground-strong">Avanzamento</dt>
              <dd className="tabular font-medium">{done.progress}%</dd>
            </div>
            <div className="rounded-md bg-muted/50 p-3">
              <dt className="text-xs text-muted-foreground-strong">Ore</dt>
              <dd className="tabular font-medium">{done.hours.toLocaleString("it-IT")}</dd>
            </div>
            <div className="rounded-md bg-muted/50 p-3">
              <dt className="text-xs text-muted-foreground-strong">Materiali</dt>
              <dd className="tabular font-medium">{done.materials}</dd>
            </div>
            <div className="rounded-md bg-muted/50 p-3">
              <dt className="text-xs text-muted-foreground-strong">Foto</dt>
              <dd className="tabular font-medium">{done.photos}</dd>
            </div>
          </dl>
          <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Button asChild size="lg">
              <Link href="/dashboard">Torna alla home</Link>
            </Button>
            {done.corrected ? (
              <Button asChild size="lg" variant="outline">
                <Link href="/lavori-operai">I miei lavori registrati</Link>
              </Button>
            ) : (
              <Button size="lg" variant="outline" onClick={restart}>
                Registra un altro lavoro
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (choices.length === 0) {
    return (
      <div className="mx-auto max-w-xl">
        <PageHeader title="Registra lavoro" />
        <div className="rounded-lg border bg-card shadow-xs">
        <EmptyState title="Nessuna attività assegnata" description="Non hai attività aperte assegnate a te. Chiedi al capocantiere." action={<Button asChild variant="outline"><Link href="/dashboard">Torna alla home</Link></Button>} />
        </div>
      </div>
    );
  }

  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;
  const h = toNumber(hours);

  return (
    <div className="mx-auto max-w-xl">
      {/* Avanzamento del modulo */}
      <div className="mb-4">
        <p className="eyebrow text-muted-foreground-strong">
          {editing ? `Correggi ${editing.number}` : "Registra lavoro"} · passo {step + 1} di {STEPS.length}
        </p>
        <ol className="mt-2 grid grid-cols-6 gap-1" aria-hidden>
          {STEPS.map((s, i) => (
            <li key={s.key} className={cn("h-1.5 rounded-full", i < step ? "bg-navy" : i === step ? "bg-amber" : "bg-muted")} />
          ))}
        </ol>
        {activity && step > 0 && (
          <p className="mt-2 truncate text-xs text-muted-foreground">
            {activity.title}
            {site ? ` · ${site.name}` : ""}
          </p>
        )}
      </div>

      {editing && (
        <div className="mb-4 rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm">
          <p className="font-semibold text-warning">Il capocantiere chiede una correzione</p>
          <p className="mt-0.5 text-foreground">{editing.correctionReason}</p>
        </div>
      )}

      <section className="rounded-lg border bg-card shadow-xs p-4 sm:p-5" aria-labelledby="passo-titolo">
        <h1 id="passo-titolo" ref={headingRef} tabIndex={-1} className="text-xl font-semibold text-navy outline-none">
          {current.title}
        </h1>

        {current.key === "attivita" && (
          <div className="mt-4 grid grid-cols-1 gap-2" role="radiogroup" aria-labelledby="passo-titolo">
            {choices.map((a) => {
              const selected = a.id === activityId;
              return (
                <button
                  key={a.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    setActivityId(a.id);
                    setProgress(a.progress);
                    setError(null);
                  }}
                  className={cn(
                    "flex min-h-16 w-full items-center gap-3 rounded-lg border p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selected ? "border-navy bg-navy/[0.04] ring-1 ring-navy" : "hover:border-navy/30",
                  )}
                >
                  <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full border-2", selected ? "border-navy bg-navy text-white" : "border-input")}>
                    {selected && <Check className="size-3.5" aria-hidden />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{a.title}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <StatusBadge def={ACTIVITY_STATUS[a.status]} /> {a.progress}% · entro il {formatDate(a.dueDate)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {current.key === "descrizione" && (
          <div className="mt-4">
            <label htmlFor="descrizione" className="text-sm text-muted-foreground">
              Scrivi con parole semplici. Esempio: «Posati i blocchi del tramezzo lato nord».
            </label>
            <Textarea
              id="descrizione"
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={1000}
              className="mt-2 text-base md:text-sm"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "errore-passo" : undefined}
            />
            <p className="mt-1 text-right text-xs text-muted-foreground">{description.trim().length}/1000</p>
            <label htmlFor="note" className="mt-3 block text-sm font-medium">
              Note o problemi <span className="font-normal text-muted-foreground">(facoltativo)</span>
            </label>
            <p id="note-aiuto" className="text-xs text-muted-foreground">Esempio: «Manca un bancale di blocchi», «Tubo da spostare».</p>
            <Textarea id="note" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} className="mt-2 text-base md:text-sm" aria-describedby="note-aiuto" />
          </div>
        )}

        {current.key === "quantita" && activity && (
          <div className="mt-4 grid grid-cols-1 gap-6">
            <div>
              <div className="flex items-baseline justify-between gap-2">
                <label htmlFor="avanzamento" className="text-sm font-medium">
                  L&apos;attività è completata al
                </label>
                <span className="tabular text-2xl font-semibold text-navy">{progress}%</span>
              </div>
              <input
                id="avanzamento"
                type="range"
                min={0}
                max={100}
                step={5}
                value={progress}
                onChange={(e) => setProgress(Number(e.target.value))}
                className="mt-2 h-10 w-full accent-[#172638]"
              />
              <div className="mt-2 grid grid-cols-2 gap-2 min-[400px]:grid-cols-4">
                {[...new Set([activity.progress, Math.min(100, activity.progress + 10), Math.min(100, activity.progress + 25), 100])].map((v) => (
                  <Button key={v} type="button" variant={progress === v ? "default" : "outline"} onClick={() => setProgress(v)} aria-pressed={progress === v}>
                    {v === activity.progress ? `Come prima (${v}%)` : v === 100 ? "Finito (100%)" : `${v}%`}
                  </Button>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Prima era al {activity.progress}%.
                {progress < activity.progress && " Stai abbassando l'avanzamento: va bene se prima era stato segnato troppo alto."}
                {progress === 100 && " L'attività risulterà completata."}
              </p>
            </div>
            <div>
              <label htmlFor="ore" className="text-sm font-medium">
                Ore lavorate oggi su questa attività
              </label>
              <div className="mt-2 flex items-center gap-2">
                <Button type="button" variant="outline" size="icon" className="size-12" aria-label="Meno mezz'ora" onClick={() => setHours(formatDecimalInput(Math.max(0, (Number.isFinite(h) ? h : 0) - 0.5)))}>
                  <Minus />
                </Button>
                <Input
                  id="ore"
                  type="text"
                  inputMode="decimal"
                  step="0.5"
                  min={0}
                  max={16}
                  value={hours}
                  onChange={(e) => setHours(e.target.value)}
                  className="tabular h-12 text-center text-lg font-semibold"
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? "errore-passo" : undefined}
                />
                <Button type="button" variant="outline" size="icon" className="size-12" aria-label="Più mezz'ora" onClick={() => setHours(formatDecimalInput(Math.min(16, (Number.isFinite(h) && hours !== "" ? h : 0) + 0.5)))}>
                  <Plus />
                </Button>
              </div>
              <div className="mt-2 grid grid-cols-5 gap-2">
                {HOUR_CHIPS.map((c) => (
                  <Button key={c} type="button" variant={hours !== "" && h === c ? "default" : "outline"} onClick={() => setHours(String(c))} aria-pressed={hours !== "" && h === c}>
                    {c} h
                  </Button>
                ))}
              </div>
            </div>
          </div>
        )}

        {current.key === "materiali" && (
          <div className="mt-4">
            <p className="text-sm text-muted-foreground">Hai preso materiali dal magazzino e li hai usati per questo lavoro?</p>
            <div className="mt-2 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Materiali usati">
              <Button
                type="button"
                size="lg"
                role="radio"
                aria-checked={usedMaterials === false}
                variant={usedMaterials === false ? "default" : "outline"}
                onClick={() => {
                  setUsedMaterials(false);
                  setError(null);
                }}
              >
                No
              </Button>
              <Button
                type="button"
                size="lg"
                role="radio"
                aria-checked={usedMaterials === true}
                variant={usedMaterials === true ? "default" : "outline"}
                disabled={!can("inventory.consume")}
                onClick={() => {
                  setUsedMaterials(true);
                  setError(null);
                  if (!lines.length) setLines([{ key: uuid(), productId: "", warehouseId: "", quantity: "" }]);
                }}
              >
                Sì
              </Button>
            </div>
            {usedMaterials && sources === null && <p className="mt-4 text-sm text-muted-foreground">Carico il materiale che ti è affidato…</p>}
            {usedMaterials && noSources && (
              <p role="status" className="mt-4 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
                {NO_SOURCES}
              </p>
            )}
            {usedMaterials && !noSources && sources !== null && (
              <div className="mt-4 grid grid-cols-1 gap-3">
                {lines.map((l, i) => {
                  const p = productOf(l.productId);
                  const opt = optionOf(l);
                  return (
                    <div key={l.key} className="rounded-md border p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium">Materiale {i + 1}</p>
                        <Button type="button" variant="ghost" size="icon" aria-label={`Togli materiale ${i + 1}`} onClick={() => setLines(lines.filter((x) => x.key !== l.key))}>
                          <Trash2 className="text-danger" />
                        </Button>
                      </div>
                      <Combobox
                        ariaLabel={`Materiale ${i + 1}`}
                        value={l.productId && l.warehouseId ? sourceKey(l.warehouseId, l.productId) : null}
                        onChange={(v) => {
                          const o = options.find((x) => x.value === v);
                          if (o) setLines(lines.map((x) => (x.key === l.key ? { ...x, productId: o.productId, warehouseId: o.warehouseId } : x)));
                        }}
                        placeholder="Scegli il materiale, es. cemento"
                        searchPlaceholder="Scrivi il nome o il codice"
                        className="mt-1"
                        options={options.map((o) => {
                          const x = productOf(o.productId);
                          return { value: o.value, label: x?.name ?? "Articolo", description: `${x?.sku ?? ""} · ${o.detail}`, keywords: x ? [x.sku] : [] };
                        })}
                      />
                      <div className="mt-2 flex items-center gap-2">
                        <Input
                          type="text"
                          {...quantityInputProps(p?.unit)}
                          min={0}
                          max={opt?.available}
                          value={l.quantity}
                          onChange={(e) => setLines(lines.map((x) => (x.key === l.key ? { ...x, quantity: e.target.value } : x)))}
                          placeholder="Quantità"
                          aria-label={`Quantità materiale ${i + 1}`}
                          className="tabular h-11 w-32"
                        />
                        <span className="text-sm text-muted-foreground">
                          {p ? UNIT[p.unit].label.toLowerCase() : ""}
                          {p && <span className="block text-xs">{precisionHint(p.unit)}</span>}
                        </span>
                      </div>
                      {p && l.warehouseId && (
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          {opt ? `Al massimo ${qtyLabel(p.id, opt.available)}: ${opt.detail}.` : "Non più affidato a te: togli questa riga."}
                        </p>
                      )}
                    </div>
                  );
                })}
                <Button type="button" variant="outline" onClick={() => setLines([...lines, { key: uuid(), productId: "", warehouseId: "", quantity: "" }])}>
                  <Plus /> Aggiungi un altro materiale
                </Button>
                <p className="text-xs text-muted-foreground">Un lavoro usa materiale di un solo furgone o magazzino: per un altro furgone registra un secondo lavoro.</p>
              </div>
            )}
          </div>
        )}

        {current.key === "foto" && (
          <div className="mt-4">
            <p className="mb-3 text-sm text-muted-foreground">Facoltative. Fotografa il lavoro fatto: aiuta il capocantiere a capire a che punto sei.</p>
            {remote ? (
              <p className="text-sm">Con il database aziendale le foto del lavoro arriveranno con l&apos;archivio: per ora il lavoro si invia senza foto.</p>
            ) : can("photos.upload") ? <PhotoPicker value={photos} onChange={setPhotos} max={12} /> : <p className="text-sm">Il tuo profilo non può caricare foto.</p>}
          </div>
        )}

        {current.key === "riepilogo" && activity && (
          <dl className="mt-4 divide-y rounded-md border">
            {[
              { label: "Attività", value: activity.title, step: 0 },
              { label: "Cosa hai fatto", value: description.trim(), step: 1 },
              { label: "Note", value: notes.trim() || "Nessuna", step: 1 },
              { label: "Avanzamento", value: `${activity.progress}% → ${progress}%${progress === 100 ? " (completata)" : ""}`, step: 2 },
              { label: "Ore", value: `${h.toLocaleString("it-IT")} h`, step: 2 },
              {
                label: "Materiali",
                value: usedMaterials && filledLines.length
                  ? filledLines.map((l) => { const p = productOf(l.productId); return p ? `${formatQty(toNumber(l.quantity), p.unit)} ${p.name}` : ""; }).join(", ")
                  : "Nessuno",
                step: 3,
              },
              { label: "Foto", value: !remote && photos.length ? `${photos.length}` : "Nessuna", step: 4 },
            ].map((row) => (
              <div key={row.label} className="flex items-start gap-3 px-3 py-2.5">
                <dt className="w-28 shrink-0 text-xs font-medium text-muted-foreground-strong">{row.label}</dt>
                <dd className="min-w-0 flex-1 text-sm break-words">{row.value}</dd>
                <Button type="button" variant="link" size="sm" className="h-auto min-h-8 shrink-0 p-0" onClick={() => { setError(null); setStep(row.step); }} aria-label={`Modifica ${row.label.toLowerCase()}`}>
                  Modifica
                </Button>
              </div>
            ))}
          </dl>
        )}

        {current.key === "riepilogo" && (
          <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Il capocantiere controlla il lavoro prima di inserirlo nel rapportino. Materiali e ore diventano ufficiali solo con il rapportino.
          </p>
        )}

        {error && !conflict && (
          <p id="errore-passo" role="alert" className="mt-4 rounded-md bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {error}
          </p>
        )}
        {conflict && (
          <div id="errore-passo" role="alert" className="mt-4 space-y-2 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">
            <p className="font-semibold">{KEY_CONFLICT_TITLE}</p>
            <p>{KEY_CONFLICT_HELP}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={reloading}
              onClick={async () => {
                setReloading(true);
                try {
                  await recoverFromKeyConflict(editing ? renewEditKey : renewKey, () => appStore.refresh("completo"));
                  setConflict(false);
                  setError(null);
                } finally {
                  setReloading(false);
                }
              }}
            >
              <RefreshCw /> {reloading ? "Rilettura…" : "Nuova chiave e rileggi dal server"}
            </Button>
          </div>
        )}

      </section>

      {/* Barra azioni: su smartphone resta sopra la navigazione, a portata di pollice. */}
      <div className="bottom-mobile-nav fixed inset-x-0 z-20 border-t bg-card/95 px-3 py-3 lg:static lg:mt-4 lg:border-0 lg:bg-transparent lg:p-0">
        <div className="mx-auto grid max-w-xl grid-cols-[auto_1fr] gap-2">
          <Button type="button" variant="outline" size="lg" onClick={back}>
            <ArrowLeft /> {step === 0 ? "Esci" : "Indietro"}
          </Button>
          {isLast ? (
            <Button type="button" size="lg" onClick={() => void send()} disabled={sending}>
              <Send /> {sending ? "Invio…" : "Invia il lavoro"}
            </Button>
          ) : (
            <Button type="button" size="lg" onClick={next}>
              Avanti <ArrowRight />
            </Button>
          )}
        </div>
      </div>
      <div className="h-20 lg:hidden" aria-hidden />
    </div>
  );
}
