import {
  BarChart3,
  Bell,
  Bot,
  Building2,
  ClipboardList,
  FileText,
  HardHat,
  LayoutDashboard,
  ListChecks,
  Package,
  PackagePlus,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { Permission } from "@/lib/permissions";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Permesso necessario per vedere la voce (assente = visibile a tutti). */
  permission?: Permission;
  /** Funzionalità pianificata, non ancora attiva. */
  planned?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Panoramica",
    items: [{ href: "/dashboard", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    label: "Operatività",
    items: [
      { href: "/cantieri", label: "Cantieri", icon: Building2 },
      { href: "/rapportini", label: "Rapportini", icon: ClipboardList, permission: "reports.create" },
      { href: "/attivita", label: "Attività", icon: ListChecks },
    ],
  },
  {
    label: "Materiali",
    items: [
      { href: "/magazzino", label: "Magazzino", icon: Package, permission: "inventory.view" },
      { href: "/richieste", label: "Richieste materiali", icon: PackagePlus, permission: "requests.view" },
      { href: "/acquisti", label: "Acquisti e ordini", icon: ShoppingCart, permission: "orders.manage" },
      { href: "/fornitori", label: "Fornitori", icon: Truck, permission: "suppliers.manage" },
    ],
  },
  {
    label: "Risorse",
    items: [
      { href: "/personale", label: "Personale", icon: Users, permission: "employees.view" },
      { href: "/attrezzature", label: "Mezzi e attrezzature", icon: Wrench, permission: "equipment.view" },
      { href: "/documenti", label: "Documenti", icon: FileText, permission: "documents.view" },
    ],
  },
  {
    label: "Controllo",
    items: [
      { href: "/costi", label: "Costi e contabilità", icon: Wallet, permission: "costs.view" },
      { href: "/report", label: "Report e statistiche", icon: BarChart3, permission: "analytics.view" },
    ],
  },
  {
    label: "Sistema",
    items: [
      { href: "/notifiche", label: "Notifiche", icon: Bell },
      { href: "/impostazioni", label: "Impostazioni", icon: Settings },
      { href: "/assistente", label: "Assistente aziendale", icon: Bot, permission: "dashboard.company", planned: true },
    ],
  },
];

/** Etichette per il breadcrumb (segmenti di URL). */
export const SEGMENT_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  cantieri: "Cantieri",
  rapportini: "Rapportini",
  attivita: "Attività",
  magazzino: "Magazzino",
  richieste: "Richieste materiali",
  acquisti: "Acquisti e ordini",
  personale: "Personale",
  fornitori: "Fornitori",
  documenti: "Documenti",
  attrezzature: "Mezzi e attrezzature",
  costi: "Costi e contabilità",
  report: "Report e statistiche",
  notifiche: "Notifiche",
  impostazioni: "Impostazioni",
  assistente: "Assistente aziendale",
  nuovo: "Nuovo",
  nuova: "Nuova",
  modifica: "Modifica",
};

export const HardHatIcon = HardHat;
