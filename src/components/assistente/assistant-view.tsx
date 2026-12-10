"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CloudOff, Info, RotateCcw, SendHorizontal, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/shared/page-header";
import { answerQuestion, suggestedQuestions, welcomeMessage } from "@/features/assistant/engine";
import { planAiAnswer, type AiHistoryTurn } from "@/features/assistant/ai-context";
import { askAi, fetchAiStatus } from "@/features/assistant/ai-client";
import { AI_REASON_MESSAGE, AI_STICKY_REASONS, type AiUnavailableReason } from "@/features/assistant/ai-protocol";
import { useCurrentUser, useDb } from "@/store/hooks";
import { cn } from "@/lib/utils";
import { AiAnswerCard, AiPendingCard, AnswerCard, AnswerKpis, AnswerNotice, FollowUps, QuestionBlock } from "./assistant-answers";
import {
  AssistantGuideDisclosure,
  AssistantGuidePanel,
  ConnectionBadge,
  QuestionGroups,
  roleLine,
  type Connection,
} from "./assistant-guide";

/**
 * Assistente digitale: consultazione dei dati del gestionale, mai operazioni.
 * - AI Cloud (Cloudflare Workers AI): una chiamata solo quando l'utente invia una domanda,
 *   con un riepilogo dei soli dati visibili al ruolo. Nessuna chiamata all'apertura della pagina.
 * - Motore locale (a regole): risposte calcolate sui dati correnti dello store, usate come
 *   riserva e per le richieste di azione o fuori perimetro. Solo lettura e collegamenti.
 */
export function AssistantView() {
  const user = useCurrentUser();
  // Cambiando ruolo la conversazione riparte: nessuna risposta resta visibile a un altro ruolo.
  return <AssistantConversation key={user.id} />;
}

type AiState =
  /** Risposta del motore locale (AI Cloud non disponibile). */
  | { state: "rules" }
  /** Risposta definitiva del motore locale (azione o fuori perimetro): AI Cloud non interpellata. */
  | { state: "local" }
  | { state: "loading" }
  | { state: "done"; text: string; truncated: boolean; unverified: string[] }
  | { state: "fallback"; reason: AiUnavailableReason }
  /** L'utente ha smesso di attendere AI Cloud: risposta del motore locale. */
  | { state: "stopped" }
  /** AI Cloud sta ancora chiudendo una richiesta interrotta: una chiamata alla volta, risponde il motore locale. */
  | { state: "held" };

interface Message {
  id: number;
  question: string;
  ai: AiState;
}

/** Lunghezza massima di una domanda nel campo. */
const MAX_QUESTION = 300;
/** Dopo quanti secondi l'attesa è "lunga" (testo di aiuto, nessun effetto sulla richiesta). */
const SLOW_AFTER_MS = 8_000;

