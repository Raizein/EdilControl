"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AlertTriangle, Bell, Building2, ClipboardList, LayoutDashboard, ListChecks, Package, PackagePlus } from "lucide-react";
import { toast } from "sonner";
import { appStore } from "@/store/app-store";
import { useAppState, useCurrentUser, usePermission } from "@/store/hooks";
import { ROLE_LABELS } from "@/config/labels";
import { isAuthEnabled } from "@/config/env";
import type { DemoUser } from "@/types/domain";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { Header } from "./header";
import { SidebarNav } from "./sidebar-nav";

function DemoBanner() {
  const user = useCurrentUser();
  if (isAuthEnabled) {
    // Accesso reale, ma i dati non arrivano ancora da Supabase (adattatore non collegato).
    return (
      <div className="flex items-center justify-center gap-2 bg-amber px-3 py-1 text-center text-[0.7rem] font-semibold tracking-wide text-navy uppercase">
        <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
        <span>Dati di prova locali</span>
        <span className="hidden font-medium normal-case sm:inline">· archivio Supabase non ancora collegato: non inserire dati reali</span>
      </div>
    );
  }
  return (
    <div className="flex items-center justify-center gap-2 bg-amber px-3 py-1 text-center text-[0.7rem] font-semibold tracking-wide text-navy uppercase">
      <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
      <span>Modalità demo — dati dimostrativi</span>
      <span className="hidden font-medium normal-case sm:inline">· Ruolo simulato: {ROLE_LABELS[user.role]}</span>
      <Link href="/impostazioni#dati-demo" className="font-medium normal-case underline underline-offset-2 hover:text-navy-2">
        Ripristina dati demo
      </Link>
    </div>
  );
}

function MobileNav() {
  const pathname = usePathname();
  const can = usePermission();
  const items = [
    { href: "/dashboard", label: "Home", icon: LayoutDashboard, show: true },
    { href: "/cantieri", label: "Cantieri", icon: Building2, show: true },
    { href: "/rapportini", label: "Rapportini", icon: ClipboardList, show: can("reports.create") },
    { href: "/attivita", label: "Attività", icon: ListChecks, show: !can("reports.create") },
    { href: "/magazzino", label: "Magazzino", icon: Package, show: can("inventory.view") },
    { href: "/richieste", label: "Richieste", icon: PackagePlus, show: can("requests.view") && !can("inventory.manage") },
    { href: "/notifiche", label: "Avvisi", icon: Bell, show: !can("inventory.view") },
  ].filter((i) => i.show).slice(0, 5);

  return (
    <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t bg-white lg:hidden" aria-label="Navigazione rapida">
      <ul className="grid" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((i) => {
          const active = pathname === i.href || pathname.startsWith(`${i.href}/`);
          return (
            <li key={i.href}>
              <Link
                href={i.href}
                className={cn("flex h-14 flex-col items-center justify-center gap-0.5 text-[0.68rem] font-medium", active ? "text-navy" : "text-muted-foreground")}
                aria-current={active ? "page" : undefined}
              >
                <i.icon className={cn("size-5", active && "text-amber")} aria-hidden />
                {i.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function LoadingShell() {
  return (
    <div className="flex min-h-dvh">
      <div className="hidden w-64 shrink-0 bg-sidebar lg:block" />
      <div className="flex-1">
        <div className="h-6 bg-amber" />
        <div className="h-16 border-b bg-white" />
        <div className="space-y-4 p-6" aria-busy="true" aria-label="Caricamento dati">
          <Skeleton className="h-8 w-64" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-28" />
            ))}
          </div>
          <Skeleton className="h-72" />
        </div>
      </div>
    </div>
  );
}

/**
 * Struttura dell'applicazione. I dati sono caricati nel browser (modalità demo):
 * finché non sono pronti viene mostrato uno scheletro di caricamento.
 *
 * `authUser` è il profilo dell'utente autenticato, letto sul server dal layout
 * quando l'autenticazione reale è attiva; nella demo è assente.
 */
export function AppShell({ children, authUser = null }: { children: React.ReactNode; authUser?: DemoUser | null }) {
  const state = useAppState();
  const authKey = authUser ? JSON.stringify(authUser) : null;

  useEffect(() => {
    void appStore.init(authKey ? (JSON.parse(authKey) as DemoUser) : null);
  }, [authKey]);

  useEffect(() => {
    // Esito del cambio password (redirect da /aggiorna-password).
    const url = new URL(window.location.href);
    if (url.searchParams.get("password") === "aggiornata") {
      toast.success("Password aggiornata.");
      url.searchParams.delete("password");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
  }, []);

  useEffect(() => {
    if (state.notice) {
      toast.info(state.notice, { duration: 8000 });
      appStore.dismissNotice();
    }
  }, [state.notice]);

  if (state.status === "error") {
    return (
      <div className="mx-auto mt-20 max-w-md rounded-lg border bg-card p-6 text-center">
        <h1 className="text-base font-semibold text-navy">Impossibile avviare la demo</h1>
        <p className="mt-2 text-sm text-muted-foreground">{state.error}. Verifica che il browser consenta l&apos;archiviazione locale (localStorage).</p>
      </div>
    );
  }
  if (state.status !== "ready" || !state.db) return <LoadingShell />;

  return (
    <div className="flex min-h-dvh">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">
        <SidebarNav />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <DemoBanner />
        <Header />
        <main id="contenuto" className="mx-auto w-full max-w-[1440px] flex-1 px-3 pt-4 pb-24 md:px-6 md:pt-6 lg:pb-10">
          {children}
        </main>
      </div>
      <MobileNav />
    </div>
  );
}
