import { describe, expect, it } from "vitest";
import { formatDecimalInput, parseDecimal, parseDecimalOrNull } from "@/lib/utils/decimal";

/**
 * Campi numerici (quantità, prezzi, ore, misure): si scrive come in Italia, con la virgola, ma il punto
 * è accettato. Prima i campi `type="number"` scartavano la virgola: «12,5» diventava 125.
 */
describe("lettura dei numeri scritti nei campi", () => {
  it("virgola o punto come separatore decimale", () => {
    expect(parseDecimal("12,5")).toBe(12.5);
    expect(parseDecimal("12.5")).toBe(12.5);
    expect(parseDecimal("0,25")).toBe(0.25);
    expect(parseDecimal(",5")).toBe(0.5);
    expect(parseDecimal("12")).toBe(12);
    expect(parseDecimal(" 12,5 ")).toBe(12.5);
  });

  it("migliaia con il punto (italiano) o con la virgola (inglese)", () => {
    expect(parseDecimal("1.250,5")).toBe(1250.5);
    expect(parseDecimal("1,250.5")).toBe(1250.5);
    expect(parseDecimal("1.250.000")).toBe(1250000);
    expect(parseDecimal("1.250.000,75")).toBe(1250000.75);
    expect(parseDecimal("1 250,5")).toBe(1250.5);
  });

  it("vuoto: nessun valore", () => {
    expect(parseDecimalOrNull("")).toBeNull();
    expect(parseDecimalOrNull("   ")).toBeNull();
    expect(Number.isNaN(parseDecimal(""))).toBe(true);
  });

  it("testo o numeri malformati: non validi (NaN), mai un numero inventato", () => {
    for (const t of ["abc", "12a", "1,2,3", "1..5", "1.25.5,3,4", "12,5.3", "1.2,5", "--3", "+", "-", ",", "e5", "1e3"]) {
      expect(Number.isNaN(parseDecimal(t)), t).toBe(true);
    }
  });

  it("negativo: letto come negativo, lo rifiuta la validazione del modulo", () => {
    expect(parseDecimal("-12,5")).toBe(-12.5);
    expect(parseDecimal("-1.250,5")).toBe(-1250.5);
  });

  it("il valore salvato si mostra con la virgola", () => {
    expect(formatDecimalInput(12.5)).toBe("12,5");
    expect(formatDecimalInput(1250.75)).toBe("1250,75");
    expect(formatDecimalInput(3)).toBe("3");
    expect(formatDecimalInput(null)).toBe("");
    expect(formatDecimalInput(Number.NaN)).toBe("");
  });
});
