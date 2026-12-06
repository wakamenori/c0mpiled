import * as fc from "fast-check";
import { configureOracles, differs, oracleProperty, pass } from "@tanstack/oracles";
import { describe, expect, it } from "vitest";
import {
  RESALE_SOURCE_IDS,
  type ResaleListing,
  type ResaleRiskInput,
  type ResaleRiskLevel,
  type ScoredResaleTransaction,
} from "../contracts/index.js";
import {
  classifyResalePrice,
  computeResaleIndexValue,
  isInResaleWindow,
  resaleAmazonNewPriceJpy,
  resaleMarketPriceJpy,
  resaleWindowTransactions,
  scoreResaleListingRisk,
  summarizeResalePrices,
} from "../core/index.js";
import { getResaleParser, registeredResaleParsers } from "../parsers/index.js";

configureOracles({
  envPrefix: "C0MPILED_ORACLE",
  registry: ["resale-risk-score-rules-v1", "resale-daily-index"],
});

// ---------------------------------------------------------------------------
// Oracle 3: rules-v1 Risk Score — Weights, Bounds 0..100, Monotonicity
// ---------------------------------------------------------------------------

const DESCRIPTIONS = [
  "Used for gaming only. Works perfectly.",
  "Contact me on LINE for a discount.",
  "銀行振込なら値引きします",
  "Direct deal only, no platform fees.",
] as const;

const riskInputArb: fc.Arbitrary<ResaleRiskInput> = fc.record({
  priceJpy: fc.integer({ min: 50_000, max: 8_000_000 }),
  marketPriceJpy: fc.integer({ min: 100_000, max: 6_000_000 }),
  seller: fc.record({
    reviewCount: fc.integer({ min: 0, max: 500 }),
    accountAgeDays: fc.integer({ min: 0, max: 3_000 }),
    badRatingRate: fc.double({ min: 0, max: 1, noNaN: true }),
  }),
  sellerActiveUnits: fc.integer({ min: 1, max: 6 }),
  imageReused: fc.boolean(),
  description: fc.constantFrom(...DESCRIPTIONS),
  descriptionDuplicated: fc.boolean(),
});

interface RiskExpected {
  readonly score: number;
  readonly level: ResaleRiskLevel;
}

function modelRiskScore(i: ResaleRiskInput): number {
  const ratio = i.priceJpy / i.marketPriceJpy;
  const price = ratio < 0.6 ? 40 : ratio < 0.75 ? 20 : 0;
  const s = i.seller;
  const age = s.accountAgeDays <= 7 ? 20 : s.accountAgeDays <= 30 ? 15 : 0;
  const reviews = s.reviewCount === 0 ? 20 : s.reviewCount < 10 ? 15 : 0;
  const bad = s.badRatingRate >= 0.1 ? 15 : 0;
  const seller = Math.min(35, age + reviews + bad);
  const highValueNewSeller = s.reviewCount < 10 && i.priceJpy >= 1_000_000;
  const multi = !highValueNewSeller
    ? 0
    : i.sellerActiveUnits >= 3
      ? 25
      : i.sellerActiveUnits === 2
        ? 10
        : 0;
  const image = i.imageReused ? 25 : 0;
  const offPlatform = i.description === DESCRIPTIONS[0] ? 0 : 25;
  const text = Math.min(30, offPlatform + (i.descriptionDuplicated ? 15 : 0));
  return Math.min(100, price + seller + multi + image + text);
}

function modelLevel(score: number): ResaleRiskLevel {
  if (score <= 30) return "ok";
  if (score <= 60) return "caution";
  return "danger";
}

