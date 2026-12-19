import { describe, expect, it } from "vitest";
import { SEGMENT_LABELS, SEGMENT_LABELS_BY_ROLE, crumbHasPage } from "@/config/navigation";

describe("percorso di navigazione (breadcrumb)", () => {
  it("le tappe senza pagina non sono link", () => {
    expect(crumbHasPage("/attrezzature/assegnazioni/abc", "admin")).toBe(false);
    expect(crumbHasPage("/magazzino/operazioni", "admin")).toBe(false);
    expect(crumbHasPage("/magazzino/operazioni/abc", "capocantiere")).toBe(false);
  });

  it("le tappe con pagina restano link", () => {
    expect(crumbHasPage("/attrezzature/assegnazioni", "admin")).toBe(true);
    expect(crumbHasPage("/attrezzature", "admin")).toBe(true);
    expect(crumbHasPage("/magazzino", "capocantiere")).toBe(true);
    expect(crumbHasPage("/cantieri/abc", "operaio")).toBe(true);
  });

  it("l'operaio non riceve link a pagine a lui negate", () => {
    expect(crumbHasPage("/attrezzature", "operaio")).toBe(false);
    expect(crumbHasPage("/magazzino", "operaio")).toBe(false);
  });

  it("le sezioni intermedie hanno un'etichetta leggibile", () => {
    for (const seg of ["assegnazioni", "furgoni", "operazioni", "erp"]) expect(SEGMENT_LABELS[seg]).toMatch(/^[A-Z]/);
    expect(SEGMENT_LABELS_BY_ROLE.operaio?.assegnazioni).toBe("I miei mezzi");
  });
});
