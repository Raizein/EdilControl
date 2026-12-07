import type { Product, Unit } from "@/types/domain";
import { UNIT } from "@/config/labels";
import { DomainError } from "@/lib/domain/core";

/**
 * Regola unica di quantità e precisione per unità di misura.
 *
 * Pezzi, sacchi e confezioni si contano solo a numeri interi; le unità divisibili ammettono al massimo
 * i decimali dichiarati in `UNIT` (kg, t, m², m³: 2; l, m: 1). Una quantità con più decimali viene
 * RIFIUTATA, non arrotondata: lo schermo mostra al massimo quei decimali e un valore come 0,255 t
 * comparirebbe come 0,26 t pur essendo registrato diversamente.
 *
 * La usano i servizi di dominio (movimenti, richieste, approvazioni, consegne, ordini, ricevimenti,
 * rapportini, «Registra lavoro», scorta minima) e i moduli, così il messaggio è lo stesso ovunque.
 */

export function unitDecimals(unit: Unit): number {
  return UNIT[unit].decimals;
}

/** Vero se `qty` è un numero finito con non più decimali di quelli ammessi dall'unità. */
export function fitsUnitPrecision(qty: number, unit: Unit): boolean {
  if (!Number.isFinite(qty)) return false;
  const scaled = qty * 10 ** unitDecimals(unit);
  // Tolleranza solo per l'errore di rappresentazione dei decimali (es. 1,15 × 100 = 114,99999999999999).
  return Math.abs(scaled - Math.round(scaled)) <= 1e-9 * Math.max(1, Math.abs(scaled));
}

function decimalsText(decimals: number): string {
  return decimals === 1 ? "un decimale" : `${decimals} decimali`;
}

/** Indicazione breve da mostrare sotto il campo quantità. */
export function precisionHint(unit: Unit): string {
  const d = unitDecimals(unit);
  return d === 0 ? "Solo numeri interi" : `Al massimo ${decimalsText(d)}`;
}

export interface QuantityRuleOptions {
  /** Ammette lo zero (approvazione ridotta a zero di una riga, scorta minima). Default: no. */
  allowZero?: boolean;
  /** Soggetto del messaggio, es. "La quantità approvata". Default: "La quantità". */
  what?: string;
}

/**
 * Messaggio d'errore per una quantità espressa in `unit`, oppure `null` se è valida.
 * Controlla: numero finito, positivo (o zero se ammesso) e precisione dell'unità.
 */
export function quantityError(qty: number, unit: Unit, opts: QuantityRuleOptions = {}): string | null {
  const what = opts.what ?? "La quantità";
  if (!Number.isFinite(qty)) return `${what}: inserisci un numero.`;
  if (opts.allowZero ? qty < 0 : qty <= 0) {
    return opts.allowZero ? `${what} non può essere negativa.` : `${what} deve essere maggiore di zero.`;
  }
  if (!fitsUnitPrecision(qty, unit)) {
    const u = UNIT[unit];
    return u.decimals === 0
      ? `${what} in ${u.label.toLowerCase()} deve essere un numero intero.`
      : `${what} in ${u.label.toLowerCase()} ammette al massimo ${decimalsText(u.decimals)}.`;
  }
  return null;
}

/** Versione per i servizi: lancia un errore di dominio che nomina l'articolo. */
export function assertQuantity(qty: number, product: Pick<Product, "name" | "unit">, opts: QuantityRuleOptions = {}): void {
  const error = quantityError(qty, product.unit, opts);
  if (error) throw new DomainError(`«${product.name}»: ${error.charAt(0).toLowerCase()}${error.slice(1)}`);
}

/**
 * Attributi del campo numerico coerenti con l'unità: tastiera senza virgola per le unità intere.
 * Per le unità divisibili lo step resta "any" (le frecce avanzano di 1); la precisione la controlla `quantityError`.
 */
export function quantityInputProps(unit: Unit | null | undefined): { inputMode: "numeric" | "decimal"; step: 1 | "any" } {
  return unit && unitDecimals(unit) === 0 ? { inputMode: "numeric", step: 1 } : { inputMode: "decimal", step: "any" };
}

/** Arrotonda PER ECCESSO alla precisione dell'unità (per proposte di quantità, mai per correggere un dato inserito). */
export function ceilToUnit(qty: number, unit: Unit): number {
  const f = 10 ** unitDecimals(unit);
  // Il piccolo margine evita che 0,1 + 0,2 diventi 0,31 per l'errore di rappresentazione.
  return Math.ceil(qty * f - 1e-9) / f;
}