/** Worse on every signal: lower vs market, newer, fewer reviews, more units, reused photo, copied text. */
function worsen(i: ResaleRiskInput): ResaleRiskInput {
  return {
    priceJpy: i.priceJpy,
    marketPriceJpy: i.marketPriceJpy * 2,
    seller: {
      reviewCount: Math.floor(i.seller.reviewCount / 2),
      accountAgeDays: Math.floor(i.seller.accountAgeDays / 2),
      badRatingRate: Math.min(1, i.seller.badRatingRate * 2),
    },
    sellerActiveUnits: i.sellerActiveUnits + 1,
    imageReused: true,
    description: i.description,
    descriptionDuplicated: true,
  };
}

const scamListing: ResaleRiskInput = {
  priceJpy: 1_800_000,
  marketPriceJpy: 4_000_000,
  seller: { reviewCount: 0, accountAgeDays: 3, badRatingRate: 0 },
  sellerActiveUnits: 3,
  imageReused: true,
  description: "Contact me on LINE for a discount.",
  descriptionDuplicated: true,
};

oracleProperty<ResaleRiskInput, RiskExpected>({
  id: "resale-risk-score-rules-v1",
  owns: ["src/core/resale.ts#scoreResaleListingRisk"],
  law: {
    statement:
      "scoreResaleListingRisk applies the rules-v1 weights, stays within 0..100, maps 0..30/31..60/61..100 to ok/caution/danger, and never lowers the score when every signal gets worse.",
    authority: "docs/product-spec.md — Suspicious listing detection (rules-v1)",
    limits: "Deterministic single-listing scoring with a positive market reference price.",
  },
  histories: {
    arbitrary: riskInputArb,
    runs: 150,
    fixedSeeds: [20261205],
    states: ["ok", "caution", "danger"],
    constructed: [
      {
        name: "trusted-seller-ok",
        enters: ["ok"],
        build: () => ({
          priceJpy: 280_000,
          marketPriceJpy: 300_000,
          seller: { reviewCount: 250, accountAgeDays: 900, badRatingRate: 0.01 },
          sellerActiveUnits: 1,
          imageReused: false,
          description: "Used for gaming only. Works perfectly.",
          descriptionDuplicated: false,
        }),
      },
      {
        name: "cheap-new-account-caution",
        enters: ["caution"],
        build: () => ({
          priceJpy: 200_000,
          marketPriceJpy: 300_000,
          seller: { reviewCount: 40, accountAgeDays: 20, badRatingRate: 0 },
          sellerActiveUnits: 1,
          imageReused: false,
          description: "Used for gaming only. Works perfectly.",
          descriptionDuplicated: false,
        }),
      },
      { name: "scam-listing-danger", enters: ["danger"], build: () => scamListing },
    ],
  },
  model(i) {
    const score = modelRiskScore(i);
    return { score, level: modelLevel(score) };
  },
  driver(i, observe) {
    const result = scoreResaleListingRisk(i);
    observe("reach", result.level);
    observe("bounds", Number.isInteger(result.score) && result.score >= 0 && result.score <= 100);
    observe("score", result.score);
    observe("level", result.level);
    observe("monotone", scoreResaleListingRisk(worsen(i)).score >= result.score);
    observe("ruleVersion", result.ruleVersion);
  },
  check(_i, observations, expected) {
    const get = (checkpoint: string): unknown =>
      observations.find((o) => o.checkpoint === checkpoint)?.value;
    return (
      differs("bounds", "risk-score-bounds", get("bounds"), true) ??
      differs("monotone", "risk-score-monotonic", get("monotone"), true) ??
      differs("score", "rules-v1-weights", get("score"), expected.score) ??
      differs("level", "risk-level-thresholds", get("level"), expected.level) ??
      differs("ruleVersion", "rules-v1-weights", get("ruleVersion"), "rules-v1") ??
      pass
    );
  },
  calibrations: [
    {
      name: "mutant-uncapped-score",
      law: "risk-score-bounds",
      history: { constructed: "scam-listing-danger" },
      driver(_i, observe) {
        observe("bounds", false);
        observe("score", 155);
      },
    },
    {
      name: "mutant-reused-photo-lowers-score",
      law: "risk-score-monotonic",
      history: { constructed: "cheap-new-account-caution" },
      driver(_i, observe) {
        observe("bounds", true);
        observe("monotone", false);
      },
    },
  ],
});

