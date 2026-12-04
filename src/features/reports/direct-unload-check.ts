import type { DemoDatabase, ID, ISODate, ReportMaterialLine } from "@/types/domain";
import { toISODate } from "@/lib/utils/dates";

/**
 * Controllo informativo sul possibile doppio scarico tra «Materiale usato» e rapportino.
 *
 * «Materiale usato» scarica subito il magazzino (movimento `scarico_cantiere` con
 * `sourceType: "consumo"`) senza collegarsi ad alcun rapportino. Se nello stesso cantiere e
 * nello stesso giorno il rapportino indica lo stesso prodotto "Dal magazzino", all'invio
 * partirebbe un secondo scarico. Non è detto che si tratti dello stesso consumo: il controllo
 * segnala solo la coincidenza, non blocca nulla e non modifica le righe.
 *
 * Sola lettura: nessuna modifica al database.
 */

export interface DirectUnloadOverlap {
  /** Quantità totale scaricata con «Materiale usato» per prodotto, cantiere e giorno. */
  quantity: number;
  /** Numero di scarichi «Materiale usato» che coincidono. */
  count: number;
}

export interface DirectUnloadCheckInput {
  siteId: ID;
  date: ISODate;
  materials: ReadonlyArray<Pick<ReportMaterialLine, "id" | "productId" | "source" | "movementId">>;
}

/**
 * Restituisce, per ogni riga "Dal magazzino" non ancora scaricata dal rapportino, gli scarichi
 * «Materiale usato» dello stesso prodotto, nello stesso cantiere e nella stessa data (giorno locale).
 * Le righe senza coincidenze non compaiono nella mappa.
 */
export function directUnloadOverlaps(db: Pick<DemoDatabase, "movements">, input: DirectUnloadCheckInput): Map<ID, DirectUnloadOverlap> {
  const result = new Map<ID, DirectUnloadOverlap>();
  if (!input.siteId || !input.date) return result;

  const byProduct = new Map<ID, DirectUnloadOverlap>();
  for (const m of db.movements) {
    if (m.sourceType !== "consumo" || m.type !== "scarico_cantiere" || m.siteId !== input.siteId) continue;
    if (toISODate(new Date(m.occurredAt)) !== input.date) continue;
    const prev = byProduct.get(m.productId) ?? { quantity: 0, count: 0 };
    byProduct.set(m.productId, { quantity: prev.quantity + m.quantity, count: prev.count + 1 });
  }
  if (byProduct.size === 0) return result;

  for (const line of input.materials) {
    // Le righe già scaricate dal rapportino hanno prodotto e provenienza bloccati: nessun avviso.
    if (line.source !== "magazzino" || line.movementId || !line.productId) continue;
    const hit = byProduct.get(line.productId);
    if (hit) result.set(line.id, hit);
  }
  return result;
}
