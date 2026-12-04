"use client";

import { useMemo } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardPen } from "lucide-react";
import { MOBILE_NAV, NAV_GROUPS, type MobileNavItem, type NavItem } from "@/config/navigation";
import { can, visibleSiteIds } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { useAppState, useCurrentUser, useVisibleSiteIds } from "@/store/hooks";
import { visibleNotifications } from "@/lib/domain/metrics";
import { ROLE_LABELS } from "@/config/labels";
import { visibleWorkEntries } from "@/features/worker/service";
import type { AppRole, ID } from "@/types/domain";
import { BrandLogo } from "./brand";

export interface ResolvedNavItem extends NavItem {
  /** Prefisso usato per evidenziare la voce attiva. */
  match: string;
}

type Counter = NonNullable<NavItem["counter"]>;

const COUNTER_LABEL: Record<Counter, string> = {
  "work-pending": "da verificare",
  "work-to-fix": "da correggere",
  unread: "non lette",
};

function resolveItem(item: NavItem, role: AppRole, siteIds: Set<ID> | null): ResolvedNavItem {
  const label = item.labelFor?.[role] ?? item.label;
  if (item.dynamic === "my-site" && siteIds && siteIds.size === 1) {
    const [only] = [...siteIds];
    return { ...item, label, href: `/cantieri/${only}`, match: "/cantieri" };
  }
  return { ...item, label, match: item.href };
}

function visibleItem(item: { permission?: NavItem["permission"]; roles?: AppRole[] }, role: AppRole) {
  return (!item.permission || can(role, item.permission)) && (!item.roles || item.roles.includes(role));
}

/** Gruppi del menu visibili al ruolo corrente, con etichette e destinazioni risolte. */
export function useNavGroups() {
  const user = useCurrentUser();
  const siteIds = useVisibleSiteIds();
  return useMemo(
    () =>
      NAV_GROUPS.filter((g) => !g.roles || g.roles.includes(user.role))
        .map((g) => ({
          label: g.labelFor?.[user.role] ?? g.label,
          items: g.items.filter((i) => visibleItem(i, user.role)).map((i) => resolveItem(i, user.role, siteIds)),
        }))
        .filter((g) => g.items.length > 0),
    [user.role, siteIds],
  );
}

export type ResolvedMobileItem = (ResolvedNavItem & { kind: "link" }) | { kind: "menu"; label: string; icon: MobileNavItem["icon"] };

/** Voci della bottom navigation per il ruolo corrente (massimo cinque). */
export function useMobileNav(): ResolvedMobileItem[] {
  const user = useCurrentUser();
  const siteIds = useVisibleSiteIds();
  return useMemo(
    () =>
      MOBILE_NAV[user.role]
        .filter((i) => i.kind === "menu" || visibleItem(i, user.role))
        .map((i): ResolvedMobileItem => (i.kind === "menu" ? i : { ...resolveItem(i, user.role, siteIds), kind: "link" }))
        .slice(0, 5),
    [user.role, siteIds],
  );
}

/**
 * Voce attiva: il percorso coincide o è una sotto-pagina, e nessun'altra voce
 * più specifica corrisponde (es. "Gestione utenti" dentro "Impostazioni").
 */
export function isActivePath(pathname: string, match: string, all: string[]): boolean {
  const hit = (m: string) => pathname === m || pathname.startsWith(`${m}/`);
  if (!hit(match)) return false;
  return !all.some((m) => m.length > match.length && m.startsWith(match) && hit(m));
}

/**
 * Contatori della navigazione (calcolati una volta per stato del database):
 * lavori da verificare (staff), da correggere (operaio), notifiche non lette.
 */
