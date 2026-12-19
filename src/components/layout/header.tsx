"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, Check, ChevronDown, ChevronRight, KeyRound, LogOut, Menu, Search, Settings, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NEW_SEGMENT_LABELS, SEGMENT_LABELS, SEGMENT_LABELS_BY_ROLE, crumbHasPage } from "@/config/navigation";
import { NOTIFICATION_TYPE, ROLE_LABELS } from "@/config/labels";
import { isAuthEnabled } from "@/config/env";
import { signOut } from "@/lib/auth/actions";
import { useSignOutGuard } from "@/components/auth/sign-out-guard";
import { OutboxIndicator } from "@/components/outbox/outbox-indicator";
import { UPDATE_PASSWORD_PATH } from "@/lib/auth/paths";
import { appStore } from "@/store/app-store";
import { useActions, useAppState, useCurrentUser, useDb, useVisibleSiteIds } from "@/store/hooks";
import { visibleNotifications } from "@/lib/domain/metrics";
import { markNotificationsRead } from "@/features/misc/service";
import { formatDate, formatRelative, initials } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import { SidebarNav, useUnreadCount } from "./sidebar-nav";
import { StatusBadge } from "@/components/shared/status-badge";
import { BrandMark } from "./brand";
import { brand } from "@/config/brand";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function useBreadcrumb() {
  const pathname = usePathname();
  const db = useDb();
  const { role } = useCurrentUser();
  return useMemo(() => {
    const parts = pathname.split("/").filter(Boolean);
    const byRole = SEGMENT_LABELS_BY_ROLE[role] ?? {};
    return parts.map((seg, i) => {
      const href = "/" + parts.slice(0, i + 1).join("/");
      let label = byRole[seg] ?? SEGMENT_LABELS[seg] ?? seg;
      if ((seg === "nuovo" || seg === "nuova") && NEW_SEGMENT_LABELS[parts[i - 1]]) label = NEW_SEGMENT_LABELS[parts[i - 1]];
      if (UUID.test(seg)) {
        const parent = parts[i - 1];
        label =
          (parent === "cantieri" && db.sites.find((x) => x.id === seg)?.name) ||
          (parent === "rapportini" && db.dailyReports.find((x) => x.id === seg)?.number) ||
          (parent === "magazzino" && db.products.find((x) => x.id === seg)?.name) ||
          (parent === "richieste" && db.materialRequests.find((x) => x.id === seg)?.number) ||
          (parent === "acquisti" && db.purchaseOrders.find((x) => x.id === seg)?.number) ||
          (parent === "personale" && (() => {
            const e = db.employees.find((x) => x.id === seg);
            return e ? `${e.firstName} ${e.lastName}` : null;
          })()) ||
          (parent === "fornitori" && db.suppliers.find((x) => x.id === seg)?.name) ||
          "Dettaglio";
      }
      return { href, label, last: i === parts.length - 1, link: crumbHasPage(href, role) };
    });
  }, [pathname, db, role]);
}

const loadSearchDialog = () => import("./global-search-dialog").then((m) => m.GlobalSearchDialog);
const GlobalSearchDialog = dynamic(loadSearchDialog, { ssr: false });

