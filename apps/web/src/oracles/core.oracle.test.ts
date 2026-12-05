import fc from "fast-check";
import {
  configureOracles,
  differs,
  oracleProperty,
  pass,
} from "@tanstack/oracles";
import { AppendOnlyLedger, evaluateModules } from "../core/index.js";
import { registeredModules } from "../modules/index.js";

configureOracles({
  envPrefix: "C0MPILED_ORACLE",
  registry: ["core-append-only-ledger", "core-evaluate-modules"],
});

// ---------------------------------------------------------------------------
// Oracle 1: AppendOnlyLedger — Idempotency, Positivity, Monotonicity
// ---------------------------------------------------------------------------

interface AppendOp {
  readonly requestId: string;
  readonly value: number;
}

type LedgerHistory = readonly AppendOp[];

interface LedgerExpected {
  readonly results: readonly boolean[];
  readonly entries: readonly {
    readonly seq: number;
    readonly requestId: string;
    readonly value: number;
  }[];
}

const appendOpArb: fc.Arbitrary<AppendOp> = fc.record({
  requestId: fc.oneof(
    fc.constantFrom("req-a", "req-b", "req-c", "req-d", "", "   "),
    fc.string({ minLength: 1, maxLength: 8 }),
  ),
  value: fc.oneof(
    fc.double({ min: -50, max: 500, noNaN: false, noDefaultInfinity: false }),
    fc.constantFrom(0, -1, Number.NaN, Number.POSITIVE_INFINITY, 100),
  ),
});

oracleProperty<LedgerHistory, LedgerExpected>({
  id: "core-append-only-ledger",
  owns: ["src/core/index.ts#AppendOnlyLedger.append"],
  law: {
    statement:
      "AppendOnlyLedger accepts only non-blank unique requestIds with positive finite values, never mutates past entries, and assigns strictly monotonic 1-based sequence numbers.",
    authority: "Layer B Core Invariant — Append-Only Ledger Contract",
    limits: "In-memory single-process sequential execution.",
  },
  histories: {
    arbitrary: fc.array(appendOpArb, { minLength: 1, maxLength: 20 }),
    runs: 80,
    fixedSeeds: [20261205],
    states: ["accepted", "duplicate-rejected", "invalid-rejected"],
    constructed: [
      {
        name: "accepts-then-rejects-duplicate-and-invalid",
        enters: ["accepted", "duplicate-rejected", "invalid-rejected"],
        build: () => [
          { requestId: "req-a", value: 100 },
          { requestId: "req-a", value: 100 },
          { requestId: "req-b", value: -1 },
        ],
      },
    ],
  },
  model(history) {
    // Independent naive reference model
    const seen = new Set<string>();
    const entries: { seq: number; requestId: string; value: number }[] = [];
    const results: boolean[] = [];

    for (const op of history) {
      const validId = op.requestId.trim().length > 0;
      const validVal = Number.isFinite(op.value) && op.value > 0;
      const fresh = !seen.has(op.requestId);

      if (validId && validVal && fresh) {
        seen.add(op.requestId);
        entries.push({
          seq: entries.length + 1,
          requestId: op.requestId,
          value: op.value,
        });
        results.push(true);
      } else {
        results.push(false);
      }
    }

    return { results, entries };
  },
  driver(history, observe) {
    const ledger = new AppendOnlyLedger();
    const results: boolean[] = [];
    const seenValidIds = new Set<string>();

    for (const op of history) {
      const ok = ledger.append(op.requestId, op.value);
      results.push(ok);

      if (ok) {
        seenValidIds.add(op.requestId);
        observe("reach", "accepted");
      } else if (
        op.requestId.trim().length > 0 &&
        Number.isFinite(op.value) &&
        op.value > 0 &&
        seenValidIds.has(op.requestId)
      ) {
        observe("reach", "duplicate-rejected");
      } else {
        observe("reach", "invalid-rejected");
      }
    }

    observe("results", results);
    observe("entries", ledger.getEntries());
  },
  check(_history, observations, expected) {
    const actualResults = observations.find((o) => o.checkpoint === "results")?.value;
    const actualEntries = observations.find((o) => o.checkpoint === "entries")?.value;

    return (
      differs(
        "results",
        "ledger-append-acceptance",
        actualResults,
        expected.results,
      ) ??
      differs(
        "entries",
        "ledger-append-only-sequence",
        actualEntries,
        expected.entries,
      ) ??
      pass
    );
  },
  calibrations: [
    {
      name: "mutant-allows-duplicate-overwrite",
      law: "ledger-append-acceptance",
      history: { constructed: "accepts-then-rejects-duplicate-and-invalid" },
      driver(history, observe) {
        // Faulty implementation that ignores duplicate requestId check
        const entries: { seq: number; requestId: string; value: number }[] = [];
        const results: boolean[] = [];
        for (const op of history) {
          if (op.requestId.trim() && Number.isFinite(op.value) && op.value > 0) {
            entries.push({
              seq: entries.length + 1,
              requestId: op.requestId,
              value: op.value,
            });
            results.push(true);
          } else {
            results.push(false);
          }
        }
        observe("results", results);
        observe("entries", entries);
      },
    },
  ],
});

