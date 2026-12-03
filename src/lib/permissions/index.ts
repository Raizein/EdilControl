import type { AppRole, DemoDatabase, DemoUser, ID } from "@/types/domain";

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
  | "requests.view"
  | "requests.create"
  | "requests.approve"
  | "requests.deliver"
  | "orders.manage"
  | "employees.view"
  | "employees.manage"
  | "suppliers.manage"
  | "documents.view"
  | "documents.manage"
  | "equipment.view"
  | "equipment.manage"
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
  "requests.view",
  "requests.create",
  "requests.approve",
  "requests.deliver",
  "orders.manage",
  "employees.view",
  "employees.manage",
  "suppliers.manage",
  "documents.view",
  "documents.manage",
  "equipment.view",
  "equipment.manage",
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
    "requests.view",
    "requests.create",
    "employees.view",
    "documents.view",
    "equipment.view",
    "issues.create",
    "issues.resolve",
    "photos.upload",
  ]),
  operaio: new Set<Permission>([
    "activities.update",
    // Solo per dichiarare i materiali in "Registra lavoro": nessuno scarico diretto. Il magazzino
    // si scarica una volta sola, all'invio del rapportino che usa la registrazione.
    "inventory.consume",
    "issues.create",
    // "Caricamento fotografie se autorizzato": nella demo l'autorizzazione è concessa a tutti gli operai.
    "photos.upload",
  ]),
};

export function can(role: AppRole, permission: Permission): boolean {
  return MATRIX[role].has(permission);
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
