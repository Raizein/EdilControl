"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Check, ChevronRight, Route, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { appStore } from "@/store/app-store";
import { useCurrentUser, useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { cn } from "@/lib/utils";
import { ROLE_LABELS } from "@/config/labels";

const STORAGE_KEY = "edilcontrol:percorso-demo";
const EVENT = "edilcontrol:percorso-demo";

/** Passi visti, salvati in localStorage e letti come store esterno. */
const seenStore = {
  read(): string {
    try {
      return window.localStorage.getItem(STORAGE_KEY) ?? "[]";
    } catch {
      return "[]";
    }
  },
  write(paths: string[]) {
    try {
      if (paths.length) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(paths));
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* archiviazione non disponibile: il percorso resta solo in memoria */
    }
    window.dispatchEvent(new Event(EVENT));
  },
  subscribe(cb: () => void) {
    window.addEventListener(EVENT, cb);
    window.addEventListener("storage", cb);
    return () => {
      window.removeEventListener(EVENT, cb);
      window.removeEventListener("storage", cb);
    };
  },
};

/** Passo "rapportino": si completa solo quando un rapportino viene inviato con successo. */
export const DEMO_STEP_REPORT_SENT = "rapportino-inviato";

/** Segna come completato un passo del percorso demo (es. dopo un'operazione riuscita). */
export function markDemoStep(key: string) {
  const current = parseSeen(seenStore.read());
  if (!current.includes(key)) seenStore.write([...current, key]);
}

