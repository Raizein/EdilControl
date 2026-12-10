import { describe, expect, it } from "vitest";
import { parseServerError } from "@/repositories/supabase/supabase-repository";

describe("Codici d'errore del server (EC_*)", () => {
  it("riconosce il codice e restituisce il testo per l'utente", () => {
    expect(parseServerError({ message: "EC_GIACENZA: giacenza insufficiente per \"Cemento\" in Magazzino Centrale: disponibili 3, richiesti 5" })).toEqual({
      code: "EC_GIACENZA",
      message: "Giacenza insufficiente per \"Cemento\" in Magazzino Centrale: disponibili 3, richiesti 5.",
    });
    expect(parseServerError({ message: "EC_CHIAVE: questa operazione risulta già registrata con dati diversi." })?.code).toBe("EC_CHIAVE");
    expect(parseServerError({ message: "EC_STATO: Furgone è chiuso" })?.message).toBe("Furgone è chiuso.");
  });
  it("un errore senza codice non mostra dettagli tecnici", () => {
    const res = parseServerError({ message: "duplicate key value violates unique constraint \"x\"" });
    expect(res?.code).toBeNull();
    expect(res?.message).not.toMatch(/duplicate key/);
  });
  it("nessun errore → null", () => {
    expect(parseServerError(null)).toBeNull();
  });
});
