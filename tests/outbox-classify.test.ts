import { describe, expect, it } from "vitest";
import { classifyError, RemoteWriteError } from "@/repositories/supabase/server-errors";

const server = (code: string, message = "errore", status = 400) => new RemoteWriteError("server", { code, message }, status);

describe("Classificazione degli errori della coda", () => {
  it.each([
    ["rete", new RemoteWriteError("network"), "transient"],
    ["fetch fallita", new TypeError("Failed to fetch"), "transient"],
    ["timeout", Object.assign(new Error("signal timed out"), { name: "TimeoutError" }), "transient"],
    ["HTTP 502", server("", "Bad gateway", 502), "transient"],
    ["HTTP 503", server("", "Service unavailable", 503), "transient"],
    ["serializzazione 40001", server("40001"), "transient"],
    ["deadlock 40P01", server("40P01"), "transient"],
    ["statement timeout 57014", server("57014"), "transient"],
    ["401", server("", "Unauthorized", 401), "auth"],
    ["JWT scaduto", server("PGRST303", "JWT expired", 401), "auth"],
    ["EC_GIACENZA", server("P0001", "EC_GIACENZA: giacenza insufficiente"), "rejected"],
    ["EC_PERMESSO", server("P0001", "EC_PERMESSO: cantiere non accessibile"), "rejected"],
    ["EC_STATO", server("P0001", "EC_STATO: il rapportino è già stato inviato"), "rejected"],
    ["EC_DATI", server("P0001", "EC_DATI: quantità non valida"), "rejected"],
    ["EC_CHIAVE", server("P0001", "EC_CHIAVE: chiave già usata con dati diversi"), "rejected"],
    ["check 23514", server("23514", "new row violates check constraint"), "rejected"],
    ["permessi 42501", server("42501", "permission denied", 403), "rejected"],
    ["funzione assente", server("PGRST202", "Could not find the function", 404), "unknown"],
    ["P0001 senza codice EC", server("P0001", "qualcosa"), "unknown"],
    ["errore qualsiasi", new Error("boh"), "unknown"],
  ])("%s → %s", (_name, err, kind) => {
    expect(classifyError(err).kind).toBe(kind);
  });

  it("rifiutata: messaggio in italiano senza codice tecnico, codice EC_* conservato", () => {
    const c = classifyError(server("P0001", "EC_GIACENZA: giacenza insufficiente per \"Cemento\": disponibili 3, richiesti 5"));
    expect(c).toEqual({ kind: "rejected", code: "EC_GIACENZA", message: "Giacenza insufficiente per \"Cemento\": disponibili 3, richiesti 5." });
    expect(classifyError(server("23514")).message).not.toMatch(/constraint/);
  });
});