function AssistantConversation() {
  const db = useDb();
  const user = useCurrentUser();
  const now = useMemo(() => new Date(), []);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [connection, setConnection] = useState<Connection>({ phase: "checking" });
  const [announcement, setAnnouncement] = useState("");
  const [slow, setSlow] = useState(false);
  const nextId = useRef(1);
  const busy = useRef(false);
  const pending = useRef<{ id: number; controller: AbortController } | null>(null);
  const lastRef = useRef<HTMLLIElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Risposte del motore locale ricalcolate sui dati correnti a ogni modifica dello store
  const welcome = useMemo(() => welcomeMessage(db, user, now), [db, user, now]);
  const answered = useMemo(() => messages.map((m) => ({ ...m, answer: answerQuestion(db, user, m.question, now) })), [messages, db, user, now]);
  const questions = useMemo(() => suggestedQuestions(user), [user]);
  const loading = messages.some((m) => m.ai.state === "loading");
  const isWorker = user.role === "operaio";

  // Solo lo stato della configurazione: non interpella il modello e non consuma quota.
  useEffect(() => {
    const controller = new AbortController();
    fetchAiStatus(controller.signal).then((s) => {
      if (controller.signal.aborted) return;
      setConnection(!s ? { phase: "off", reason: "unavailable" } : s.available ? { phase: "ready" } : { phase: "off", reason: s.reason ?? "unavailable" });
    });
    return () => controller.abort();
  }, []);

  // Alla domanda nuova: la si porta in vista (senza animazione se l'utente riduce il movimento).
  useEffect(() => {
    if (!messages.length) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    lastRef.current?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  }, [messages.length]);

  // Attesa lunga: solo un testo di aiuto in più.
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [loading]);

  // Le pagine annullano l'attesa se si esce dall'Assistente.
  useEffect(() => () => pending.current?.controller.abort(), []);

  const announce = (text: string) => {
    // Svuota prima, così la stessa frase viene annunciata di nuovo.
    setAnnouncement("");
    window.setTimeout(() => setAnnouncement(text), 50);
  };

  const update = (id: number, ai: AiState) => setMessages((prev) => prev.map((m) => (m.id === id && m.ai.state === "loading" ? { ...m, ai } : m)));

  const ask = (question: string, fromKeyboard = false) => {
    const text = question.trim().slice(0, MAX_QUESTION);
    if (!text) return;
    if (busy.current && pending.current) {
      announce("Attendi la risposta alla domanda precedente oppure premi Interrompi.");
      return;
    }
    const id = nextId.current++;
    setDraft("");
    // Domanda inviata da un pulsante con la tastiera: il fuoco torna al campo (il pulsante può sparire).
    if (fromKeyboard) inputRef.current?.focus({ preventScroll: true });
    // Stessa data della risposta mostrata, così annuncio e card coincidono.
    const local = answerQuestion(db, user, text, now);

    // Richiesta interrotta ancora aperta sul server: nessuna seconda chiamata in parallelo.
    if (busy.current) {
      setMessages((prev) => [...prev, { id, question: text, ai: { state: "held" } }]);
      announce(`Risposta del motore locale: ${local.title}.`);
      return;
    }
    if (connection.phase !== "ready") {
      setMessages((prev) => [...prev, { id, question: text, ai: { state: "rules" } }]);
      announce(`Risposta del motore locale: ${local.title}.`);
      return;
    }
    const history: AiHistoryTurn[] = messages.flatMap((m) => (m.ai.state === "done" ? [{ question: m.question, answer: m.ai.text }] : []));
    const plan = planAiAnswer(db, user, text, history, new Date());
    if (plan.mode === "local") {
      setMessages((prev) => [...prev, { id, question: text, ai: { state: "local" } }]);
      announce(`Risposta del motore locale: ${plan.answer.title}.`);
      return;
    }
    // Una domanda = una chiamata: il blocco impedisce invii doppi finché la risposta non arriva.
    busy.current = true;
    const controller = new AbortController();
    pending.current = { id, controller };
    setMessages((prev) => [...prev, { id, question: text, ai: { state: "loading" } }]);
    announce("Domanda inviata ad AI Cloud. Attendi la risposta.");
    askAi(plan.request, controller.signal)
      .then((res) => {
        // Interrotta dall'utente o conversazione azzerata: il risultato non serve più.
        if (controller.signal.aborted) return;
        if (res.ok) {
          update(id, { state: "done", text: res.text, truncated: res.truncated, unverified: res.unverified });
          announce(res.truncated ? "Risposta di AI Cloud pronta, ma incompleta." : "Risposta di AI Cloud pronta.");
          return;
        }
        update(id, { state: "fallback", reason: res.reason });
        announce(`AI Cloud non disponibile. Risposta del motore locale: ${local.title}.`);
        // Quota esaurita, credenziali o configurazione: niente altri tentativi in questa sessione.
        if (AI_STICKY_REASONS.has(res.reason)) setConnection({ phase: "off", reason: res.reason });
      })
      .finally(() => {
        // Dopo «Interrompi» potrebbe essere già partita un'altra domanda: si sblocca solo la propria.
        if (pending.current && pending.current.id !== id) return;
        pending.current = null;
        busy.current = false;
      });
  };

  /**
   * Smette di attendere AI Cloud e mostra la risposta del motore locale. Il blocco `busy` resta
   * finché la richiesta non si chiude: una domanda = una chiamata, mai due in parallelo.
   */
  const stop = () => {
    const current = pending.current;
    if (!current) return;
    current.controller.abort();
    pending.current = null;
    update(current.id, { state: "stopped" });
    announce("Risposta di AI Cloud interrotta. Mostro la risposta del motore locale.");
    inputRef.current?.focus({ preventScroll: true });
  };

  const reset = () => {
    pending.current?.controller.abort();
    pending.current = null;
    setMessages([]);
    setDraft("");
    announce("Conversazione cancellata. Puoi fare una nuova domanda.");
    inputRef.current?.focus();
  };

  const remaining = MAX_QUESTION - draft.length;
  const lastIndex = answered.length - 1;

  return (
    <>
      <PageHeader
        title="Assistente digitale"
        description="Fai domande sui dati del gestionale e apri la sezione collegata. Consulta i dati, non esegue operazioni."
        meta={<ConnectionBadge connection={connection} />}
        actions={
          messages.length > 0 ? (
            <Button type="button" variant="outline" onClick={reset}>
              <RotateCcw aria-hidden /> {isWorker ? "Ricomincia" : "Nuova conversazione"}
            </Button>
          ) : undefined
        }
      />

      {/* Annunci brevi per i lettori di schermo: mai il testo intero della risposta. */}
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-6">
        <section aria-labelledby="conversazione" className="flex min-w-0 flex-col gap-4">
          <h2 id="conversazione" className="sr-only">
            Conversazione
          </h2>

          <div className="lg:hidden">
            <AssistantGuideDisclosure role={user.role} connection={connection} />
          </div>

          {connection.phase === "off" && (
            <AnswerNotice tone="neutral" icon={CloudOff} title="Risponde il motore locale.">
              {AI_REASON_MESSAGE[connection.reason]}
            </AnswerNotice>
          )}

          {messages.length === 0 && (
            <div className="grid gap-4 rounded-lg border bg-card p-4 shadow-xs md:p-5">
              <div>
                <p className="text-xs font-medium text-muted-foreground-strong">{roleLine(user.role)}</p>
                <h3 className="mt-1 text-lg leading-7 font-semibold text-navy">{welcome.title}. Cosa vuoi controllare?</h3>
                <p className="mt-1 text-sm text-pretty text-foreground">{welcome.summary}</p>
              </div>
              <AnswerKpis kpis={welcome.kpis} label="Situazione attuale" />
              <QuestionGroups role={user.role} questions={questions} onAsk={ask} waiting={loading} columns={!isWorker} idPrefix="avvio" />
            </div>
          )}

          {answered.length > 0 && (
            <ol aria-label="Domande e risposte" className="grid grid-cols-1 gap-6">
              {answered.map((m, i) => {
                const key = `risposta-${m.id}`;
                const followUps =
                  i === lastIndex && m.ai.state !== "loading" ? <FollowUps questions={m.answer.suggestions} onAsk={ask} waiting={loading} large={isWorker} /> : null;
                return (
                  <li key={m.id} ref={i === lastIndex ? lastRef : undefined} className="grid scroll-mt-28 grid-cols-1 gap-3">
                    <QuestionBlock id={`${key}-domanda`} question={m.question} />
                    {m.ai.state === "loading" ? (
                      <AiPendingCard slow={slow} />
                    ) : m.ai.state === "done" ? (
                      <AiAnswerCard id={key} question={m.question} text={m.ai.text} truncated={m.ai.truncated} unverified={m.ai.unverified} reference={m.answer}>
                        {followUps}
                      </AiAnswerCard>
                    ) : (
                      <>
                        {m.ai.state === "fallback" && (
                          <AnswerNotice tone="warning" icon={CloudOff} title="AI Cloud non ha risposto: ecco la risposta del motore locale.">
                            {AI_REASON_MESSAGE[m.ai.reason]}
                          </AnswerNotice>
                        )}
                        {m.ai.state === "stopped" && (
                          <AnswerNotice tone="neutral" icon={Info} title="Hai interrotto l'attesa di AI Cloud: ecco la risposta del motore locale." />
                        )}
                        {m.ai.state === "held" && (
                          <AnswerNotice tone="neutral" icon={Info} title="Risposta del motore locale.">
                            AI Cloud sta ancora chiudendo la domanda interrotta: tra pochi secondi sarà di nuovo disponibile.
                          </AnswerNotice>
                        )}
                        {m.ai.state === "local" && (
                          <AnswerNotice tone="info" icon={Info} title="Risposta del motore locale.">
                            Le richieste di operazioni e le informazioni riservate al ruolo non vengono inviate ad AI Cloud.
                          </AnswerNotice>
                        )}
                        <AnswerCard answer={m.answer} id={key}>
                          {followUps}
                        </AnswerCard>
                      </>
                    )}
                  </li>
                );
              })}
            </ol>
          )}

          {/* Campo domanda: in fondo alla conversazione, fisso sopra la bottom nav su smartphone. */}
          <form
            aria-label="Fai una domanda all'assistente"
            className="bottom-mobile-nav sticky z-10 -mx-3 border-t bg-card px-3 pt-3 pb-3 shadow-[0_-1px_0_0_var(--color-border)] md:mx-0 md:rounded-lg md:border md:px-4 md:shadow-xs lg:bottom-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (loading) return;
              ask(draft);
            }}
          >
            <label htmlFor="domanda-assistente" className="sr-only">
              La tua domanda
            </label>
            <div className="flex gap-2">
              <Input
                id="domanda-assistente"
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && loading) {
                    e.preventDefault();
                    stop();
                  }
                }}
                placeholder="Scrivi una domanda sui dati"
                maxLength={MAX_QUESTION}
                autoComplete="off"
                enterKeyHint="send"
                aria-describedby="domanda-aiuto"
                className="h-12 text-base md:h-10 md:text-sm"
              />
              {loading ? (
                <Button type="button" variant="outline" onClick={stop} className="h-12 shrink-0 px-4 md:h-10">
                  <Square aria-hidden /> Interrompi
                </Button>
              ) : (
                <Button type="submit" disabled={!draft.trim()} className={cn("h-12 shrink-0 md:h-10", isWorker ? "px-4" : "max-sm:w-12 max-sm:px-0")} aria-label={isWorker ? undefined : "Invia la domanda"}>
                  <SendHorizontal aria-hidden /> <span className={cn(!isWorker && "max-sm:sr-only")}>Invia</span>
                </Button>
              )}
            </div>
            <p id="domanda-aiuto" className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
              <span>
                {connection.phase === "ready"
                  ? "Le domande libere vengono inviate ad AI Cloud con i dati del tuo ruolo. Solo consultazione."
                  : "Solo consultazione: l'assistente non modifica i dati."}
              </span>
              {remaining <= 50 && (
                <span className="tabular-nums" aria-live="polite">
                  {remaining === 0 ? "Hai raggiunto il limite di 300 caratteri" : `Ancora ${remaining} caratteri`}
                </span>
              )}
            </p>
          </form>
        </section>

        <aside className="hidden min-w-0 content-start gap-4 self-start lg:sticky lg:top-24 lg:grid" aria-label="Guida all'assistente">
          <AssistantGuidePanel role={user.role} connection={connection} />
          {messages.length > 0 && (
            <section aria-labelledby="domande-laterali" className="rounded-lg border bg-card p-4 shadow-xs md:p-5">
              <h2 id="domande-laterali" className="eyebrow mb-3 text-muted-foreground-strong">
                Domande disponibili
              </h2>
              <QuestionGroups role={user.role} questions={questions} onAsk={ask} waiting={loading} idPrefix="laterali" />
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
