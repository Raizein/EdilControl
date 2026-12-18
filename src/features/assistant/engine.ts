import type { Activity, AppRole, DemoDatabase, DemoUser, ID, Site } from "@/types/domain";
import { can, visibleSiteIds, type Permission } from "@/lib/permissions";
import { isSiteLate, siteAlerts } from "@/lib/domain/metrics";
import { buildStockIndex, inventoryValue, lowStockProducts, visibleMovements } from "@/lib/domain/inventory";
import { userName } from "@/lib/domain/core";
import { visibleWorkEntries, workerEntryState } from "@/features/worker/service";
import { daysUntil, isPastDate, todayISO } from "@/lib/utils/dates";
import { formatCurrency, formatDate, formatQty } from "@/lib/utils/format";
import {
  ACTIVITY_STATUS,
  DOCUMENT_CATEGORY,
  PRIORITY,
  REPORT_STATUS,
  SITE_STATUS,
  WORKER_ENTRY_STATE,
  type Tone,
} from "@/config/labels";

/**
 * Assistente digitale — motore deterministico, SOLO LETTURA.
 *
 * Riconosce un insieme circoscritto di domande e calcola le risposte sui dati correnti
 * dello store, con gli stessi perimetri delle pagine del gestionale (`visibleSiteIds`,
 * `can`, `visibleWorkEntries`). Non usa modelli linguistici né servizi esterni e non
 * chiama azioni: riceve il database e restituisce solo testo, conteggi e collegamenti.
 */

export type IntentId =
  | "cantieri_attivi"
  | "cantieri_attenzione"
  | "attivita_ritardo"
  | "richieste_attesa"
  | "sotto_scorta"
  | "rapportini_verifica"
  | "lavori_operai"
  | "scadenze"
  | "oggi"
  | "magazzino";

export type AnswerKind = "welcome" | "answer" | "empty" | "unsupported" | "not_allowed" | "read_only";

export interface AnswerKpi {
  label: string;
  value: string;
  /** Tono solo se il valore richiede attenzione. */
  tone?: Tone;
}

export interface AnswerItem {
  id: string;
  title: string;
  detail?: string;
  href?: string;
  badge?: { label: string; tone: Tone };
}

export interface AnswerLink {
  label: string;
  href: string;
}

export interface AssistantAnswer {
  kind: AnswerKind;
  intent: IntentId | null;
  title: string;
  summary: string;
  kpis: AnswerKpi[];
  items: AnswerItem[];
  /** Elementi non mostrati perché oltre il limite dell'elenco. */
  moreCount: number;
  links: AnswerLink[];
  /** Domande proposte (sempre disponibili per il ruolo). */
  suggestions: string[];
}

/** Numero massimo di righe per risposta: il resto si apre nella sezione collegata. */
export const MAX_ITEMS = 8;
/** Orizzonte delle "prossime scadenze", in giorni. */
export const DEADLINE_HORIZON_DAYS = 14;

interface Ctx {
  db: DemoDatabase;
  user: DemoUser;
  role: AppRole;
  now: Date;
  today: string;
  /** Cantieri visibili (`null` = tutti). */
  sites: Set<ID> | null;
  can: (p: Permission) => boolean;
}

function context(db: DemoDatabase, user: DemoUser, now: Date): Ctx {
  return { db, user, role: user.role, now, today: todayISO(now), sites: visibleSiteIds(db, user), can: (p) => can(user.role, p) };
}

// ---------------------------------------------------------------------------
// Riconoscimento delle domande
// ---------------------------------------------------------------------------

