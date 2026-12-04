"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Bot, ChevronRight, Cloud, CloudOff, Info, LoaderCircle, RotateCcw, SendHorizontal, ShieldCheck, Sparkles, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { answerQuestion, suggestedQuestions, welcomeMessage, type AssistantAnswer } from "@/features/assistant/engine";
import { planAiAnswer, type AiHistoryTurn } from "@/features/assistant/ai-context";
import { askAi, fetchAiStatus } from "@/features/assistant/ai-client";
import { AI_MODEL_LABEL, AI_REASON_MESSAGE, AI_STICKY_REASONS, type AiUnavailableReason } from "@/features/assistant/ai-protocol";
import { ROLE_LABELS } from "@/config/labels";
import { cn } from "@/lib/utils";
import { useCurrentUser, useDb } from "@/store/hooks";

/**
 * Assistente digitale (anteprima dimostrativa).
 * - AI Cloud (Cloudflare Workers AI): una chiamata solo quando l'utente invia una domanda,
 *   con un riepilogo dei soli dati visibili al ruolo. Nessuna chiamata all'apertura della pagina.
 * - Motore a regole: risposte calcolate sui dati correnti dello store, usate come fallback e
 *   per le richieste di azione o fuori perimetro. Nessuna azione: solo lettura e collegamenti.
 */
export function AssistantView() {
  const user = useCurrentUser();
  // Cambiando ruolo la conversazione riparte: nessuna risposta resta visibile a un altro ruolo.
  return <AssistantConversation key={user.id} />;
}

type AiState =
  /** Risposta del motore a regole (AI non disponibile). */
  | { state: "rules" }
  /** Risposta definitiva del motore a regole (sola lettura o fuori perimetro): AI non interpellata. */
  | { state: "local" }
  | { state: "loading" }
  | { state: "done"; text: string; truncated: boolean; unverified: string[] }
  | { state: "fallback"; reason: AiUnavailableReason };

interface Message {
  id: number;
  question: string;
  ai: AiState;
}

type Connection = { phase: "checking" } | { phase: "ready" } | { phase: "off"; reason: AiUnavailableReason };

const KIND_BADGE: Partial<Record<AssistantAnswer["kind"], { label: string; tone: "neutral" | "warning" | "info" }>> = {
  unsupported: { label: "Non supportata", tone: "neutral" },
  not_allowed: { label: "Non disponibile", tone: "warning" },
  read_only: { label: "Sola lettura", tone: "info" },
};

