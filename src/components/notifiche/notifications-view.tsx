"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BellOff, CheckCheck, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { ALL, FilterBar, FilterSelect } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { useActions, useCurrentUser, useDb, useVisibleSiteIds } from "@/store/hooks";
import { visibleNotifications } from "@/lib/domain/metrics";
import { markNotificationsRead } from "@/features/misc/service";
import { NOTIFICATION_TYPE } from "@/config/labels";
import { formatDateTime, formatRelative } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { AppNotification, NotificationType } from "@/types/domain";

export function NotificationsView() {
  const db = useDb();
  const user = useCurrentUser();
  const siteIds = useVisibleSiteIds();
  const router = useRouter();
  const { run } = useActions();
  const now = useMemo(() => new Date(), []);

  const [show, setShow] = useState<"unread" | "all">("all");
  const [type, setType] = useState(ALL);

  const all = useMemo(() => visibleNotifications(db, user, siteIds), [db, user, siteIds]);
  const isUnread = (n: AppNotification) => !n.readBy.includes(user.id);
  const unread = all.filter(isUnread);
  const types = [...new Set(all.map((n) => n.type))].map((t) => ({ value: t, label: NOTIFICATION_TYPE[t].label }));

  const rows = all.filter((n) => (show === "all" || isUnread(n)) && (type === ALL || n.type === type));

  const markRead = (ids: string[], success?: string) => {
    if (!ids.length) return;
    run(markNotificationsRead, { ids }, { success, silent: !success });
  };

  const open = (n: AppNotification) => {
    if (isUnread(n)) markRead([n.id]);
    router.push(n.href);
  };

  return (
    <>
      <PageHeader
        title="Notifiche"
        description="Generate automaticamente da rapportini, richieste, scorte, scadenze e segnalazioni."
        actions={
          <Button variant="outline" onClick={() => markRead(unread.map((n) => n.id), "Tutte le notifiche segnate come lette")} disabled={unread.length === 0}>
            <CheckCheck /> Segna tutte<span className="max-sm:hidden"> come lette</span>
          </Button>
        }
      />
      <FilterBar summary={`${unread.length} da leggere su ${all.length}`}>
        <div className="flex h-11 rounded-lg border bg-surface-subtle p-0.5 md:h-9" role="group" aria-label="Mostra">
          {(
            [
              ["all", "Tutte"],
              ["unread", `Da leggere${unread.length ? ` (${unread.length})` : ""}`],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={show === value}
              onClick={() => setShow(value)}
              className={cn(
                "flex-1 rounded-md px-3 text-sm font-medium whitespace-nowrap text-muted-foreground-strong outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-none",
                show === value ? "bg-card text-navy shadow-xs ring-1 ring-border" : "hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <FilterSelect label="Tipo" value={type} onChange={setType} options={types} allLabel="Tutti i tipi" />
      </FilterBar>

      <div className="rounded-lg border bg-card shadow-xs">
        {rows.length === 0 ? (
          <EmptyState icon={BellOff} title={show === "unread" ? "Nessuna notifica da leggere" : "Nessuna notifica"} description="Le notifiche compaiono quando succede qualcosa che ti riguarda." />
        ) : (
          <ul className="divide-y">
            {rows.map((n) => {
              const unreadItem = isUnread(n);
              const siteName = n.siteId ? db.sites.find((s) => s.id === n.siteId)?.name : null;
              return (
                <li key={n.id} className={cn("flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-start md:px-5", unreadItem && "bg-info-soft/40")}>
                  <span className={cn("mt-1.5 hidden size-2 shrink-0 rounded-full sm:block", unreadItem ? "bg-info" : "bg-transparent")} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge def={NOTIFICATION_TYPE[n.type as NotificationType]} />
                      {unreadItem && <span className="text-xs font-semibold text-info uppercase">Nuova</span>}
                      <span className="text-xs text-muted-foreground" title={formatDateTime(n.createdAt)}>{formatRelative(n.createdAt, now)}</span>
                    </div>
                    <p className={cn("mt-1 text-sm", unreadItem ? "font-semibold" : "font-medium")}>{n.title}</p>
                    {n.message && <p className="text-sm text-muted-foreground">{n.message}</p>}
                    {siteName && <p className="mt-0.5 text-xs text-muted-foreground">Cantiere: {siteName}</p>}
                  </div>
                  <div className="flex shrink-0 gap-2 max-sm:*:flex-1">
                    {unreadItem && (
                      <Button variant="ghost" size="sm" onClick={() => markRead([n.id])}>Segna come letta</Button>
                    )}
                    <Button variant="outline" size="sm" onClick={() => open(n)}>
                      Apri <ArrowRight />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Nella demo le notifiche restano nell&apos;applicazione: non vengono inviate email, SMS o notifiche push.
      </p>
    </>
  );
}
