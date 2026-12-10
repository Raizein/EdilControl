"use client";

import { ChevronDown, ChevronRight, Cloud, CloudOff, Database, Eye, LoaderCircle, Lock, ShieldCheck } from "lucide-react";
import type { AppRole } from "@/types/domain";
import { detectIntent, type IntentId } from "@/features/assistant/engine";
import { AI_REASON_MESSAGE, type AiUnavailableReason } from "@/features/assistant/ai-protocol";
import { ROLE_LABELS } from "@/config/labels";
import { TONE_CLASSES, TONE_DOT } from "@/components/shared/status-badge";
import { cn } from "@/lib/utils";

/**
 * Parti fisse dell'Assistente digitale: stato del servizio, guida (cosa consulta, cosa non fa,
 * dati e riservatezza) e domande proposte raggruppate per tema. Solo presentazione.
 */

export type Connection = { phase: "checking" } | { phase: "ready" } | { phase: "off"; reason: AiUnavailableReason };

/** Perimetro dei dati per ruolo, con le stesse parole del menu. */
export const SCOPE_LABEL: Record<AppRole, string> = {
  admin: "Tutta l'impresa",
  capocantiere: "I tuoi cantieri",
  operaio: "Il tuo lavoro",
};

/** Cosa consulta l'assistente, per ruolo (gli argomenti che il motore gestisce davvero). */
const SCOPE_DETAIL: Record<AppRole, string> = {
  admin: "Cantieri, attività, richieste di materiale, magazzino, rapportini, lavori degli operai e scadenze di tutta l'impresa.",
  capocantiere: "I cantieri assegnati a te: attività, rapportini, lavori degli operai, richieste di materiale e scadenze. Anche magazzino e scorte, senza valori economici.",
  operaio: "Le tue attività, le tue scadenze e i lavori che hai registrato. Non vede i dati dei colleghi né quelli dell'impresa.",
};

/** Limiti di riservatezza applicati in locale, prima di qualsiasi invio. */
const RESERVED_DETAIL: Record<AppRole, string | null> = {
  admin: null,
  capocantiere: "Le domande sui dati economici (costi, prezzi, stipendi) ricevono «Informazione non disponibile per il tuo ruolo».",
  operaio: "Le domande su costi e stipendi o sui colleghi ricevono «Informazione non disponibile per il tuo ruolo».",
};

function connectionBadge(connection: Connection): { label: string; tone: "neutral" | "success" | "warning" | "danger" } {
  if (connection.phase === "checking") return { label: "Verifica di AI Cloud in corso", tone: "neutral" };
  if (connection.phase === "ready") return { label: "AI Cloud attiva", tone: "success" };
  switch (connection.reason) {
    case "not_configured":
      return { label: "AI Cloud non configurata", tone: "neutral" };
    case "disabled":
    case "demo_only":
      return { label: "AI Cloud non attiva", tone: "neutral" };
    case "quota":
      return { label: "AI Cloud: limite di oggi esaurito", tone: "warning" };
    case "auth":
    case "forbidden":
      return { label: "AI Cloud non autorizzata", tone: "danger" };
    default:
      return { label: "AI Cloud non disponibile", tone: "warning" };
  }
}

/** Stato di AI Cloud: testo + pallino, mai solo colore. */
export function ConnectionBadge({ connection, className }: { connection: Connection; className?: string }) {
  const { label, tone } = connectionBadge(connection);
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-xs font-medium whitespace-nowrap ring-1 ring-inset", TONE_CLASSES[tone], className)}>
      {connection.phase === "checking" ? (
        <LoaderCircle className="size-3 animate-spin motion-reduce:animate-none" aria-hidden />
      ) : (
        <span className={cn("size-1.5 rounded-full", TONE_DOT[tone])} aria-hidden />
      )}
      {label}
    </span>
  );
}

/** Frase sullo stato del servizio: chi risponde adesso. */
export function connectionSentence(connection: Connection): string {
  if (connection.phase === "checking") return "Sto verificando se AI Cloud è disponibile. Intanto risponde il motore locale.";
  if (connection.phase === "ready") return "Le domande libere ricevono una risposta da AI Cloud; il motore locale resta disponibile come riserva.";
  return `${AI_REASON_MESSAGE[connection.reason]} Risponde il motore locale.`;
}

function GuideBlock({ icon: Icon, title, children }: { icon: typeof Eye; title: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-navy">{title}</h3>
        <div className="mt-0.5 text-sm text-muted-foreground">{children}</div>
      </div>
    </div>
  );
}