function AssistantConversation() {
  const db = useDb();
  const user = useCurrentUser();
  const now = useMemo(() => new Date(), []);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [connection, setConnection] = useState<Connection>({ phase: "checking" });
  const nextId = useRef(1);
  const busy = useRef(false);
  const lastRef = useRef<HTMLLIElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Risposte del motore a regole ricalcolate sui dati correnti a ogni modifica dello store
  const welcome = useMemo(() => welcomeMessage(db, user, now), [db, user, now]);
  const answered = useMemo(() => messages.map((m) => ({ ...m, answer: answerQuestion(db, user, m.question, now) })), [messages, db, user, now]);
  const questions = useMemo(() => suggestedQuestions(user), [user]);
  const loading = messages.some((m) => m.ai.state === "loading");

  // Solo lo stato della configurazione: non interpella il modello e non consuma quota.
  useEffect(() => {
    const controller = new AbortController();
    fetchAiStatus(controller.signal).then((s) => {
      if (controller.signal.aborted) return;
      setConnection(!s ? { phase: "off", reason: "unavailable" } : s.available ? { phase: "ready" } : { phase: "off", reason: s.reason ?? "unavailable" });
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (messages.length) lastRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [messages.length]);

  const update = (id: number, ai: AiState) => setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, ai } : m)));

  const ask = (question: string) => {
    const text = question.trim().slice(0, 300);
    if (!text || busy.current) return;
    const id = nextId.current++;
    setDraft("");

    if (connection.phase !== "ready") {
      setMessages((prev) => [...prev, { id, question: text, ai: { state: "rules" } }]);
      return;
    }
    const history: AiHistoryTurn[] = messages.flatMap((m) => (m.ai.state === "done" ? [{ question: m.question, answer: m.ai.text }] : []));
    const plan = planAiAnswer(db, user, text, history, new Date());
    if (plan.mode === "local") {
      setMessages((prev) => [...prev, { id, question: text, ai: { state: "local" } }]);
      return;
    }
    // Una domanda = una chiamata: il blocco impedisce invii doppi finché la risposta non arriva.
    busy.current = true;
    setMessages((prev) => [...prev, { id, question: text, ai: { state: "loading" } }]);
    askAi(plan.request)
      .then((res) => {
        if (res.ok) {
          update(id, { state: "done", text: res.text, truncated: res.truncated, unverified: res.unverified });
          return;
        }
        update(id, { state: "fallback", reason: res.reason });
        // Quota esaurita, credenziali o configurazione: niente altri tentativi in questa sessione.
        if (AI_STICKY_REASONS.has(res.reason)) setConnection({ phase: "off", reason: res.reason });
      })
      .finally(() => {
        busy.current = false;
      });
  };

  const reset = () => {
    if (busy.current) return;
    setMessages([]);
    setDraft("");
    inputRef.current?.focus();
  };

  const scope =
    user.role === "admin" ? "Tutta l'impresa" : user.role === "capocantiere" ? "I tuoi cantieri" : "Il tuo lavoro";

  return (
    <>
      <PageHeader
        title="Assistente digitale"
        description="Domande sui dati del gestionale, con risposte basate sui dati registrati e collegamenti alle sezioni. Solo consultazione."
        actions={
          <Button type="button" variant="outline" onClick={reset} disabled={!messages.length || loading}>
            <RotateCcw /> Nuova conversazione
          </Button>
        }
      />

      <div role="note" className="mb-4 flex gap-3 rounded-lg border border-l-[3px] border-l-amber bg-card px-4 shadow-xs py-3 text-sm">
        <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0">
          <p className="font-medium text-navy">Anteprima dimostrativa: dati locali del browser, senza sincronizzazione cloud</p>
          <p className="mt-0.5 text-muted-foreground">
            Con <span className="font-medium text-foreground">AI Cloud</span> attiva, ogni domanda inviata e un riepilogo dei soli dati visibili al tuo ruolo
            vengono trasmessi al servizio Cloudflare Workers AI (modello Gemma 4) per generare la risposta. Usa solo dati dimostrativi. Se l&apos;AI non è
            disponibile risponde il motore a regole. L&apos;assistente non modifica mai i dati.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_17.5rem]">
        <section aria-labelledby="conversazione" className="min-w-0 rounded-lg border bg-card shadow-xs">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="conversazione" className="text-[0.9375rem] leading-6 font-semibold text-navy">
                Conversazione
              </h2>
              <ConnectionBadge connection={connection} />
            </div>
            <span className="text-xs text-muted-foreground">
              {ROLE_LABELS[user.role]} · perimetro: <span className="font-medium text-foreground">{scope}</span>
            </span>
          </header>

          <ol role="log" aria-live="polite" aria-label="Domande e risposte" className="grid grid-cols-1 gap-4 p-4">
            <li>
              {connection.phase === "off" && (
                <p className="mb-3 flex items-start gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                  <CloudOff className="mt-px size-3.5 shrink-0" aria-hidden /> {AI_REASON_MESSAGE[connection.reason]}
                </p>
              )}
              {/* Su desktop le domande sono già nel pannello laterale */}
              <AnswerCard answer={welcome} onAsk={ask} suggestionsLabel="Puoi chiedere" suggestionsClassName="lg:hidden" />
            </li>
            {answered.map((m, i) => (
              <li key={m.id} ref={i === answered.length - 1 ? lastRef : undefined} className="grid scroll-mt-24 grid-cols-1 gap-2">
                <p className="ml-auto max-w-[85%] rounded-lg bg-navy px-3 py-2 text-sm break-words text-white">
                  <span className="sr-only">Domanda: </span>
                  {m.question}
                </p>
                {m.ai.state === "loading" ? (
                  <AiLoadingCard />
                ) : m.ai.state === "done" ? (
                  <AiAnswerCard text={m.ai.text} truncated={m.ai.truncated} unverified={m.ai.unverified} links={m.answer.links} />
                ) : (
                  <>
                    {m.ai.state === "fallback" && (
                      <p role="status" className="flex items-start gap-2 rounded-md border border-l-[3px] border-l-amber bg-card px-3 py-2 text-xs">
                        <TriangleAlert className="mt-px size-3.5 shrink-0 text-warning" aria-hidden />
                        <span>
                          <span className="font-medium">Risposta di riserva.</span> {AI_REASON_MESSAGE[m.ai.reason]}
                        </span>
                      </p>
                    )}
                    <AnswerCard answer={m.answer} onAsk={ask} suggestionsLabel="Puoi chiedere anche" source="rules" />
                  </>
                )}
              </li>
            ))}
          </ol>

          {/* Il campo domanda resta raggiungibile anche con conversazioni lunghe (sopra la bottom nav su smartphone). */}
          <form
            className="bottom-mobile-nav sticky z-10 flex gap-2 rounded-b-lg border-t bg-card/95 p-3 backdrop-blur supports-[backdrop-filter]:bg-card/85 lg:bottom-0"
            onSubmit={(e) => {
              e.preventDefault();
              ask(draft);
            }}
          >
            <label htmlFor="domanda-assistente" className="sr-only">
              Scrivi una domanda
            </label>
            <Input
              id="domanda-assistente"
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={connection.phase === "ready" ? "Chiedi in modo libero, es. «Quali priorità ho questa settimana?»" : "Scrivi una domanda, es. «Quali attività sono in ritardo?»"}
              maxLength={300}
              autoComplete="off"
              enterKeyHint="send"
            />
            <Button type="submit" disabled={!draft.trim() || loading} aria-label="Invia la domanda">
              {loading ? <LoaderCircle className="animate-spin" /> : <SendHorizontal />} <span className="hidden sm:inline">Invia</span>
            </Button>
          </form>
        </section>

        <aside className="hidden min-w-0 content-start gap-4 self-start lg:sticky lg:top-24 lg:grid" aria-label="Guida all'assistente">
          <section className="rounded-lg border bg-card shadow-xs">
            <h2 className="border-b px-4 py-3 text-[0.9375rem] leading-6 font-semibold text-navy">Domande disponibili</h2>
            <ul className="grid grid-cols-1 p-2">
              {questions.map((q) => (
                <li key={q}>
                  <button
                    type="button"
                    onClick={() => ask(q)}
                    disabled={loading}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                  >
                    <span className="min-w-0 flex-1">{q}</span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section className="rounded-lg border bg-card shadow-xs p-4 text-sm">
            <h2 className="flex items-center gap-2 font-semibold text-navy">
              <ShieldCheck className="size-4 text-muted-foreground" aria-hidden /> Solo consultazione
            </h2>
            <p className="mt-1.5 text-muted-foreground">
              Vedi solo i dati del tuo ruolo. L&apos;assistente non scarica materiali, non invia rapportini, non approva e non conferma: per
              farlo apri la sezione collegata.
            </p>
          </section>
        </aside>
      </div>
    </>
  );
}

function ConnectionBadge({ connection }: { connection: Connection }) {
  if (connection.phase === "checking") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs text-muted-foreground">
        <LoaderCircle className="size-3 animate-spin" aria-hidden /> AI Cloud · verifica…
      </span>
    );
  }
  if (connection.phase === "ready") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-success/30 bg-success-soft px-2 py-0.5 text-xs font-medium text-success">
        <Cloud className="size-3" aria-hidden /> AI Cloud · configurata
      </span>
    );
  }
  const label =
    connection.reason === "not_configured"
      ? "non configurata"
      : connection.reason === "disabled"
        ? "non attiva in questo ambiente"
        : connection.reason === "quota"
          ? "quota del giorno esaurita"
          : "non disponibile";
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs text-muted-foreground">
      <CloudOff className="size-3" aria-hidden /> AI Cloud · {label}
    </span>
  );
}

