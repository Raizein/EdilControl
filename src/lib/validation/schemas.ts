import { z } from "zod";

/**
 * Schemi di validazione condivisi tra form (React Hook Form) e servizi di dominio.
 * Messaggi in italiano, pensati per l'utente finale.
 */

const req = (label: string) => z.string().trim().min(1, `${label}: campo obbligatorio`);
const isoDate = (label: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${label}: data non valida`);
const num = (label: string) => z.number({ error: `${label}: inserisci un numero` }).refine(Number.isFinite, `${label}: inserisci un numero`);
const positive = (label: string) => num(label).refine((n) => n > 0, `${label}: deve essere maggiore di zero`);
const nonNegative = (label: string) => num(label).refine((n) => n >= 0, `${label}: non può essere negativo`);
const optionalId = z.string().nullable();

export const siteStatusEnum = z.enum(["pianificazione", "attivo", "sospeso", "in_ritardo", "completato", "archiviato"]);

export const siteSchema = z
  .object({
    name: req("Nome").max(120, "Nome: massimo 120 caratteri"),
    code: req("Codice").max(20, "Codice: massimo 20 caratteri").regex(/^[A-Z0-9-]+$/i, "Codice: usa solo lettere, numeri e trattini"),
    client: req("Cliente"),
    address: req("Indirizzo"),
    city: req("Città"),
    description: z.string().max(2000),
    startDate: isoDate("Data inizio"),
    expectedEndDate: isoDate("Data fine prevista"),
    budget: nonNegative("Budget"),
    contractValue: nonNegative("Importo contrattuale").nullable(),
    foremanId: optionalId,
    workerIds: z.array(z.string()),
    status: siteStatusEnum,
    progress: num("Avanzamento").refine((n) => n >= 0 && n <= 100, "Avanzamento: valore tra 0 e 100"),
    notes: z.string().max(2000),
  })
  .refine((v) => v.expectedEndDate >= v.startDate, {
    message: "La data di fine prevista deve essere successiva all'inizio",
    path: ["expectedEndDate"],
  });
export type SiteInput = z.infer<typeof siteSchema>;

export const activitySchema = z
  .object({
    siteId: req("Cantiere"),
    title: req("Titolo").max(140),
    category: req("Categoria"),
    description: z.string().max(2000),
    assigneeId: optionalId,
    startDate: isoDate("Data inizio"),
    dueDate: isoDate("Scadenza"),
    status: z.enum(["da_iniziare", "in_corso", "bloccata", "completata"]),
    priority: z.enum(["bassa", "media", "alta", "urgente"]),
    progress: num("Completamento").refine((n) => n >= 0 && n <= 100, "Completamento: valore tra 0 e 100"),
    plannedHours: nonNegative("Ore previste"),
    actualHours: nonNegative("Ore effettive"),
    notes: z.string().max(2000),
  })
  .refine((v) => v.dueDate >= v.startDate, { message: "La scadenza deve essere successiva all'inizio", path: ["dueDate"] })
  .refine((v) => v.status !== "completata" || v.progress === 100, {
    message: "Un'attività completata è al 100%: per un valore inferiore scegli lo stato «In corso»",
    path: ["progress"],
  });
export type ActivityInput = z.infer<typeof activitySchema>;

const reportWorkerSchema = z.object({
  employeeId: z.string().min(1, "Seleziona la persona"),
  hours: num("Ore").refine((n) => n > 0 && n <= 16, "Ore: valore tra 0,5 e 16"),
});
const reportWorkLineSchema = z.object({
  id: z.string(),
  description: req("Lavorazione").max(500),
  activityId: optionalId,
  quantity: nonNegative("Quantità").nullable(),
  unit: z.string().max(20),
});
const reportMaterialSchema = z.object({
  id: z.string(),
  productId: req("Prodotto"),
  quantity: positive("Quantità"),
  source: z.enum(["magazzino", "cantiere"]),
  warehouseId: optionalId,
  movementId: optionalId,
});

/** Schema completo, richiesto per l'INVIO del rapportino. */
export const reportSchema = z.object({
  siteId: req("Cantiere"),
  date: isoDate("Data"),
  weather: z.enum(["sereno", "nuvoloso", "pioggia", "neve", "vento", "nebbia"]),
  temperature: num("Temperatura").nullable(),
  workers: z.array(reportWorkerSchema).min(1, "Indica almeno una persona presente"),
  works: z.array(reportWorkLineSchema).min(1, "Descrivi almeno una lavorazione svolta"),
  materials: z.array(reportMaterialSchema),
  problems: z.string().max(2000),
  delays: z.string().max(2000),
  incident: z.object({ occurred: z.boolean(), description: z.string().max(2000) }),
  notes: z.string().max(2000),
  photoIds: z.array(z.string()).max(12, "Massimo 12 fotografie per rapportino"),
});

/** Schema per il salvataggio in BOZZA: personale e lavorazioni possono essere incompleti. */
export const reportDraftSchema = reportSchema.extend({
  workers: z.array(reportWorkerSchema),
  works: z.array(reportWorkLineSchema.extend({ description: z.string().max(500) })),
});
export type ReportInput = z.infer<typeof reportSchema>;

export const productSchema = z.object({
  sku: req("SKU").max(30).regex(/^[A-Z0-9-]+$/i, "SKU: usa solo lettere, numeri e trattini"),
  name: req("Nome").max(160),
  category: z.enum(["cementi_leganti", "laterizi", "materiali_edili", "ferramenta", "impiantistica", "elettrico", "idraulica", "pitture", "attrezzature", "dpi", "varie"]),
  description: z.string().max(1000),
  unit: z.enum(["pz", "sacchi", "kg", "t", "l", "m", "m2", "m3", "conf"]),
  minStock: nonNegative("Scorta minima"),
  unitCost: nonNegative("Costo unitario"),
  supplierId: optionalId,
  location: z.string().max(60),
  active: z.boolean(),
});
export type ProductInput = z.infer<typeof productSchema>;

export const movementTypeEnum = z.enum(["carico_iniziale", "acquisto", "scarico_cantiere", "reso_cantiere", "trasferimento", "rettifica", "reso_fornitore"]);

export const manualMovementSchema = z.object({
  type: movementTypeEnum,
  productId: req("Prodotto"),
  quantity: positive("Quantità"),
  fromWarehouseId: optionalId,
  toWarehouseId: optionalId,
  siteId: optionalId,
  supplierId: optionalId,
  adjustment: z.enum(["aumento", "diminuzione"]),
  reason: z.string().max(300),
  documentRef: z.string().max(60),
});
export type ManualMovementInput = z.infer<typeof manualMovementSchema>;

export const consumptionSchema = z.object({
  siteId: req("Cantiere"),
  warehouseId: req("Magazzino"),
  productId: req("Prodotto"),
  quantity: positive("Quantità"),
  note: z.string().max(300),
});
export type ConsumptionInput = z.infer<typeof consumptionSchema>;

export const requestSchema = z.object({
  siteId: req("Cantiere"),
  neededBy: isoDate("Data necessaria"),
  priority: z.enum(["bassa", "media", "alta", "urgente"]),
  items: z
    .array(z.object({ productId: req("Prodotto"), quantityRequested: positive("Quantità"), note: z.string().max(200) }))
    .min(1, "Aggiungi almeno un prodotto"),
  notes: z.string().max(1000),
});
export type RequestInput = z.infer<typeof requestSchema>;

export const orderSchema = z.object({
  supplierId: req("Fornitore"),
  siteId: optionalId,
  orderDate: isoDate("Data ordine"),
  expectedDate: isoDate("Data consegna prevista"),
  items: z
    .array(z.object({ productId: req("Prodotto"), quantity: positive("Quantità"), unitPrice: nonNegative("Prezzo") }))
    .min(1, "Aggiungi almeno una riga"),
  notes: z.string().max(1000),
});
export type OrderInput = z.infer<typeof orderSchema>;

export const employeeSchema = z.object({
  firstName: req("Nome").max(60),
  lastName: req("Cognome").max(60),
  jobTitle: req("Ruolo"),
  phone: z.string().max(30),
  email: z.union([z.literal(""), z.email("Email non valida")]),
  siteId: optionalId,
  status: z.enum(["attivo", "ferie", "malattia", "non_attivo"]),
  hireDate: isoDate("Data assunzione"),
  skills: z.array(z.string()),
  hourlyCost: nonNegative("Costo orario"),
  notes: z.string().max(1000),
});
export type EmployeeInput = z.infer<typeof employeeSchema>;

export const supplierSchema = z.object({
  name: req("Ragione sociale").max(160),
  contactName: z.string().max(80),
  phone: z.string().max(30),
  email: z.union([z.literal(""), z.email("Email non valida")]),
  address: z.string().max(160),
  city: z.string().max(80),
  vatNumber: z.string().max(40),
  categories: z.array(z.string()),
  notes: z.string().max(1000),
});
export type SupplierInput = z.infer<typeof supplierSchema>;

export const equipmentSchema = z.object({
  code: req("Codice inventario").max(20),
  name: req("Nome").max(120),
  category: z.enum(["mezzi_movimento_terra", "veicoli", "sollevamento", "opere_provvisionali", "macchinari", "utensili"]),
  status: z.enum(["disponibile", "in_uso", "manutenzione", "fuori_servizio"]),
  siteId: optionalId,
  responsibleId: optionalId,
  purchaseDate: isoDate("Data acquisto"),
  nextMaintenance: isoDate("Prossima manutenzione").nullable(),
  dailyCost: nonNegative("Costo giornaliero"),
  notes: z.string().max(1000),
});
export type EquipmentInput = z.infer<typeof equipmentSchema>;

export const documentSchema = z.object({
  name: req("Nome").max(160),
  category: z.enum(["contratti", "preventivi", "ordini", "ddt", "rapportini", "fotografie", "tecnici", "sicurezza", "altro"]),
  siteId: optionalId,
  date: isoDate("Data"),
  status: z.enum(["bozza", "valido", "archiviato"]),
  expiryDate: isoDate("Scadenza").nullable(),
  notes: z.string().max(1000),
});
export type DocumentInput = z.infer<typeof documentSchema>;

export const expenseSchema = z.object({
  siteId: req("Cantiere"),
  category: z.enum(["fornitori", "mezzi", "altri"]),
  nature: z.enum(["registrato", "stimato"]),
  description: req("Descrizione").max(200),
  amount: positive("Importo"),
  date: isoDate("Data"),
  supplierId: optionalId,
  documentRef: z.string().max(60),
});
export type ExpenseInput = z.infer<typeof expenseSchema>;

export const issueSchema = z.object({
  siteId: req("Cantiere"),
  title: req("Titolo").max(140),
  description: z.string().max(2000),
  severity: z.enum(["bassa", "media", "alta"]),
  photoIds: z.array(z.string()).max(6),
});
export type IssueInput = z.infer<typeof issueSchema>;

/** Restituisce il primo messaggio di errore di uno schema, utile nei servizi. */
export function firstZodError(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Dati non validi";
}
