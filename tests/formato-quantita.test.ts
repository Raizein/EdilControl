import { describe, expect, it } from "vitest";
import { formatQty } from "@/lib/utils/format";

describe("formatQty: singolare e plurale", () => {
  it("un sacco al singolare, anche in negativo", () => {
    expect(formatQty(1, "sacchi")).toBe("1 sacco");
    expect(formatQty(-1, "sacchi")).toBe("-1 sacco");
  });
  it("più sacchi al plurale", () => {
    expect(formatQty(2, "sacchi")).toBe("2 sacchi");
    expect(formatQty(0, "sacchi")).toBe("0 sacchi");
  });
  it("le abbreviazioni non cambiano", () => {
    expect(formatQty(1, "pz")).toBe("1 pz");
    expect(formatQty(1, "kg")).toBe("1 kg");
  });
});
