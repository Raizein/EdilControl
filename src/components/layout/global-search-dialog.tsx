"use client";

import { useRouter } from "next/navigation";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";

const normalize = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");

/** Filtro della ricerca globale: ogni parola cercata deve comparire nel testo del risultato. */
function matchAllWords(value: string, search: string, keywords?: string[]): number {
  const words = normalize(search).split(/\s+/).filter(Boolean);
  if (!words.length) return 1;
  const text = normalize([value, ...(keywords ?? [])].join(" "));
  if (!words.every((w) => text.includes(w))) return 0;
  return text.startsWith(words[0]) || text.includes(` ${words[0]}`) ? 1 : 0.5;
}

/**
 * Finestra della ricerca globale (Ctrl K). Caricata a richiesta dalla testata (`next/dynamic`):
 * la libreria cmdk e la costruzione dei risultati non pesano sulle pagine finché non serve.
 */
export function GlobalSearchDialog({
  open,
  onOpenChange: setOpen,
  returnFocusTo,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Elemento che aveva il fuoco all'apertura: lo riprende alla chiusura. */
  returnFocusTo?: React.RefObject<HTMLElement | null>;
}) {
  const router = useRouter();
  const db = useDb();
  const can = usePermission();
  const siteIds = useVisibleSiteIds();

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };
  const sites = open ? db.sites.filter((s) => !s.deletedAt && (siteIds === null || siteIds.has(s.id))) : [];
  const siteName = (id: string) => db.sites.find((s) => s.id === id)?.name ?? "";

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      filter={matchAllWords}
      onCloseAutoFocus={(e) => {
        const el = returnFocusTo?.current;
        if (el?.isConnected) {
          e.preventDefault();
          el.focus();
        }
      }}
      title="Ricerca globale"
      description="Cerca per nome o codice tra le sezioni a cui hai accesso"
    >
      <CommandInput placeholder="Cerca per nome o codice…" />
      {open && (
        <CommandList>
          <CommandEmpty>Nessun risultato: prova con un&apos;altra parola.</CommandEmpty>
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
                  <CommandItem key={r.id} value={`${r.number} ${siteName(r.siteId)}`} onSelect={() => go(`/rapportini/${r.id}`)}>
                    {r.number}
                    <span className="ml-auto text-xs text-muted-foreground">{siteName(r.siteId)}</span>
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
                    <span className="ml-auto text-xs text-muted-foreground">{siteName(r.siteId)}</span>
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
      )}
    </CommandDialog>
  );
}