/** Minuscole, senza accenti e punteggiatura. */
export function normalizeQuestion(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Richieste di modifica: l'assistente è in sola lettura. */
const ACTION_REQUEST =
  /^(per favore |puoi |potresti |vorrei )?(elimina|eliminare|cancella|cancellare|rimuovi|approva|approvare|rifiuta|respingi|scarica|scaricare|carica|invia|inviare|crea|creare|aggiungi|modifica|modificare|aggiorna|conferma|confermare|registra|registrare|ordina|sposta|chiudi|assegna|annulla)\b/;

interface IntentDef {
  id: IntentId;
  /** Domanda proposta, per ruolo. */
  question: Record<AppRole, string>;
  /** Disponibile per il ruolo (riusa la matrice dei permessi). */
  allowed: (ctx: Ctx) => boolean;
  match: (t: string) => boolean;
  answer: (ctx: Ctx) => AssistantAnswer;
}

const has = (t: string, re: RegExp) => re.test(t);

// ---------------------------------------------------------------------------
// Utilità di formattazione delle risposte
// ---------------------------------------------------------------------------

function base(intent: IntentId | null, kind: AnswerKind, title: string, summary: string): AssistantAnswer {
  return { kind, intent, title, summary, kpis: [], items: [], moreCount: 0, links: [], suggestions: [] };
}

function withItems(answer: AssistantAnswer, items: AnswerItem[]): AssistantAnswer {
  answer.items = items.slice(0, MAX_ITEMS);
  answer.moreCount = Math.max(0, items.length - MAX_ITEMS);
  return answer;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const inScope = (ctx: Ctx, siteId: ID | null) => ctx.sites === null || (siteId !== null && ctx.sites.has(siteId));
const siteName = (ctx: Ctx, id: ID | null) => (id ? ctx.db.sites.find((s) => s.id === id)?.name ?? "—" : "—");
const employeeName = (ctx: Ctx, id: ID | null) => {
  if (!id) return "Non assegnata";
  const e = ctx.db.employees.find((x) => x.id === id);
  // Modalità Supabase: persone di altri cantieri note solo per nome (`people_directory()`).
  return e ? `${e.firstName} ${e.lastName}` : (ctx.db.people?.find((p) => p.employeeId === id)?.displayName ?? "Non assegnata");
};

function relativeDays(days: number): string {
  if (days === 0) return "oggi";
  if (days === 1) return "domani";
  if (days === -1) return "ieri";
  return days > 0 ? `tra ${days} giorni` : `${-days} giorni fa`;
}

/** Cantieri del perimetro, esclusi eliminati e archiviati. */
function scopedSites(ctx: Ctx): Site[] {
  return ctx.db.sites.filter((s) => !s.deletedAt && s.status !== "archiviato" && inScope(ctx, s.id));
}

/** Attività del perimetro: l'operaio vede solo quelle assegnate a lui. */
function scopedActivities(ctx: Ctx): Activity[] {
  return ctx.db.activities.filter((a) => {
    if (!inScope(ctx, a.siteId)) return false;
    if (ctx.role === "operaio") return Boolean(ctx.user.employeeId) && a.assigneeId === ctx.user.employeeId;
    return true;
  });
}

/** Aperta e con la data di scadenza già superata. */
const isOverdue = (ctx: Ctx, a: Activity) => a.status !== "completata" && isPastDate(a.dueDate, ctx.now);
/**
 * Prevista oggi: aperta, scadenza oggi o successiva, già iniziata (o in corso).
 * Le attività scadute NON sono attività di oggi: restano tra quelle in ritardo.
 * Le attività future (inizio dopo oggi e non ancora in corso) sono escluse.
 */
const isToday = (ctx: Ctx, a: Activity) =>
  a.status !== "completata" && !isPastDate(a.dueDate, ctx.now) && (a.status === "in_corso" || a.startDate <= ctx.today);

function activityItem(ctx: Ctx, a: Activity, withDue = true): AnswerItem {
  const parts = [siteName(ctx, a.siteId)];
  if (ctx.role !== "operaio") parts.push(employeeName(ctx, a.assigneeId));
  if (withDue) {
    const when = relativeDays(daysUntil(a.dueDate, ctx.now));
    parts.push(isOverdue(ctx, a) ? `scaduta il ${formatDate(a.dueDate)} (${when}), in ritardo` : `scadenza ${formatDate(a.dueDate)} (${when})`);
  }
  parts.push(`${a.progress}%`);
  return {
    id: a.id,
    title: a.title,
    detail: parts.join(" · "),
    href: ctx.role === "operaio" ? `/attivita?attivita=${a.id}` : `/attivita?cantiere=${a.siteId}`,
    badge: { label: ACTIVITY_STATUS[a.status].label, tone: ACTIVITY_STATUS[a.status].tone },
  };
}

/** Attività in ritardo mostrata insieme a quelle di oggi: separata ed etichettata «In ritardo». */
function overdueItem(ctx: Ctx, a: Activity): AnswerItem {
  const item = activityItem(ctx, a);
  return { ...item, detail: `${item.detail} · stato: ${ACTIVITY_STATUS[a.status].label}`, badge: { label: "In ritardo", tone: "danger" } };
}

// ---------------------------------------------------------------------------
// Risposte
// ---------------------------------------------------------------------------

function answerActiveSites(ctx: Ctx): AssistantAnswer {
  const sites = scopedSites(ctx);
  const active = sites.filter((s) => s.status === "attivo" || s.status === "in_ritardo").sort((a, b) => a.name.localeCompare(b.name));
  const late = sites.filter((s) => isSiteLate(s, ctx.now)).length;
  const own = ctx.role === "capocantiere";
  const a = base(
    "cantieri_attivi",
    active.length ? "answer" : "empty",
    "Cantieri attivi",
    active.length
      ? own
        ? `Hai ${plural(active.length, "cantiere aperto", "cantieri aperti")} (attivi o in ritardo) sui ${sites.length} assegnati a te.`
        : `${plural(active.length, "cantiere è aperto", "cantieri sono aperti")} (attivi o in ritardo) su ${sites.length} gestiti, esclusi gli archiviati.`
      : own
        ? "Al momento non hai cantieri attivi assegnati."
        : "Al momento non ci sono cantieri attivi.",
  );
  a.kpis = [
    { label: "Attivi", value: String(active.length) },
    { label: "In ritardo", value: String(late), tone: late ? "danger" : undefined },
    { label: "In pianificazione", value: String(sites.filter((s) => s.status === "pianificazione").length) },
    { label: "Completati", value: String(sites.filter((s) => s.status === "completato").length) },
  ];
  a.links = [{ label: own ? "Apri I miei cantieri" : "Apri Cantieri", href: "/cantieri?stato=operativi" }];
  return withItems(
    a,
    active.map((s) => ({
      id: s.id,
      title: s.name,
      detail: `${s.code} · ${s.city} · avanzamento ${s.progress}% · fine prevista ${formatDate(s.expectedEndDate)}`,
      href: `/cantieri/${s.id}`,
      badge: { label: SITE_STATUS[s.status].label, tone: SITE_STATUS[s.status].tone },
    })),
  );
}

function answerSitesAttention(ctx: Ctx): AssistantAnswer {
  // Motivi economici (budget) solo per chi può vedere i costi, come nelle pagine Cantieri.
  const money = ctx.can("costs.view");
  const alerts = siteAlerts(ctx.db, ctx.now, ctx.sites, { includeBudget: money });
  const high = alerts.filter((x) => x.severity === "alta").length;
  const a = base(
    "cantieri_attenzione",
    alerts.length ? "answer" : "empty",
    "Cantieri che richiedono attenzione",
    alerts.length
      ? `${plural(alerts.length, "cantiere ha", "cantieri hanno")} almeno una criticità. Motivi controllati: ritardo del cantiere, ${money ? "budget, " : ""}attività bloccate o scadute, segnalazioni aperte.`
      : `Nessun cantiere presenta criticità: nessun ritardo, ${money ? "budget nei limiti, " : ""}nessuna attività bloccata o scaduta e nessuna segnalazione aperta.`,
  );
  a.kpis = [
    { label: "Con criticità", value: String(alerts.length), tone: alerts.length ? "warning" : undefined },
    { label: "Criticità alta", value: String(high), tone: high ? "danger" : undefined },
  ];
  a.links = [{ label: "Apri Cantieri", href: "/cantieri" }];
  return withItems(
    a,
    alerts.map((x) => ({
      id: x.site.id,
      title: x.site.name,
      detail: x.reasons.join(" · "),
      href: `/cantieri/${x.site.id}`,
      badge: x.severity === "alta" ? { label: "Criticità alta", tone: "danger" } : { label: "Criticità media", tone: "warning" },
    })),
  );
}

function answerLateActivities(ctx: Ctx): AssistantAnswer {
  const late = scopedActivities(ctx)
    .filter((x) => isOverdue(ctx, x))
    .sort((x, y) => x.dueDate.localeCompare(y.dueDate));
  const blocked = scopedActivities(ctx).filter((x) => x.status === "bloccata").length;
  const mine = ctx.role === "operaio";
  const a = base(
    "attivita_ritardo",
    late.length ? "answer" : "empty",
    mine ? "Le tue attività in ritardo" : "Attività in ritardo",
    late.length
      ? late.length === 1
        ? "1 attività ha superato la scadenza e non è completata."
        : `${late.length} attività hanno superato la scadenza e non sono completate. In elenco dalla scadenza più vecchia.`
      : mine
        ? "Nessuna delle tue attività è in ritardo."
        : "Nessuna attività è in ritardo: tutte le attività aperte sono entro la scadenza.",
  );
  a.kpis = [
    { label: "In ritardo", value: String(late.length), tone: late.length ? "danger" : undefined },
    { label: "Bloccate", value: String(blocked), tone: blocked ? "warning" : undefined },
  ];
  a.links = [{ label: mine ? "Apri Le mie attività" : "Apri Attività scadute", href: mine ? "/attivita" : "/attivita?scadute=1" }];
  return withItems(a, late.map((x) => activityItem(ctx, x)));
}

const PRIORITY_ORDER = { urgente: 0, alta: 1, media: 2, bassa: 3 } as const;

function answerPendingRequests(ctx: Ctx): AssistantAnswer {
  const pending = ctx.db.materialRequests
    .filter((r) => r.status === "in_attesa" && inScope(ctx, r.siteId))
    .sort((x, y) => PRIORITY_ORDER[x.priority] - PRIORITY_ORDER[y.priority] || x.neededBy.localeCompare(y.neededBy));
  const urgent = pending.filter((r) => r.priority === "urgente").length;
  const lateCount = pending.filter((r) => isPastDate(r.neededBy, ctx.now)).length;
  const approver = ctx.can("requests.approve");
  const a = base(
    "richieste_attesa",
    pending.length ? "answer" : "empty",
    "Richieste di materiale in attesa",
    pending.length
      ? approver
        ? `${plural(pending.length, "richiesta attende", "richieste attendono")} la tua approvazione. In elenco per priorità e data di consegna.`
        : `${plural(pending.length, "richiesta dei tuoi cantieri attende", "richieste dei tuoi cantieri attendono")} l'approvazione del titolare. In elenco per priorità e data di consegna.`
      : "Nessuna richiesta di materiale è in attesa di approvazione.",
  );
  a.kpis = [
    { label: "In attesa", value: String(pending.length), tone: pending.length ? "warning" : undefined },
    { label: "Urgenti", value: String(urgent), tone: urgent ? "danger" : undefined },
    { label: "Data di consegna superata", value: String(lateCount), tone: lateCount ? "danger" : undefined },
  ];
  a.links = [{ label: "Apri Richieste in attesa", href: "/richieste?stato=in_attesa" }];
  return withItems(
    a,
    pending.map((r) => ({
      id: r.id,
      title: `${r.number} · ${siteName(ctx, r.siteId)}`,
      detail: `${userName(ctx.db, r.requesterId)} · ${plural(r.items.length, "prodotto", "prodotti")} · serve entro ${formatDate(r.neededBy)} (${relativeDays(daysUntil(r.neededBy, ctx.now))})`,
      href: `/richieste/${r.id}`,
      badge: { label: PRIORITY[r.priority].label, tone: PRIORITY[r.priority].tone },
    })),
  );
}

function answerLowStock(ctx: Ctx): AssistantAnswer {
  const low = lowStockProducts(ctx.db);
  const out = low.filter((x) => x.stock <= 0).length;
  const a = base(
    "sotto_scorta",
    low.length ? "answer" : "empty",
    "Prodotti sotto la scorta minima",
    low.length
      ? `${plural(low.length, "prodotto è", "prodotti sono")} sotto la scorta minima (giacenza totale). In elenco dal più critico. Le giacenze sono calcolate dai movimenti registrati.`
      : "Nessun prodotto è sotto la scorta minima.",
  );
  a.kpis = [
    { label: "Sotto scorta", value: String(low.length), tone: low.length ? "warning" : undefined },
    { label: "Esauriti", value: String(out), tone: out ? "danger" : undefined },
  ];
  a.links = [{ label: "Apri Magazzino · sotto scorta", href: "/magazzino?scorta=bassa" }];
  return withItems(
    a,
    low.map(({ product, stock }) => ({
      id: product.id,
      title: product.name,
      detail: `${product.sku} · giacenza ${formatQty(stock, product.unit)} · minimo ${formatQty(product.minStock, product.unit)}`,
      href: `/magazzino/${product.id}`,
      badge: stock <= 0 ? { label: "Esaurito", tone: "danger" } : { label: "Sotto scorta", tone: "warning" },
    })),
  );
}

function answerReports(ctx: Ctx): AssistantAnswer {
  const scoped = ctx.db.dailyReports.filter((r) => inScope(ctx, r.siteId));
  const toReview = scoped.filter((r) => r.status === "inviato" || r.status === "da_revisionare").sort((x, y) => x.date.localeCompare(y.date));
  // Bozze e rapportini respinti: solo i propri (le bozze sono personali)
  const toFix = ctx.role === "admin" ? [] : scoped.filter((r) => r.authorId === ctx.user.id && (r.status === "respinto" || r.status === "bozza"));
  const reviewer = ctx.can("reports.review");
  const total = toReview.length + toFix.length;
  const a = base(
    "rapportini_verifica",
    total ? "answer" : "empty",
    reviewer ? "Rapportini da verificare" : "Rapportini da verificare o correggere",
    reviewer
      ? toReview.length
        ? `${plural(toReview.length, "rapportino attende", "rapportini attendono")} la tua verifica.`
        : "Nessun rapportino attende la tua verifica."
      : total
        ? `Da completare o correggere: ${plural(toFix.length, "tuo rapportino", "tuoi rapportini")}. In verifica dal titolare: ${plural(toReview.length, "rapportino dei tuoi cantieri", "rapportini dei tuoi cantieri")}.`
        : "Nessun rapportino dei tuoi cantieri è in verifica e non hai rapportini da correggere.",
  );
  a.kpis = reviewer
    ? [{ label: "Da verificare", value: String(toReview.length), tone: toReview.length ? "warning" : undefined }]
    : [
        { label: "In verifica dal titolare", value: String(toReview.length) },
        { label: "Da completare o correggere", value: String(toFix.length), tone: toFix.length ? "warning" : undefined },
      ];
  a.links = [{ label: "Apri Rapportini da valutare", href: "/rapportini?stato=da_valutare" }];
  const item = (r: (typeof scoped)[number]): AnswerItem => ({
    id: r.id,
    title: `${r.number} · ${siteName(ctx, r.siteId)}`,
    detail: `${formatDate(r.date)} · ${userName(ctx.db, r.authorId)} · ${plural(r.workers.length, "persona", "persone")}`,
    href: r.status === "bozza" || r.status === "respinto" ? `/rapportini/${r.id}/modifica` : `/rapportini/${r.id}`,
    badge: { label: REPORT_STATUS[r.status].label, tone: REPORT_STATUS[r.status].tone },
  });
  return withItems(a, [...toFix.map(item), ...toReview.map(item)]);
}

function answerWorkEntries(ctx: Ctx): AssistantAnswer {
  const entries = visibleWorkEntries(ctx.db, ctx.user, ctx.sites);
  const activityTitle = (id: ID) => ctx.db.activities.find((x) => x.id === id)?.title ?? "Attività";

  if (ctx.role === "operaio") {
    const counts = { inviato: 0, in_verifica: 0, confermato: 0, da_correggere: 0 };
    for (const e of entries) counts[workerEntryState(e)]++;
    const ordered = [...entries].sort((x, y) => Number(y.status === "da_correggere") - Number(x.status === "da_correggere") || y.createdAt.localeCompare(x.createdAt));
    const a = base(
      "lavori_operai",
      entries.length ? "answer" : "empty",
      "I tuoi lavori registrati",
      entries.length
        ? counts.da_correggere
          ? `Hai ${plural(entries.length, "lavoro registrato", "lavori registrati")}: ${plural(counts.da_correggere, "è da correggere", "sono da correggere")} su richiesta del capocantiere.`
          : `Hai ${plural(entries.length, "lavoro registrato", "lavori registrati")}; nessuno è da correggere.`
        : "Non hai ancora registrato lavori. Dopo «Registra lavoro» qui vedi se il capocantiere li ha controllati.",
    );
    a.kpis = [
      { label: "Inviati", value: String(counts.inviato) },
      { label: "In verifica", value: String(counts.in_verifica) },
      { label: "Confermati", value: String(counts.confermato) },
      { label: "Da correggere", value: String(counts.da_correggere), tone: counts.da_correggere ? "warning" : undefined },
    ];
    a.links = [{ label: "Apri I miei lavori registrati", href: "/lavori-operai" }];
    return withItems(
      a,
      ordered.map((e) => {
        const state = workerEntryState(e);
        return {
          id: e.id,
          title: `${e.number} · ${activityTitle(e.activityId)}`,
          detail: state === "da_correggere" && e.correctionReason ? `Da correggere: ${e.correctionReason}` : `${formatDate(e.date)} · ${e.hours.toLocaleString("it-IT")} h`,
          href: `/lavori-operai/${e.id}`,
          badge: { label: WORKER_ENTRY_STATE[state].label, tone: WORKER_ENTRY_STATE[state].tone },
        };
      }),
    );
  }

  const pending = entries.filter((e) => e.status === "da_verificare").sort((x, y) => x.createdAt.localeCompare(y.createdAt));
  const toFix = entries.filter((e) => e.status === "da_correggere").length;
  const ready = entries.filter((e) => e.status === "verificato" && !e.reportId).length;
  const a = base(
    "lavori_operai",
    pending.length ? "answer" : "empty",
    "Lavori degli operai da verificare",
    pending.length
      ? `${plural(pending.length, "lavoro degli operai attende", "lavori degli operai attendono")} la verifica. Confermare un lavoro non scarica il magazzino: lo scarico avviene solo all'invio del rapportino.`
      : "Nessun lavoro degli operai è da verificare.",
  );
  a.kpis = [
    { label: "Da verificare", value: String(pending.length), tone: pending.length ? "warning" : undefined },
    { label: "In correzione dall'operaio", value: String(toFix) },
    { label: "Confermati da usare nel rapportino", value: String(ready) },
  ];
  a.links = [{ label: "Apri Lavori degli operai", href: "/lavori-operai" }];
  return withItems(
    a,
    pending.map((e) => ({
      id: e.id,
      title: `${e.number} · ${userName(ctx.db, e.authorId)}`,
      detail: `${activityTitle(e.activityId)} · ${siteName(ctx, e.siteId)} · ${e.hours.toLocaleString("it-IT")} h${e.materials.length ? ` · ${plural(e.materials.length, "materiale dichiarato", "materiali dichiarati")}` : ""}`,
      href: `/lavori-operai/${e.id}`,
      badge: { label: "Da verificare", tone: "amber" },
    })),
  );
}

function answerDeadlines(ctx: Ctx): AssistantAnswer {
  interface Deadline {
    item: AnswerItem;
    days: number;
  }
  const all: Deadline[] = [];
  if (ctx.can("documents.view")) {
    for (const d of ctx.db.documents) {
      if (d.deletedAt || d.status === "archiviato" || !d.expiryDate || !inScope(ctx, d.siteId)) continue;
      const days = daysUntil(d.expiryDate, ctx.now);
      all.push({
        days,
        item: { id: `doc-${d.id}`, title: d.name, detail: `Documento · ${DOCUMENT_CATEGORY[d.category]} · ${d.siteId ? siteName(ctx, d.siteId) : "Documento aziendale"} · ${formatDate(d.expiryDate)}`, href: d.siteId ? `/cantieri/${d.siteId}?tab=documenti` : "/documenti" },
      });
    }
  }
  if (ctx.can("equipment.view")) {
    for (const e of ctx.db.equipment) {
      if (e.active === false || !e.nextMaintenance || !inScope(ctx, e.siteId)) continue;
      const days = daysUntil(e.nextMaintenance, ctx.now);
      all.push({ days, item: { id: `eq-${e.id}`, title: e.name, detail: `Manutenzione · ${e.code} · ${e.siteId ? siteName(ctx, e.siteId) : "In deposito"} · ${formatDate(e.nextMaintenance)}`, href: `/attrezzature/${e.id}` } });
    }
  }
  for (const act of scopedActivities(ctx)) {
    if (act.status === "completata") continue;
    const days = daysUntil(act.dueDate, ctx.now);
    all.push({ days, item: { ...activityItem(ctx, act, false), id: `act-${act.id}`, detail: `Attività · ${siteName(ctx, act.siteId)} · ${formatDate(act.dueDate)} · ${act.progress}%` } });
  }
  const upcoming = all.filter((x) => x.days >= 0 && x.days <= DEADLINE_HORIZON_DAYS).sort((x, y) => x.days - y.days);
  const overdue = all.filter((x) => x.days < 0).length;
  const mine = ctx.role === "operaio";
  const a = base(
    "scadenze",
    upcoming.length ? "answer" : "empty",
    mine ? "Le tue prossime scadenze" : "Prossime scadenze",
    upcoming.length
      ? `${plural(upcoming.length, "scadenza", "scadenze")} nei prossimi ${DEADLINE_HORIZON_DAYS} giorni${mine ? " sulle tue attività" : ": documenti, manutenzioni e attività"}. Quelle già superate non sono in elenco: sono contate in «Già scadute».`
      : `Nessuna scadenza nei prossimi ${DEADLINE_HORIZON_DAYS} giorni.`,
  );
  a.kpis = [
    { label: `Entro ${DEADLINE_HORIZON_DAYS} giorni`, value: String(upcoming.length) },
    { label: "Entro 7 giorni", value: String(upcoming.filter((x) => x.days <= 7).length), tone: upcoming.some((x) => x.days <= 7) ? "warning" : undefined },
    { label: "Già scadute", value: String(overdue), tone: overdue ? "danger" : undefined },
  ];
  a.links = [ctx.can("documents.view") ? { label: "Apri Scadenze", href: "/scadenze" } : { label: "Apri Le mie attività", href: "/attivita" }];
  return withItems(
    a,
    upcoming.map((x) => ({ ...x.item, badge: { label: x.days === 0 ? "Oggi" : x.days === 1 ? "Domani" : `Tra ${x.days} giorni`, tone: x.days <= 7 ? "warning" : "neutral" } })),
  );
}

function answerToday(ctx: Ctx): AssistantAnswer {
  if (ctx.role === "admin") {
    const pendingRequests = ctx.db.materialRequests.filter((r) => r.status === "in_attesa").length;
    const reports = ctx.db.dailyReports.filter((r) => r.status === "inviato" || r.status === "da_revisionare").length;
    const work = visibleWorkEntries(ctx.db, ctx.user, ctx.sites).filter((e) => e.status === "da_verificare").length;
    const blocked = ctx.db.activities.filter((x) => x.status === "bloccata").length;
    const late = ctx.db.activities.filter((x) => isOverdue(ctx, x)).length;
    const todo: AnswerItem[] = [
      { id: "richieste", n: pendingRequests, title: "richiesta di materiale da approvare", titles: "richieste di materiale da approvare", href: "/richieste?stato=in_attesa" },
      { id: "rapportini", n: reports, title: "rapportino da verificare", titles: "rapportini da verificare", href: "/rapportini?stato=da_valutare" },
      { id: "lavori", n: work, title: "lavoro degli operai da verificare", titles: "lavori degli operai da verificare", href: "/lavori-operai" },
      { id: "bloccate", n: blocked, title: "attività bloccata", titles: "attività bloccate", href: "/attivita?stato=bloccata" },
      { id: "ritardo", n: late, title: "attività in ritardo", titles: "attività in ritardo", href: "/attivita?scadute=1" },
    ]
      .filter((x) => x.n > 0)
      .map((x) => ({ id: x.id, title: plural(x.n, x.title, x.titles), href: x.href }));
    const a = base(
      "oggi",
      todo.length ? "answer" : "empty",
      "Da gestire oggi",
      todo.length
        ? "Situazioni che aspettano una tua decisione o un controllo."
        : "Oggi non ci sono richieste, rapportini o lavori in attesa e nessuna attività bloccata o in ritardo.",
    );
    a.kpis = [
      { label: "Richieste da approvare", value: String(pendingRequests), tone: pendingRequests ? "warning" : undefined },
      { label: "Rapportini da verificare", value: String(reports), tone: reports ? "warning" : undefined },
      { label: "Lavori da verificare", value: String(work), tone: work ? "warning" : undefined },
    ];
    a.links = [{ label: "Apri la home", href: "/dashboard" }];
    return withItems(a, todo);
  }

  // Tre gruppi distinti: previste oggi, in ritardo (scadenza superata), future (escluse qui).
  const acts = scopedActivities(ctx)
    .filter((x) => isToday(ctx, x))
    .sort((x, y) => x.dueDate.localeCompare(y.dueDate));
  const lateActs = scopedActivities(ctx)
    .filter((x) => isOverdue(ctx, x))
    .sort((x, y) => x.dueDate.localeCompare(y.dueDate));
  const late = lateActs.length;
  // Le attività di oggi prima, poi quelle in ritardo, separate ed etichettate «In ritardo».
  const items = [...acts.map((x) => activityItem(ctx, x)), ...lateActs.map((x) => overdueItem(ctx, x))];
  const lateNote = late
    ? ` In più ${plural(late, "attività è in ritardo", "attività sono in ritardo")} (scadenza già superata): ${late === 1 ? "non è un'attività" : "non sono attività"} di oggi, ma ${late === 1 ? "va completata" : "vanno completate"} al più presto.`
    : "";

  if (ctx.role === "operaio") {
    const toFix = ctx.db.workEntries.filter((e) => e.authorId === ctx.user.id && e.status === "da_correggere").length;
    const a = base(
      "oggi",
      acts.length || late ? "answer" : "empty",
      "Le tue attività di oggi",
      acts.length
        ? `Oggi hai ${plural(acts.length, "attività prevista", "attività previste")} (in corso o in programma).${lateNote} A fine giornata usa «Registra lavoro».`
        : `Oggi non hai attività previste.${lateNote}${late ? "" : " Chiedi al capocantiere se devi iniziare un nuovo lavoro."}`,
    );
    a.kpis = [
      { label: "Attività di oggi", value: String(acts.length) },
      { label: "In ritardo", value: String(late), tone: late ? "danger" : undefined },
      { label: "Lavori da correggere", value: String(toFix), tone: toFix ? "warning" : undefined },
    ];
    a.links = [
      { label: "Apri Le mie attività", href: "/attivita" },
      { label: "Apri Registra lavoro", href: "/lavoro" },
    ];
    return withItems(a, items);
  }

  // Capocantiere
  const operational = scopedSites(ctx).filter((s) => ["attivo", "in_ritardo", "sospeso"].includes(s.status));
  const missingReports = operational.filter((s) => !ctx.db.dailyReports.some((r) => r.siteId === s.id && r.date === ctx.today));
  const work = visibleWorkEntries(ctx.db, ctx.user, ctx.sites).filter((e) => e.status === "da_verificare").length;
  const a = base(
    "oggi",
    acts.length || late || missingReports.length || work ? "answer" : "empty",
    "Lavori di oggi sui tuoi cantieri",
    `${acts.length ? `${plural(acts.length, "lavorazione è prevista", "lavorazioni sono previste")} oggi (in corso o in programma).` : "Oggi non ci sono lavorazioni previste."}${lateNote}${missingReports.length ? ` Rapportino di oggi ancora da compilare: ${missingReports.map((s) => s.name).join(", ")}.` : ""}`,
  );
  a.kpis = [
    { label: "Lavorazioni di oggi", value: String(acts.length) },
    { label: "In ritardo", value: String(late), tone: late ? "danger" : undefined },
    { label: "Rapportini di oggi da compilare", value: String(missingReports.length), tone: missingReports.length ? "warning" : undefined },
    { label: "Lavori operai da verificare", value: String(work), tone: work ? "warning" : undefined },
  ];
  a.links = [
    { label: "Apri Attività", href: "/attivita" },
    { label: "Apri Rapportini", href: "/rapportini" },
  ];
  return withItems(a, items);
}

function answerWarehouse(ctx: Ctx): AssistantAnswer {
  const index = buildStockIndex(ctx.db.movements);
  // 0031: niente scorta minima per chi non è titolare (né numero, né elenco).
  const showLow = ctx.can("inventory.low_stock");
  const low = showLow ? lowStockProducts(ctx.db, index) : [];
  const active = ctx.db.products.filter((p) => p.active).length;
  const weekAgo = new Date(ctx.now.getTime() - 7 * 86_400_000).toISOString();
  // Solo i movimenti visibili all'utente: per il capocantiere non contano quelli dei cantieri che non segue.
  const recent = visibleMovements(ctx.db, ctx.user).filter((m) => m.occurredAt >= weekAgo && m.occurredAt <= ctx.now.toISOString()).length;
  const a = base(
    "magazzino",
    "answer",
    "Situazione del magazzino",
    `${plural(active, "prodotto attivo", "prodotti attivi")} in ${plural(ctx.db.warehouses.length, "magazzino", "magazzini")}${showLow ? `; ${low.length ? `${plural(low.length, "è sotto", "sono sotto")} la scorta minima` : "nessuno è sotto la scorta minima"}` : ""}. Le giacenze sono calcolate dai movimenti registrati e non vengono modificate.`,
  );
  a.kpis = [
    // Valore economico solo con `costs.view`, come nella pagina Magazzino.
    ctx.can("costs.view")
      ? { label: "Valore a costo", value: formatCurrency(inventoryValue(ctx.db, index), { compact: true }) }
      : { label: "Magazzini", value: String(ctx.db.warehouses.length) },
    { label: "Prodotti attivi", value: String(active) },
    ...(showLow ? [{ label: "Sotto scorta", value: String(low.length), tone: low.length ? ("warning" as const) : undefined }] : []),
    { label: "Movimenti ultimi 7 giorni", value: String(recent) },
  ];
  a.links = [
    { label: "Apri Magazzino", href: "/magazzino" },
    { label: "Apri Movimenti", href: "/magazzino?tab=movimenti" },
  ];
  return withItems(
    a,
    low.map(({ product, stock }) => ({
      id: product.id,
      title: product.name,
      detail: `${product.sku} · giacenza ${formatQty(stock, product.unit)} · minimo ${formatQty(product.minStock, product.unit)}`,
      href: `/magazzino/${product.id}`,
      badge: stock <= 0 ? { label: "Esaurito", tone: "danger" } : { label: "Sotto scorta", tone: "warning" },
    })),
  );
}

// ---------------------------------------------------------------------------
// Catalogo delle domande
// ---------------------------------------------------------------------------

const STAFF = (ctx: Ctx) => ctx.role === "admin" || ctx.role === "capocantiere";

const INTENTS: IntentDef[] = [
  {
    id: "lavori_operai",
    question: { admin: "Quali lavori degli operai sono ancora da verificare?", capocantiere: "Quali lavori degli operai sono ancora da verificare?", operaio: "Come sono i miei lavori registrati?" },
    allowed: () => true,
    match: (t) => has(t, /registrazion|miei lavori|lavori registrati/) || (has(t, /lavor/) && has(t, /operai/)),
    answer: answerWorkEntries,
  },
  {
    id: "rapportini_verifica",
    question: { admin: "Quali rapportini devono essere verificati?", capocantiere: "Quali rapportini devono essere verificati?", operaio: "" },
    allowed: (ctx) => ctx.can("reports.create") || ctx.can("reports.review"),
    match: (t) => has(t, /rapportin|rapport[oi] giornalier/),
    answer: answerReports,
  },
  {
    id: "richieste_attesa",
    question: { admin: "Quali richieste di materiale sono in attesa?", capocantiere: "Quali richieste di materiale sono in attesa?", operaio: "" },
    allowed: (ctx) => ctx.can("requests.view"),
    match: (t) => has(t, /richiest/),
    answer: answerPendingRequests,
  },
  {
    id: "sotto_scorta",
    question: { admin: "Quali prodotti sono sotto la scorta minima?", capocantiere: "", operaio: "" },
    // 0031: solo il titolare vede i prodotti sotto scorta.
    allowed: (ctx) => ctx.can("inventory.low_stock"),
    match: (t) => has(t, /sotto (la )?scorta|scorta minima|sottoscorta|esauriment|riordin|scorte basse|scarseggi/),
    answer: answerLowStock,
  },
  {
    id: "magazzino",
    question: { admin: "Qual è la situazione del magazzino?", capocantiere: "Qual è la situazione del magazzino?", operaio: "" },
    allowed: (ctx) => ctx.can("inventory.view"),
    match: (t) => has(t, /magazzin|giacenz|scorte|inventari/),
    answer: answerWarehouse,
  },
  {
    id: "attivita_ritardo",
    question: { admin: "Quali attività sono in ritardo?", capocantiere: "Quali attività sono in ritardo?", operaio: "Quali mie attività sono in ritardo?" },
    allowed: () => true,
    match: (t) => has(t, /attivita|lavorazion|lavor|compit/) && has(t, /ritard|scadut|arretrat/),
    answer: answerLateActivities,
  },
  {
    id: "oggi",
    question: { admin: "Cosa devo gestire oggi?", capocantiere: "Quali attività devo svolgere oggi?", operaio: "Quali attività devo svolgere oggi?" },
    allowed: () => true,
    match: (t) => has(t, /\boggi\b|odiern|da fare|devo (fare|svolgere|gestire)|cosa devo/),
    answer: answerToday,
  },
  {
    id: "scadenze",
    question: { admin: "Quali sono le prossime scadenze?", capocantiere: "Quali sono le prossime scadenze?", operaio: "Quali sono le mie prossime scadenze?" },
    allowed: () => true,
    match: (t) => has(t, /scadenz|scade|prossim\w* (giorni|settiman)/),
    answer: answerDeadlines,
  },
  {
    id: "cantieri_attenzione",
    question: { admin: "Quali cantieri richiedono attenzione?", capocantiere: "Quali cantieri richiedono attenzione?", operaio: "" },
    allowed: STAFF,
    match: (t) => has(t, /cantier/) && has(t, /attenzion|critic|problem|rischi|ritard|preoccup|anomal|controllar/),
    answer: answerSitesAttention,
  },
  {
    id: "cantieri_attivi",
    question: { admin: "Quanti cantieri sono attivi?", capocantiere: "Quanti cantieri sono attivi?", operaio: "" },
    allowed: STAFF,
    match: (t) => has(t, /cantier/) && has(t, /attiv|apert|quant|in corso|operativ/),
    answer: answerActiveSites,
  },
];

/** Domande disponibili per l'utente, nell'ordine in cui proporle. */
export function suggestedQuestions(user: DemoUser): string[] {
  const order: IntentId[] = ["oggi", "cantieri_attivi", "cantieri_attenzione", "attivita_ritardo", "richieste_attesa", "sotto_scorta", "rapportini_verifica", "lavori_operai", "scadenze", "magazzino"];
  const ctxLike = { role: user.role, can: (p: Permission) => can(user.role, p) } as Ctx;
  return order
    .map((id) => INTENTS.find((i) => i.id === id)!)
    .filter((i) => i.allowed(ctxLike) && i.question[user.role])
    .map((i) => i.question[user.role]);
}

/** Ordine stabile delle sezioni di riepilogo (stesso ordine delle domande proposte). */
const SECTION_ORDER: IntentId[] = ["oggi", "cantieri_attivi", "cantieri_attenzione", "attivita_ritardo", "richieste_attesa", "sotto_scorta", "rapportini_verifica", "lavori_operai", "scadenze", "magazzino"];

/** Argomenti consultabili dall'utente, con gli stessi controlli di `answerQuestion`. */
export function allowedIntents(db: DemoDatabase, user: DemoUser, now: Date = new Date()): IntentId[] {
  const ctx = context(db, user, now);
  return SECTION_ORDER.filter((id) => INTENTS.find((i) => i.id === id)!.allowed(ctx));
}

/**
 * Risposta per un argomento, nel perimetro dell'utente. Restituisce `null` se l'argomento
 * non è consultabile con il ruolo (stessa regola di `answerQuestion`). Funzione pura.
 */
export function answerIntent(db: DemoDatabase, user: DemoUser, id: IntentId, now: Date = new Date()): AssistantAnswer | null {
  const ctx = context(db, user, now);
  const intent = INTENTS.find((i) => i.id === id);
  if (!intent || !intent.allowed(ctx)) return null;
  return intent.answer(ctx);
}

// ---------------------------------------------------------------------------
// Argomenti riservati (controllo locale, prima di qualsiasi chiamata all'AI)
// ---------------------------------------------------------------------------

/**
 * Argomenti economici: visibili solo con il permesso `costs.view` (pagine Costi, budget dei
 * cantieri, valore del magazzino). Si applica al testo normalizzato (minuscole, senza accenti).
 */
const ECONOMIC_TOPIC =
  /\b(cost(o|i|a|ano|ato|ata|ati|ate)|budget|margin[ei]|guadagn\w*|fattur\w*|ricav[oi]|incass\w*|profitt[oi]|prezz[oi]|listin[oi]|valor[ei]|quanto (vale|valgono)|spes[ae]|stipend(io|i)|paga|paghe|busta paga|retribu\w*|salari[oi]?|compens[oi]|tariff[ae]|import[oi]|euro|soldi|denaro|economic\w*|contabil\w*|bilanci[oi]|preventiv[oi])\b/;

/** Riferimenti generici ad altri dipendenti (per l'operaio). */
const OTHER_PEOPLE =
  /\b(colleg(a|hi|he)|compagn[oi] di (squadra|lavoro)|altr[ie] (operai|dipendenti|lavoratori|persone|membri della squadra)|resto della squadra|tutta la squadra|(gli|degli|agli|tutti gli) operai|(i|dei|ai|tutti i) dipendenti)\b/;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Nomi di altre persone dell'impresa nominate nella domanda (esclusi l'utente e i nomi dei cantieri). */
function mentionsOtherPerson(db: DemoDatabase, user: DemoUser, question: string): boolean {
  // I nomi dei cantieri possono contenere cognomi (es. «Villa Rossi»): si tolgono prima del controllo.
  let raw = question;
  for (const site of db.sites) raw = raw.replace(new RegExp(escapeRegExp(site.name), "gi"), " ");
  const text = ` ${normalizeQuestion(raw)} `;
  const self = db.employees.find((e) => e.id === user.employeeId);
  const selfNames = new Set([normalizeQuestion(user.fullName), ...(self ? [normalizeQuestion(self.firstName), normalizeQuestion(self.lastName)] : [])]);
  const people = [
    ...db.employees.filter((e) => e.id !== user.employeeId).map((e) => ({ first: e.firstName, last: e.lastName })),
    ...db.users.filter((u) => u.id !== user.id && !u.employeeId).map((u) => ({ first: u.fullName.split(" ")[0] ?? "", last: u.fullName.split(" ").slice(1).join(" ") })),
    // Modalità Supabase: i colleghi non visibili nelle tabelle compaiono solo nell'elenco dei nomi.
    ...(db.people ?? [])
      .filter((p) => p.profileId !== user.id && p.employeeId !== user.employeeId)
      .map((p) => ({ first: p.displayName.split(" ")[0] ?? "", last: p.displayName.split(" ").slice(1).join(" ") })),
  ];
  return people.some(({ first, last }) => {
    const f = normalizeQuestion(first);
    const l = normalizeQuestion(last);
    if (f && l && (text.includes(` ${f} ${l} `) || text.includes(` ${l} ${f} `))) return true;
    // Nome proprio da solo, se diverso da quello dell'utente.
    if (f && !selfNames.has(f) && text.includes(` ${f} `)) return true;
    // Cognome da solo solo se scritto con l'iniziale maiuscola (es. «Marino», non «conti»).
    return Boolean(last) && !selfNames.has(l) && new RegExp(`(^|[^\\p{L}])${escapeRegExp(last)}($|[^\\p{L}])`, "u").test(raw);
  });
}

export type RestrictedTopic = "economic" | "other_employee";

/**
 * Argomento non consentito al ruolo, riconosciuto in locale e in modo deterministico:
 * - senza `costs.view`: costi, budget, margini, guadagni, fatturato, prezzi, valori, stipendi e paghe;
 * - operaio: attività, lavori o informazioni personali di altri dipendenti, quando identificabili.
 * Le domande intercettate ricevono la risposta del motore a regole e non arrivano mai all'AI.
 */
export function restrictedTopic(db: DemoDatabase, user: DemoUser, question: string): RestrictedTopic | null {
  const t = normalizeQuestion(question);
  if (!t) return null;
  if (!can(user.role, "costs.view") && (ECONOMIC_TOPIC.test(t) || question.includes("€"))) return "economic";
  if (user.role === "operaio" && (OTHER_PEOPLE.test(t) || mentionsOtherPerson(db, user, question))) return "other_employee";
  return null;
}

/** Intento riconosciuto in una domanda (senza controllare i permessi). */
export function detectIntent(question: string): IntentId | "read_only" | null {
  const t = normalizeQuestion(question);
  if (!t) return null;
  if (ACTION_REQUEST.test(t)) return "read_only";
  return INTENTS.find((i) => i.match(t))?.id ?? null;
}

/**
 * Risponde a una domanda con i dati correnti, nel perimetro dell'utente.
 * Funzione pura: legge `db` senza modificarlo.
 */
export function answerQuestion(db: DemoDatabase, user: DemoUser, question: string, now: Date = new Date()): AssistantAnswer {
  const ctx = context(db, user, now);
  const suggestions = suggestedQuestions(user);
  const detected = detectIntent(question);

  if (detected === "read_only") {
    const a = base(
      null,
      "read_only",
      "Questa operazione non si fa qui",
      "Posso consultare i dati, non eseguire operazioni: non approvo, non invio, non scarico materiali, non confermo e non modifico nulla. Fai l'operazione nella sezione del gestionale, con i controlli abituali.",
    );
    a.suggestions = suggestions;
    return a;
  }
  const restricted = restrictedTopic(db, user, question);
  if (restricted) {
    const a = base(
      null,
      "not_allowed",
      "Informazione non disponibile per il tuo ruolo",
      restricted === "economic"
        ? `Costi, budget, margini, guadagni, prezzi, valori economici e stipendi sono visibili solo a chi ha accesso a «Costi e contabilità». ${
            ctx.role === "operaio" ? "Posso dirti le tue attività e i tuoi lavori registrati." : "Posso dirti attività, materiali, richieste e rapportini dei tuoi cantieri."
          }`
        : "Le attività, i lavori registrati e le informazioni personali degli altri dipendenti non sono visibili con il ruolo di operaio. Posso dirti le tue attività e i tuoi lavori registrati.",
    );
    a.suggestions = suggestions;
    return a;
  }
  const intent = detected ? INTENTS.find((i) => i.id === detected) : null;
  if (!intent) {
    const a = base(
      null,
      "unsupported",
      "Domanda non riconosciuta",
      "Non so ancora calcolare una risposta a questa domanda sui dati del gestionale e non invento risposte. Scegli una delle domande proposte o usa parole come «oggi», «in ritardo» o «scadenze».",
    );
    a.suggestions = suggestions;
    return a;
  }
  if (!intent.allowed(ctx)) {
    const a = base(
      intent.id,
      "not_allowed",
      "Informazione non disponibile per il tuo ruolo",
      ctx.role === "operaio"
        ? "Questa informazione riguarda l'impresa o altri dipendenti e non è visibile con il ruolo di operaio. Posso risponderti sulle tue attività e sui tuoi lavori registrati."
        : "Questa informazione non è visibile con il tuo ruolo.",
    );
    a.suggestions = suggestions;
    return a;
  }
  const answer = intent.answer(ctx);
  answer.suggestions = suggestions.filter((s) => s !== intent.question[ctx.role]).slice(0, 4);
  return answer;
}

/** Messaggio iniziale, calcolato sui dati correnti e sul perimetro del ruolo. */
export function welcomeMessage(db: DemoDatabase, user: DemoUser, now: Date = new Date()): AssistantAnswer {
  const ctx = context(db, user, now);
  const first = user.fullName.split(" ")[0];
  const greeting = now.getHours() < 13 ? "Buongiorno" : now.getHours() < 18 ? "Buon pomeriggio" : "Buonasera";
  const suggestions = suggestedQuestions(user);

  if (ctx.role === "admin") {
    const liveSites = scopedSites(ctx);
    const a = base(
      null,
      "welcome",
      `${greeting}, ${first}`,
      `Consulto i dati di ${db.organization.name}: cantieri e criticità, attività di oggi e in ritardo, richieste di materiale, magazzino, rapportini, lavori degli operai e scadenze dei prossimi ${DEADLINE_HORIZON_DAYS} giorni. I numeri sono calcolati sui dati registrati in questo momento.`,
    );
    const pending = db.materialRequests.filter((r) => r.status === "in_attesa").length;
    const reports = db.dailyReports.filter((r) => r.status === "inviato" || r.status === "da_revisionare").length;
    const work = visibleWorkEntries(db, user, ctx.sites).filter((e) => e.status === "da_verificare").length;
    a.kpis = [
      { label: "Cantieri attivi", value: String(liveSites.filter((s) => s.status === "attivo" || s.status === "in_ritardo").length) },
      { label: "Richieste in attesa", value: String(pending), tone: pending ? "warning" : undefined },
      { label: "Rapportini da verificare", value: String(reports), tone: reports ? "warning" : undefined },
      { label: "Lavori da verificare", value: String(work), tone: work ? "warning" : undefined },
    ];
    a.suggestions = suggestions;
    return a;
  }

  if (ctx.role === "capocantiere") {
    const sites = scopedSites(ctx);
    const a = base(
      null,
      "welcome",
      `${greeting}, ${first}`,
      sites.length
        ? `Consulto i cantieri assegnati a te (${sites.map((s) => s.name).join(", ")}): attività, richieste di materiale, magazzino, rapportini, lavori dei tuoi operai e scadenze. I dati economici non sono disponibili con il tuo ruolo.`
        : "Non hai cantieri assegnati: potrò risponderti quando il titolare te ne assegnerà uno.",
    );
    const today = scopedActivities(ctx).filter((x) => isToday(ctx, x)).length;
    const work = visibleWorkEntries(db, user, ctx.sites).filter((e) => e.status === "da_verificare").length;
    const pending = db.materialRequests.filter((r) => r.status === "in_attesa" && inScope(ctx, r.siteId)).length;
    a.kpis = [
      { label: "Lavorazioni di oggi", value: String(today) },
      { label: "Lavori da verificare", value: String(work), tone: work ? "warning" : undefined },
      { label: "Richieste in attesa", value: String(pending) },
    ];
    a.suggestions = suggestions;
    return a;
  }

  const mine = scopedActivities(ctx);
  const a = base(
    null,
    "welcome",
    `${greeting}, ${first}`,
    "Ti aiuto a vedere le tue attività di oggi, quelle in ritardo, le tue prossime scadenze e i lavori che hai registrato. Non vedo i dati dei colleghi né quelli generali dell'impresa.",
  );
  const open = mine.filter((x) => x.status !== "completata").length;
  const late = mine.filter((x) => isOverdue(ctx, x)).length;
  const toFix = db.workEntries.filter((e) => e.authorId === user.id && e.status === "da_correggere").length;
  a.kpis = [
    { label: "Attività aperte", value: String(open) },
    { label: "In ritardo", value: String(late), tone: late ? "danger" : undefined },
    { label: "Lavori da correggere", value: String(toFix), tone: toFix ? "warning" : undefined },
  ];
  a.suggestions = suggestions;
  return a;
}
