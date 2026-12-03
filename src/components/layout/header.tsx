"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, Check, ChevronDown, KeyRound, LogOut, Menu, Search, Settings, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { SEGMENT_LABELS } from "@/config/navigation";
import { NOTIFICATION_TYPE, ROLE_LABELS } from "@/config/labels";
import { isAuthEnabled } from "@/config/env";
import { signOut } from "@/lib/auth/actions";
import { UPDATE_PASSWORD_PATH } from "@/lib/auth/paths";
import { appStore } from "@/store/app-store";
import { useActions, useAppState, useCurrentUser, useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { visibleNotifications } from "@/lib/domain/metrics";
import { markNotificationsRead } from "@/features/misc/service";
import { formatDate, formatRelative, initials } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import { SidebarNav, useUnreadCount } from "./sidebar-nav";
import { StatusBadge } from "@/components/shared/status-badge";
import { BrandMark } from "./brand";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function useBreadcrumb() {
  const pathname = usePathname();
  const db = useDb();
  return useMemo(() => {
    const parts = pathname.split("/").filter(Boolean);
    return parts.map((seg, i) => {
      const href = "/" + parts.slice(0, i + 1).join("/");
      let label = SEGMENT_LABELS[seg] ?? seg;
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
      return { href, label, last: i === parts.length - 1 };
    });
  }, [pathname, db]);
}

function GlobalSearch() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const db = useDb();
  const can = usePermission();
  const siteIds = useVisibleSiteIds();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };
  const sites = db.sites.filter((s) => !s.deletedAt && (siteIds === null || siteIds.has(s.id)));

  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        className="hidden h-9 w-56 justify-start gap-2 bg-white px-2.5 font-normal text-muted-foreground lg:flex"
      >
        <Search className="size-4" />
        <span className="flex-1 text-left">Cerca…</span>
        <kbd className="rounded border bg-muted px-1.5 font-mono text-[0.6875rem]">Ctrl K</kbd>
      </Button>
      <Button variant="ghost" size="icon" className="size-11 lg:hidden" onClick={() => setOpen(true)} aria-label="Cerca">
        <Search />
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen} filter={matchAllWords} title="Ricerca globale" description="Cerca cantieri, prodotti, persone e documenti">
        <CommandInput placeholder="Cerca cantieri, prodotti, persone, rapportini…" />
        <CommandList>
          <CommandEmpty>Nessun risultato.</CommandEmpty>
          <CommandGroup heading="Cantieri">
            {sites.map((s) => (
              <CommandItem key={s.id} value={`${s.code} ${s.name} ${s.city} ${s.client}`} onSelect={() => go(`/cantieri/${s.id}`)}>
                {s.name}
                <span className="ml-auto font-mono text-xs text-muted-foreground">{s.code}</span>
              </CommandItem>
            ))}
          </CommandGroup>
          {can("inventory.view") && (
            <CommandGroup heading="Prodotti">
              {db.products.map((p) => (
                <CommandItem key={p.id} value={`${p.sku} ${p.name}`} onSelect={() => go(`/magazzino/${p.id}`)}>
                  {p.name}
                  <span className="ml-auto font-mono text-xs text-muted-foreground">{p.sku}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {can("employees.view") && (
            <CommandGroup heading="Personale">
              {db.employees.map((e) => (
                <CommandItem key={e.id} value={`${e.firstName} ${e.lastName} ${e.jobTitle}`} onSelect={() => go(`/personale/${e.id}`)}>
                  {e.firstName} {e.lastName}
                  <span className="ml-auto text-xs text-muted-foreground">{e.jobTitle}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {can("reports.create") && (
            <CommandGroup heading="Rapportini">
              {db.dailyReports
                .filter((r) => siteIds === null || siteIds.has(r.siteId))
                .map((r) => (
                  <CommandItem key={r.id} value={`${r.number} ${db.sites.find((s) => s.id === r.siteId)?.name ?? ""}`} onSelect={() => go(`/rapportini/${r.id}`)}>
                    {r.number}
                    <span className="ml-auto text-xs text-muted-foreground">{db.sites.find((s) => s.id === r.siteId)?.name}</span>
                  </CommandItem>
                ))}
            </CommandGroup>
          )}
          {can("requests.view") && (
            <CommandGroup heading="Richieste materiali">
              {db.materialRequests
                .filter((r) => siteIds === null || siteIds.has(r.siteId))
                .map((r) => (
                  <CommandItem key={r.id} value={`${r.number} richiesta`} onSelect={() => go(`/richieste/${r.id}`)}>
                    {r.number}
                    <span className="ml-auto text-xs text-muted-foreground">{db.sites.find((s) => s.id === r.siteId)?.name}</span>
                  </CommandItem>
                ))}
            </CommandGroup>
          )}
          {can("orders.manage") && (
            <CommandGroup heading="Ordini e fornitori">
              {db.purchaseOrders.map((o) => (
                <CommandItem key={o.id} value={`${o.number} ordine`} onSelect={() => go(`/acquisti/${o.id}`)}>
                  {o.number}
                  <span className="ml-auto text-xs text-muted-foreground">{db.suppliers.find((s) => s.id === o.supplierId)?.name}</span>
                </CommandItem>
              ))}
              {db.suppliers.map((s) => (
                <CommandItem key={s.id} value={`${s.name} fornitore`} onSelect={() => go(`/fornitori/${s.id}`)}>
                  {s.name}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </CommandDialog>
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
        <Button variant="ghost" size="icon" className="relative size-11 md:size-9" aria-label={`Notifiche${unread ? `, ${unread} non lette` : ""}`}>
          <Bell />
          {unread > 0 && (
            <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber px-1 text-[0.6rem] font-bold text-navy">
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
              onClick={() => run(markNotificationsRead, { ids: visibleNotifications(db, user, siteIds).map((n) => n.id) }, { success: "Notifiche segnate come lette" })}
            >
              <Check /> Segna tutte lette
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
                    className="flex w-full gap-2.5 px-3 py-2.5 text-left hover:bg-muted/50"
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
    <Button variant="ghost" className="h-10 gap-2 px-1.5 md:px-2" aria-label={label} {...props}>
      <span className="flex size-8 items-center justify-center rounded-md bg-navy text-xs font-semibold text-white">{initials(user.fullName)}</span>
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
  return (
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
        <form action={signOut}>
          <DropdownMenuItem asChild>
            <button type="submit" className="w-full gap-2">
              <LogOut className="size-4" /> Esci
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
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
          Simulazione ruolo — solo per la demo. In produzione i permessi sono verificati dal server.
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {db.users.map((u) => (
          <DropdownMenuItem
            key={u.id}
            onSelect={() => {
              if (u.id === user.id) return;
              if (!appStore.setCurrentUser(u.id)) {
                toast.error("Impossibile cambiare profilo in questo browser.");
                return;
              }
              router.push("/dashboard");
            }}
            className="gap-2.5 py-2"
          >
            <span className={cn("flex size-7 items-center justify-center rounded text-[0.7rem] font-semibold", u.id === user.id ? "bg-navy text-white" : "bg-muted text-foreground")}>
              {initials(u.fullName)}
            </span>
            <span className="flex-1 leading-tight">
              <span className="block text-sm">{u.fullName}</span>
              <span className="block text-xs text-muted-foreground">{ROLE_LABELS[u.role]}</span>
            </span>
            {u.id === user.id && <Check className="size-4 text-amber" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/profilo" className="gap-2">
            <UserRound className="size-4" /> Il mio profilo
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
        <span className="sr-only">EDILCONTROL</span>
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

const normalize = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");

/** Filtro della ricerca globale: ogni parola cercata deve comparire nel testo del risultato. */
function matchAllWords(value: string, search: string, keywords?: string[]): number {
  const words = normalize(search).split(/\s+/).filter(Boolean);
  if (!words.length) return 1;
  const text = normalize([value, ...(keywords ?? [])].join(" "));
  if (!words.every((w) => text.includes(w))) return 0;
  return text.startsWith(words[0]) || text.includes(` ${words[0]}`) ? 1 : 0.5;
}

export function Header({ menuOpen, onMenuOpenChange: setMenuOpen }: { menuOpen: boolean; onMenuOpenChange: (open: boolean) => void }) {
  const crumbs = useBreadcrumb();
  const { role } = useCurrentUser();

  return (
    <header className="flex h-14 items-center gap-1.5 border-b bg-white px-2 md:h-16 md:gap-2 md:px-6">
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <Button variant="ghost" size="icon" className="size-11 lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Apri menu">
          <Menu />
        </Button>
        <SheetContent side="left" className="w-72 border-none p-0" showCloseButton={false}>
          <SheetTitle className="sr-only">Menu di navigazione</SheetTitle>
          <SidebarNav onNavigate={() => setMenuOpen(false)} />
        </SheetContent>
      </Sheet>
      <Link href="/dashboard" className={cn("size-10 items-center justify-center lg:hidden", role === "admin" ? "flex" : "hidden sm:flex")} aria-label="Panoramica">
        <BrandMark className="size-7" />
      </Link>
      <MobileContext />
      <nav aria-label="Percorso" className="hidden min-w-0 flex-1 md:block">
        <ol className="flex items-center gap-1.5 text-sm">
          {crumbs.map((c, i) => (
            <Fragment key={c.href}>
              {i > 0 && <li className="text-muted-foreground/50" aria-hidden>/</li>}
              <li className="min-w-0 truncate">
                {c.last ? (
                  <span className="font-medium text-foreground" aria-current="page">{c.label}</span>
                ) : (
                  <Link href={c.href} className="text-muted-foreground hover:text-foreground">{c.label}</Link>
                )}
              </li>
            </Fragment>
          ))}
        </ol>
      </nav>
      <div className="min-w-0 flex-1 md:hidden" />
      <div className="flex items-center gap-1">
        <GlobalSearch />
        <NotificationBell />
        {isAuthEnabled ? <UserMenu /> : <RoleSwitcher />}
      </div>
    </header>
  );
}
