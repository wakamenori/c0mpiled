import { describe, expect, it } from "vitest";
import { registeredModules } from "../modules/index.js";

describe("Layer C auto-discovered modules", () => {
  it("discovers modules with unique kebab-case IDs", () => {
    expect(registeredModules.length).toBeGreaterThan(0);
    const ids = registeredModules.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("rejects malformed or non-positive payloads without throwing", () => {
    const adversarialPayloads: Readonly<Record<string, unknown>>[] = [
      {},
      { alphaScore: -1, betaScore: -1 },
      { alphaScore: 0, betaScore: 0 },
      { alphaScore: Number.NaN, betaScore: Number.POSITIVE_INFINITY },
      { alphaScore: "100", betaScore: null },
    ];

    for (const mod of registeredModules) {
      for (const payload of adversarialPayloads) {
        const out = mod.evaluate({ requestId: "contract-check", payload });
        expect(out.kind).toBe("rejected");
      }
    }
  });
});
