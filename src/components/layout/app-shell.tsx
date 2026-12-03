"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { appStore } from "@/store/app-store";
import { useAppState, useCurrentUser } from "@/store/hooks";
import { ROLE_LABELS } from "@/config/labels";
import { isAuthEnabled } from "@/config/env";
import type { DemoUser } from "@/types/domain";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { Header } from "./header";
import { SidebarNav, isActivePath, useMobileNav, useNavCounters } from "./sidebar-nav";
import { DemoTour } from "./demo-tour";

function DemoBanner() {
  const user = useCurrentUser();
  if (isAuthEnabled) {
    // Accesso reale, ma i dati non arrivano ancora da Supabase (adattatore non collegato).
    return (
      <div className="flex items-center justify-center gap-2 bg-amber px-3 py-1 text-center text-xs font-semibold tracking-wide text-navy uppercase">
        <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
        <span>Dati di prova locali</span>
        <span className="hidden font-medium normal-case sm:inline">· archivio Supabase non ancora collegato: non inserire dati reali</span>
      </div>
    );
  }
  return (
    <div className="flex items-center justify-center gap-2 bg-amber px-3 py-1 text-center text-xs font-semibold tracking-wide text-navy uppercase">
      <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
      <span>Modalità demo — dati dimostrativi</span>
      <span className="hidden font-medium normal-case sm:inline">· Ruolo simulato: {ROLE_LABELS[user.role]}</span>
      <DemoTour />
    </div>
  );
}

/**
 * Bottom navigation per ruolo (mobile e app installata): massimo cinque voci con etichetta,
 * altezza 64px, rispetta la safe area inferiore. "Altro" apre il menu completo.
 */
function MobileNav({ onOpenMenu }: { onOpenMenu: () => void }) {
  const pathname = usePathname();
  const items = useMobileNav();
  const counters = useNavCounters();
  const matches = items.flatMap((i) => (i.kind === "link" ? [i.match] : []));

  return (
    <nav className="pb-safe px-safe fixed inset-x-0 bottom-0 z-30 border-t bg-white lg:hidden" aria-label="Navigazione rapida">
      <ul className="grid h-[var(--mobile-nav-h)]" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((i) => {
          const Icon = i.icon;
          const base =
            "relative flex h-full w-full flex-col items-center justify-center gap-1 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
          if (i.kind === "menu") {
            return (
              <li key="menu">
                <button type="button" onClick={onOpenMenu} className={cn(base, "font-medium text-muted-foreground")} aria-haspopup="dialog">
                  <Icon className="size-5" aria-hidden />
                  {i.label}
                </button>
              </li>
            );
          }
          const active = isActivePath(pathname, i.match, matches);
          return (
            <li key={i.href}>
              <Link href={i.href} className={cn(base, active ? "font-semibold text-navy" : "font-medium text-muted-foreground")} aria-current={active ? "page" : undefined}>
                {active && <span className="absolute inset-x-5 top-0 h-[3px] rounded-b bg-amber" aria-hidden />}
                <span className="relative">
                  <Icon className="size-5" aria-hidden strokeWidth={active ? 2.25 : 2} />
                  {i.counter && counters[i.counter] > 0 && (
                    <span className="tabular absolute -top-1.5 -right-2.5 min-w-4 rounded-full bg-amber px-1 text-center text-[0.6875rem] leading-4 font-semibold text-navy">
                      {counters[i.counter]}
                    </span>
                  )}
                </span>
                {i.label}
                {i.counter && counters[i.counter] > 0 && <span className="sr-only">: {counters[i.counter]} {i.counter === "work-pending" ? "da verificare" : "da correggere"}</span>}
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
  const [menuOpen, setMenuOpen] = useState(false);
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
      <a
        href="#contenuto"
        className="sr-only z-50 rounded-md bg-navy px-4 py-2 text-sm font-medium text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:outline-2 focus:outline-amber"
      >
        Vai al contenuto
      </a>
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">
        <SidebarNav />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        {/* Banner demo e testata restano visibili anche nell'app installata (safe area superiore). */}
        <div className="pt-safe px-safe sticky top-0 z-30 bg-white">
          <DemoBanner />
          <Header menuOpen={menuOpen} onMenuOpenChange={setMenuOpen} />
        </div>
        <main
          id="contenuto"
          tabIndex={-1}
          className="pb-mobile-nav mx-auto w-full max-w-[1440px] flex-1 px-3 pt-4 outline-none md:px-6 md:pt-6 lg:pb-10"
        >
          {children}
        </main>
      </div>
      <MobileNav onOpenMenu={() => setMenuOpen(true)} />
    </div>
  );
}
