"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarClock, Columns3, List, MoreVertical, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, SearchInput } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ProgressBar } from "@/components/shared/misc";
import { ActivityFormDialog } from "./activity-form-dialog";
import { ActivityProgressDialog } from "./activity-progress-dialog";
import { ActivityActions } from "@/components/cantieri/site-panels";
import { useActions, useCurrentUser, useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { updateActivityProgress } from "@/features/activities/service";
import { ACTIVITY_STATUS, PRIORITY } from "@/config/labels";
import { employeeName } from "@/lib/domain/core";
import { isPastDate } from "@/lib/utils/dates";
import { formatDate, formatNumber } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { Activity, ActivityStatus, Priority } from "@/types/domain";

const COLUMNS: ActivityStatus[] = ["da_iniziare", "in_corso", "bloccata", "completata"];
const PRIORITY_ORDER: Priority[] = ["urgente", "alta", "media", "bassa"];

export function ActivitiesBoard() {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const visible = useVisibleSiteIds();
  const { run } = useActions();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const now = useMemo(() => new Date(), []);

  const view = params.get("vista") === "kanban" ? "kanban" : "elenco";
  const setView = (v: string) => {
    const next = new URLSearchParams(params.toString());
    if (v === "elenco") next.delete("vista");
    else next.set("vista", v);
    router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
  };

  const isWorker = user.role === "operaio";
  // Link diretto da una notifica: /attivita?attivita=<id>
  const linked = db.activities.find((a) => a.id === params.get("attivita"));
  const [q, setQ] = useState(linked?.title ?? "");
  const [site, setSite] = useState(linked?.siteId ?? params.get("cantiere") ?? ALL);
  const [status, setStatus] = useState(params.get("stato") ?? ALL);
  const [assignee, setAssignee] = useState(isWorker && user.employeeId ? user.employeeId : ALL);
  const [priority, setPriority] = useState(ALL);
  const [onlyOverdue, setOnlyOverdue] = useState(params.get("scadute") === "1");
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<ActivityStatus | null>(null);
  /** Esito dell'ultimo spostamento, letto dai lettori di schermo (aria-live). */
  const [moveNotice, setMoveNotice] = useState("");

  const scoped = db.activities.filter((a) => !visible || visible.has(a.siteId));
  const siteName = (id: string) => db.sites.find((s) => s.id === id)?.name ?? "—";
  const isOverdue = (a: Activity) => a.status !== "completata" && isPastDate(a.dueDate, now);
  const canMove = (a: Activity) => can("activities.update") && (!isWorker || a.assigneeId === user.employeeId);

  const rows = scoped.filter((a) => {
    if (site !== ALL && a.siteId !== site) return false;
    if (status !== ALL && view === "elenco" && a.status !== status) return false;
    if (assignee !== ALL && a.assigneeId !== assignee) return false;
    if (priority !== ALL && a.priority !== priority) return false;
    if (onlyOverdue && !isOverdue(a)) return false;
    if (q && !`${a.title} ${a.category} ${a.description}`.toLowerCase().includes(q.toLowerCase())) return false;
    return true;
  });

  /** Sposta un'attività di colonna. Restituisce `true` solo se il salvataggio è riuscito. */
  const move = (a: Activity, to: ActivityStatus): boolean => {
    if (a.status === to) return false;
    if (!canMove(a)) {
      setMoveNotice(`Non puoi spostare "${a.title}".`);
      return false;
    }
    // Riaprire un'attività al 100% senza abbassarne la percentuale la farebbe tornare subito "completata".
    const progress = to === "completata" ? 100 : to === "da_iniziare" ? 0 : to === "in_corso" ? Math.min(a.progress, 95) : a.progress;
    const res = run(updateActivityProgress, { id: a.id, status: to, progress }, {
      success: `"${a.title}" spostata in ${ACTIVITY_STATUS[to].label} (${progress}%)`,
    });
    // In caso di errore il messaggio è già mostrato e la scheda resta nella colonna di partenza (store invariato).
    setMoveNotice(res.ok ? `"${a.title}" spostata in ${ACTIVITY_STATUS[to].label}.` : `Spostamento non riuscito: ${res.error}`);
    return res.ok;
  };

  const sites = [...new Set(scoped.map((a) => a.siteId))].map((id) => ({ value: id, label: siteName(id) }));
  const people = [...new Set(scoped.map((a) => a.assigneeId).filter(Boolean) as string[])].map((id) => ({ value: id, label: employeeName(db, id) }));

  const columns: Column<Activity>[] = [
    {
      key: "title",
      header: "Attività",
      sortValue: (a) => a.title,
      cell: (a) => (
        <div className="min-w-0">
          <p className="font-medium">{a.title}</p>
          <p className="text-xs text-muted-foreground">{a.category} · <Link href={`/cantieri/${a.siteId}?tab=attivita`} className="hover:underline" onClick={(e) => e.stopPropagation()}>{siteName(a.siteId)}</Link></p>
        </div>
      ),
    },
    { key: "assignee", header: "Responsabile", sortValue: (a) => (a.assigneeId ? employeeName(db, a.assigneeId) : "~"), cell: (a) => (a.assigneeId ? employeeName(db, a.assigneeId) : <span className="text-muted-foreground">Non assegnata</span>) },
    { key: "priority", header: "Priorità", sortValue: (a) => PRIORITY_ORDER.indexOf(a.priority), cell: (a) => <StatusBadge def={PRIORITY[a.priority]} dot={false} /> },
    { key: "due", header: "Scadenza", sortValue: (a) => a.dueDate, cell: (a) => <span className={cn("tabular", isOverdue(a) && "font-medium text-danger")}>{formatDate(a.dueDate)}{isOverdue(a) ? " · scaduta" : ""}</span> },
    { key: "hours", header: "Ore eff./prev.", align: "right", sortValue: (a) => a.actualHours, cell: (a) => <span className="tabular">{formatNumber(a.actualHours, 1)} / {formatNumber(a.plannedHours, 1)}</span> },
    {
      key: "progress",
      header: "Avanzamento",
      sortValue: (a) => a.progress,
      className: "w-44",
      cell: (a) => (
        <div className="flex items-center gap-2">
          <ProgressBar value={a.progress} tone={a.status === "bloccata" ? "danger" : a.status === "completata" ? "success" : "navy"} className="w-16" />
          <StatusBadge def={ACTIVITY_STATUS[a.status]} />
        </div>
      ),
    },
    { key: "actions", header: "", align: "right", cell: (a) => <ActivityActions activity={a} /> },
  ];

  return (
    <>
      <PageHeader
        title="Attività e lavorazioni"
        description={`${rows.length} attività${isWorker ? " · vista operaio: puoi aggiornare solo quelle assegnate a te" : ""}`}
        actions={
          <div className="flex gap-2">
            <div className="flex rounded-md border bg-white p-0.5" role="tablist" aria-label="Vista">
              <Button role="tab" aria-selected={view === "elenco"} size="sm" variant={view === "elenco" ? "default" : "ghost"} onClick={() => setView("elenco")}><List /> Elenco</Button>
              <Button role="tab" aria-selected={view === "kanban"} size="sm" variant={view === "kanban" ? "default" : "ghost"} onClick={() => setView("kanban")}><Columns3 /> Kanban</Button>
            </div>
            {can("activities.manage") && (
              <ActivityFormDialog defaultSiteId={site !== ALL ? site : null} trigger={<Button><Plus /> Nuova attività</Button>} />
            )}
          </div>
        }
      />
      <FilterBar>
        <SearchInput value={q} onChange={setQ} placeholder="Cerca attività…" className="sm:w-64" />
        {sites.length > 1 && <FilterSelect label="Cantiere" value={site} onChange={setSite} options={sites} allLabel="Tutti i cantieri" />}
        {view === "elenco" && (
          <FilterSelect label="Stato" value={status} onChange={setStatus} options={COLUMNS.map((s) => ({ value: s, label: ACTIVITY_STATUS[s].label }))} allLabel="Tutti gli stati" />
        )}
        <FilterSelect label="Responsabile" value={assignee} onChange={setAssignee} options={people} allLabel="Tutti" />
        <FilterSelect label="Priorità" value={priority} onChange={setPriority} options={PRIORITY_ORDER.map((p) => ({ value: p, label: PRIORITY[p].label }))} allLabel="Tutte le priorità" />
        <Button variant={onlyOverdue ? "default" : "outline"} onClick={() => setOnlyOverdue((v) => !v)} aria-pressed={onlyOverdue}>
          <CalendarClock /> Solo scadute
        </Button>
      </FilterBar>

      {view === "elenco" ? (
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(a) => a.id}
          initialSort={{ key: "due", dir: "asc" }}
          empty={<EmptyState title="Nessuna attività" description="Modifica i filtri o crea una nuova attività." />}
          mobileCard={(a) => (
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium">{a.title}</p>
                  <p className="text-xs text-muted-foreground">{siteName(a.siteId)} · {a.assigneeId ? employeeName(db, a.assigneeId) : "Non assegnata"}</p>
                </div>
                <StatusBadge def={ACTIVITY_STATUS[a.status]} />
              </div>
              <ProgressBar value={a.progress} tone={a.status === "bloccata" ? "danger" : "navy"} />
              <div className="flex items-center justify-between gap-2">
                <span className={cn("text-xs", isOverdue(a) ? "font-medium text-danger" : "text-muted-foreground")}>Scadenza {formatDate(a.dueDate)}</span>
                <ActivityActions activity={a} />
              </div>
            </div>
          )}
        />
      ) : (
        <div className="scrollbar-thin -mx-3 overflow-x-auto px-3 pb-2 md:mx-0 md:px-0">
          <p className="sr-only" aria-live="polite">{moveNotice}</p>
          <div className="grid min-w-[880px] grid-cols-4 gap-3">
            {COLUMNS.map((col) => {
              const items = rows
                .filter((a) => a.status === col)
                .sort((a, b) => PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority) || a.dueDate.localeCompare(b.dueDate));
              return (
                <section
                  key={col}
                  aria-label={ACTIVITY_STATUS[col].label}
                  onDragOver={(e) => {
                    if (!dragId) return;
                    e.preventDefault();
                    setDropTarget(col);
                  }}
                  onDragLeave={(e) => {
                    // Ignora il passaggio sopra le schede interne alla colonna.
                    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
                    setDropTarget((t) => (t === col ? null : t));
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const id = dragId ?? e.dataTransfer.getData("text/plain");
                    // Stato letto dal database corrente, non da una copia della scheda trascinata.
                    const a = db.activities.find((x) => x.id === id);
                    if (a) move(a, col);
                    setDragId(null);
                    setDropTarget(null);
                  }}
                  className={cn("flex min-h-64 flex-col rounded-lg border bg-muted/40 transition-colors", dropTarget === col && "border-navy bg-navy/[0.04]")}
                >
                  <header className="flex items-center justify-between border-b px-3 py-2">
                    <StatusBadge def={ACTIVITY_STATUS[col]} />
                    <span className="text-xs font-medium text-muted-foreground tabular">{items.length}</span>
                  </header>
                  <ul className="flex flex-1 flex-col gap-2 p-2">
                    {items.length === 0 && <li className="py-6 text-center text-xs text-muted-foreground">Nessuna attività</li>}
                    {items.map((a) => {
                      const movable = canMove(a);
                      return (
                        <li
                          key={a.id}
                          draggable={movable}
                          onDragStart={(e) => {
                            setDragId(a.id);
                            e.dataTransfer.effectAllowed = "move";
                            // Necessario in Firefox per avviare il trascinamento.
                            e.dataTransfer.setData("text/plain", a.id);
                          }}
                          onDragEnd={() => {
                            setDragId(null);
                            setDropTarget(null);
                          }}
                          className={cn("rounded-md border bg-card p-3 shadow-xs", movable && "cursor-grab active:cursor-grabbing", dragId === a.id && "opacity-50")}
                        >
                          <div className="flex items-start justify-between gap-1">
                            <p className="text-sm font-medium leading-snug">{a.title}</p>
                            {movable && (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon-sm" className="-mt-1 -mr-1 shrink-0" aria-label={`Azioni per ${a.title}`}><MoreVertical /></Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuLabel>Sposta in</DropdownMenuLabel>
                                  {COLUMNS.filter((c) => c !== a.status).map((c) => (
                                    <DropdownMenuItem key={c} onSelect={() => move(a, c)}>{ACTIVITY_STATUS[c].label}</DropdownMenuItem>
                                  ))}
                                  <DropdownMenuSeparator />
                                  <ActivityProgressDialog activity={a} trigger={<DropdownMenuItem onSelect={(e) => e.preventDefault()}>Aggiorna avanzamento e ore…</DropdownMenuItem>} />
                                  {can("activities.manage") && (
                                    <ActivityFormDialog activity={a} trigger={<DropdownMenuItem onSelect={(e) => e.preventDefault()}>Modifica…</DropdownMenuItem>} />
                                  )}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">{siteName(a.siteId)}</p>
                          <ProgressBar value={a.progress} className="mt-2" tone={a.status === "bloccata" ? "danger" : a.status === "completata" ? "success" : "navy"} />
                          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                            {a.priority !== "media" && a.priority !== "bassa" && <StatusBadge def={PRIORITY[a.priority]} dot={false} />}
                            <span className={cn(isOverdue(a) ? "font-medium text-danger" : "text-muted-foreground")}>{formatDate(a.dueDate, "dd/MM")}</span>
                            <span className="ml-auto truncate text-muted-foreground">{a.assigneeId ? employeeName(db, a.assigneeId) : "—"}</span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Trascina le schede tra le colonne oppure usa il menu della scheda per cambiare stato.</p>
        </div>
      )}
    </>
  );
}