function AiLoadingCard() {
  return (
    <article className="min-w-0 rounded-lg border bg-card p-4 shadow-xs" aria-busy="true">
      <header className="flex items-center gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-navy" aria-hidden>
          <Sparkles className="size-4" />
        </span>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" aria-hidden /> AI Cloud sta preparando la risposta…
        </p>
      </header>
      <div className="mt-3 grid gap-2" aria-hidden>
        <div className="h-3 w-11/12 animate-pulse rounded bg-muted" />
        <div className="h-3 w-9/12 animate-pulse rounded bg-muted" />
        <div className="h-3 w-10/12 animate-pulse rounded bg-muted" />
      </div>
    </article>
  );
}

function AiAnswerCard({ text, truncated, unverified, links }: { text: string; truncated: boolean; unverified: string[]; links: AssistantAnswer["links"] }) {
  return (
    <article className="min-w-0 rounded-lg border bg-card p-4 shadow-xs">
      <header className="flex items-start gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-navy" aria-hidden>
          <Sparkles className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-navy">Risposta AI Cloud</h3>
            <StatusBadge label="AI Cloud" tone="info" />
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">Generata da {AI_MODEL_LABEL} sui dati del tuo ruolo: verifica i dettagli nelle sezioni collegate.</p>
        </div>
      </header>
      <div className="mt-3 grid gap-2 text-sm text-foreground/90">
        <AiText text={text} />
      </div>
      {truncated && <p className="mt-2 text-xs text-muted-foreground">Risposta interrotta per il limite di lunghezza.</p>}
      {unverified.length > 0 && (
        <p className="mt-3 flex items-start gap-2 rounded-md border border-l-[3px] border-l-amber px-3 py-2 text-xs">
          <TriangleAlert className="mt-px size-3.5 shrink-0 text-warning" aria-hidden />
          <span>
            <span className="font-medium">Da verificare:</span> {unverified.join(", ")} non compare nei dati inviati all&apos;AI.
          </span>
        </p>
      )}
      {links.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {links.map((l) => (
            <Button key={l.href} asChild variant="outline" size="sm">
              <Link href={l.href}>
                {l.label} <ArrowUpRight />
              </Link>
            </Button>
          ))}
        </div>
      )}
    </article>
  );
}

