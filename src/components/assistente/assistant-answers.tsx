"use client";

import Link from "next/link";
import { ArrowUpRight, ChevronDown, ChevronRight, Database, LoaderCircle, Sparkles, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge, TONE_TEXT } from "@/components/shared/status-badge";
import type { AssistantAnswer } from "@/features/assistant/engine";
import { AI_MODEL_LABEL } from "@/features/assistant/ai-protocol";
import { cn } from "@/lib/utils";
import { QuestionButton } from "./assistant-guide";

/**
 * Risposte dell'Assistente digitale. Ogni risposta dichiara da dove viene (motore locale o
 * AI Cloud) e che è solo consultazione. Solo presentazione: nessuna logica di invio.
 */

const KIND_BADGE: Partial<Record<AssistantAnswer["kind"], { label: string; tone: "neutral" | "warning" | "info" }>> = {
  unsupported: { label: "Non riconosciuta", tone: "neutral" },
  not_allowed: { label: "Non disponibile per il tuo ruolo", tone: "warning" },
  read_only: { label: "Solo consultazione", tone: "info" },
};

/** Provenienza della risposta, sempre per prima e sempre a parole. */
export function SourceTag({ source }: { source: "local" | "ai" }) {
  const Icon = source === "ai" ? Sparkles : Database;
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-xs font-medium whitespace-nowrap ring-1 ring-inset",
        source === "ai" ? "bg-info-soft text-info ring-info/15" : "bg-navy-soft text-navy ring-navy/10",
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {source === "ai" ? "AI Cloud" : "Motore locale"}
    </span>
  );
}

/** Domanda dell'utente: blocco sobrio con filetto, non una bolla piena. */
export function QuestionBlock({ id, question }: { id: string; question: string }) {
  return (
    <p id={id} className="border-l-[3px] border-l-navy py-0.5 pl-3 text-sm font-medium break-words text-navy">
      <span className="sr-only">Domanda: </span>
      {question}
    </p>
  );
}

/** Avviso sopra una risposta (riserva, interruzione, domanda non inviata ad AI Cloud). */
export function AnswerNotice({ tone, icon: Icon, title, children }: { tone: "warning" | "neutral" | "info"; icon: typeof TriangleAlert; title: string; children?: React.ReactNode }) {
  return (
    <div className={cn("flex items-start gap-2.5 rounded-md px-3 py-2.5 text-sm ring-1 ring-inset", tone === "warning" ? "bg-warning-soft ring-warning/15" : tone === "info" ? "bg-info-soft ring-info/15" : "bg-neutral-soft ring-border")}>
      <Icon className={cn("mt-0.5 size-4 shrink-0", TONE_TEXT[tone])} aria-hidden />
      <p className="min-w-0 text-foreground">
        <span className="font-semibold">{title}</span>
        {children && <> {children}</>}
      </p>
    </div>
  );
}

function AnswerLinks({ links }: { links: AssistantAnswer["links"] }) {
  if (!links.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {links.map((l) => (
        <Button key={l.href} asChild variant="outline" size="sm" className="max-sm:min-h-11">
          <Link href={l.href}>
            {l.label} <ArrowUpRight aria-hidden />
          </Link>
        </Button>
      ))}
    </div>
  );
}

