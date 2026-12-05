/**
 * apps/web/src/core (Layer B - Protected)
 *
 * Product-agnostic deterministic core kernel & append-only state ledger.
 * Replace or extend this kernel once the hackathon product domain is finalized,
 * while keeping invariants enforced in `apps/web/src/oracles/`.
 */

import {
  asPositiveFiniteNumber,
  type AggregateSummary,
  type FactoryModule,
  type ModuleInput,
  type ModuleOutput,
} from "../contracts/index.js";

/**
 * Computes a deterministic median over positive finite numbers.
 * Median is resilient against single-source outliers.
 */
export function computeMedian(values: readonly number[]): number | null {
  const valid = values
    .filter((v) => Number.isFinite(v) && v > 0)
    .toSorted((a, b) => a - b);

  if (valid.length === 0) {
    return null;
  }

  const mid = Math.floor(valid.length / 2);
  if (valid.length % 2 === 1) {
    return valid[mid] ?? null;
  }

  const left = valid[mid - 1];
  const right = valid[mid];
  if (left === undefined || right === undefined) {
    return null;
  }
  return (left + right) / 2;
}

/**
 * Evaluates all registered Layer C modules against an input and aggregates
 * accepted results with fail-closed circuit breaking.
 */
export function evaluateModules(
  modules: readonly FactoryModule[],
  input: ModuleInput,
): AggregateSummary {
  const outputs: ModuleOutput[] = modules.map((mod) => {
    try {
      const result = mod.evaluate(input);
      if (result.kind === "ok") {
        const verifiedValue = asPositiveFiniteNumber(result.value);
        if (
          verifiedValue === null ||
          !Number.isFinite(result.confidence) ||
          result.confidence < 0 ||
          result.confidence > 1
        ) {
          return {
            kind: "rejected",
            moduleId: mod.id,
            reason:
              "Core invariant violation: non-positive value or invalid confidence",
          };
        }
        return {
          ...result,
          moduleId: mod.id,
          value: verifiedValue,
        };
      }
      return result;
    } catch (err) {
      return {
        kind: "rejected",
        moduleId: mod.id,
        reason: `Unhandled module error: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  });

  const accepted = outputs.filter(
    (o): o is Extract<ModuleOutput, { kind: "ok" }> => o.kind === "ok",
  );
  const rejectedCount = outputs.length - accepted.length;

  if (accepted.length === 0) {
    return {
      requestId: input.requestId,
      status: "circuit_open",
      aggregatedValue: null,
      acceptedCount: 0,
      rejectedCount,
      outputs,
    };
  }

  const median = computeMedian(accepted.map((a) => a.value));
  const safeMedian = median !== null ? asPositiveFiniteNumber(median) : null;

  return {
    requestId: input.requestId,
    status: rejectedCount > 0 ? "degraded" : "healthy",
    aggregatedValue: safeMedian,
    acceptedCount: accepted.length,
    rejectedCount,
    outputs,
  };
}

/**
 * Append-only state ledger (no silent overwrite, monotonic sequence, idempotent requestId).
 */
export interface LedgerEntry {
  readonly seq: number;
  readonly requestId: string;
  readonly value: number;
}

export class AppendOnlyLedger {
  private readonly entries: LedgerEntry[] = [];
  private readonly seenRequestIds = new Set<string>();

  append(requestId: string, value: number): boolean {
    if (!requestId.trim()) return false;
    if (!Number.isFinite(value) || value <= 0) return false;
    if (this.seenRequestIds.has(requestId)) return false;

    this.seenRequestIds.add(requestId);
    this.entries.push({
      seq: this.entries.length + 1,
      requestId,
      value,
    });
    return true;
  }

  getEntries(): readonly LedgerEntry[] {
    return [...this.entries];
  }

  latest(): LedgerEntry | null {
    return this.entries[this.entries.length - 1] ?? null;
  }

  size(): number {
    return this.entries.length;
  }
}