/** Testo della risposta AI: paragrafi, elenchi e grassetto. Nessun HTML interpretato. */
function AiText({ text }: { text: string }) {
  const blocks: { type: "p" | "ul" | "ol"; lines: string[] }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      blocks.push({ type: "p", lines: [] });
      continue;
    }
    const bullet = /^[-*•]\s+/.exec(line);
    const numbered = /^\d+[.)]\s+/.exec(line);
    const type = bullet ? "ul" : numbered ? "ol" : "p";
    const content = line.replace(/^[-*•]\s+|^\d+[.)]\s+|^#{1,6}\s+/, "");
    const last = blocks[blocks.length - 1];
    if (last && last.type === type && (type !== "p" || last.lines.length)) last.lines.push(content);
    else blocks.push({ type, lines: [content] });
  }
  return (
    <>
      {blocks
        .filter((b) => b.lines.length)
        .map((b, i) =>
          b.type === "p" ? (
            <p key={i} className="break-words">
              {b.lines.map((l, j) => (
                <span key={j}>
                  {j > 0 && <br />}
                  <Inline text={l} />
                </span>
              ))}
            </p>
          ) : b.type === "ul" ? (
            <ul key={i} className="ml-4 list-disc space-y-1 break-words">
              {b.lines.map((l, j) => (
                <li key={j}>
                  <Inline text={l} />
                </li>
              ))}
            </ul>
          ) : (
            <ol key={i} className="ml-4 list-decimal space-y-1 break-words">
              {b.lines.map((l, j) => (
                <li key={j}>
                  <Inline text={l} />
                </li>
              ))}
            </ol>
          ),
        )}
    </>
  );
}