/** Pulsante della ricerca globale (Ctrl K). La finestra si scarica al primo passaggio, focus o apertura. */
function GlobalSearch() {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const returnFocusTo = useRef<HTMLElement | null>(null);
  const remember = () => {
    const el = document.activeElement;
    // Ctrl K a finestra aperta la chiude: il fuoco è nel campo di ricerca e non va ricordato.
    if (el instanceof HTMLElement && el !== document.body && !el.closest("[cmdk-root]")) returnFocusTo.current = el;
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        remember();
        setMounted(true);
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const show = () => {
    remember();
    setMounted(true);
    setOpen(true);
  };
  const preload = () => void loadSearchDialog();

  return (
    <>
      <Button
        variant="outline"
        onClick={show}
        onPointerEnter={preload}
        onFocus={preload}
        className="hidden h-9 w-64 justify-start gap-2 bg-surface-subtle px-2.5 font-normal text-muted-foreground shadow-none hover:bg-card lg:flex xl:w-72"
      >
        <Search className="size-4" aria-hidden />
        <span className="flex-1 text-left">Cerca…</span>
        <kbd className="rounded border bg-card px-1.5 font-mono text-xs text-muted-foreground-strong">Ctrl K</kbd>
      </Button>
      <Button variant="ghost" size="icon" className="size-11 lg:hidden" onClick={show} onPointerDown={preload} aria-label="Cerca">
        <Search />
      </Button>
      {mounted && <GlobalSearchDialog open={open} onOpenChange={setOpen} returnFocusTo={returnFocusTo} />}
    </>
  );
}

function NotificationBell() {
  const db = useDb();
  const user = useCurrentUser();
  const siteIds = useVisibleSiteIds();
  const unread = useUnreadCount();
  const { run } = useActions();
  const items = useMemo(() => visibleNotifications(db, user, siteIds).slice(0, 6), [db, user, siteIds]);
  const [open, setOpen] = useState(false);
  const router = useRouter();

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`Notifiche${unread ? `, ${unread} non lette` : ""}`}>
          <Bell />
          {unread > 0 && (
            <span aria-hidden className="tabular absolute top-0.5 right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-amber px-1 text-xs leading-none font-semibold text-navy ring-2 ring-card md:-top-0.5 md:-right-0.5">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(92vw,380px)] p-0">
        <div className="flex items-center justify-between border-b px-3 py-2.5">
          <p className="text-sm font-semibold text-navy">Notifiche</p>
          {unread > 0 && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => run(markNotificationsRead, { ids: visibleNotifications(db, user, siteIds).map((n) => n.id) }, { success: "Notifiche segnate come lette." })}
            >
              <Check /> Segna tutte come lette
            </Button>
          )}
        </div>
        {items.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Nessuna notifica.</p>
        ) : (
          <ul className="max-h-96 divide-y overflow-y-auto">
            {items.map((n) => {
              const isUnread = !n.readBy.includes(user.id);
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    className="flex w-full gap-2.5 px-3 py-3 text-left outline-none hover:bg-muted/50 focus-visible:bg-muted/60"
                    onClick={() => {
                      // Un eventuale errore nel segnarla come letta è mostrato dal toast; la destinazione resta comunque raggiungibile.
                      if (isUnread) run(markNotificationsRead, { ids: [n.id] }, { silent: true });
                      setOpen(false);
                      router.push(n.href);
                    }}
                  >
                    <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", isUnread ? "bg-amber" : "bg-transparent")} aria-hidden />
                    {isUnread && <span className="sr-only">Non letta: </span>}
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate text-sm", isUnread ? "font-semibold text-foreground" : "text-foreground/80")}>{n.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">{n.message}</span>
                      <span className="mt-1 flex items-center gap-2">
                        <StatusBadge def={NOTIFICATION_TYPE[n.type]} dot={false} />
                        <span className="text-xs text-muted-foreground">{formatRelative(n.createdAt)}</span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="border-t p-2">
          <Button asChild variant="ghost" size="sm" className="w-full" onClick={() => setOpen(false)}>
            <Link href="/notifiche">Vedi tutte le notifiche</Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Pulsante utente; inoltra props e ref del trigger Radix (usato con `asChild`). */
function UserAvatarButton({ label, subtitle, ...props }: React.ComponentProps<typeof Button> & { label: string; subtitle: string }) {
  const user = useCurrentUser();
  return (
    <Button variant="ghost" className="h-11 gap-2 px-1.5 md:h-10 md:px-2" {...props}>
      <span className="sr-only">{label}</span>
      <span aria-hidden className="flex size-8 items-center justify-center rounded-md bg-navy text-xs font-semibold text-white">{initials(user.fullName)}</span>
      <span className="hidden text-left leading-tight md:block">
        <span className="block text-sm font-medium text-foreground">{user.fullName}</span>
        <span className="block text-xs text-muted-foreground">{subtitle}</span>
      </span>
      <ChevronDown className="hidden size-4 text-muted-foreground md:block" />
    </Button>
  );
}

/** Menu dell'utente autenticato (Supabase Auth): nessun cambio di ruolo dal browser. */
function UserMenu() {
  const user = useCurrentUser();
  const guard = useSignOutGuard();
  return (
    <>
    {guard.dialog}
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <UserAvatarButton label="Menu utente" subtitle={ROLE_LABELS[user.role]} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="font-normal">
          <span className="block text-sm font-medium text-foreground">{user.fullName}</span>
          <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/profilo" className="gap-2">
            <UserRound className="size-4" /> Profilo
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/impostazioni" className="gap-2">
            <Settings className="size-4" /> Impostazioni
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href={UPDATE_PASSWORD_PATH} className="gap-2">
            <KeyRound className="size-4" /> Cambia password
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <form action={signOut} onSubmit={guard.onSubmit}>
          <DropdownMenuItem asChild>
            <button type="submit" className="w-full gap-2">
              <LogOut className="size-4" /> Esci
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
    </>
  );
}

function RoleSwitcher() {
  const { db } = useAppState();
  const user = useCurrentUser();
  const router = useRouter();
  if (!db) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <UserAvatarButton label="Simulazione ruolo" subtitle={`${ROLE_LABELS[user.role]} · simulato`} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          Simulazione del ruolo, solo per la demo. Con l&apos;accesso reale i permessi sono verificati dal server.
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {db.users.map((u) => (
          <DropdownMenuItem
            key={u.id}
            onSelect={() => {
              if (u.id === user.id) return;
              if (!appStore.setCurrentUser(u.id)) {
                toast.error("Impossibile cambiare ruolo: il browser non permette di salvare la scelta. Ricarica la pagina e riprova.");
                return;
              }
              router.push("/dashboard");
            }}
            className="gap-2.5 py-2"
          >
            <span className={cn("flex size-7 items-center justify-center rounded text-xs font-semibold", u.id === user.id ? "bg-navy text-white" : "bg-muted text-foreground")}>
              {initials(u.fullName)}
            </span>
            <span className="flex-1 leading-tight">
              <span className="block text-sm">{u.fullName}</span>
              <span className="block text-xs text-muted-foreground">{ROLE_LABELS[u.role]}</span>
            </span>
            {u.id === user.id && (
              <>
                <Check className="size-4 text-navy" aria-hidden />
                <span className="sr-only">Profilo attivo</span>
              </>
            )}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/profilo" className="gap-2">
            <UserRound className="size-4" /> Profilo
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/impostazioni" className="gap-2">
            <Settings className="size-4" /> Impostazioni e dati demo
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Contesto in testata su mobile per chi lavora in cantiere: nome, cantiere e data,
 * sempre visibili anche nell'app installata (senza barre del browser).
 */
function MobileContext() {
  const user = useCurrentUser();
  const db = useDb();
  const siteIds = useVisibleSiteIds();
  const sites = siteIds ? db.sites.filter((s) => siteIds.has(s.id)) : [];
  const site = sites.length === 1 ? sites[0] : null;
  const firstName = user.fullName.split(" ")[0];
  const today = formatDate(new Date(), "EEE d MMM");
  return (
    <div className="min-w-0 flex-1 leading-tight md:hidden">
      {user.role === "admin" ? (
        <span className="sr-only">{brand.name}</span>
      ) : (
        <>
          <p className="truncate text-sm font-semibold text-navy">{firstName}</p>
          <p className="truncate text-xs text-muted-foreground">
            <span className="capitalize">{today}</span>
            {site && ` · ${site.name}`}
          </p>
        </>
      )}
    </div>
  );
}

export function Header({ menuOpen, onMenuOpenChange: setMenuOpen }: { menuOpen: boolean; onMenuOpenChange: (open: boolean) => void }) {
  const crumbs = useBreadcrumb();
  const { role } = useCurrentUser();

  return (
    <header className="mx-auto flex h-14 w-full max-w-content items-center gap-1 px-1.5 md:h-16 md:gap-2 md:px-6 lg:px-8">
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" className="size-11 lg:hidden" aria-label="Apri menu">
            <Menu />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="w-[min(20rem,85vw)] border-none p-0 [&>[data-slot=sheet-close]]:top-[calc(0.5rem+env(safe-area-inset-top))] [&>[data-slot=sheet-close]]:right-2 [&>[data-slot=sheet-close]]:text-sidebar-foreground [&>[data-slot=sheet-close]]:hover:bg-sidebar-accent [&>[data-slot=sheet-close]]:hover:text-white" aria-describedby={undefined}>
          <SheetTitle className="sr-only">Menu di navigazione</SheetTitle>
          <SidebarNav onNavigate={() => setMenuOpen(false)} />
        </SheetContent>
      </Sheet>
      <Link href="/dashboard" className={cn("size-10 items-center justify-center lg:hidden", role === "admin" ? "flex" : "hidden sm:flex")} aria-label="Torna alla home">
        <BrandMark className="size-7" />
      </Link>
      <MobileContext />
      <nav aria-label="Percorso di navigazione" className={cn("hidden min-w-0 flex-1 md:block", crumbs.length < 2 && "md:invisible")}>
        <ol className="flex items-center gap-1.5 text-[0.8125rem]">
          {crumbs.map((c, i) => (
            <Fragment key={c.href}>
              {i > 0 && <li className="text-muted-foreground/60" aria-hidden><ChevronRight className="size-3.5" /></li>}
              <li className="min-w-0 truncate">
                {c.last ? (
                  <span className="font-medium text-foreground" aria-current="page">{c.label}</span>
                ) : !c.link ? (
                  <span className="text-muted-foreground">{c.label}</span>
                ) : (
                  <Link href={c.href} className="block truncate rounded py-1 text-muted-foreground outline-none hover:text-navy focus-visible:ring-2 focus-visible:ring-ring">{c.label}</Link>
                )}
              </li>
            </Fragment>
          ))}
        </ol>
      </nav>
      <div className="min-w-0 flex-1 md:hidden" />
      <div className="flex items-center gap-1 md:gap-1.5">
        {isAuthEnabled && <OutboxIndicator />}
        <GlobalSearch />
        <NotificationBell />
        <span className="mx-1 hidden h-6 w-px bg-border md:block" aria-hidden />
        {isAuthEnabled ? <UserMenu /> : <RoleSwitcher />}
      </div>
    </header>
  );
}
