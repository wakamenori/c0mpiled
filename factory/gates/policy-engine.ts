import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type {
  FactoryPolicy,
  RiskLayer,
  Verdict,
  VerdictInput,
} from "./types.js";

export function repoRoot(): string {
  return resolve(import.meta.dirname, "../..");
}

export function loadPolicy(): FactoryPolicy {
  const policyPath = resolve(repoRoot(), "factory/policy.json");
  return JSON.parse(readFileSync(policyPath, "utf8")) as FactoryPolicy;
}

/**
 * Simple deterministic glob matcher supporting `**` and `*`.
 */
export function matchGlob(filePath: string, pattern: string): boolean {
  const normalized = filePath.replace(/\\/g, "/").replace(/^\.\//, "");
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*\//g, "__GLOBSTAR_SLASH__")
    .replace(/\*\*/g, "__GLOBSTAR__")
    .replace(/\*/g, "[^/]*")
    .replace(/__GLOBSTAR_SLASH__/g, "(.+/)?")
    .replace(/__GLOBSTAR__/g, ".*");
  return new RegExp(`^${escaped}$`).test(normalized);
}

export function classifyFileLayer(
  filePath: string,
  policy: FactoryPolicy,
): RiskLayer {
  if (policy.immutablePaths.some((p) => matchGlob(filePath, p))) {
    return "IMMUTABLE";
  }
  if (policy.protectedPaths.some((p) => matchGlob(filePath, p))) {
    return "PROTECTED";
  }
  if (policy.autonomousPaths.some((p) => matchGlob(filePath, p))) {
    return "AUTONOMOUS";
  }
  return "UNKNOWN";
}

/**
 * Deterministic 3-way verdict function.
 * Must stay 1:1 isomorphic with the Z3 formal specification in `prove-policy.ts`.
 */
export function decideVerdict(input: VerdictInput): {
  verdict: Verdict;
  reasons: string[];
} {
  const blockReasons: string[] = [];
  if (input.touchedImmutable) {
    blockReasons.push(
      "Immutable factory/CI paths were modified (tampering is blocked).",
    );
  }
  if (!input.boundaryPassed) {
    blockReasons.push("Boundary or anti-cheating guardrail check failed.");
  }
  if (!input.staticQaPassed) {
    blockReasons.push("Static QA (typecheck / lint) failed.");
  }
  if (!input.oraclesPassed) {
    blockReasons.push("@tanstack/oracles verification failed.");
  }
  if (!input.z3ProofPassed) {
    blockReasons.push("Z3 formal policy proof failed.");
  }
  if (!input.empiricalPassed) {
    blockReasons.push(
      "Empirical verification (build / real browser / adversarial probe) failed.",
    );
  }

  if (blockReasons.length > 0) {
    return { verdict: "BLOCKED", reasons: blockReasons };
  }

  const humanReasons: string[] = [];
  if (input.touchedProtected) {
    humanReasons.push(
      "Layer B protected paths (contracts / core / oracles / root config) were modified.",
    );
  }
  if (input.touchedUnknown) {
    humanReasons.push(
      "Unclassified file paths outside Layer C autonomousPaths were modified.",
    );
  }
  if (!input.shadowWithinThreshold) {
    humanReasons.push("Shadow comparison delta exceeded policy threshold.");
  }
  if (!input.agentReviewPassed) {
    humanReasons.push(
      "Multi-perspective Agent Review Panel raised critical evidence-backed finding(s).",
    );
  }
  if (!input.hasChangedFiles) {
    humanReasons.push(
      "No changed files detected (manual confirmation required).",
    );
  }

  if (humanReasons.length > 0) {
    return { verdict: "HUMAN_APPROVAL", reasons: humanReasons };
  }

  return {
    verdict: "AUTO_MERGE",
    reasons: [
      "All changes are strictly within Layer C autonomousPaths, all deterministic & empirical gates passed, Z3 formal proof verified, Shadow diff is within threshold, and Agent Review Panel approved.",
    ],
  };
}
