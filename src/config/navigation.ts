import {
  Archive,
  BarChart3,
  Bot,
  Building2,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  ClipboardPen,
  HardHat,
  Home,
  LayoutDashboard,
  ListChecks,
  MoreHorizontal,
  Package,
  PackagePlus,
  Settings,
  ShieldCheck,
  ShoppingCart,
  TriangleAlert,
  Truck,
  UserRound,
  Users,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { AppRole } from "@/types/domain";
import type { Permission } from "@/lib/permissions";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Permesso necessario per vedere la voce (assente = visibile a chi vede il gruppo). */
  permission?: Permission;
  /** Ruoli che vedono la voce (assente = tutti i ruoli del gruppo). */
  roles?: AppRole[];
  /** Etichetta diversa per ruolo (es. "Il mio cantiere" per l'operaio). */
  labelFor?: Partial<Record<AppRole, string>>;
  /**
   * Destinazione calcolata: "my-site" porta direttamente alla scheda del cantiere
   * quando l'utente ne vede uno solo (operaio, capocantiere con un cantiere).
   */
  dynamic?: "my-site";
  /** Funzionalità pianificata, non ancora attiva. */
  planned?: boolean;
  /** Contatore da mostrare accanto alla voce (es. lavori da verificare). */
  counter?: "work-pending" | "work-to-fix";
}

export interface NavGroup {
  label: string;
  /** Ruoli che vedono il gruppo (assente = tutti). */
  roles?: AppRole[];
  labelFor?: Partial<Record<AppRole, string>>;
  items: NavItem[];
}

const STAFF: AppRole[] = ["admin", "capocantiere"];

/**
 * Menu laterale (desktop e drawer mobile).
 * Titolare: cinque gruppi stabili. Capocantiere: stessi gruppi ridotti al proprio perimetro.
 * Operaio: un solo gruppo con il proprio lavoro.
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Direzione",
    roles: STAFF,
    labelFor: { capocantiere: "Cantiere" },
    items: [
      { href: "/dashboard", label: "Panoramica", icon: LayoutDashboard },
      { href: "/cantieri", label: "Cantieri", icon: Building2, labelFor: { capocantiere: "I miei cantieri" } },
      { href: "/report", label: "Report e statistiche", icon: BarChart3, permission: "analytics.view" },
      { href: "/costi", label: "Costi e contabilità", icon: Wallet, permission: "costs.view" },
      { href: "/assistente", label: "Assistente digitale", icon: Bot },
    ],
  },
  {
    label: "Operatività",
    roles: STAFF,
    items: [
      { href: "/rapportini", label: "Rapportini", icon: ClipboardList, permission: "reports.create" },
      { href: "/lavori-operai", label: "Lavori degli operai", icon: ClipboardCheck, permission: "reports.create", counter: "work-pending" },
      { href: "/attivita", label: "Attività", icon: ListChecks },
      { href: "/richieste", label: "Richieste materiali", icon: PackagePlus, permission: "requests.view" },
      { href: "/segnalazioni", label: "Segnalazioni", icon: TriangleAlert },
    ],
  },
  {
    label: "Risorse",
    roles: STAFF,
    items: [
      { href: "/magazzino", label: "Magazzino", icon: Package, permission: "inventory.view" },
      { href: "/acquisti", label: "Acquisti e ordini", icon: ShoppingCart, permission: "orders.manage" },
      { href: "/personale", label: "Personale", icon: Users, permission: "employees.view" },
      { href: "/fornitori", label: "Fornitori", icon: Truck, permission: "suppliers.manage" },
      { href: "/attrezzature", label: "Mezzi e attrezzature", icon: Wrench, permission: "equipment.view" },
    ],
  },
  {
    label: "Documenti",
    roles: STAFF,
    items: [
      { href: "/documenti", label: "Archivio documentale", icon: Archive, permission: "documents.view" },
      { href: "/scadenze", label: "Scadenze", icon: CalendarClock, permission: "documents.view" },
    ],
  },
  {
    label: "Azienda",
    roles: ["admin"],
    items: [
      { href: "/impostazioni", label: "Impostazioni", icon: Settings },
      { href: "/impostazioni/utenti", label: "Gestione utenti", icon: ShieldCheck, permission: "settings.manage" },
    ],
  },
  {
    label: "Il mio lavoro",
    roles: ["operaio"],
    items: [
      { href: "/dashboard", label: "Home", icon: Home },
      { href: "/cantieri", label: "Il mio cantiere", icon: HardHat, dynamic: "my-site" },
      { href: "/attivita", label: "Le mie attività", icon: ListChecks },
      { href: "/lavori-operai", label: "I miei lavori registrati", icon: ClipboardPen, counter: "work-to-fix" },
      { href: "/segnalazioni", label: "Segnalazioni", icon: TriangleAlert },
      { href: "/assistente", label: "Assistente digitale", icon: Bot },
    ],
  },
  {
    label: "Account",
    roles: ["capocantiere", "operaio"],
    items: [
      { href: "/profilo", label: "Profilo", icon: UserRound },
      { href: "/impostazioni", label: "Impostazioni", icon: Settings, roles: ["capocantiere"] },
    ],
  },
];

/** Voce della barra di navigazione mobile: un link oppure "Altro" (apre il menu completo). */
export type MobileNavItem = (NavItem & { kind?: "link" }) | { kind: "menu"; label: string; icon: LucideIcon };

