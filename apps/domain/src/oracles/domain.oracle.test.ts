import * as fc from "fast-check";
import { configureOracles, differs, oracleProperty, pass } from "@tanstack/oracles";
import {
  asGpuModelId,
  asListingId,
  asPriceJpy,
  asSiteId,
  asTrustScore,
  type BuyVerdict,
  type ItemCondition,
  type NormalizedListing,
  type PriceJpy,
} from "../contracts/index.js";
import { evaluateBuyDecision, PriceHistoryLedger } from "../core/index.js";

configureOracles({
  envPrefix: "C0MPILED_ORACLE",
  registry: ["domain-buy-decision-safety", "domain-price-history-ledger"],
});

// ---------------------------------------------------------------------------
// Oracle 1: Buy Decision Safety — Junk / Low-Trust / Extreme-Discount Guard
// ---------------------------------------------------------------------------

interface DecisionCase {
  readonly totalPriceJpy: number;
  readonly marketMedianJpy: number;
  readonly trustScore: number;
  readonly isJunkOrBoxOnly: boolean;
}

interface DecisionExpected {
  readonly verdict: BuyVerdict;
}

const decisionCaseArb: fc.Arbitrary<DecisionCase> = fc.record({
  totalPriceJpy: fc.integer({ min: 50_000, max: 500_000 }),
  marketMedianJpy: fc.integer({ min: 200_000, max: 400_000 }),
  trustScore: fc.integer({ min: 0, max: 100 }),
  isJunkOrBoxOnly: fc.boolean(),
});

function toNormalizedListing(c: DecisionCase): NormalizedListing {
  const price = asPriceJpy(c.totalPriceJpy) ?? (100_000 as PriceJpy);
  const condition: ItemCondition = c.isJunkOrBoxOnly ? "junk" : "used";
  return {
    listingId: asListingId("ebay:oracle-1"),
    siteId: asSiteId("ebay"),
    gpuModelId: asGpuModelId("rtx-4090"),
    title: c.isJunkOrBoxOnly ? "RTX 4090 Box Only" : "RTX 4090 24GB",
    totalPriceJpy: price,
    condition,
    sellerRatingRate: c.trustScore / 100,
    sellerReviewCount: 50,
    trustScore: asTrustScore(c.trustScore),
    riskFlags: c.isJunkOrBoxOnly ? ["junk_or_box_only"] : [],
    url: "https://example.com/item/1",
    observedAt: 1_700_000_000_000,
  };
}

oracleProperty<DecisionCase, DecisionExpected>({
  id: "domain-buy-decision-safety",
  owns: ["src/core/index.ts#evaluateBuyDecision"],
  law: {
    statement:
      "evaluateBuyDecision never recommends BUY for junk/box-only items, sellers below trust 65, or discounts exceeding 45% below market median.",
    authority: "Layer B Core Invariant — GPU Reseller Safety & Fraud Shield",
    limits: "Single-listing deterministic evaluation given a positive market median.",
  },
  histories: {
    arbitrary: decisionCaseArb,
    runs: 100,
    fixedSeeds: [20261205],
    states: ["BUY", "WATCH", "AVOID", "SUSPICIOUS"],
    constructed: [
      {
        name: "trusted-good-deal-buy",
        enters: ["BUY"],
        build: () => ({
          totalPriceJpy: 260_000,
          marketMedianJpy: 300_000,
          trustScore: 90,
          isJunkOrBoxOnly: false,
        }),
      },
      {
        name: "slight-discount-watch",
        enters: ["WATCH"],
        build: () => ({
          totalPriceJpy: 290_000,
          marketMedianJpy: 300_000,
          trustScore: 85,
          isJunkOrBoxOnly: false,
        }),
      },
      {
        name: "junk-box-only-avoid",
        enters: ["AVOID"],
        build: () => ({
          totalPriceJpy: 120_000,
          marketMedianJpy: 300_000,
          trustScore: 95,
          isJunkOrBoxOnly: true,
        }),
      },
      {
        name: "extreme-discount-suspicious",
        enters: ["SUSPICIOUS"],
        build: () => ({
          totalPriceJpy: 100_000,
          marketMedianJpy: 300_000,
          trustScore: 95,
          isJunkOrBoxOnly: false,
        }),
      },
    ],
  },
  model(c) {
    const discountRatio = (c.marketMedianJpy - c.totalPriceJpy) / c.marketMedianJpy;
    if (c.isJunkOrBoxOnly) return { verdict: "AVOID" };
    if (discountRatio > 0.45) return { verdict: "SUSPICIOUS" };
    if (c.trustScore < 65) return { verdict: "SUSPICIOUS" };
    if (discountRatio >= 0.08) return { verdict: "BUY" };
    if (discountRatio >= 0.02) return { verdict: "WATCH" };
    return { verdict: "AVOID" };
  },
  driver(c, observe) {
    const median = asPriceJpy(c.marketMedianJpy) ?? (300_000 as PriceJpy);
    const evaluated = evaluateBuyDecision(toNormalizedListing(c), median);
    observe("reach", evaluated.verdict);
    observe("verdict", evaluated.verdict);
  },
  check(_c, observations, expected) {
    const actualVerdict = observations.find((o) => o.checkpoint === "verdict")?.value;
    return differs("verdict", "fraud-and-junk-shield", actualVerdict, expected.verdict) ?? pass;
  },
  calibrations: [
    {
      name: "mutant-recommends-buy-on-box-only-junk",
      law: "fraud-and-junk-shield",
      history: { constructed: "junk-box-only-avoid" },
      driver(_c, observe) {
        observe("verdict", "BUY");
      },
    },
    {
      name: "mutant-recommends-buy-on-scam-discount",
      law: "fraud-and-junk-shield",
      history: { constructed: "extreme-discount-suspicious" },
      driver(_c, observe) {
        observe("verdict", "BUY");
      },
    },
  ],
});

