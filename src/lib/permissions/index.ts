import type { AppRole, DemoDatabase, DemoUser, ID, StockOperationKind } from "@/types/domain";

/**
 * Matrice permessi per ruolo.
 *
 * ATTENZIONE: nella demo i permessi sono verificati nel browser (servizi di dominio).
 * Nella versione di produzione ogni operazione deve essere autorizzata lato server
 * (Route Handler / Server Action / RPC PostgreSQL) e dalle policy RLS di Supabase.
 * Il ruolo salvato nel browser non è mai una garanzia di sicurezza.
 */
export type Permission =
  | "dashboard.company"
  | "sites.view_all"
  | "sites.create"
  | "sites.edit"
  | "sites.status"
  | "reports.create"
  | "reports.review"
  | "reports.view_incidents"
  | "activities.manage"
  | "activities.update"
  | "inventory.view"
  | "inventory.manage"
  | "inventory.consume"
  /** Scarico diretto dal magazzino senza rapportino ("Registra consumo"): solo personale responsabile. */
  | "inventory.unload"
  /**
   * Operazioni di magazzino (`registerStockOperation`), un permesso per tipo. Il permesso dice solo se il
   * ruolo può registrare quel tipo; su quali magazzini e cantieri lo decide `features/inventory/operations.ts`.
   */
  | "stock.carico"
  | "stock.acquisto"
  | "stock.trasferimento"
  | "stock.affidamento"
  | "stock.rientro"
  | "stock.consumo"
  | "stock.rettifica"
  | "stock.reso_fornitore"
  | "stock.reso_cantiere"
  /** Scorta minima e prodotti sotto scorta (0031): solo il titolare, in ogni pagina, API e assistente. */
  | "inventory.low_stock"
  /** Anagrafica dei magazzini: creazione, chiusura, responsabile, ubicazioni e ubicazione degli articoli. */
  | "warehouses.manage"
  | "requests.view"
  | "requests.create"
  | "requests.approve"
  | "requests.deliver"
  | "orders.manage"
  /** Documenti di trasporto (0025): elenco, emissione, reso al fornitore, annullamento. Solo titolare. */
  | "ddt.manage"
  | "employees.view"
  | "employees.manage"
  | "suppliers.manage"
  | "documents.view"
  | "documents.manage"
  | "equipment.view"
  | "equipment.manage"
  /** Registra e annulla assegnazioni (ASS): titolare ovunque, capocantiere sui suoi cantieri. */
  | "equipment.assign"
  /** Legge il registro delle assegnazioni (l'operaio solo le proprie). */
  | "equipment.log"
  | "costs.view"
  | "costs.manage"
  | "analytics.view"
  | "settings.manage"
  | "issues.create"
  | "issues.resolve"
  | "photos.upload";

const ALL: Permission[] = [
  "dashboard.company",
  "sites.view_all",
  "sites.create",
  "sites.edit",
  "sites.status",
  "reports.create",
  "reports.review",
  "reports.view_incidents",
  "activities.manage",
  "activities.update",
  "inventory.view",
  "inventory.manage",
  "inventory.consume",
  "inventory.unload",
  "stock.carico",
  "stock.acquisto",
  "stock.trasferimento",
  "stock.affidamento",
  "stock.rientro",
  "stock.consumo",
  "stock.rettifica",
  "stock.reso_fornitore",
  "stock.reso_cantiere",
  "inventory.low_stock",
  "warehouses.manage",
  "requests.view",
  "requests.create",
  "requests.approve",
  "requests.deliver",
  "orders.manage",
  "ddt.manage",
  "employees.view",
  "employees.manage",
  "suppliers.manage",
  "documents.view",
  "documents.manage",
  "equipment.view",
  "equipment.manage",
  "equipment.assign",
  "equipment.log",
  "costs.view",
  "costs.manage",
  "analytics.view",
  "settings.manage",
  "issues.create",
  "issues.resolve",
  "photos.upload",
];

const MATRIX: Record<AppRole, ReadonlySet<Permission>> = {
  admin: new Set(ALL),
  capocantiere: new Set<Permission>([
    "sites.status",
    "reports.create",
    "reports.view_incidents",
    "activities.manage",
    "activities.update",
    "inventory.view",
    "inventory.consume",
    "inventory.unload",
    // Consumo e rientro dai magazzini temporanei dei suoi cantieri o di cui è responsabile; reso dai suoi cantieri.
    // Affidamento: NO. La risposta del titolare alla domanda 2 («Il capocantiere può affidare materiale?») non è
    // ancora arrivata; se sarà sì, basta aggiungere "stock.affidamento" qui (i controlli sui magazzini esistono già).
    "stock.consumo",
    "stock.rientro",
    "stock.reso_cantiere",
    "requests.view",
    "requests.create",
    "employees.view",
    "documents.view",
    "equipment.view",
    "equipment.assign",
    "equipment.log",
    "issues.create",
    "issues.resolve",
    "photos.upload",
  ]),
  operaio: new Set<Permission>([
    "activities.update",
    // Solo per dichiarare i materiali in "Registra lavoro": nessuno scarico diretto. Il magazzino
    // si scarica una volta sola, all'invio del rapportino che usa la registrazione.
    "inventory.consume",
    // Solo consumo dai magazzini temporanei di cui è responsabile o del suo cantiere.
    "stock.consumo",
    // Sola lettura dei mezzi che ha in carico e delle proprie assegnazioni.
    "equipment.log",
    "issues.create",
    // "Caricamento fotografie se autorizzato": nella demo l'autorizzazione è concessa a tutti gli operai.
    "photos.upload",
  ]),
};

export function can(role: AppRole, permission: Permission): boolean {
  return MATRIX[role].has(permission);
}

/** Permesso richiesto per registrare un'operazione di magazzino del tipo indicato. */
export function stockOperationPermission(kind: StockOperationKind): Permission {
  return `stock.${kind}`;
}

/** Cantieri visibili dall'utente. `null` = tutti. */
export function visibleSiteIds(db: DemoDatabase, user: DemoUser): Set<ID> | null {
  if (user.role === "admin") return null;
  if (!user.employeeId) return new Set();
  if (user.role === "capocantiere") {
    return new Set(db.sites.filter((s) => s.foremanId === user.employeeId && !s.deletedAt).map((s) => s.id));
  }
  const emp = db.employees.find((e) => e.id === user.employeeId);
  return new Set(emp?.siteId ? [emp.siteId] : []);
}

export function canAccessSite(db: DemoDatabase, user: DemoUser, siteId: ID | null | undefined): boolean {
  if (!siteId) return user.role === "admin";
  const visible = visibleSiteIds(db, user);
  return visible === null || visible.has(siteId);
}