/** Bottom navigation per ruolo: massimo cinque voci, sempre con etichetta. */
export const MOBILE_NAV: Record<AppRole, MobileNavItem[]> = {
  admin: [
    { href: "/dashboard", label: "Home", icon: Home },
    { href: "/cantieri", label: "Cantieri", icon: Building2 },
    { href: "/richieste", label: "Richieste", icon: PackagePlus, permission: "requests.view" },
    { href: "/magazzino", label: "Magazzino", icon: Package, permission: "inventory.view" },
    { kind: "menu", label: "Altro", icon: MoreHorizontal },
  ],
  capocantiere: [
    { href: "/dashboard", label: "Home", icon: Home },
    { href: "/cantieri", label: "Cantiere", icon: HardHat, dynamic: "my-site" },
    { href: "/rapportini", label: "Rapportini", icon: ClipboardList, permission: "reports.create" },
    { href: "/lavori-operai", label: "Lavori", icon: ClipboardCheck, permission: "reports.create", counter: "work-pending" },
    { kind: "menu", label: "Altro", icon: MoreHorizontal },
  ],
  operaio: [
    { href: "/dashboard", label: "Home", icon: Home },
    { href: "/cantieri", label: "Cantiere", icon: HardHat, dynamic: "my-site" },
    { href: "/attivita", label: "Attività", icon: ListChecks },
    { href: "/segnalazioni", label: "Segnalazioni", icon: TriangleAlert },
    { href: "/profilo", label: "Profilo", icon: UserRound },
  ],
};

/** Etichette per il breadcrumb (segmenti di URL). */
export const SEGMENT_LABELS: Record<string, string> = {
  dashboard: "Panoramica",
  cantieri: "Cantieri",
  rapportini: "Rapportini",
  attivita: "Attività",
  magazzino: "Magazzino",
  richieste: "Richieste materiali",
  acquisti: "Acquisti e ordini",
  personale: "Personale",
  fornitori: "Fornitori",
  documenti: "Archivio documentale",
  scadenze: "Scadenze",
  segnalazioni: "Segnalazioni",
  attrezzature: "Mezzi e attrezzature",
  costi: "Costi e contabilità",
  report: "Report e statistiche",
  notifiche: "Notifiche",
  impostazioni: "Impostazioni",
  utenti: "Gestione utenti",
  profilo: "Profilo",
  lavoro: "Registra lavoro",
  "lavori-operai": "Lavori registrati",
  assistente: "Assistente digitale",
  nuovo: "Nuovo",
  nuova: "Nuova",
  modifica: "Modifica",
};

export const HardHatIcon = HardHat;
