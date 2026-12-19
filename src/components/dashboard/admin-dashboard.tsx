"use client";

import { useMemo } from "react";
import Link from "next/link";
import { AlertOctagon, ArrowRight, Bot, ChevronDown, History, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { KpiCard, KpiCards } from "@/components/shared/kpi-cards";
import { StatusBadge } from "@/components/shared/status-badge";
import { ProgressBar } from "@/components/shared/misc";
import { useCurrentUser, useDb, usePermission } from "@/store/hooks";
import { companyKpis, isSiteLate, siteAlerts, siteCosts } from "@/lib/domain/metrics";
import { lowStockProducts, stockIndexOf } from "@/lib/domain/inventory";
import { PRIORITY, REPORT_STATUS, SITE_STATUS } from "@/config/labels";
import { isPastDate } from "@/lib/utils/dates";
import { ActivityCalendar } from "./activity-calendar";
import {
  AllClear,
  Code,
  GroupHeading,
  HomeCard,
  HomeRow,
  PreviewMore,
  SECONDARY,
  SrPrefix,
  firstName,
  greeting,
  plural,
  previewRowClass,
} from "./home-parts";
import { formatCurrency, formatDate, formatDateLong, formatQty, formatRelative } from "@/lib/utils/format";
import { employeeName, userName } from "@/lib/domain/core";
import { cn } from "@/lib/utils";

const PRIORITY_RANK = { urgente: 0, alta: 1, media: 2, bassa: 3 } as const;
/** Righe mostrate per gruppo da tablet in su; su telefono {@link previewRowClass} ne lascia 2. */
const WIDE = 3;
/** Cantieri nell'andamento su telefono: gli altri dall'elenco «Cantieri». */
const SITES_ON_PHONE = 3;

/**
 * Home del titolare: prima le decisioni che aspettano lui, poi dove intervenire
 * (cantieri, attività ferme, scorte), infine l'andamento. I dati economici solo con `costs.view`.
 */
export function AdminDashboard() {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const now = useMemo(() => new Date(), []);
  const showCosts = can("costs.view");

  const kpi = useMemo(() => companyKpis(db, "30g", now), [db, now]);
  const alerts = useMemo(() => siteAlerts(db, now, null, { includeBudget: showCosts }), [db, now, showCosts]);
  const index = useMemo(() => stockIndexOf({ movements: db.movements, stockLevels: db.stockLevels }), [db.movements, db.stockLevels]);
  const low = useMemo(() => lowStockProducts(db, index), [db, index]);
  const siteName = (id: string | null) => db.sites.find((s) => s.id === id)?.name ?? "—";
  const liveSiteIds = new Set(db.sites.filter((s) => !s.deletedAt && s.status !== "archiviato").map((s) => s.id));

  // --- Da approvare ---------------------------------------------------------------------------
  const pendingRequests = can("requests.approve")
    ? db.materialRequests
        .filter((r) => r.status === "in_attesa")
        // Prima quelle già in ritardo sulla data in cui servono, poi per priorità e data.
        .sort((a, b) => Number(isPastDate(b.neededBy, now)) - Number(isPastDate(a.neededBy, now)) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.neededBy.localeCompare(b.neededBy))
    : [];
  const reportsToReview = can("reports.review")
    ? db.dailyReports
        .filter((r) => r.status === "inviato" || r.status === "da_revisionare")
        .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))
    : [];
  const workToCheck = can("reports.create")
    ? db.workEntries.filter((w) => w.status === "da_verificare").sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    : [];
  const toApprove = pendingRequests.length + reportsToReview.length + workToCheck.length;

  // --- Attività ferme o in ritardo ------------------------------------------------------------
  const openActivities = db.activities.filter((a) => a.status !== "completata" && liveSiteIds.has(a.siteId));
  const blocked = openActivities.filter((a) => a.status === "bloccata").sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const late = openActivities
    .filter((a) => a.status !== "bloccata" && isPastDate(a.dueDate, now))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  // --- Andamento ------------------------------------------------------------------------------
  const liveSites = useMemo(
    () =>
      db.sites
        .filter((s) => !s.deletedAt && s.status !== "archiviato")
        .sort((a, b) => Number(isSiteLate(b, now)) - Number(isSiteLate(a, now)) || b.progress - a.progress)
        .map((site) => ({ site, budgetUsedPct: showCosts ? siteCosts(db, site.id, "tutto", now).budgetUsedPct : null })),
    [db, now, showCosts],
  );
  const recentLog = db.auditLogs.slice(0, 8);

  /**
   * Andamento: su desktop nella colonna principale (riempie lo spazio sotto le decisioni),
   * su telefono in fondo. Reso in due punti, uno solo visibile, perché ordine visivo e ordine
   * di tabulazione coincidano (niente `order` CSS).
   */
  const andamento = (className: string) => (
  <HomeCard
    className={className}
    title="Andamento dei cantieri"
    description={`${plural(kpi.activeSites, "attivo", "attivi")}, ${kpi.planningSites} in pianificazione, ${plural(kpi.completedSites, "completato", "completati")}${showCosts ? ". Budget con costi registrati e stimati" : ""}`}
    viewAll={{ href: "/cantieri", label: "Cantieri", srLabel: "elenco completo" }}
  >
    <ul className="divide-y">
      {liveSites.map(({ site: s, budgetUsedPct }, i) => {
        const siteLate = isSiteLate(s, now);
        return (
          <li key={s.id} className={previewRowClass(i, SITES_ON_PHONE)}>
            <Link
              href={`/cantieri/${s.id}`}
              className={cn(
                "grid grid-cols-1 gap-2 px-4 py-3 outline-none hover:bg-muted/40 focus-visible:bg-muted/60 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring sm:items-center sm:gap-4 md:px-5",
                budgetUsedPct === null ? "sm:grid-cols-[1fr_180px]" : "sm:grid-cols-[1fr_140px_120px]",
              )}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="text-sm leading-5 font-medium break-words text-foreground">{s.name}</p>
                  <StatusBadge def={siteLate && s.status === "attivo" ? SITE_STATUS.in_ritardo : SITE_STATUS[s.status]} />
                </div>
                <p className={cn("mt-0.5", SECONDARY)}>
                  {s.city} · {employeeName(db, s.foremanId)} · fine prevista <Code>{formatDate(s.expectedEndDate)}</Code>
                </p>
              </div>
              {/* Su telefono i due indicatori stanno affiancati: metà dello spazio verticale. */}
              <div className={cn("grid gap-3", budgetUsedPct !== null ? "grid-cols-2 sm:contents" : "grid-cols-1 sm:contents")}>
                <div>
                  <div className="mb-1 flex justify-between text-xs"><span className="text-muted-foreground-strong">Avanzamento</span><span className="font-medium tabular">{s.progress}%</span></div>
                  <div aria-hidden><ProgressBar value={s.progress} tone={siteLate ? "danger" : s.status === "completato" ? "success" : "navy"} /></div>
                </div>
                {budgetUsedPct !== null && (
                  <div>
                    <div className="mb-1 flex justify-between text-xs"><span className="text-muted-foreground-strong">Budget</span><span className={cn("font-medium tabular", budgetUsedPct >= 90 && "text-warning", budgetUsedPct >= 100 && "text-danger")}>{Math.round(budgetUsedPct)}%</span></div>
                    <div aria-hidden><ProgressBar value={budgetUsedPct} tone={budgetUsedPct >= 100 ? "danger" : budgetUsedPct >= 90 ? "warning" : "info"} /></div>
                  </div>
                )}
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
    <PreviewMore href="/cantieri" label="Tutti i cantieri" count={liveSites.length} phone={SITES_ON_PHONE} wide={Infinity} />
  </HomeCard>  );

  return (
    <div className="vista-pagina">
      <PageHeader
        title={`${greeting(now)}, ${firstName(user.fullName)}`}
        description={
          <>
            <span className="inline-block first-letter:uppercase">{formatDateLong(now)}</span>
            {` · ${db.organization.name}`}
          </>
        }
        actions={
          <>
            <Button asChild variant="outline" className="md:h-11">
              <Link href="/assistente"><Bot /> Assistente digitale</Link>
            </Button>
            {can("sites.create") && (
              <Button asChild className="md:h-11">
                <Link href="/cantieri/nuovo"><Plus /> Nuovo cantiere</Link>
              </Button>
            )}
          </>
        }
      />

      <KpiCards label="Indicatori principali">
        <KpiCard line="amber" label="Da approvare" value={toApprove} hint={toApprove === 1 ? "decisione aspetta te" : "decisioni aspettano te"} />
        <KpiCard line="red" label="Attività ferme o in ritardo" value={blocked.length + late.length} hint={`${plural(blocked.length, "bloccata", "bloccate")} · ${late.length} in ritardo`} />
        {can("inventory.view") && <KpiCard line="orange" label="Prodotti sotto scorta" value={low.length} hint="da riordinare" />}
        {showCosts && <KpiCard line="navy" label="Costi registrati" value={formatCurrency(kpi.registeredCosts, { compact: true })} hint="ultimi 30 giorni" />}
      </KpiCards>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3 xl:items-start">
        {/* Colonna principale: decisioni e cantieri, prima su telefono. */}
        <div className="min-w-0 space-y-4 xl:col-span-2">
          <HomeCard
            id="da-approvare"
            title="Da approvare"
            description={toApprove ? `${plural(toApprove, "decisione aspetta", "decisioni aspettano")} te, le più urgenti per prime` : "Le decisioni che aspettano te"}
          >
            {toApprove === 0 ? (
              <AllClear title="Niente da approvare" hint="Nessuna richiesta di materiali, rapportino o lavoro degli operai in attesa." />
            ) : (
              <>
                {pendingRequests.length > 0 && (
                  <div>
                    <GroupHeading id="ap-richieste" count={pendingRequests.length}>Richieste di materiali</GroupHeading>
                    <ul className="divide-y">
                      {pendingRequests.slice(0, WIDE).map((r, i) => {
                        const overdue = isPastDate(r.neededBy, now);
                        return (
                          <HomeRow
                            key={r.id}
                            className={previewRowClass(i)}
                            href={`/richieste/${r.id}`}
                            title={<><Code>{r.number}</Code> · {siteName(r.siteId)}</>}
                            meta={
                              <>
                                {overdue ? <span className="font-medium text-danger">In ritardo: serviva entro il <Code>{formatDate(r.neededBy)}</Code></span> : <>Serve entro il <Code>{formatDate(r.neededBy)}</Code></>}
                                {" · "}{plural(r.items.length, "prodotto", "prodotti")} · {userName(db, r.requesterId)}
                              </>
                            }
                            trailing={<><SrPrefix>Priorità</SrPrefix><StatusBadge def={PRIORITY[r.priority]} /></>}
                          />
                        );
                      })}
                    </ul>
                    <PreviewMore href="/richieste?stato=in_attesa" label="Tutte le richieste in attesa" count={pendingRequests.length} />
                  </div>
                )}
                {reportsToReview.length > 0 && (
                  <div>
                    <GroupHeading id="ap-rapportini" count={reportsToReview.length}>Rapportini</GroupHeading>
                    <ul className="divide-y">
                      {reportsToReview.slice(0, WIDE).map((r, i) => (
                        <HomeRow
                          key={r.id}
                          className={previewRowClass(i)}
                          href={`/rapportini/${r.id}`}
                          title={<><Code>{r.number}</Code> · {siteName(r.siteId)}</>}
                          meta={<><Code>{formatDate(r.date)}</Code> · {userName(db, r.authorId)} · {plural(r.workers.length, "presente", "presenti")}</>}
                          trailing={<StatusBadge def={REPORT_STATUS[r.status]} />}
                        />
                      ))}
                    </ul>
                    <PreviewMore href="/rapportini" label="Tutti i rapportini da approvare" count={reportsToReview.length} />
                  </div>
                )}
                {workToCheck.length > 0 && (
                  <div>
                    <GroupHeading id="ap-lavori" count={workToCheck.length}>Lavori degli operai da verificare</GroupHeading>
                    <ul className="divide-y">
                      {workToCheck.slice(0, WIDE).map((w, i) => (
                        <HomeRow
                          key={w.id}
                          className={previewRowClass(i)}
                          href={`/lavori-operai/${w.id}`}
                          title={db.activities.find((a) => a.id === w.activityId)?.title ?? "Lavoro registrato"}
                          meta={<>{employeeName(db, w.employeeId)} · <Code>{formatDate(w.date)}</Code> · {w.hours.toLocaleString("it-IT")} h · {siteName(w.siteId)}</>}
                        />
                      ))}
                    </ul>
                    <PreviewMore href="/lavori-operai" label="Tutti i lavori da verificare" count={workToCheck.length} />
                  </div>
                )}
              </>
            )}
          </HomeCard>

          <HomeCard
            title="Cantieri da seguire"
            description={showCosts ? "Ritardi, budget, attività ferme e segnalazioni aperte" : "Ritardi, attività ferme e segnalazioni aperte"}
            viewAll={{ href: "/cantieri", label: "Cantieri", srLabel: "elenco completo" }}
          >
            {alerts.length === 0 ? (
              <AllClear title="Nessun cantiere da seguire" hint="Nessun ritardo, blocco o segnalazione aperta." />
            ) : (
              <ul className="divide-y">
                {alerts.map((a) => (
                  <HomeRow
                    key={a.site.id}
                    href={`/cantieri/${a.site.id}`}
                    leading={<AlertOctagon className={cn("size-4", a.severity === "alta" ? "text-danger" : "text-warning")} aria-hidden />}
                    title={a.site.name}
                    meta={a.reasons.join(" · ")}
                    trailing={<StatusBadge label={a.severity === "alta" ? "Gravità alta" : "Gravità media"} tone={a.severity === "alta" ? "danger" : "warning"} />}
                  />
                ))}
              </ul>
            )}
          </HomeCard>

          {andamento("max-lg:hidden")}
        </div>

        {/* Colonna laterale (desktop): attività ferme, scorte, valori economici. */}
        <div className="min-w-0 space-y-4">
          <HomeCard
            title="Attività ferme o in ritardo"
            description="Non completate, su cantieri aperti"
            descriptionOnPhone={false}
            viewAll={{ href: "/attivita", label: "Attività", srLabel: "elenco completo" }}
          >
            {blocked.length === 0 && late.length === 0 ? (
              <AllClear title="Nessuna attività ferma o in ritardo" />
            ) : (
              <>
                {blocked.length > 0 && (
                  <div>
                    <GroupHeading id="att-bloccate" tone="danger" count={blocked.length}>Bloccate</GroupHeading>
                    <ul className="divide-y">
                      {blocked.slice(0, WIDE).map((a, i) => (
                        <HomeRow
                          key={a.id}
                          className={previewRowClass(i)}
                          href={`/attivita?attivita=${a.id}`}
                          title={a.title}
                          meta={<>{siteName(a.siteId)} · {employeeName(db, a.assigneeId)}{isPastDate(a.dueDate, now) ? " · anche in ritardo" : ""}</>}
                        />
                      ))}
                    </ul>
                    <PreviewMore href="/attivita?stato=bloccata" label="Tutte le bloccate" count={blocked.length} />
                  </div>
                )}
                {late.length > 0 && (
                  <div>
                    <GroupHeading id="att-ritardo" tone="danger" count={late.length}>In ritardo</GroupHeading>
                    <ul className="divide-y">
                      {late.slice(0, WIDE).map((a, i) => (
                        <HomeRow
                          key={a.id}
                          className={previewRowClass(i)}
                          href={`/attivita?attivita=${a.id}`}
                          title={a.title}
                          meta={<>Scadenza <Code>{formatDate(a.dueDate)}</Code> · {a.progress}% · {siteName(a.siteId)}</>}
                        />
                      ))}
                    </ul>
                    <PreviewMore href="/attivita?scadute=1" label="Tutte le attività in ritardo" count={late.length} />
                  </div>
                )}
              </>
            )}
          </HomeCard>

          {can("inventory.view") && (
            <HomeCard
              title="Prodotti sotto scorta"
              description={low.length ? "Giacenza totale sotto la scorta minima: da riordinare" : undefined}
              descriptionOnPhone={false}
              viewAll={{ href: "/magazzino?scorta=bassa", label: "Magazzino", srLabel: "prodotti sotto scorta" }}
            >
              {low.length === 0 ? (
                <AllClear title="Nessun prodotto sotto scorta" />
              ) : (
                <>
                  <ul className="divide-y">
                    {low.slice(0, WIDE).map(({ product, stock }, i) => (
                      <HomeRow
                        key={product.id}
                        className={previewRowClass(i)}
                        href={`/magazzino/${product.id}`}
                        title={product.name}
                        meta={<>Scorta minima <span className="whitespace-nowrap">{formatQty(product.minStock, product.unit)}</span></>}
                        trailing={<span className="text-sm font-semibold whitespace-nowrap text-warning tabular">{formatQty(stock, product.unit)}</span>}
                      />
                    ))}
                  </ul>
                  <PreviewMore href="/magazzino?scorta=bassa" label="Tutti i prodotti sotto scorta" count={low.length} />
                </>
              )}
            </HomeCard>
          )}

          {showCosts && (
            <HomeCard title="Magazzino e costi" description="Valori calcolati da movimenti e spese registrate" descriptionOnPhone={false} bodyClassName="p-4 md:p-5">
              <dl className="grid grid-cols-2 gap-x-3 gap-y-4">
                <div className="col-span-2">
                  <dt className="text-[0.8125rem] text-muted-foreground-strong sm:text-xs">Valore del magazzino oggi</dt>
                  <dd className="text-kpi text-navy">{formatCurrency(kpi.inventoryValue, { compact: true })}</dd>
                </div>
                <div>
                  <dt className="text-[0.8125rem] text-muted-foreground-strong sm:text-xs">Consumi materiali</dt>
                  <dd className="text-base font-semibold text-navy tabular">{formatCurrency(kpi.consumption, { compact: true })}</dd>
                  <dd className={SECONDARY}>ultimi 30 giorni</dd>
                </div>
                <div>
                  <dt className="text-[0.8125rem] text-muted-foreground-strong sm:text-xs">Costi registrati</dt>
                  <dd className="text-base font-semibold text-navy tabular">{formatCurrency(kpi.registeredCosts, { compact: true })}</dd>
                  <dd className={SECONDARY}>ultimi 30 giorni</dd>
                </div>
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button asChild variant="outline" className="max-sm:min-h-11 max-sm:flex-1">
                  <Link href="/costi">Costi e contabilità <ArrowRight /></Link>
                </Button>
                {can("analytics.view") && (
                  <Button asChild variant="ghost" className="max-sm:min-h-11 max-sm:flex-1">
                    <Link href="/report">Report e statistiche</Link>
                  </Button>
                )}
              </div>
            </HomeCard>
          )}

          {/* Il calendario dei prossimi 7 giorni non è una decisione di oggi: su telefono si consulta da «Attività». */}
          <div className="max-md:hidden">
            <ActivityCalendar db={db} now={now} siteIds={null} layout="list" />
          </div>
        </div>
      </div>

      {andamento("mt-4 lg:hidden")}

      {/* Consultazione, non decisione: chiuso per impostazione predefinita. */}
      <details className="group mt-4 rounded-lg border bg-card shadow-xs">
        <summary className="flex min-h-13 cursor-pointer list-none items-center gap-2 rounded-lg px-4 py-3 text-[0.9375rem] font-semibold text-navy outline-none focus-visible:ring-2 focus-visible:ring-ring md:px-5 [&::-webkit-details-marker]:hidden">
          <History className="size-4 text-muted-foreground" aria-hidden />
          <span className="flex-1">Registro operazioni</span>
          <span className={SECONDARY}>ultime {recentLog.length}</span>
          <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
        </summary>
        <ul className="divide-y border-t">
          {recentLog.map((l) => (
            <li key={l.id} className="flex flex-col gap-0.5 px-4 py-2.5 text-sm sm:flex-row sm:items-center sm:gap-3 md:px-5">
              <span className={cn("shrink-0 sm:w-28", SECONDARY)}>{formatRelative(l.at, now)}</span>
              <span className="min-w-0 flex-1 break-words">{l.summary}</span>
              <span className={cn("shrink-0", SECONDARY)}>{userName(db, l.userId)}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}