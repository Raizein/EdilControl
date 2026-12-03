"use client";

import { Bot, KeyRound, ListChecks, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { AccessDenied, PlannedBadge, PlannedNotice } from "@/components/shared/misc";
import { usePermission } from "@/store/hooks";

const EXAMPLES = [
  { area: "Cantieri", question: "Quali cantieri sono in ritardo rispetto alla data di fine prevista e perché?" },
  { area: "Magazzino", question: "Quali materiali scenderanno sotto la scorta minima nelle prossime due settimane?" },
  { area: "Costi", question: "Qual è lo scostamento dal budget del Condominio Via Roma, separando costi registrati e stimati?" },
  { area: "Rapportini", question: "Riassumi i problemi segnalati nei rapportini dell'ultima settimana." },
  { area: "Richieste", question: "Quali richieste materiali sono in attesa da più di tre giorni?" },
];

const REQUIREMENTS = [
  "Accesso ai dati solo lato server, con l'identità dell'utente autenticato (Supabase Auth) e nel rispetto delle policy RLS: l'assistente vede solo ciò che l'utente può vedere.",
  "Chiavi del fornitore AI conservate esclusivamente lato server; mai nel browser.",
  "Nessun dato aziendale inviato a servizi esterni senza consenso esplicito dell'organizzazione e informativa adeguata.",
  "Registro di audit di ogni domanda, dei dati consultati e delle risposte fornite.",
  "Risposte con riferimento ai dati di origine (cantiere, rapportino, movimento) verificabili dall'utente.",
  "Nessuna azione automatica (ordini, approvazioni, scarichi) senza conferma dell'utente.",
];

/** Pagina pianificata: descrive l'assistente futuro senza simularne il funzionamento. */
export function AssistantView() {
  const can = usePermission();
  if (!can("dashboard.company")) return <AccessDenied message="La pagina è riservata al titolare." />;

  return (
    <>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-2">Assistente aziendale <PlannedBadge label="In arrivo" /></span>}
        description="Funzionalità pianificata per una versione futura."
      />

      <PlannedNotice title="Nessuna intelligenza artificiale è collegata in questa demo">
        Questa pagina non elabora domande e non genera risposte. Descrive soltanto come funzionerà l&apos;assistente quando sarà
        realizzato sulla versione con Supabase, dopo l&apos;attivazione dell&apos;autenticazione e dei permessi lato server.
      </PlannedNotice>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard className="min-w-0" title={<span className="flex items-center gap-2"><Bot className="size-4" /> Cosa potrà fare</span>}>
          <p className="text-sm text-muted-foreground">
            Rispondere in linguaggio naturale a domande sui dati dell&apos;impresa: cantieri, magazzino, costi, rapportini e richieste,
            citando sempre i dati da cui ricava la risposta.
          </p>
          <p className="mt-4 mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Esempi di domande previste</p>
          <ul className="grid grid-cols-1 gap-2">
            {EXAMPLES.map((e) => (
              <li key={e.question} className="rounded-md border border-dashed bg-muted/20 px-3 py-2 text-sm">
                <span className="mr-2 text-xs font-semibold text-navy">{e.area}</span>
                <span className="text-foreground/80">{e.question}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">Esempi illustrativi: non sono risposte né elaborazioni reali.</p>
        </SectionCard>

        <div className="grid grid-cols-1 min-w-0 content-start gap-4">
          <SectionCard title={<span className="flex items-center gap-2"><ShieldCheck className="size-4" /> Requisiti per l&apos;attivazione</span>}>
            <ul className="grid grid-cols-1 gap-2 text-sm">
              {REQUIREMENTS.map((r) => (
                <li key={r} className="flex gap-2">
                  <ListChecks className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span>{r}</span>
                </li>
              ))}
            </ul>
          </SectionCard>
          <SectionCard title={<span className="flex items-center gap-2"><KeyRound className="size-4" /> Stato attuale</span>}>
            <dl className="grid grid-cols-1 gap-2 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Fornitore AI</dt><dd className="font-medium">Non configurato</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Accesso ai dati</dt><dd className="font-medium">Non attivo</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Registro audit dedicato</dt><dd className="font-medium">Da realizzare</dd></div>
            </dl>
          </SectionCard>
        </div>
      </div>
    </>
  );
}