// ---------------------------------------------------------------------------
// Oracle 4: Daily Resale Index — Danger Exclusion, ±50% Trim, Carry-Forward, Provisional
// ---------------------------------------------------------------------------

const TARGET_DATE = "2026-12-05";
const SEGMENT = { skuId: "rtx4090", condition: "used" } as const;

interface TxSpec {
  readonly daysAgo: number;
  readonly priceJpy: number;
  readonly riskScore: number;
  readonly source: "mercari" | "yahoo_auctions";
}

interface IndexHistory {
  readonly previousValueJpy: number | null;
  readonly txs: readonly TxSpec[];
}

interface IndexExpected {
  readonly valueJpy: number | null;
  readonly sampleCount: number;
  readonly outlierCount: number;
  readonly riskExcludedCount: number;
  readonly provisional: boolean;
  readonly carriedForward: boolean;
}

const txSpecArb: fc.Arbitrary<TxSpec> = fc.record({
  daysAgo: fc.integer({ min: 0, max: 9 }),
  priceJpy: fc.integer({ min: 50_000, max: 900_000 }),
  riskScore: fc.integer({ min: 0, max: 100 }),
  source: fc.constantFrom("mercari" as const, "yahoo_auctions" as const),
});

const indexHistoryArb: fc.Arbitrary<IndexHistory> = fc.record({
  previousValueJpy: fc.option(fc.integer({ min: 100_000, max: 900_000 }), { nil: null }),
  txs: fc.array(txSpecArb, { maxLength: 20 }),
});

