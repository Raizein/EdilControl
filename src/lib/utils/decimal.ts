/**
 * Numeri scritti nei campi (quantità, prezzi, ore, misure) come si scrivono in Italia.
 *
 * - Virgola decimale («12,5»); il punto è accettato («12.5»).
 * - Separatore delle migliaia: il punto quando c'è anche la virgola («1.250,5») o quando i punti sono più di uno
 *   («1.250.000»); la virgola quando c'è anche il punto dopo («1,250.5»). Un solo punto senza virgola è decimale.
 * - Spazi ignorati («1 250,5»). Segno meno ammesso: la regola «maggiore di zero» la applica il modulo.
 * - Qualunque altra cosa (lettere, esponenti, separatori nel posto sbagliato) non è un numero: NaN, mai un valore
 *   indovinato.
 *
 * I campi usano `type="text"` con `inputMode="decimal"`: il `type="number"` del browser scartava la virgola
 * («12,5» diventava 125) o la rifiutava, a seconda di browser e lingua.
 */

const DIGITS = /^\d*$/;

function grouped(intPart: string, sep: "." | ","): boolean {
  const re = sep === "." ? /^\d{1,3}(\.\d{3})+$/ : /^\d{1,3}(,\d{3})+$/;
  return re.test(intPart);
}

/** Numero dal testo del campo: `null` se vuoto, `NaN` se non è un numero. */
export function parseDecimalOrNull(text: string | number | null | undefined): number | null {
  if (text === null || text === undefined) return null;
  if (typeof text === "number") return Number.isFinite(text) ? text : Number.NaN;
  const s = text.replace(/[\s\u00a0\u202f]/g, "");
  if (s === "") return null;
  const negative = s.startsWith("-");
  const body = negative ? s.slice(1) : s;
  if (!/^[\d.,]+$/.test(body) || !/\d/.test(body)) return Number.NaN;

  const lastDot = body.lastIndexOf(".");
  const lastComma = body.lastIndexOf(",");
  const dots = body.split(".").length - 1;
  const commas = body.split(",").length - 1;
  let intPart: string;
  let decPart = "";

  if (dots && commas) {
    const dec: "." | "," = lastDot > lastComma ? "." : ",";
    const thousands: "." | "," = dec === "." ? "," : ".";
    if ((dec === "." ? dots : commas) !== 1) return Number.NaN;
    const at = dec === "." ? lastDot : lastComma;
    intPart = body.slice(0, at);
    decPart = body.slice(at + 1);
    if (!grouped(intPart, thousands)) return Number.NaN;
    intPart = intPart.split(thousands).join("");
  } else if (commas) {
    if (commas !== 1) return Number.NaN;
    [intPart, decPart] = body.split(",");
  } else if (dots > 1) {
    if (!grouped(body, ".")) return Number.NaN;
    intPart = body.split(".").join("");
  } else if (dots === 1) {
    [intPart, decPart] = body.split(".");
  } else {
    intPart = body;
  }

  if (!DIGITS.test(intPart) || !DIGITS.test(decPart)) return Number.NaN;
  const n = Number(`${intPart || "0"}.${decPart || "0"}`);
  if (!Number.isFinite(n)) return Number.NaN;
  return negative ? -n : n;
}

/** Come `parseDecimalOrNull`, ma il campo vuoto vale `NaN` (come il vecchio `valueAsNumber`). */
export function parseDecimal(text: string | number | null | undefined): number {
  const n = parseDecimalOrNull(text);
  return n === null ? Number.NaN : n;
}

/** Testo del campo per un valore salvato: virgola decimale, nessun separatore delle migliaia. */
export function formatDecimalInput(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "";
  return String(value).replace(".", ",");
}