/** Contenuto della guida: uguale su desktop (pannello laterale) e smartphone (sezione espandibile). */
export function AssistantGuideContent({ role, connection }: { role: AppRole; connection: Connection }) {
  const reserved = RESERVED_DETAIL[role];
  return (
    <div className="grid gap-4">
      <GuideBlock icon={connection.phase === "ready" ? Cloud : connection.phase === "off" ? CloudOff : Database} title="Chi risponde">
        <p>{connectionSentence(connection)}</p>
      </GuideBlock>
      <GuideBlock icon={Eye} title={`Cosa consulta · ${SCOPE_LABEL[role]}`}>
        <p>{SCOPE_DETAIL[role]}</p>
        {reserved && <p className="mt-1">{reserved}</p>}
      </GuideBlock>
      <GuideBlock icon={ShieldCheck} title="Solo consultazione">
        <p>
          Non scarica materiali, non invia rapportini, non approva e non conferma nulla. Per farlo apri la sezione collegata alla risposta, dove
          valgono i controlli abituali.
        </p>
      </GuideBlock>
      <GuideBlock icon={Lock} title="Dati e riservatezza">
        {connection.phase === "ready" ? (
          <p>
            Con AI Cloud, la domanda e un riepilogo dei soli dati visibili al tuo ruolo vengono inviati a Cloudflare Workers AI per generare la
            risposta. Usala solo con dati dimostrativi.
          </p>
        ) : (
          <p>Il motore locale calcola le risposte nel browser: la domanda non viene inviata a servizi esterni.</p>
        )}
      </GuideBlock>
    </div>
  );
}

/** Pannello laterale da desktop. */
export function AssistantGuidePanel({ role, connection }: { role: AppRole; connection: Connection }) {
  return (
    <section aria-labelledby="guida-assistente" className="rounded-lg border bg-card p-4 shadow-xs md:p-5">
      <h2 id="guida-assistente" className="eyebrow mb-4 text-muted-foreground-strong">
        Come funziona
      </h2>
      <AssistantGuideContent role={role} connection={connection} />
    </section>
  );
}

/** Guida espandibile su smartphone e tablet. */
export function AssistantGuideDisclosure({ role, connection }: { role: AppRole; connection: Connection }) {
  return (
    <details className="group rounded-lg border bg-card shadow-xs">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-lg px-4 text-sm font-medium text-navy outline-none focus-visible:ring-3 focus-visible:ring-ring/70 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">Come funziona l&apos;assistente</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
      </summary>
      <div className="border-t px-4 py-4">
        <AssistantGuideContent role={role} connection={connection} />
      </div>
    </details>
  );
}

// ---------------------------------------------------------------------------
// Domande proposte
// ---------------------------------------------------------------------------

const GROUPS: { title: string; intents: IntentId[] }[] = [
  { title: "Priorità", intents: ["oggi", "attivita_ritardo", "scadenze"] },
  { title: "Cantieri", intents: ["cantieri_attenzione", "cantieri_attivi"] },
  { title: "Materiali e magazzino", intents: ["richieste_attesa", "sotto_scorta", "magazzino"] },
  { title: "Verifiche", intents: ["rapportini_verifica", "lavori_operai"] },
];

/** Domande del ruolo raggruppate per tema (nell'ordine dei gruppi). L'operaio ha un elenco unico. */
export function groupQuestions(role: AppRole, questions: string[]): { title: string; questions: string[] }[] {
  if (role === "operaio") return [{ title: "Puoi chiedere", questions }];
  const byIntent = new Map(questions.map((q) => [detectIntent(q), q] as const));
  const used = new Set<string>();
  const groups = GROUPS.map((g) => {
    const qs = g.intents.flatMap((id) => {
      const q = byIntent.get(id);
      return q ? [q] : [];
    });
    qs.forEach((q) => used.add(q));
    return { title: g.title, questions: qs };
  }).filter((g) => g.questions.length);
  const rest = questions.filter((q) => !used.has(q));
  return rest.length ? [...groups, { title: "Altre domande", questions: rest }] : groups;
}

/** Pulsante domanda: invia subito la domanda. Mai disabilitato (il fuoco non va perso). */
export function QuestionButton({
  question,
  onAsk,
  waiting,
  large,
}: {
  question: string;
  onAsk: (q: string, fromKeyboard: boolean) => void;
  waiting: boolean;
  large?: boolean;
}) {
  return (
    <button
      type="button"
      aria-disabled={waiting || undefined}
      onClick={(e) => onAsk(question, e.detail === 0)}
      className={cn(
        "flex w-full items-center gap-2 rounded-md border bg-card px-3 text-left text-sm text-foreground outline-none transition-colors hover:bg-surface-subtle focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/70 motion-reduce:transition-none aria-disabled:opacity-60",
        large ? "min-h-14 text-base" : "min-h-12 md:min-h-11",
      )}
    >
      <span className="min-w-0 flex-1">{question}</span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  );
}

/** Domande raggruppate (stato iniziale e pannello laterale). */
export function QuestionGroups({
  role,
  questions,
  onAsk,
  waiting,
  columns,
  idPrefix,
}: {
  role: AppRole;
  questions: string[];
  onAsk: (q: string, fromKeyboard: boolean) => void;
  waiting: boolean;
  columns?: boolean;
  idPrefix: string;
}) {
  const groups = groupQuestions(role, questions);
  return (
    <div className="grid gap-4">
      {groups.map((g, i) => (
        <div key={g.title}>
          <h3 id={`${idPrefix}-${i}`} className="eyebrow mb-2 text-muted-foreground-strong">
            {g.title}
          </h3>
          <ul aria-labelledby={`${idPrefix}-${i}`} className={cn("grid gap-2", columns && "sm:grid-cols-2")}>
            {g.questions.map((q) => (
              <li key={q}>
                <QuestionButton question={q} onAsk={onAsk} waiting={waiting} large={role === "operaio"} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function roleLine(role: AppRole): string {
  return `${ROLE_LABELS[role]} · ${SCOPE_LABEL[role]}`;
}
