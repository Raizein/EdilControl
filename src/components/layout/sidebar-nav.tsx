"use client";

import { useMemo } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2, ClipboardPen } from "lucide-react";
import { MOBILE_NAV, NAV_GROUPS, type MobileNavItem, type NavItem } from "@/config/navigation";
import { can, visibleSiteIds } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { useAppState, useCurrentUser, useVisibleSiteIds } from "@/store/hooks";
import { visibleNotifications } from "@/lib/domain/metrics";
import { ROLE_LABELS } from "@/config/labels";
import { visibleWorkEntries } from "@/features/worker/service";
import type { AppRole, ID } from "@/types/domain";
import { BrandLogo } from "./brand";
import { brand } from "@/config/brand";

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

/**
 * Menu laterale (desktop fisso, drawer su mobile). Gruppi separati dallo spazio e da un'etichetta,
 * voci compatte da desktop (32px) e comode nel drawer (44px), voce attiva con barra ambra.
 * La barra di scorrimento compare solo al passaggio del mouse o con il focus nel menu.
 */
export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const groups = useNavGroups();
  const user = useCurrentUser();
  const { db } = useAppState();
  const counters = useNavCounters();
  const allMatches = groups.flatMap((g) => g.items.map((i) => i.match));
  const showRegister = user.role === "operaio" && can(user.role, "activities.update");
  const orgName = db?.organization.name;

  return (
    <div className="pt-safe flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-14 shrink-0 items-center px-4 md:h-16">
        <Link
          href="/dashboard"
          onClick={onNavigate}
          aria-label={`${brand.name}${brand.tagline ? ` ${brand.tagline}` : ""} — Home`}
          className="-mx-1 rounded-md px-1 py-1 outline-none focus-visible:ring-2 focus-visible:ring-amber"
        >
          <BrandLogo />
        </Link>
      </div>
      {showRegister && (
        <div className="px-3 pt-1 pb-3">
          <Link
            href="/lavoro"
            onClick={onNavigate}
            aria-current={pathname === "/lavoro" ? "page" : undefined}
            className="flex h-11 items-center justify-center gap-2 rounded-md bg-amber text-sm font-semibold text-navy shadow-xs outline-none hover:bg-[color-mix(in_oklch,var(--amber),white_12%)] focus-visible:ring-2 focus-visible:ring-white lg:h-10"
          >
            <ClipboardPen className="size-4" aria-hidden />
            Registra lavoro
          </Link>
        </div>
      )}
      <nav className="scrollbar-sidebar flex-1 overflow-y-auto overscroll-contain px-3 pt-2 pb-4" aria-label="Navigazione principale">
        {groups.map((g, gi) => (
          <div key={g.label} className={cn(gi > 0 && "mt-5")}>
            <p className="eyebrow mb-1 px-2.5 text-sidebar-muted">{g.label}</p>
            <ul className="grid grid-cols-1 gap-px">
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
                        "group/nav relative flex h-11 items-center gap-3 rounded-md px-2.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-amber motion-reduce:transition-none lg:h-8 lg:gap-2.5 lg:text-[0.8125rem]",
                        active ? "bg-sidebar-accent font-semibold text-white" : "font-medium hover:bg-white/[0.06] hover:text-white",
                      )}
                    >
                      {active && <span className="absolute top-1.5 bottom-1.5 -left-3 w-[3px] rounded-r bg-amber" aria-hidden />}
                      <Icon
                        className={cn("size-[1.125rem] shrink-0 lg:size-4", active ? "text-amber" : "text-sidebar-muted group-hover/nav:text-sidebar-foreground")}
                        strokeWidth={active ? 2.25 : 1.85}
                        aria-hidden
                      />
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
      <div className="pb-safe shrink-0 border-t border-sidebar-border">
        <div className="flex items-center gap-3 px-4 py-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-sidebar-accent text-sidebar-foreground ring-1 ring-white/10" aria-hidden>
            <Building2 className="size-4" strokeWidth={1.85} />
          </span>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-[0.8125rem] font-medium text-white">{orgName}</p>
            <p className="mt-0.5 truncate text-xs text-sidebar-muted">{ROLE_LABELS[user.role]}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
