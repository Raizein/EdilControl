"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_GROUPS } from "@/config/navigation";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { useAppState, useCurrentUser } from "@/store/hooks";
import { visibleNotifications } from "@/lib/domain/metrics";
import { visibleSiteIds } from "@/lib/permissions";
import { BrandLogo } from "./brand";

export function useNavGroups() {
  const user = useCurrentUser();
  return NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((i) => !i.permission || can(user.role, i.permission)),
  })).filter((g) => g.items.length > 0);
}

export function useUnreadCount(): number {
  const { db } = useAppState();
  const user = useCurrentUser();
  if (!db) return 0;
  return visibleNotifications(db, user, visibleSiteIds(db, user)).filter((n) => !n.readBy.includes(user.id)).length;
}

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const groups = useNavGroups();
  const unread = useUnreadCount();
  const { db } = useAppState();

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-16 shrink-0 items-center border-b border-sidebar-border px-4">
        <Link href="/dashboard" onClick={onNavigate} aria-label="EDILCONTROL — Dashboard">
          <BrandLogo />
        </Link>
      </div>
      <nav className="scrollbar-thin flex-1 overflow-y-auto px-2.5 py-3" aria-label="Navigazione principale">
        {groups.map((g) => (
          <div key={g.label} className="mb-4">
            <p className="mb-1 px-2 text-[0.65rem] font-semibold tracking-[0.12em] text-sidebar-foreground/50 uppercase">{g.label}</p>
            <ul className="grid grid-cols-1 gap-0.5">
              {g.items.map((item) => {
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "relative flex h-9 items-center gap-2.5 rounded-md px-2 text-[0.84rem] font-medium transition-colors",
                        active ? "bg-sidebar-accent text-white" : "hover:bg-sidebar-accent/60 hover:text-white",
                      )}
                    >
                      {active && <span className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r bg-amber" aria-hidden />}
                      <Icon className={cn("size-4 shrink-0", active ? "text-amber" : "text-sidebar-foreground/70")} aria-hidden />
                      <span className="flex-1 truncate">{item.label}</span>
                      {item.href === "/notifiche" && unread > 0 && (
                        <span className="rounded bg-amber px-1.5 text-[0.7rem] font-semibold text-navy tabular">{unread}</span>
                      )}
                      {item.planned && <span className="rounded border border-sidebar-foreground/30 px-1 text-[0.6rem] tracking-wide uppercase">In arrivo</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-sidebar-border px-4 py-3 text-[0.7rem] leading-relaxed text-sidebar-foreground/60">
        <p className="font-medium text-sidebar-foreground/90">{db?.organization.name}</p>
        <p>Ambiente dimostrativo · dati fittizi</p>
      </div>
    </div>
  );
}
