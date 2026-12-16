/**
 * Documenti di trasporto (0025): numeri, etichette e calcoli condivisi da elenco, modulo, stampa e azioni.
 * Funzioni pure (testate in tests/ddt.test.ts). Le regole sono le stesse delle funzioni SQL della 0025.
 */
import type { DdtCreditNoteStatus, DdtDocument, DdtKind, DdtLine, DdtParty, DdtReturnReason, DdtStatus, DemoDatabase, ID, Organization } from "@/types/domain";
import { UNIT } from "@/config/labels";
import type { LabelDef } from "@/config/labels";

/** Serie unica dei DDT in uscita. */
export const DDT_SERIES = "U";

export const DDT_STATUS: Record<DdtStatus, LabelDef> = {
  bozza: { label: "Bozza", tone: "neutral" },
  emesso: { label: "Emesso", tone: "success" },
  annullato: { label: "Annullato", tone: "danger" },
};
/** Il DDT del fornitore non si «emette»: si registra. */
export const DDT_IN_STATUS: Record<Exclude<DdtStatus, "bozza">, LabelDef> = {
  emesso: { label: "Registrato", tone: "success" },
  annullato: { label: "Annullato", tone: "danger" },
};
export const DDT_KIND: Record<DdtKind, string> = {
  entrata: "DDT del fornitore",
  reso_fornitore: "Reso a fornitore",
  generico: "DDT in uscita",
  operazione: "Da operazione di magazzino",
};

/** Etichetta del tipo: il DDT in entrata senza fornitore è quello del cliente (carico cliente, 0026). */
export function ddtKindLabel(d: Pick<DdtDocument, "kind" | "direction" | "supplierId">): string {
  if (d.direction === "entrata" && !d.supplierId) return "DDT del cliente";
  return DDT_KIND[d.kind];
}
export const DDT_RETURN_REASON: Record<DdtReturnReason, string> = {
  difettoso: "Difettoso",
  non_conforme: "Non conforme",
  eccedenza: "Eccedenza",
  altro: "Altro",
};
export const DDT_CREDIT_NOTE: Record<DdtCreditNoteStatus, LabelDef> = {
  attesa: { label: "Nota di credito in attesa", tone: "warning" },
  ricevuta: { label: "Nota di credito ricevuta", tone: "success" },
  non_dovuta: { label: "Nota di credito non dovuta", tone: "neutral" },
};

/** «gg/mm/aaaa» da una data ISO (AAAA-MM-GG), senza fuso: è già la data del documento. */
export function formatDocDate(date: string | null | undefined): string {
  if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date)) return "—";
  const [y, m, d] = date.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

/** «N del gg/mm/aaaa» (serie diversa da U: «N/serie del …»). Bozza: «Bozza». */
export function formatDdtNumber(d: Pick<DdtDocument, "number" | "docDate" | "series" | "direction" | "supplierNumber">): string {
  if (d.direction === "entrata") return `${d.supplierNumber || "—"} del ${formatDocDate(d.docDate)}`;
  if (d.number === null) return "Bozza";
  const n = d.series && d.series !== DDT_SERIES ? `${d.number}/${d.series}` : String(d.number);
  return `${n} del ${formatDocDate(d.docDate)}`;
}

/** Riferimento breve «N/AAAA» (uscita) o «n. X del fornitore». */
export function formatDdtRef(d: Pick<DdtDocument, "number" | "year" | "series" | "direction" | "supplierNumber">): string {
  if (d.direction === "entrata") return `n. ${d.supplierNumber || "—"}`;
  if (d.number === null || d.year === null) return "bozza";
  return d.series && d.series !== DDT_SERIES ? `${d.number}/${d.series}/${d.year}` : `${d.number}/${d.year}`;
}

/** Unità di misura stampabile (codice interno → abbreviazione). */
export function unitLabel(unit: string): string {
  return (UNIT as Record<string, { short: string } | undefined>)[unit]?.short ?? unit;
}