// ---------------------------------------------------------------------------
// Oracle 2: PriceHistoryLedger — Append-Only Idempotency & Monotonicity
// ---------------------------------------------------------------------------

interface AppendOp {
  readonly snapshotId: string;
  readonly priceJpy: number;
}

type LedgerHistory = readonly AppendOp[];

interface LedgerExpected {
  readonly results: readonly boolean[];
  readonly seqs: readonly number[];
}

const appendOpArb: fc.Arbitrary<AppendOp> = fc.record({
  snapshotId: fc.constantFrom("snap-1", "snap-2", "snap-3", "", "   "),
  priceJpy: fc.oneof(
    fc.integer({ min: 100_000, max: 500_000 }),
    fc.constantFrom(0, -100, Number.NaN),
  ),
});

oracleProperty<LedgerHistory, LedgerExpected>({
  id: "domain-price-history-ledger",
  owns: ["src/core/index.ts#PriceHistoryLedger.append"],
  law: {
    statement:
      "PriceHistoryLedger accepts only non-blank unique snapshotIds with positive finite JPY prices and assigns monotonic 1-based sequence numbers.",
    authority: "Layer B Core Invariant — Append-Only Price History Ledger",
    limits: "Single-process sequential execution.",
  },
  histories: {
    arbitrary: fc.array(appendOpArb, { minLength: 1, maxLength: 15 }),
    runs: 80,
    fixedSeeds: [20261205],
    states: ["accepted", "duplicate-rejected", "invalid-rejected"],
    constructed: [
      {
        name: "accepts-then-rejects-duplicate-and-invalid",
        enters: ["accepted", "duplicate-rejected", "invalid-rejected"],
        build: () => [
          { snapshotId: "snap-1", priceJpy: 300_000 },
          { snapshotId: "snap-1", priceJpy: 300_000 },
          { snapshotId: "snap-2", priceJpy: -100 },
        ],
      },
    ],
  },
  model(history) {
    const seen = new Set<string>();
    const results: boolean[] = [];
    const seqs: number[] = [];

    for (const op of history) {
      const validId = op.snapshotId.trim().length > 0;
      const validPrice = Number.isFinite(op.priceJpy) && op.priceJpy > 0;
      if (validId && validPrice && !seen.has(op.snapshotId)) {
        seen.add(op.snapshotId);
        results.push(true);
        seqs.push(seqs.length + 1);
      } else {
        results.push(false);
      }
    }
    return { results, seqs };
  },
  driver(history, observe) {
    const ledger = new PriceHistoryLedger();
    const gpu = asGpuModelId("rtx-4090");
    const seen = new Set<string>();
    const results: boolean[] = [];

    for (const op of history) {
      const ok = ledger.append(op.snapshotId, gpu, op.priceJpy);
      results.push(ok);
      if (ok) {
        seen.add(op.snapshotId);
        observe("reach", "accepted");
      } else if (
        op.snapshotId.trim().length > 0 &&
        Number.isFinite(op.priceJpy) &&
        op.priceJpy > 0 &&
        seen.has(op.snapshotId)
      ) {
        observe("reach", "duplicate-rejected");
      } else {
        observe("reach", "invalid-rejected");
      }
    }

    observe("results", results);
    observe(
      "seqs",
      ledger.getEntries().map((e) => e.seq),
    );
  },
  check(_h, observations, expected) {
    const actualResults = observations.find((o) => o.checkpoint === "results")?.value;
    const actualSeqs = observations.find((o) => o.checkpoint === "seqs")?.value;
    return (
      differs("results", "ledger-idempotency", actualResults, expected.results) ??
      differs("seqs", "ledger-monotonic-seq", actualSeqs, expected.seqs) ??
      pass
    );
  },
  calibrations: [
    {
      name: "mutant-allows-duplicate-snapshot",
      law: "ledger-idempotency",
      history: { constructed: "accepts-then-rejects-duplicate-and-invalid" },
      driver(_h, observe) {
        observe("results", [true, true, false]);
        observe("seqs", [1, 2]);
      },
    },
  ],
});