function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("**") && p.endsWith("**") && p.length > 4 ? (
          <strong key={i} className="font-semibold text-foreground">
            {p.slice(2, -2)}
          </strong>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

function AnswerCard({
  answer,
  onAsk,
  suggestionsLabel,
  suggestionsClassName,
  source,
}: {
  answer: AssistantAnswer;
  onAsk: (q: string) => void;
  suggestionsLabel: string;
  suggestionsClassName?: string;
  /** "rules": mostra che la risposta viene dal motore a regole. */
  source?: "rules";
}) {
  const kind = KIND_BADGE[answer.kind];
  return (
    <article className="min-w-0 rounded-lg border bg-card p-4 shadow-xs">
      <header className="flex items-start gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-navy" aria-hidden>
          <Bot className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-navy">{answer.title}</h3>
            {kind && <StatusBadge label={kind.label} tone={kind.tone} />}
            {source === "rules" && <span className="text-xs text-muted-foreground">Motore a regole</span>}
          </div>
          <p className="mt-1 text-sm text-foreground/90">{answer.summary}</p>
        </div>
      </header>

      {answer.kpis.length > 0 && (
        <dl className={cn("mt-3 grid grid-cols-2 gap-2", answer.kpis.length >= 4 ? "sm:grid-cols-4" : "sm:grid-cols-3")}>
          {answer.kpis.map((k) => (
            <div key={k.label} className="min-w-0 rounded-md border bg-muted/30 px-3 py-2">
              <dt className="text-xs leading-4 text-muted-foreground">{k.label}</dt>
              <dd
                className={cn(
                  "mt-1 text-xl leading-7 font-semibold tracking-tight tabular-nums",
                  k.tone === "danger" ? "text-danger" : k.tone === "warning" ? "text-warning" : "text-navy",
                )}
              >
                {k.value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {answer.items.length > 0 && (
        <ul className="mt-3 divide-y rounded-md border">
          {answer.items.map((it) => {
            const body = (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium break-words">{it.title}</span>
                  {it.detail && <span className="mt-0.5 block text-xs break-words text-muted-foreground">{it.detail}</span>}
                </span>
                {it.badge && <StatusBadge label={it.badge.label} tone={it.badge.tone} className="mt-0.5" />}
                {it.href && <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />}
              </>
            );
            return (
              <li key={it.id}>
                {it.href ? (
                  <Link
                    href={it.href}
                    className="flex min-h-11 items-start gap-2 px-3 py-2.5 outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    {body}
                  </Link>
                ) : (
                  <div className="flex items-start gap-2 px-3 py-2.5">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {answer.moreCount > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          {answer.moreCount === 1 ? "Un altro elemento" : `Altri ${answer.moreCount} elementi`} nella sezione collegata.
        </p>
      )}

      {answer.links.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {answer.links.map((l) => (
            <Button key={l.href} asChild variant="outline" size="sm">
              <Link href={l.href}>
                {l.label} <ArrowUpRight />
              </Link>
            </Button>
          ))}
        </div>
      )}

      {answer.suggestions.length > 0 && (
        <div className={cn("mt-3 border-t pt-3", suggestionsClassName)}>
          <p className="text-xs font-medium text-muted-foreground">{suggestionsLabel}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {answer.suggestions.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onAsk(q)}
                className="min-h-11 rounded-md border bg-card px-3 py-1.5 text-left text-sm outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring md:min-h-9"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}