// ---------------------------------------------------------------------------
// Oracle 2: evaluateModules — Fail-Closed Circuit Breaker & Median Invariant
// ---------------------------------------------------------------------------

interface EvalCase {
  readonly alphaScore: unknown;
  readonly betaScore: unknown;
}

interface EvalExpected {
  readonly status: "healthy" | "degraded" | "circuit_open";
  readonly aggregatedValue: number | null;
}

const scoreArb = fc.oneof(
  fc.double({ min: 1, max: 1000, noNaN: true, noDefaultInfinity: true }),
  fc.constantFrom(-10, 0, Number.NaN, Number.POSITIVE_INFINITY, "invalid", null),
);

oracleProperty<EvalCase, EvalExpected>({
  id: "core-evaluate-modules",
  owns: ["src/core/index.ts#evaluateModules"],
  law: {
    statement:
      "evaluateModules rejects non-positive/non-finite module inputs, opens the circuit when zero modules succeed, degrades when some fail, and returns the exact median of valid positive outputs.",
    authority: "Layer B Core Invariant — Fail-Closed Aggregation Contract",
    limits: "Covers registered Layer C sample modules.",
  },
  histories: {
    arbitrary: fc.record({
      alphaScore: scoreArb,
      betaScore: scoreArb,
    }),
    runs: 80,
    fixedSeeds: [20261205],
    states: ["healthy", "degraded", "circuit_open"],
    constructed: [
      {
        name: "all-healthy",
        enters: ["healthy"],
        build: () => ({ alphaScore: 100, betaScore: 120 }),
      },
      {
        name: "partial-degraded",
        enters: ["degraded"],
        build: () => ({ alphaScore: 100, betaScore: -10 }),
      },
      {
        name: "all-invalid-circuit-open",
        enters: ["circuit_open"],
        build: () => ({ alphaScore: -10, betaScore: "invalid" }),
      },
    ],
  },
  model(input) {
    const valid: number[] = [];
    if (
      typeof input.alphaScore === "number" &&
      Number.isFinite(input.alphaScore) &&
      input.alphaScore > 0
    ) {
      valid.push(input.alphaScore);
    }
    if (
      typeof input.betaScore === "number" &&
      Number.isFinite(input.betaScore) &&
      input.betaScore > 0
    ) {
      valid.push(input.betaScore);
    }

    if (valid.length === 0) {
      return { status: "circuit_open", aggregatedValue: null };
    }
    if (valid.length === 1) {
      return { status: "degraded", aggregatedValue: valid[0] ?? null };
    }
    const sorted = valid.toSorted((a, b) => a - b);
    return {
      status: "healthy",
      aggregatedValue: ((sorted[0] ?? 0) + (sorted[1] ?? 0)) / 2,
    };
  },
  driver(input, observe) {
    const summary = evaluateModules(registeredModules, {
      requestId: "oracle-eval",
      payload: {
        alphaScore: input.alphaScore,
        betaScore: input.betaScore,
      },
    });
    observe("reach", summary.status);
    observe("status", summary.status);
    observe("aggregatedValue", summary.aggregatedValue);
  },
  check(_input, observations, expected) {
    const actualStatus = observations.find((o) => o.checkpoint === "status")?.value;
    const actualValue = observations.find(
      (o) => o.checkpoint === "aggregatedValue",
    )?.value;

    return (
      differs(
        "status",
        "circuit-breaker-status",
        actualStatus,
        expected.status,
      ) ??
      differs(
        "aggregatedValue",
        "positive-median-value",
        actualValue,
        expected.aggregatedValue,
      ) ??
      pass
    );
  },
  calibrations: [
    {
      name: "mutant-returns-zero-instead-of-circuit-open",
      law: "circuit-breaker-status",
      history: { constructed: "all-invalid-circuit-open" },
      driver(_input, observe) {
        observe("status", "healthy");
        observe("aggregatedValue", 0);
      },
    },
  ],
});
