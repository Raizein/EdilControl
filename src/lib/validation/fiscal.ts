/**
 * Partita IVA e IBAN dei fornitori: stesse regole delle funzioni del server (migrazione 0024, `_vat_check`,
 * `_vat_key`, `_iban_check`), così la demo e la validazione locale rispondono come il database.
 */

const EU_PREFIX = /^(AT|BE|BG|CY|CZ|DE|DK|EE|EL|ES|FI|FR|HR|HU|IE|LT|LU|LV|MT|NL|PL|PT|RO|SE|SI|SK|XI)[0-9A-Z]{2,13}$/;

/** Chiave di confronto: maiuscole, solo lettere e cifre, prefisso IT tolto davanti a 11 cifre. */
export function vatKey(value: string): string {
  return value.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^IT([0-9]{11})$/, "$1");
}

/** Forma normalizzata (maiuscole, senza spazi, punti o trattini). */
export function normalizeVat(value: string): string {
  return value.toUpperCase().replace(/[\s.-]/g, "");
}

/** Cifra di controllo della partita IVA italiana (11 cifre). */
function italianVatOk(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    let x = Number(digits[i]);
    if (i % 2 === 1) {
      x *= 2;
      if (x > 9) x -= 9;
    }
    sum += x;
  }
  return (10 - (sum % 10)) % 10 === Number(digits[10]);
}

/** Messaggio d'errore della partita IVA, o `null` se valida (vuota compresa). */
export function vatError(value: string): string | null {
  const v = normalizeVat(value);
  if (v === "") return null;
  if (/^(IT)?[0-9]{11}$/.test(v)) return italianVatOk(v.slice(-11)) ? null : "Partita IVA non valida: controlla le 11 cifre";
  if (EU_PREFIX.test(v)) return null;
  return "Partita IVA non valida: 11 cifre per l'Italia, oppure prefisso UE di 2 lettere e il numero";
}

export function normalizeIban(value: string): string {
  return value.toUpperCase().replace(/\s/g, "");
}

/** Messaggio d'errore dell'IBAN (formato e controllo mod 97), o `null` se valido (vuoto compreso). */
export function ibanError(value: string): string | null {
  const v = normalizeIban(value);
  if (v === "") return null;
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(v) || (v.startsWith("IT") && v.length !== 27)) {
    return "IBAN non valido: controlla lunghezza e caratteri";
  }
  const rearranged = v.slice(4) + v.slice(0, 4);
  let mod = 0;
  for (const c of rearranged) {
    const n = /[0-9]/.test(c) ? c : String(c.charCodeAt(0) - 55);
    mod = (mod * (n.length === 2 ? 100 : 10) + Number(n)) % 97;
  }
  return mod === 1 ? null : "IBAN non valido: il codice di controllo non torna";
}

/** IBAN mascherato per elenchi e messaggi: solo le ultime 4 cifre. */
export function maskIban(value: string | null | undefined): string {
  if (!value) return "";
  return `•••• ${value.slice(-4)}`;
}
