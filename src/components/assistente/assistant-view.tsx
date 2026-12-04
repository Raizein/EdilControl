"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Bot, ChevronRight, Info, RotateCcw, SendHorizontal, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { answerQuestion, suggestedQuestions, welcomeMessage, type AssistantAnswer } from "@/features/assistant/engine";
import { ROLE_LABELS } from "@/config/labels";
import { cn } from "@/lib/utils";
import { useCurrentUser, useDb } from "@/store/hooks";

/**
 * Assistente digitale (anteprima dimostrativa).
 * Le risposte sono calcolate dal motore deterministico sui dati correnti dello store e si
 * aggiornano quando i dati cambiano. Nessuna azione: solo lettura e collegamenti.
 */
export function AssistantView() {
  const user = useCurrentUser();
  // Cambiando ruolo la conversazione riparte: nessuna risposta resta visibile a un altro ruolo.
  return <AssistantConversation key={user.id} />;
}

interface Message {
  id: number;
  question: string;
}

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
  const nextId = useRef(1);
  const lastRef = useRef<HTMLLIElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Risposte ricalcolate sui dati correnti a ogni modifica dello store
  const welcome = useMemo(() => welcomeMessage(db, user, now), [db, user, now]);
  const answered = useMemo(() => messages.map((m) => ({ ...m, answer: answerQuestion(db, user, m.question, now) })), [messages, db, user, now]);
  const questions = useMemo(() => suggestedQuestions(user), [user]);

  useEffect(() => {
    if (messages.length) lastRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [messages.length]);

  const ask = (question: string) => {
    const text = question.trim().slice(0, 300);
    if (!text) return;
    const id = nextId.current++;
    setMessages((prev) => [...prev, { id, question: text }]);
    setDraft("");
  };

  const reset = () => {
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
        description="Domande sui dati del gestionale, con risposte calcolate in tempo reale e collegamenti alle sezioni. Solo consultazione."
        actions={
          <Button type="button" variant="outline" onClick={reset} disabled={!messages.length}>
            <RotateCcw /> Nuova conversazione
          </Button>
        }
      />

      <div role="note" className="mb-4 flex gap-3 rounded-lg border border-l-[3px] border-l-amber bg-card px-4 py-3 text-sm">
        <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0">
          <p className="font-medium text-navy">Anteprima dimostrativa: dati locali del browser, senza sincronizzazione cloud</p>
          <p className="mt-0.5 text-muted-foreground">
            Motore a regole su un insieme definito di domande: non è un assistente AI generativo, non usa servizi esterni e non modifica i dati.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_17.5rem]">
        <section aria-labelledby="conversazione" className="min-w-0 rounded-lg border bg-card">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
            <h2 id="conversazione" className="text-[0.9375rem] leading-6 font-semibold text-navy">
              Conversazione
            </h2>
            <span className="text-xs text-muted-foreground">
              {ROLE_LABELS[user.role]} · perimetro: <span className="font-medium text-foreground">{scope}</span>
            </span>
          </header>

          <ol role="log" aria-live="polite" aria-label="Domande e risposte" className="grid grid-cols-1 gap-4 p-4">
            <li>
              {/* Su desktop le domande sono già nel pannello laterale */}
              <AnswerCard answer={welcome} onAsk={ask} suggestionsLabel="Puoi chiedere" suggestionsClassName="lg:hidden" />
            </li>
            {answered.map((m, i) => (
              <li key={m.id} ref={i === answered.length - 1 ? lastRef : undefined} className="grid scroll-mt-24 grid-cols-1 gap-2">
                <p className="ml-auto max-w-[85%] rounded-lg bg-navy px-3 py-2 text-sm break-words text-white">
                  <span className="sr-only">Domanda: </span>
                  {m.question}
                </p>
                <AnswerCard answer={m.answer} onAsk={ask} suggestionsLabel="Puoi chiedere anche" />
              </li>
            ))}
          </ol>

          <form
            className="flex gap-2 border-t p-3"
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
              placeholder="Scrivi una domanda, es. «Quali attività sono in ritardo?»"
              maxLength={300}
              autoComplete="off"
              enterKeyHint="send"
            />
            <Button type="submit" disabled={!draft.trim()} aria-label="Invia la domanda">
              <SendHorizontal /> <span className="hidden sm:inline">Invia</span>
            </Button>
          </form>
        </section>

        <aside className="hidden min-w-0 content-start gap-4 self-start lg:sticky lg:top-24 lg:grid" aria-label="Guida all'assistente">
          <section className="rounded-lg border bg-card">
            <h2 className="border-b px-4 py-3 text-[0.9375rem] leading-6 font-semibold text-navy">Domande disponibili</h2>
            <ul className="grid grid-cols-1 p-2">
              {questions.map((q) => (
                <li key={q}>
                  <button
                    type="button"
                    onClick={() => ask(q)}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="min-w-0 flex-1">{q}</span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section className="rounded-lg border bg-card p-4 text-sm">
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

function AnswerCard({
  answer,
  onAsk,
  suggestionsLabel,
  suggestionsClassName,
}: {
  answer: AssistantAnswer;
  onAsk: (q: string) => void;
  suggestionsLabel: string;
  suggestionsClassName?: string;
}) {
  const kind = KIND_BADGE[answer.kind];
  return (
    <article className="min-w-0 rounded-lg border bg-white p-4">
      <header className="flex items-start gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-navy" aria-hidden>
          <Bot className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-navy">{answer.title}</h3>
            {kind && <StatusBadge label={kind.label} tone={kind.tone} />}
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