function parseSeen(raw: string): string[] {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

interface Step {
  /** Identificativo salvato tra i passi completati. */
  key: string;
  title: string;
  text: string;
  href: string;
  /** Pagina del passo (senza query), usata per evidenziare il passo corrente. */
  path: string;
  /** Se vero il passo si completa visitando la pagina; altrimenti solo con `markDemoStep`. */
  onVisit: boolean;
}

/**
 * Percorso guidato della demo: elenca i passi da mostrare al cliente, ciascuno con un
 * collegamento alla funzione reale. I passi visitati vengono spuntati in automatico
 * (salvati in locale); i collegamenti puntano ai record correnti dei dati demo.
 *
 * I passi dipendono dal ruolo simulato: compaiono solo pagine che il ruolo può aprire e record dei
 * cantieri che vede (mai numeri di richieste o nomi di cantieri non assegnati), e i testi non citano
 * dati che il ruolo non vede (es. i costi).
 */
export function DemoTour() {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const visible = useVisibleSiteIds();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const seenRaw = useSyncExternalStore(seenStore.subscribe, seenStore.read, () => "[]");
  const seen = parseSeen(seenRaw);

  const visibleSites = db.sites.filter((s) => !s.deletedAt && (!visible || visible.has(s.id)));
  const site = visibleSites.find((s) => s.code === "CNT-001") ?? visibleSites[0];
  const cement = can("inventory.view") ? db.products.find((p) => p.sku === "CEM-001") : undefined;
  const pending = can("requests.view")
    ? db.materialRequests
        .filter((r) => r.status === "in_attesa" && (!visible || visible.has(r.siteId)))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0]
    : undefined;
  const canReport = Boolean(site) && can("reports.create");

  const home: Step =
    user.role === "admin"
      ? { title: "Home del titolare", text: "Prima le decisioni da prendere (richieste, rapportini, lavori degli operai), poi cantieri da seguire, attività ferme o in ritardo e prodotti sotto scorta: ogni riga apre il dettaglio.", href: "/dashboard", path: "/dashboard", key: "/dashboard", onVisit: true }
      : user.role === "capocantiere"
        ? { title: "Home del capocantiere", text: "Il lavoro di oggi sui tuoi cantieri: rapportino da compilare, lavori degli operai da verificare, materiali in arrivo.", href: "/dashboard", path: "/dashboard", key: "/dashboard", onVisit: true }
        : { title: "Home dell'operaio", text: "Le tue attività di oggi e il pulsante «Registra» per segnare il lavoro fatto.", href: "/dashboard", path: "/dashboard", key: "/dashboard", onVisit: true };

  const steps: Step[] = [
    home,
    ...(user.role === "operaio"
      ? []
      : [{ title: user.role === "admin" ? "Elenco cantieri" : "I miei cantieri", text: user.role === "admin" ? "Ricerca, filtri per stato e ordinamento. Da qui crei un nuovo cantiere." : "Solo i cantieri che segui, con stato e avanzamento.", href: "/cantieri", path: "/cantieri", key: "/cantieri", onVisit: true }]),
    ...(site
      ? [{
          title: site.name,
          text: can("costs.view")
            ? "Scheda cantiere: avanzamento, costi rispetto al budget, squadra, rapportini, materiali e cronologia."
            : "Scheda cantiere: avanzamento, squadra, attività e ultimi aggiornamenti.",
          href: `/cantieri/${site.id}`,
          path: `/cantieri/${site.id}`,
          key: `/cantieri/${site.id}`,
          onVisit: true,
        }]
      : []),
    ...(user.role === "operaio"
      ? [
          { title: "Registra il lavoro fatto", text: "Pochi passi: attività, cosa hai fatto, ore, materiali usati e foto. Il capocantiere lo verifica e lo usa nel rapportino.", href: "/lavoro", path: "/lavoro", key: "/lavoro", onVisit: true },
          { title: "I miei lavori", text: "Le registrazioni inviate e il loro esito: confermate o da correggere.", href: "/lavori-operai", path: "/lavori-operai", key: "/lavori-operai", onVisit: true },
        ]
      : []),
    ...(canReport && site
      ? [{ title: "Compila un rapportino", text: `Squadra, ore e lavorazioni. Nei materiali aggiungi 5 sacchi di ${cement?.name ?? "cemento"} con provenienza «Dal magazzino» e premi «Invia rapportino». Il passo si completa solo quando l'invio riesce.`, href: `/rapportini/nuovo?cantiere=${site.id}`, path: "/rapportini/nuovo", key: DEMO_STEP_REPORT_SENT, onVisit: false }]
      : []),
    ...(cement ? [{ title: "Verifica il magazzino", text: "La giacenza del cemento è diminuita di 5 sacchi e lo scarico compare tra i movimenti, collegato al rapportino.", href: `/magazzino/${cement.id}`, path: `/magazzino/${cement.id}`, key: `/magazzino/${cement.id}`, onVisit: true }] : []),
    ...(can("requests.view")
      ? [
          pending
            ? can("requests.approve")
              ? { title: `Approva la richiesta ${pending.number}`, text: "L'approvazione non tocca la giacenza: il materiale si scarica solo con «Conferma consegna», una sola volta.", href: `/richieste/${pending.id}`, path: `/richieste/${pending.id}`, key: `/richieste/${pending.id}`, onVisit: true }
              : { title: `Segui la richiesta ${pending.number}`, text: "La approva il titolare; il materiale esce dal magazzino solo alla consegna, una sola volta.", href: `/richieste/${pending.id}`, path: `/richieste/${pending.id}`, key: `/richieste/${pending.id}`, onVisit: true }
            : { title: "Richieste materiali", text: can("requests.approve") ? "Nessuna richiesta in attesa: crea una nuova richiesta, poi approvala e conferma la consegna." : "Nessuna richiesta in attesa: chiedi il materiale che manca ai tuoi cantieri.", href: "/richieste", path: "/richieste", key: "/richieste", onVisit: true },
        ]
      : []),
    ...(can("analytics.view") ? [{ title: "Report e statistiche", text: "Costi, consumi e ore per periodo e cantiere, con esportazione in Excel (CSV).", href: "/report", path: "/report", key: "/report", onVisit: true }] : []),
  ];

  const visitKey = steps.find((st) => st.onVisit && st.path === pathname)?.key;
  useEffect(() => {
    if (visitKey) markDemoStep(visitKey);
  }, [visitKey, seenRaw]);

  const done = steps.filter((s) => seen.includes(s.key)).length;

  const restart = () => seenStore.write([]);

  const reset = async () => {
    try {
      await appStore.resetDemo();
    } catch {
      toast.error("Ripristino non riuscito: i dati non sono stati modificati.");
      return;
    }
    restart();
    setOpen(false);
    toast.success("Dati demo ripristinati. Ruolo attivo: Titolare.");
    router.push("/dashboard");
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button type="button" className="inline-flex items-center gap-1 font-medium normal-case underline underline-offset-2 hover:text-navy-2">
          <Route className="size-3.5" aria-hidden /> Percorso demo
          <span className="tabular-nums">({done}/{steps.length})</span>
        </button>
      </SheetTrigger>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-md">
        <SheetHeader className="border-b">
          <SheetTitle>Percorso demo</SheetTitle>
          <SheetDescription>{steps.length} passi per mostrare il flusso del ruolo {ROLE_LABELS[user.role].toLowerCase()}. Ogni passo apre la funzione reale, con i dati che questo ruolo può vedere.</SheetDescription>
        </SheetHeader>
        <ol className="flex-1 overflow-y-auto p-2">
          {steps.map((s, i) => {
            const isDone = seen.includes(s.key);
            const current = s.path === pathname;
            return (
              <li key={s.key}>
                <Link
                  href={s.href}
                  onClick={() => setOpen(false)}
                  className={cn("group flex gap-3 rounded-md p-3 hover:bg-muted", current && "bg-muted")}
                  aria-current={current ? "step" : undefined}
                >
                  <span
                    className={cn(
                      "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums",
                      isDone ? "border-success bg-success text-white" : "border-border text-muted-foreground",
                    )}
                    aria-label={isDone ? `Passo ${i + 1}, completato` : `Passo ${i + 1}`}
                  >
                    {isDone ? <Check className="size-3.5" /> : i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-navy">{s.title}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{s.text}</span>
                  </span>
                  <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground group-hover:text-navy" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ol>
        <SheetFooter className="border-t sm:flex-row">
          <Button variant="outline" className="flex-1" onClick={restart} disabled={done === 0}>
            Azzera percorso
          </Button>
          <ConfirmDialog
            trigger={<Button variant="outline" className="flex-1"><RotateCcw /> Ripristina dati demo</Button>}
            title="Ripristinare i dati demo?"
            description="Tutte le modifiche fatte durante la demo (rapportini, movimenti, richieste, foto caricate) verranno eliminate e tornerai ai dati iniziali."
            confirmLabel="Ripristina i dati"
            destructive
            onConfirm={reset}
          />
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
