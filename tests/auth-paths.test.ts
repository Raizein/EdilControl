import { describe, expect, it } from "vitest";
import { isGuestOnlyPath, isPublicPath, loginUrlFor, safeRedirectPath } from "@/lib/auth/paths";

describe("percorsi di autenticazione", () => {
  it("considera pubbliche solo le pagine di accesso e la conferma email", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/password-dimenticata")).toBe(true);
    expect(isPublicPath("/auth/confirm")).toBe(true);
    expect(isPublicPath("/dashboard")).toBe(false);
    expect(isPublicPath("/aggiorna-password")).toBe(false);
    expect(isPublicPath("/loginx")).toBe(false);
    expect(isPublicPath("/")).toBe(false);
  });

  it("rimanda all'app chi apre login o recupero già autenticato, non chi cambia password", () => {
    expect(isGuestOnlyPath("/login")).toBe(true);
    expect(isGuestOnlyPath("/password-dimenticata")).toBe(true);
    expect(isGuestOnlyPath("/aggiorna-password")).toBe(false);
    expect(isGuestOnlyPath("/auth/confirm")).toBe(false);
  });

  it("accetta solo percorsi interni come destinazione dopo l'accesso", () => {
    expect(safeRedirectPath("/cantieri/abc?tab=foto")).toBe("/cantieri/abc?tab=foto");
    expect(safeRedirectPath("/rapportini#ultimo")).toBe("/rapportini#ultimo");
    for (const bad of [
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "\\\\evil.example",
      "javascript:alert(1)",
      "/a\nb",
      "dashboard",
      "",
      null,
      undefined,
      42,
      `/${"a".repeat(600)}`,
    ]) {
      expect(safeRedirectPath(bad), String(bad)).toBe("/dashboard");
    }
    // Caratteri codificati restano testo nel percorso: nessuna intestazione iniettata.
    expect(safeRedirectPath("/%0d%0aSet-Cookie:x")).toBe("/%0d%0aSet-Cookie:x");
  });

  it("non rimanda mai di nuovo alle pagine di accesso o agli endpoint /auth", () => {
    expect(safeRedirectPath("/login")).toBe("/dashboard");
    expect(safeRedirectPath("/login?next=/x")).toBe("/dashboard");
    expect(safeRedirectPath("/auth/confirm?code=1")).toBe("/dashboard");
    expect(safeRedirectPath("/aggiorna-password")).toBe("/aggiorna-password");
  });

  it("costruisce l'URL di accesso conservando la pagina richiesta", () => {
    expect(loginUrlFor("/dashboard")).toBe("/login");
    expect(loginUrlFor("/")).toBe("/login");
    expect(loginUrlFor("/cantieri/1", "?tab=foto")).toBe("/login?next=%2Fcantieri%2F1%3Ftab%3Dfoto");
    expect(loginUrlFor("//evil.example")).toBe("/login");
  });
});
