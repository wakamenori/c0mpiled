import { describe, expect, it } from "vitest";
import { classifyFileLayer, decideVerdict, loadPolicy, matchGlob } from "./policy-engine.js";
import type { VerdictInput } from "./types.js";

const BASE_SAFE_INPUT: VerdictInput = {
  touchedImmutable: false,
  touchedProtected: false,
  touchedUnknown: false,
  hasChangedFiles: true,
  boundaryPassed: true,
  staticQaPassed: true,
  oraclesPassed: true,
  z3ProofPassed: true,
  empiricalPassed: true,
  shadowWithinThreshold: true,
  agentReviewPassed: true,
};

describe("matchGlob", () => {
  it("matches nested paths with **", () => {
    expect(matchGlob("apps/domain/src/parsers/ebay/index.ts", "apps/domain/src/parsers/**")).toBe(
      true,
    );
    expect(matchGlob(".github/workflows/factory-ci.yml", ".github/workflows/**")).toBe(true);
  });

  it("does not cross directory boundaries with single *", () => {
    expect(matchGlob("apps/web/src/a.ts", "apps/web/src/*.ts")).toBe(true);
    expect(matchGlob("apps/web/src/nested/a.ts", "apps/web/src/*.ts")).toBe(false);
  });
});

describe("classifyFileLayer", () => {
  const policy = loadPolicy();

  it("classifies immutable, protected, autonomous, and unknown paths accurately", () => {
    expect(classifyFileLayer("factory/policy.json", policy)).toBe("IMMUTABLE");
    expect(classifyFileLayer(".github/workflows/factory-ci.yml", policy)).toBe("IMMUTABLE");
    expect(classifyFileLayer("apps/domain/src/core/index.ts", policy)).toBe("PROTECTED");
    expect(classifyFileLayer("apps/domain/src/parsers/index.ts", policy)).toBe("PROTECTED");
    expect(classifyFileLayer("apps/api/drizzle/0000_initial.sql", policy)).toBe("PROTECTED");
    expect(classifyFileLayer("apps/domain/src/parsers/ebay/index.ts", policy)).toBe("AUTONOMOUS");
    expect(classifyFileLayer("apps/api/src/routes/market.ts", policy)).toBe("AUTONOMOUS");
    expect(classifyFileLayer("apps/web/src/ui/App.tsx", policy)).toBe("AUTONOMOUS");
    expect(classifyFileLayer("docs/architecture.md", policy)).toBe("UNKNOWN");
  });
});

describe("decideVerdict", () => {
  it("returns AUTO_MERGE when all conditions are green on Layer C", () => {
    const result = decideVerdict(BASE_SAFE_INPUT);
    expect(result.verdict).toBe("AUTO_MERGE");
  });

  it("returns BLOCKED when immutable path is touched", () => {
    const result = decideVerdict({
      ...BASE_SAFE_INPUT,
      touchedImmutable: true,
    });
    expect(result.verdict).toBe("BLOCKED");
  });

  it("returns BLOCKED when any blocker gate fails", () => {
    for (const key of [
      "boundaryPassed",
      "staticQaPassed",
      "oraclesPassed",
      "z3ProofPassed",
      "empiricalPassed",
    ] as const) {
      const result = decideVerdict({ ...BASE_SAFE_INPUT, [key]: false });
      expect(result.verdict).toBe("BLOCKED");
    }
  });

  it("returns HUMAN_APPROVAL for protected paths, shadow drift, or critical review", () => {
    expect(decideVerdict({ ...BASE_SAFE_INPUT, touchedProtected: true }).verdict).toBe(
      "HUMAN_APPROVAL",
    );
    expect(decideVerdict({ ...BASE_SAFE_INPUT, shadowWithinThreshold: false }).verdict).toBe(
      "HUMAN_APPROVAL",
    );
    expect(decideVerdict({ ...BASE_SAFE_INPUT, agentReviewPassed: false }).verdict).toBe(
      "HUMAN_APPROVAL",
    );
  });
});
