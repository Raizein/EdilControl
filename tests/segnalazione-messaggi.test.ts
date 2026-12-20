import { describe, expect, it } from "vitest";
import { issueSchema } from "@/lib/validation/schemas";

// Il campo si chiama «Che problema c'è?» (dialog «Segnala un problema»): l'errore deve usare lo stesso nome.
describe("messaggi della segnalazione", () => {
  const base = { siteId: "s1", title: "", description: "", severity: "media" as const, photoIds: [] };
  it("titolo vuoto: nomina il campo come lo vede l'operaio", () => {
    const r = issueSchema.safeParse(base);
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toBe("Compila il campo «Che problema c'è?»");
  });
  it("titolo troppo lungo: stesso nome", () => {
    const r = issueSchema.safeParse({ ...base, title: "x".repeat(141) });
    expect(r.error?.issues[0].message).toBe("Che problema c'è?: massimo 140 caratteri");
  });
});