export function useNavCounters(): Record<Counter, number> {
  const { db } = useAppState();
  const user = useCurrentUser();
  return useMemo(() => {
    if (!db) return { "work-pending": 0, "work-to-fix": 0, unread: 0 };
    const siteIds = visibleSiteIds(db, user);
    const entries = visibleWorkEntries(db, user, siteIds);
    return {
      "work-pending": entries.filter((w) => w.status === "da_verificare").length,
      "work-to-fix": entries.filter((w) => w.status === "da_correggere").length,
      unread: visibleNotifications(db, user, siteIds).filter((n) => !n.readBy.includes(user.id)).length,
    };
  }, [db, user]);
}

export function useUnreadCount(): number {
  return useNavCounters().unread;
}

/** Pallino numerico accanto alle voci di menu (testo ≥ 12px, contrasto navy su ambra 6,3:1). */
export function NavCount({ value, counter, className }: { value: number; counter: Counter; className?: string }) {
  if (value <= 0) return null;
  return (
    <span className={cn("tabular inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber px-1.5 text-xs leading-none font-semibold text-navy", className)}>
      {value > 99 ? "99+" : value}
      <span className="sr-only"> {COUNTER_LABEL[counter]}</span>
    </span>
  );
}

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const groups = useNavGroups();
  const user = useCurrentUser();
  const { db } = useAppState();
  const counters = useNavCounters();
  const allMatches = groups.flatMap((g) => g.items.map((i) => i.match));
  const showRegister = user.role === "operaio" && can(user.role, "activities.update");

  return (
    <div className="pt-safe flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-14 shrink-0 items-center border-b border-sidebar-border px-4 md:h-16">
        <Link
          href="/dashboard"
          onClick={onNavigate}
          aria-label="EDILCONTROL — Home"
          className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"
        >
          <BrandLogo />
        </Link>
      </div>
      {showRegister && (
        <div className="border-b border-sidebar-border px-3 py-3">
          <Link
            href="/lavoro"
            onClick={onNavigate}
            aria-current={pathname === "/lavoro" ? "page" : undefined}
            className="flex h-11 items-center justify-center gap-2 rounded-md bg-amber text-sm font-semibold text-navy outline-none hover:bg-[color-mix(in_oklch,var(--amber),white_12%)] focus-visible:ring-2 focus-visible:ring-white"
          >
            <ClipboardPen className="size-4" aria-hidden />
            Registra lavoro
          </Link>
        </div>
      )}
      <nav className="scrollbar-thin flex-1 overflow-y-auto px-2.5 py-3" aria-label="Navigazione principale">
        {groups.map((g, gi) => (
          <div key={g.label} className={cn("pb-2", gi > 0 && "mt-1 border-t border-sidebar-border/70 pt-3")}>
            <p className="eyebrow mb-1 px-2.5 text-sidebar-foreground/70">{g.label}</p>
            <ul className="grid grid-cols-1 gap-0.5">
              {g.items.map((item) => {
                const active = isActivePath(pathname, item.match, allMatches);
                const Icon = item.icon;
                return (
                  <li key={`${item.href}-${item.label}`}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "relative flex h-11 items-center gap-3 rounded-md px-2.5 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-amber motion-reduce:transition-none lg:h-9",
                        active ? "bg-sidebar-accent text-white" : "hover:bg-sidebar-accent/60 hover:text-white",
                      )}
                    >
                      {active && <span className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r bg-amber" aria-hidden />}
                      <Icon className={cn("size-4 shrink-0", active ? "text-amber" : "text-sidebar-foreground/80")} aria-hidden />
                      <span className="flex-1 truncate">{item.label}</span>
                      {item.counter && <NavCount value={counters[item.counter]} counter={item.counter} />}
                      {item.planned && (
                        <span className="rounded border border-sidebar-foreground/40 px-1 text-xs tracking-wide text-sidebar-foreground/90 uppercase">
                          In arrivo
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="pb-safe border-t border-sidebar-border px-4 py-3 text-xs leading-relaxed text-sidebar-foreground/80">
        <p className="truncate font-medium text-sidebar-foreground">{db?.organization.name}</p>
        <p>{ROLE_LABELS[user.role]} · ambiente dimostrativo</p>
      </div>
    </div>
  );
}
