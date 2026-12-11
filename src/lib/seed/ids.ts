/**
 * Identificativi deterministici in formato UUID per i dati dimostrativi.
 * Formato: de000000-TTTT-4000-8000-NNNNNNNNNNNN (T = tabella, N = progressivo).
 */
export const TABLE = {
  users: 0x01,
  employees: 0x02,
  sites: 0x03,
  products: 0x04,
  warehouses: 0x05,
  suppliers: 0x06,
  activities: 0x07,
  reports: 0x08,
  requests: 0x09,
  orders: 0x0a,
  equipment: 0x0b,
  documents: 0x0c,
  expenses: 0x0d,
  issues: 0x0e,
  photos: 0x0f,
  assignments: 0x10,
  equipmentAssignments: 0x11,
  organization: 0x12,
  locations: 0x13,
  categories: 0x14,
  auto: 0xff,
} as const;

export function demoId(table: number, n: number): string {
  return `de000000-${table.toString(16).padStart(4, "0")}-4000-8000-${n.toString(16).padStart(12, "0")}`;
}

export const ORG_ID = demoId(TABLE.organization, 1);

export const USER = {
  admin: demoId(TABLE.users, 1),
  luca: demoId(TABLE.users, 2),
  andrea: demoId(TABLE.users, 3),
  giuseppe: demoId(TABLE.users, 4),
} as const;

export const EMP = {
  luca: demoId(TABLE.employees, 1),
  andrea: demoId(TABLE.employees, 2),
  giuseppe: demoId(TABLE.employees, 3),
  paolo: demoId(TABLE.employees, 4),
  stefano: demoId(TABLE.employees, 5),
  davide: demoId(TABLE.employees, 6),
  francesco: demoId(TABLE.employees, 7),
  matteo: demoId(TABLE.employees, 8),
} as const;

export const SITE = {
  villa: demoId(TABLE.sites, 1),
  condominio: demoId(TABLE.sites, 2),
  capannone: demoId(TABLE.sites, 3),
  bianchi: demoId(TABLE.sites, 4),
  verdi: demoId(TABLE.sites, 5),
} as const;

export const WH = {
  central: demoId(TABLE.warehouses, 1),
  bergamo: demoId(TABLE.warehouses, 2),
  /** Furgone FUR-01 come magazzino temporaneo (dalla versione 3). */
  furgone: demoId(TABLE.warehouses, 3),
} as const;

/** Mezzo FUR-01 in Mezzi e attrezzature (quarto della lista). */
export const EQ_FURGONE = demoId(TABLE.equipment, 4);

export const SUP = {
  edil: demoId(TABLE.suppliers, 1),
  termo: demoId(TABLE.suppliers, 2),
  elettro: demoId(TABLE.suppliers, 3),
  colori: demoId(TABLE.suppliers, 4),
} as const;

/** Prodotti P1..P20 */
export const P = Array.from({ length: 20 }, (_, i) => demoId(TABLE.products, i + 1));
export const p = (n: number) => P[n - 1];
