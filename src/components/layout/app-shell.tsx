"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FlaskConical } from "lucide-react";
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
import { LegacyDataScreen, ReadOnlyBanner, RemoteLoadError } from "./remote-data";

/**
 * Striscia informativa sopra la testata: dichiara che i dati sono dimostrativi (o locali)
 * senza occupare la parte fissa dello schermo. Tono tenue, testo ambra scuro (4,8:1).
 */
function DemoBanner() {
  const user = useCurrentUser();
  const base =
    "mx-auto flex min-h-8 w-full max-w-content flex-wrap items-center justify-center gap-x-2 gap-y-0.5 px-3 py-1 text-center text-xs font-medium text-amber-ink md:justify-start md:px-6 md:text-left lg:px-8";
  // Accesso reale: dati dal database aziendale; si registrano solo magazzino e rapportini.
  if (isAuthEnabled) return <ReadOnlyBanner className={base} />;
  return (
    <div className={base} role="note">
      <FlaskConical className="size-3.5 shrink-0" aria-hidden />
      <span className="font-semibold">Demo · dati dimostrativi</span>
      <span className="hidden sm:inline">· ruolo simulato: {ROLE_LABELS[user.role]}</span>
      <span aria-hidden className="hidden sm:inline">·</span>
      <DemoTour />
    </div>
  );
}

/**
 * Bottom navigation per ruolo (mobile e app installata): massimo cinque voci con etichetta,
 * altezza 64px, safe area inferiore. "Altro" apre il menu completo. La voce `accent`
 * (es. "Registra" per l'operaio) è resa come pulsante principale.
 */
/** Box dell'icona: alto quanto la pastiglia di «Registra» (h-9), così tutte le etichette stanno sulla stessa linea. */
const ICON_BOX = "flex h-9 shrink-0 items-center justify-center";