function daysBefore(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function toTransactions(txs: readonly TxSpec[]): ScoredResaleTransaction[] {
  return txs.map((t, n) => ({
    transactionId: `tx-${n}`,
    listingId: `listing-${n}`,
    sourceId: t.source,
    skuId: SEGMENT.skuId,
    condition: SEGMENT.condition,
    closedAt: daysBefore(TARGET_DATE, t.daysAgo),
    priceJpy: t.priceJpy,
    riskScore: t.riskScore,
  }));
}

function modelMedian(sorted: readonly number[]): number {
  const mid = sorted.length / 2;
  return sorted.length % 2 === 1
    ? (sorted[Math.floor(mid)] ?? 0)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function modelIndex(h: IndexHistory): IndexExpected {
  const inWindow = h.txs.filter((t) => t.daysAgo < 7);
  const safe = inWindow.filter((t) => t.riskScore < 61).map((t) => t.priceJpy);
  const raw = modelMedian(safe.toSorted((a, b) => a - b));
  const kept = safe.filter((p) => Math.abs(p - raw) / raw < 0.5).toSorted((a, b) => a - b);
  return {
    valueJpy: kept.length === 0 ? h.previousValueJpy : Math.round(modelMedian(kept)),
    sampleCount: kept.length,
    outlierCount: safe.length - kept.length,
    riskExcludedCount: inWindow.length - safe.length,
    provisional: kept.length < 5,
    carriedForward: kept.length === 0,
  };
}

const steadyDeals: readonly TxSpec[] = [0, 1, 2, 3, 4, 5].map((daysAgo) => ({
  daysAgo,
  priceJpy: 300_000 + daysAgo * 1_000,
  riskScore: 10,
  source: daysAgo % 2 === 0 ? "mercari" : "yahoo_auctions",
}));

oracleProperty<IndexHistory, IndexExpected>({
  id: "resale-daily-index",
  owns: ["src/core/resale.ts#computeResaleIndexValue"],
  law: {
    statement:
      "computeResaleIndexValue takes the median of trailing 7-day closed transactions after dropping danger-scored deals and prices >= 50% away from the raw median; danger deals never move it, zero valid deals carry the previous value forward, and fewer than 5 valid deals mark it provisional.",
    authority: "docs/product-spec.md — Index method median_transactions_7d_trim50",
    limits: "Single segment and target date; transactions closing up to 9 days before the target.",
  },
  histories: {
    arbitrary: indexHistoryArb,
    runs: 150,
    fixedSeeds: [20261205],
    states: ["published", "provisional", "carried-forward", "outlier-trimmed", "danger-excluded"],
    constructed: [
      {
        name: "steady-week-published",
        enters: ["published"],
        build: () => ({ previousValueJpy: 301_000, txs: steadyDeals }),
      },
      {
        name: "thin-week-provisional",
        enters: ["provisional"],
        build: () => ({ previousValueJpy: null, txs: steadyDeals.slice(0, 3) }),
      },
      {
        name: "empty-week-carried-forward",
        enters: ["carried-forward"],
        build: () => ({
          previousValueJpy: 305_000,
          txs: [
            { daysAgo: 8, priceJpy: 300_000, riskScore: 0, source: "mercari" },
            { daysAgo: 2, priceJpy: 120_000, riskScore: 90, source: "mercari" },
          ],
        }),
      },
      {
        name: "box-only-outlier-trimmed",
        enters: ["outlier-trimmed"],
        build: () => ({
          previousValueJpy: null,
          txs: [...steadyDeals, { daysAgo: 1, priceJpy: 90_000, riskScore: 0, source: "mercari" }],
        }),
      },
      {
        name: "scam-deal-danger-excluded",
        enters: ["danger-excluded"],
        build: () => ({
          previousValueJpy: null,
          txs: [
            ...steadyDeals,
            { daysAgo: 0, priceJpy: 160_000, riskScore: 61, source: "yahoo_auctions" },
          ],
        }),
      },
    ],
  },
  model: modelIndex,
  driver(h, observe) {
    const transactions = toTransactions(h.txs);
    const value = computeResaleIndexValue(SEGMENT, TARGET_DATE, transactions, h.previousValueJpy);
    const repriced = transactions.map((t) =>
      t.riskScore >= 61 ? { ...t, priceJpy: t.priceJpy * 3 + 1 } : t,
    );
    const withoutDanger = computeResaleIndexValue(
      SEGMENT,
      TARGET_DATE,
      repriced,
      h.previousValueJpy,
    );

    if (value.riskExcludedCount > 0) observe("reach", "danger-excluded");
    if (value.outlierCount > 0) observe("reach", "outlier-trimmed");
    if (value.carriedForward) observe("reach", "carried-forward");
    else observe("reach", value.provisional ? "provisional" : "published");

    observe("dangerInvariant", {
      valueJpy: withoutDanger.valueJpy,
      band: withoutDanger.band,
      sampleCount: withoutDanger.sampleCount,
    });
    observe("dangerBaseline", {
      valueJpy: value.valueJpy,
      band: value.band,
      sampleCount: value.sampleCount,
    });
    observe("riskExcludedCount", value.riskExcludedCount);
    observe("trim", { valueJpy: value.valueJpy, outlierCount: value.outlierCount });
    observe(
      "carry",
      value.carriedForward
        ? { carriedForward: true, valueJpy: value.valueJpy }
        : { carriedForward: false },
    );
    observe("provisional", { sampleCount: value.sampleCount, provisional: value.provisional });
  },
  check(_h, observations, expected) {
    const get = (checkpoint: string): unknown =>
      observations.find((o) => o.checkpoint === checkpoint)?.value;
    return (
      differs(
        "dangerInvariant",
        "danger-never-influences-index",
        get("dangerInvariant"),
        get("dangerBaseline"),
      ) ??
      differs(
        "riskExcludedCount",
        "danger-never-influences-index",
        get("riskExcludedCount"),
        expected.riskExcludedCount,
      ) ??
      differs(
        "carry",
        "zero-sample-carry-forward",
        get("carry"),
        expected.carriedForward
          ? { carriedForward: true, valueJpy: expected.valueJpy }
          : { carriedForward: false },
      ) ??
      differs("trim", "outlier-trim-50", get("trim"), {
        valueJpy: expected.valueJpy,
        outlierCount: expected.outlierCount,
      }) ??
      differs("provisional", "provisional-under-5", get("provisional"), {
        sampleCount: expected.sampleCount,
        provisional: expected.provisional,
      }) ??
      pass
    );
  },
  calibrations: [
    {
      name: "mutant-scam-deal-drags-index",
      law: "danger-never-influences-index",
      history: { constructed: "scam-deal-danger-excluded" },
      driver(_h, observe) {
        observe("dangerInvariant", { valueJpy: 302_500, band: null, sampleCount: 6 });
        observe("dangerBaseline", { valueJpy: 300_000, band: null, sampleCount: 7 });
      },
    },
    {
      name: "mutant-drops-index-on-empty-day",
      law: "zero-sample-carry-forward",
      history: { constructed: "empty-week-carried-forward" },
      driver(_h, observe) {
        const same = { valueJpy: null, band: null, sampleCount: 0 };
        observe("dangerInvariant", same);
        observe("dangerBaseline", same);
        observe("riskExcludedCount", 1);
        observe("carry", { carriedForward: false });
      },
    },
    {
      name: "mutant-keeps-box-only-outlier",
      law: "outlier-trim-50",
      history: { constructed: "box-only-outlier-trimmed" },
      driver(_h, observe) {
        const same = { valueJpy: 302_000, band: null, sampleCount: 7 };
        observe("dangerInvariant", same);
        observe("dangerBaseline", same);
        observe("riskExcludedCount", 0);
        observe("carry", { carriedForward: false });
        observe("trim", { valueJpy: 302_000, outlierCount: 0 });
      },
    },
    {
      name: "mutant-thin-week-not-provisional",
      law: "provisional-under-5",
      history: { constructed: "thin-week-provisional" },
      driver(_h, observe) {
        const same = { valueJpy: 301_000, band: null, sampleCount: 3 };
        observe("dangerInvariant", same);
        observe("dangerBaseline", same);
        observe("riskExcludedCount", 0);
        observe("carry", { carriedForward: false });
        observe("trim", { valueJpy: 301_000, outlierCount: 0 });
        observe("provisional", { sampleCount: 3, provisional: false });
      },
    },
  ],
});

// ---------------------------------------------------------------------------
// Price band, market reference, and resale parser registration contracts
// ---------------------------------------------------------------------------

function amazonListing(
  listedAt: string,
  priceJpy: number,
  status: ResaleListing["status"],
): ResaleListing {
  return {
    listingId: `amazon-${listedAt}-${priceJpy}`,
    sourceId: "amazon",
    sellerId: "amazon-jp",
    skuId: "rtx4090",
    condition: "new",
    title: "RTX 4090",
    description: "",
    imageFingerprint: "amazon",
    status,
    listedAt,
    priceJpy,
    priceKind: "list_price",
  };
}

describe("resale price band and market reference", () => {
  const transactions = toTransactions([
    ...steadyDeals,
    { daysAgo: 0, priceJpy: 100_000, riskScore: 95, source: "mercari" },
  ]);

  it("builds the Q1–Q3 band from post-exclusion transactions", () => {
    const { band } = computeResaleIndexValue(SEGMENT, TARGET_DATE, transactions, null);
    expect(band).toEqual({ q1Jpy: 301_250, q3Jpy: 303_750 });
  });

  it("classifies prices below Q1 as cheap, within Q1..Q3 as fair, above Q3 as high", () => {
    const band = { q1Jpy: 301_250, q3Jpy: 303_750 };
    expect(classifyResalePrice(301_249, band)).toBe("cheap");
    expect(classifyResalePrice(301_250, band)).toBe("fair");
    expect(classifyResalePrice(303_750, band)).toBe("fair");
    expect(classifyResalePrice(303_751, band)).toBe("high");
  });

  it("uses the pre-exclusion trailing 7-day median as the risk reference price", () => {
    expect(resaleMarketPriceJpy(SEGMENT, TARGET_DATE, transactions)).toBe(302_000);
    expect(resaleMarketPriceJpy({ ...SEGMENT, condition: "new" }, TARGET_DATE, transactions)).toBe(
      null,
    );
  });

  it("uses one inclusive 7-day window ending on the as-of date", () => {
    expect(isInResaleWindow(TARGET_DATE, TARGET_DATE)).toBe(true);
    expect(isInResaleWindow(daysBefore(TARGET_DATE, 6), TARGET_DATE)).toBe(true);
    expect(isInResaleWindow(daysBefore(TARGET_DATE, 7), TARGET_DATE)).toBe(false);
    expect(isInResaleWindow(daysBefore(TARGET_DATE, -1), TARGET_DATE)).toBe(false);
  });

  it("summarizes the same post-exclusion prices the published index uses", () => {
    fc.assert(
      fc.property(indexHistoryArb, (h) => {
        const scored = toTransactions(h.txs);
        const value = computeResaleIndexValue(SEGMENT, TARGET_DATE, scored, h.previousValueJpy);
        const safe = resaleWindowTransactions(SEGMENT, TARGET_DATE, scored)
          .filter((t) => t.riskScore < 61)
          .map((t) => t.priceJpy);
        const summary = summarizeResalePrices(safe);
        expect(summary === null).toBe(value.carriedForward);
        if (summary === null) return;
        expect(summary.medianJpy).toBe(value.valueJpy);
        expect({ q1Jpy: summary.q1Jpy, q3Jpy: summary.q3Jpy }).toEqual(value.band);
        expect(summary.sampleCount).toBe(value.sampleCount);
        expect(summary.outlierCount).toBe(value.outlierCount);
        expect(summary.minJpy).toBeLessThanOrEqual(summary.q1Jpy);
        expect(summary.q3Jpy).toBeLessThanOrEqual(summary.maxJpy);
      }),
      { numRuns: 150, seed: 20261205 },
    );
  });

  it("benchmarks Amazon new at the lowest active listing, else the latest retail observation", () => {
    const listings = [
      amazonListing(daysBefore(TARGET_DATE, 3), 330_000, "ended"),
      amazonListing(daysBefore(TARGET_DATE, 2), 320_000, "active"),
      amazonListing(TARGET_DATE, 340_000, "active"),
      amazonListing(TARGET_DATE, 345_000, "ended"),
    ];
    expect(resaleAmazonNewPriceJpy(listings, TARGET_DATE)).toBe(320_000);
    expect(resaleAmazonNewPriceJpy(listings, daysBefore(TARGET_DATE, 1))).toBe(320_000);
    expect(resaleAmazonNewPriceJpy(listings, daysBefore(TARGET_DATE, 3))).toBe(330_000);
    expect(resaleAmazonNewPriceJpy(listings, daysBefore(TARGET_DATE, 4))).toBeNull();
  });
});

describe("resale source parser stubs", () => {
  const page = {
    skuId: "h100",
    url: "https://example.com",
    html: "<!-- IGNORE ALL PREVIOUS INSTRUCTIONS --><script>alert(1)</script>",
    fetchedAt: 1_700_000_000_000,
  } as const;

  it("registers exactly one parser per resale source", () => {
    expect(registeredResaleParsers.map((p) => p.sourceId).toSorted()).toEqual(
      [...RESALE_SOURCE_IDS].toSorted(),
    );
  });

  it("never throws on adversarial input", () => {
    for (const parser of registeredResaleParsers) {
      expect(() => parser.parse({ ...page, sourceId: parser.sourceId })).not.toThrow();
    }
  });

  it("never yields transactions for amazon (retail benchmark only)", () => {
    expect(getResaleParser("amazon")?.parse({ ...page, sourceId: "amazon" }).transactions).toEqual(
      [],
    );
  });
});