/** Confronto senza maiuscole e con gli spazi ridotti a uno (come `_ddt_norm`). */
export function normText(s: string | null | undefined): string {
  return (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Numero del fornitore: maiuscolo, senza spazi (come `_ddt_supplier_number_norm`). */
export function normSupplierNumber(s: string): string {
  return s.replace(/\s+/g, "").toUpperCase();
}

/** Data di oggi a Roma (AAAA-MM-GG): anno e data dei DDT seguono il fuso dell'azienda, non quello del dispositivo. */
export function romeDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Etichetta del campo fiscale nei riquadri mittente/destinatario (modulo e stampa). */
export const TAX_ID_LABEL = "P.IVA / C.F.";
export const TAX_ID_MAX = 20;

/** P.IVA o codice fiscale mentre si scrive: maiuscole, solo lettere e cifre, al massimo 20 caratteri (nessuna cifra di controllo). */
export function normTaxId(v: string | null | undefined): string {
  return (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, TAX_ID_MAX);
}

/**
 * P.IVA o codice fiscale copiati da un'anagrafica (azienda, fornitore), stessa regola di `_ddt_tax_id_norm`:
 * maiuscole, senza spazi, punti, trattini e barre, ignorando quanto segue una parentesi; se non è valido, vuoto.
 */
export function taxIdFrom(v: string | null | undefined): string {
  const t = (v ?? "").split("(")[0].toUpperCase().replace(/[\s./-]/g, "");
  return /^[A-Z0-9]{1,20}$/.test(t) ? t : "";
}

/** Mittente proposto: l'azienda (ragione sociale e sede operativa, altrimenti legale). */
export function companyParty(org: Organization): DdtParty {
  const address =
    org.operatingAddress?.trim() || org.legalAddress?.trim() || [org.address, org.city].map((x) => x?.trim()).filter(Boolean).join(", ");
  return { name: org.legalName?.trim() || org.name, address, vat: taxIdFrom(org.vatNumber) || taxIdFrom(org.fiscalCode), place: org.operatingAddress?.trim() ?? "" };
}

export function emptyParty(): DdtParty {
  return { name: "", address: "", vat: "", place: "" };
}

export function ddtList(db: Pick<DemoDatabase, "ddtDocuments">): DdtDocument[] {
  return db.ddtDocuments ?? [];
}

/**
 * Suggerimenti di mittente o destinatario (stessa regola di `ddt_party_suggestions`): valori dei DDT emessi o
 * registrati, dal più recente, senza doppioni (ragione sociale + indirizzo), al massimo 10; per il mittente prima
 * l'azienda. `query` cerca in ragione sociale e indirizzo ignorando maiuscole e spazi.
 */
export function partySuggestions(
  db: Pick<DemoDatabase, "ddtDocuments" | "organization">,
  role: "mittente" | "destinatario",
  query = "",
): (DdtParty & { source: "azienda" | "ddt" })[] {
  const q = normText(query);
  const out: (DdtParty & { source: "azienda" | "ddt" })[] = [];
  const seen = new Set<string>();
  const key = (p: DdtParty) => `${normText(p.name)}|${normText(p.address)}`;
  const matches = (p: DdtParty) => !q || normText(p.name).includes(q) || normText(p.address).includes(q);
  if (role === "mittente") {
    const co = companyParty(db.organization);
    if (co.name.trim()) {
      seen.add(key(co));
      if (matches(co)) out.push({ ...co, source: "azienda" });
    }
  }
  const issued = ddtList(db)
    .filter((d) => d.issuedAt)
    .sort((a, b) => (b.issuedAt ?? "").localeCompare(a.issuedAt ?? ""));
  for (const d of issued) {
    const p = role === "mittente" ? d.sender : d.recipient;
    if (!p.name.trim() || seen.has(key(p))) continue;
    seen.add(key(p));
    if (matches(p)) out.push({ ...p, source: "ddt" });
    if (out.length >= 10) break;
  }
  return out.slice(0, 10);
}

export type DdtTextField = "port" | "transportBy" | "goodsAppearance" | "carrier" | "causale";
const FIELD_BASE: Record<DdtTextField, string[]> = {
  port: ["Franco", "Assegnato"],
  transportBy: ["Mittente", "Destinatario", "Vettore"],
  goodsAppearance: ["Pallet", "Scatole", "Sfuso", "Fasci", "Sacchi"],
  carrier: [],
  causale: ["Reso a fornitore", "Conto lavorazione", "Conto visione", "Trasferimento a cantiere", "Vendita"],
};

/** Valori liberi già usati (dal più recente) più le proposte di base, senza doppioni (come `ddt_field_suggestions`). */
export function fieldSuggestions(db: Pick<DemoDatabase, "ddtDocuments">, field: DdtTextField, query = ""): string[] {
  const q = normText(query);
  const seen = new Set<string>();
  const out: string[] = [];
  const used = ddtList(db)
    .filter((d) => d.issuedAt && d.direction === "uscita")
    .sort((a, b) => (b.issuedAt ?? "").localeCompare(a.issuedAt ?? ""))
    .map((d) => d[field]);
  for (const v of [...used, ...FIELD_BASE[field]]) {
    const k = normText(v);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    if (!q || k.includes(q)) out.push(v);
  }
  return out.slice(0, 10);
}

/** Quantità già resa per ogni riga del DDT di arrivo (resi emessi, non annullati). */
export function returnedByLine(db: Pick<DemoDatabase, "ddtDocuments">, originalId: ID): Map<ID, number> {
  const m = new Map<ID, number>();
  for (const d of ddtList(db)) {
    if (d.kind !== "reso_fornitore" || d.status !== "emesso" || d.originalDdtId !== originalId) continue;
    for (const l of d.lines) if (l.originalLineId) m.set(l.originalLineId, round3((m.get(l.originalLineId) ?? 0) + l.quantity));
  }
  return m;
}

/** Quanto si può ancora restituire di una riga: ricevuto − già reso. */
export function returnableOf(db: Pick<DemoDatabase, "ddtDocuments">, original: DdtDocument, line: DdtLine): number {
  return Math.max(0, round3(line.quantity - (returnedByLine(db, original.id).get(line.id) ?? 0)));
}

/** DDT in entrata valido (non annullato) di un ricevimento, se c'è. */
export function incomingOfDelivery(db: Pick<DemoDatabase, "ddtDocuments">, deliveryId: ID): DdtDocument | undefined {
  return ddtList(db).find((d) => d.direction === "entrata" && d.status !== "annullato" && d.deliveryId === deliveryId);
}

/** Ricevimenti senza DDT del fornitore registrato («DDT non registrato»). */
export function deliveriesWithoutDdt(db: Pick<DemoDatabase, "ddtDocuments" | "purchaseOrders">) {
  const out: { orderId: ID; orderNumber: string; supplierId: ID; deliveryId: ID; date: string; ddtNumber: string }[] = [];
  for (const o of db.purchaseOrders) {
    for (const d of o.deliveries) {
      if (!incomingOfDelivery(db, d.id)) out.push({ orderId: o.id, orderNumber: o.number, supplierId: o.supplierId, deliveryId: d.id, date: d.date, ddtNumber: d.ddtNumber });
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** Righe per pagina della stampa: la prima pagina ha trasporto e firme solo se è anche l'ultima. */
export const PRINT_ROWS_SINGLE = 19;
export const PRINT_ROWS_FIRST = 26;
export const PRINT_ROWS_MIDDLE = 33;
export const PRINT_ROWS_LAST = 25;

/**
 * Divide le righe in pagine A4. Una pagina sola se ci stanno (righe vuote fino a riempire); altrimenti la prima
 * e le intermedie senza trasporto e firme, l'ultima con trasporto e firme. Intestazione e testata ripetute.
 */
export function paginateLines<T>(lines: T[]): { lines: T[]; filler: number; last: boolean }[] {
  if (lines.length <= PRINT_ROWS_SINGLE) return [{ lines, filler: PRINT_ROWS_SINGLE - lines.length, last: true }];
  const pages: { lines: T[]; filler: number; last: boolean }[] = [];
  let rest = lines;
  let first = true;
  while (rest.length > 0) {
    const cap = first ? PRINT_ROWS_FIRST : PRINT_ROWS_MIDDLE;
    if (rest.length <= PRINT_ROWS_LAST) {
      pages.push({ lines: rest, filler: PRINT_ROWS_LAST - rest.length, last: true });
      rest = [];
    } else {
      // Lascia almeno una riga all'ultima pagina, dove stanno trasporto e firme.
      const take = Math.min(cap, rest.length - 1);
      pages.push({ lines: rest.slice(0, take), filler: cap - take, last: false });
      rest = rest.slice(take);
    }
    first = false;
  }
  return pages;
}