function MobileNav({ onOpenMenu }: { onOpenMenu: () => void }) {
  const pathname = usePathname();
  const items = useMobileNav();
  const counters = useNavCounters();
  const matches = items.flatMap((i) => (i.kind === "link" ? [i.match] : []));

  return (
    <nav className="pb-safe px-safe fixed inset-x-0 bottom-0 z-30 border-t bg-card lg:hidden print:hidden" aria-label="Navigazione rapida">
      <ul className="grid h-[var(--mobile-nav-h)]" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((i) => {
          const Icon = i.icon;
          const base =
            "relative flex h-full w-full flex-col items-center justify-center gap-1 text-xs leading-none outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
          if (i.kind === "menu") {
            return (
              <li key="menu">
                <button type="button" onClick={onOpenMenu} className={cn(base, "font-medium text-muted-foreground active:bg-muted/60")} aria-haspopup="dialog">
                  <span className={ICON_BOX}>
                    <Icon className="size-[1.375rem]" aria-hidden />
                  </span>
                  {i.label}
                </button>
              </li>
            );
          }
          const active = isActivePath(pathname, i.match, matches);
          const count = i.counter ? counters[i.counter] : 0;
          if (i.accent) {
            return (
              <li key={i.href}>
                <Link href={i.href} className={cn(base, "font-semibold text-navy")} aria-current={active ? "page" : undefined}>
                  <span
                    className={cn(
                      "flex h-9 w-14 shrink-0 items-center justify-center rounded-lg bg-navy text-amber shadow-xs transition-colors active:bg-navy-2",
                      active && "ring-2 ring-amber ring-offset-2 ring-offset-card",
                    )}
                  >
                    <Icon className="size-5" aria-hidden strokeWidth={2.25} />
                  </span>
                  {i.label}
                </Link>
              </li>
            );
          }
          return (
            <li key={i.href}>
              <Link
                href={i.href}
                className={cn(base, active ? "font-semibold text-navy" : "font-medium text-muted-foreground active:bg-muted/60")}
                aria-current={active ? "page" : undefined}
              >
                {active && <span className="absolute inset-x-4 top-0 h-[3px] rounded-b bg-amber" aria-hidden />}
                <span className={cn(ICON_BOX, "relative")}>
                  <Icon className="size-[1.375rem]" aria-hidden strokeWidth={active ? 2.25 : 2} />
                  {count > 0 && (
                    <span className="tabular absolute -top-2 -right-3 flex h-5 min-w-5 items-center justify-center rounded-full bg-amber px-1 text-xs leading-none font-semibold text-navy ring-2 ring-card">
                      {count > 99 ? "99+" : count}
                    </span>
                  )}
                </span>
                <span className="max-w-full truncate px-0.5">{i.label}</span>
                {count > 0 && (
                  <span className="sr-only">
                    , {count} {i.counter === "work-pending" ? "da verificare" : i.counter === "work-to-fix" ? "da correggere" : "non lette"}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * Scheletro di caricamento con le stesse misure del layout reale (sidebar, banner, testata,
 * contenuto, bottom nav): nessun salto quando i dati locali sono pronti.
 */
function LoadingShell() {
  return (
    <div className="flex min-h-dvh">
      <div className="hidden w-60 shrink-0 bg-sidebar lg:block" />
      <div className="min-w-0 flex-1">
        <div className="h-14 border-b bg-card md:h-16" />
        <div className="h-8 border-b border-amber/25 bg-amber-soft/70" />
        <div className="mx-auto w-full max-w-content space-y-4 px-3 pt-4 md:px-6 md:pt-6 lg:px-8 lg:pt-7" role="status" aria-busy="true" aria-label="Caricamento dei dati in corso">
          <Skeleton className="h-7 w-56 md:h-8" />
          <Skeleton className="h-4 w-72 max-w-full" />
          <Skeleton className="h-36" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
        </div>
      </div>
      <div className="pb-safe fixed inset-x-0 bottom-0 h-[var(--mobile-nav-h)] border-t bg-card lg:hidden" />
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

  // Operazioni non ancora inviate: il browser chiede conferma prima di chiudere o ricaricare la pagina.
  // La coda resta comunque sul dispositivo e riparte alla riapertura.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const o = appStore.getOutboxState();
      if (o.pending + o.rejected === 0) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  useEffect(() => {
    if (state.notice) {
      toast.info(state.notice, { duration: 8000 });
      appStore.dismissNotice();
    }
  }, [state.notice]);

  if (state.status === "legacy") return <LegacyDataScreen />;
  if (state.status === "error" && state.mode === "supabase") return <RemoteLoadError error={state.error} />;
  if (state.status === "error") {
    return (
      <div role="alert" className="mx-auto mt-20 max-w-md rounded-lg border border-danger/30 bg-card p-6 text-center">
        <h1 className="text-base font-semibold text-navy">Impossibile caricare i dati</h1>
        <p className="mt-2 text-sm text-muted-foreground">{state.error?.replace(/\.$/, "")}. Il browser potrebbe bloccare il salvataggio dei dati (ad esempio in navigazione privata): usa una finestra normale e ricarica la pagina.</p>
      </div>
    );
  }
  if (state.status !== "ready" || !state.db) return <LoadingShell />;

  return (
    <div className="flex min-h-dvh">
      <a
        href="#contenuto"
        className="sr-only z-50 rounded-md bg-navy px-4 py-2 text-sm font-medium text-white focus:not-sr-only focus:fixed focus:top-[calc(0.75rem+env(safe-area-inset-top))] focus:left-3 focus:outline-2 focus:outline-amber"
      >
        Vai al contenuto
      </a>
      <div className="fixed inset-y-0 left-0 z-40 hidden w-60 lg:block print:hidden">
        <SidebarNav />
      </div>
      <div className="flex min-w-0 flex-1 flex-col lg:pl-60 print:pl-0">
        {/* Testata fissa (safe area superiore nell'app installata); la striscia demo sotto scorre via. */}
        <div className="pt-safe px-safe sticky top-0 z-30 border-b bg-card/95 print:hidden backdrop-blur supports-[backdrop-filter]:bg-card/85">
          <Header menuOpen={menuOpen} onMenuOpenChange={setMenuOpen} />
        </div>
        <div className="px-safe border-b border-amber/25 bg-amber-soft/70 print:hidden">
          <DemoBanner />
        </div>
        {/* Testata, striscia demo e contenuto condividono la stessa larghezza massima e gli stessi margini. */}
        <main
          id="contenuto"
          tabIndex={-1}
          className="pb-mobile-nav px-safe mx-auto w-full max-w-content flex-1 outline-none lg:pb-14 print:max-w-none print:p-0"
        >
          <div className="px-3 pt-4 md:px-6 md:pt-6 lg:px-8 lg:pt-7 print:p-0">{children}</div>
        </main>
      </div>
      <MobileNav onOpenMenu={() => setMenuOpen(true)} />
    </div>
  );
}