function AnswerFooter({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

/**
 * Indicatori della risposta: un'unica superficie a filetti (come KpiStrip), ma le colonne seguono
 * la larghezza della scheda (container query) e le etichette vanno a capo invece di troncarsi.
 */
export function AnswerKpis({ kpis, label, compact }: { kpis: AssistantAnswer["kpis"]; label: string; compact?: boolean }) {
  if (!kpis.length) return null;
  return (
    <div className="@container">
      <dl
        aria-label={label}
        className={cn(
          "grid grid-cols-2 gap-px overflow-hidden rounded-md border bg-border [&>*:last-child:nth-child(odd)]:col-span-2",
          kpis.length >= 3 && "@xl:grid-cols-4 @xl:[&>*:last-child:nth-child(odd)]:col-span-1",
          kpis.length === 3 && "@xl:grid-cols-3",
        )}
      >
        {kpis.map((k) => {
          const attention = k.tone === "warning" || k.tone === "danger";
          return (
            <div key={k.label} className="min-w-0 bg-card px-3 py-2.5">
              <dt className="text-xs leading-4 font-medium text-pretty text-muted-foreground-strong">{k.label}</dt>
              <dd className={cn("mt-1 font-semibold tracking-tight tabular-nums text-navy", compact ? "text-lg leading-6" : "text-xl leading-7", k.tone && TONE_TEXT[k.tone])}>
                {attention && <span className="sr-only">Attenzione: </span>}
                {k.value}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

/** Corpo strutturato del motore locale: sintesi, indicatori, elenco verificabile, collegamenti. */
function LocalAnswerBody({ answer, headingId, compactKpis }: { answer: AssistantAnswer; headingId?: string; compactKpis?: boolean }) {
  const shown = answer.items.length;
  return (
    <div className="grid gap-3">
      <AnswerKpis kpis={answer.kpis} label="Indicatori" compact={compactKpis} />

      {shown > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground-strong">
            {answer.moreCount > 0 ? `Primi ${shown} di ${shown + answer.moreCount}` : shown === 1 ? "Dettaglio" : `Dettaglio · ${shown} elementi`}
          </p>
          <ul className="divide-y rounded-md border" aria-labelledby={headingId}>
            {answer.items.map((it) => {
              const body = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium break-words text-foreground">{it.title}</span>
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
                      className="flex min-h-12 items-start gap-2 px-3 py-2.5 outline-none hover:bg-surface-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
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
          {answer.moreCount > 0 && (
            <p className="mt-1.5 text-xs text-muted-foreground">
              {answer.moreCount === 1 ? "Un altro elemento è" : `Altri ${answer.moreCount} elementi sono`} nella sezione collegata.
            </p>
          )}
        </div>
      )}

      <AnswerLinks links={answer.links} />
    </div>
  );
}

/** Domande di approfondimento: solo sotto l'ultima risposta. */
export function FollowUps({ questions, onAsk, waiting, large }: { questions: string[]; onAsk: (q: string, fromKeyboard: boolean) => void; waiting: boolean; large?: boolean }) {
  if (!questions.length) return null;
  return (
    <div className="border-t pt-3">
      <p className="mb-2 text-xs font-medium text-muted-foreground-strong">Puoi chiedere anche</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {questions.slice(0, 4).map((q) => (
          <li key={q}>
            <QuestionButton question={q} onAsk={onAsk} waiting={waiting} large={large} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Risposta del motore locale (calcolata sui dati correnti dello store). */
export function AnswerCard({ answer, id, footer, children }: { answer: AssistantAnswer; id: string; footer?: boolean; children?: React.ReactNode }) {
  const kind = KIND_BADGE[answer.kind];
  const headingId = `${id}-titolo`;
  return (
    <article aria-labelledby={headingId} className="grid min-w-0 gap-3 rounded-lg border bg-card p-4 shadow-xs md:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <SourceTag source="local" />
        {kind && <StatusBadge label={kind.label} tone={kind.tone} />}
      </div>
      <div>
        <h3 id={headingId} className="text-base leading-6 font-semibold text-navy">
          {answer.title}
        </h3>
        <p className="mt-1 text-sm text-pretty text-foreground">{answer.summary}</p>
      </div>
      <LocalAnswerBody answer={answer} headingId={headingId} />
      {footer !== false && (answer.kind === "answer" || answer.kind === "empty") && <AnswerFooter>Calcolata sui dati attuali del gestionale · Solo consultazione, nessun dato modificato.</AnswerFooter>}
      {children}
    </article>
  );
}

/** Attesa della risposta di AI Cloud. */
export function AiPendingCard({ slow }: { slow: boolean }) {
  return (
    <article className="grid min-w-0 gap-3 rounded-lg border bg-card p-4 shadow-xs md:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <SourceTag source="ai" />
      </div>
      <p className="flex items-center gap-2 text-sm text-foreground">
        <LoaderCircle className="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none" aria-hidden />
        Sto preparando la risposta…
      </p>
      <div className="grid gap-2" aria-hidden>
        <div className="h-3 w-11/12 animate-pulse rounded bg-muted motion-reduce:animate-none" />
        <div className="h-3 w-9/12 animate-pulse rounded bg-muted motion-reduce:animate-none" />
        <div className="h-3 w-10/12 animate-pulse rounded bg-muted motion-reduce:animate-none" />
      </div>
      <p className="text-xs text-muted-foreground">
        {slow
          ? "La risposta richiede più tempo del solito. Puoi attendere oppure premere «Interrompi» per vedere subito la risposta del motore locale: la domanda però è già stata inviata."
          : "Se AI Cloud non risponde in tempo, ricevi la risposta del motore locale."}
      </p>
    </article>
  );
}

/** Risposta di AI Cloud: testo generato, sempre da verificare, con i dati del motore locale a confronto. */
export function AiAnswerCard({
  id,
  question,
  text,
  truncated,
  unverified,
  reference,
  children,
}: {
  id: string;
  question: string;
  text: string;
  truncated: boolean;
  unverified: string[];
  /** Risposta del motore locale alla stessa domanda: dati verificabili e collegamenti. */
  reference: AssistantAnswer;
  children?: React.ReactNode;
}) {
  const headingId = `${id}-titolo`;
  const hasData = reference.kind === "answer" || reference.kind === "empty";
  return (
    <article aria-labelledby={headingId} className="grid min-w-0 gap-3 rounded-lg border bg-card p-4 shadow-xs md:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <SourceTag source="ai" />
        <span className="text-xs text-muted-foreground">{AI_MODEL_LABEL}</span>
      </div>
      <h3 id={headingId} className="text-base leading-6 font-semibold text-navy">
        Risposta generata
        <span className="sr-only"> alla domanda: {question}</span>
      </h3>
      <div className="grid max-w-prose gap-2 text-sm leading-6 text-foreground tabular-nums">
        <AiText text={text} />
      </div>
      {truncated && (
        <AnswerNotice tone="neutral" icon={TriangleAlert} title="Risposta incompleta.">
          Risposta interrotta per il limite di lunghezza. Il resto dei dati è nella sezione collegata.
        </AnswerNotice>
      )}
      {unverified.length > 0 && (
        <AnswerNotice tone="warning" icon={TriangleAlert} title="Da verificare:">
          {unverified.join(", ")} non compare nei dati inviati ad AI Cloud.
        </AnswerNotice>
      )}
      <p className="text-xs text-muted-foreground">
        Testo generato automaticamente sui dati visibili al tuo ruolo: non è una conferma ufficiale di approvazioni, consegne o movimenti. Prima di
        decidere, controlla i dati nella sezione collegata.
      </p>
      {hasData && (
        <details className="group rounded-md border">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md px-3 text-sm font-medium text-navy outline-none focus-visible:ring-3 focus-visible:ring-ring/70 [&::-webkit-details-marker]:hidden">
            <Database className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1">Confronta con i dati del motore locale</span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
          </summary>
          <div className="grid gap-2 border-t p-3">
            <p className="text-sm font-semibold text-navy">{reference.title}</p>
            <p className="text-sm text-foreground">{reference.summary}</p>
            <LocalAnswerBody answer={{ ...reference, links: [] }} compactKpis />
          </div>
        </details>
      )}
      <AnswerLinks links={reference.links} />
      {children}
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
            <ul key={i} className="ml-5 list-disc space-y-1 break-words">
              {b.lines.map((l, j) => (
                <li key={j}>
                  <Inline text={l} />
                </li>
              ))}
            </ul>
          ) : (
            <ol key={i} className="ml-5 list-decimal space-y-1 break-words">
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
          <strong key={i} className="font-semibold text-navy">
            {p.slice(2, -2)}
          </strong>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}
