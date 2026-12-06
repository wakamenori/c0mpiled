/**
 * GPU Resale Price Index engine (Layer B - Protected).
 *
 * Daily `median_transactions_7d_trim50` index, Q1–Q3 price band, and the
 * `rules-v1` suspicious listing risk scorer. Pure and deterministic; invariants
 * are enforced by `src/oracles/resale.oracle.test.ts`.
 */

import {
  RESALE_INDEX_METHOD,
  RESALE_RISK_RULE_VERSION,
  type IsoDate,
  type ResaleCondition,
  type ResaleIndexValue,
  type ResaleListing,
  type ResalePriceBand,
  type ResalePriceSummary,
  type ResalePricePosition,
  type ResaleRiskInput,
  type ResaleRiskLevel,
  type ResaleRiskResult,
  type ResaleRiskSignal,
  type ResaleSkuId,
  type ResaleTransaction,
  type ScoredResaleTransaction,
} from "../contracts/index.js";

const WINDOW_DAYS = 7;
const OUTLIER_BAND = 0.5;
const MIN_SAMPLES = 5;
const DAY_MS = 86_400_000;
const HIGH_VALUE_JPY = 1_000_000;
const TRANSACTION_SOURCES: ReadonlySet<string> = new Set(["mercari", "yahoo_auctions"]);

const OFF_PLATFORM_CUES: readonly { readonly pattern: RegExp; readonly reason: string }[] = [
  { pattern: /\bLINE\b|ライン|line\.me/, reason: "asks to contact via LINE" },
  { pattern: /振込|振り込み|銀行|bank\s*transfer/i, reason: "asks for bank transfer" },
  {
    pattern:
      /直接取引|直取引|外部で取引|メールで連絡|direct\s*deal|off-platform|contact\s*by\s*email/i,
    reason: "pushes an off-platform deal",
  },
];

interface ResaleSegmentKey {
  readonly skuId: ResaleSkuId;
  readonly condition: ResaleCondition;
}

function dayNumber(date: IsoDate): number {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00Z`) / DAY_MS : Number.NaN;
}

function quantile(sorted: readonly number[], p: number): number {
  const pos = (sorted.length - 1) * p;
  const lo = sorted[Math.floor(pos)] ?? 0;
  const hi = sorted[Math.ceil(pos)] ?? lo;
  return lo + (hi - lo) * (pos - Math.floor(pos));
}

function median(values: readonly number[]): number | null {
  return values.length === 0
    ? null
    : quantile(
        values.toSorted((a, b) => a - b),
        0.5,
      );
}

/** The trailing 7-day window ending on `asOf` (inclusive) contains `date`. */
export function isInResaleWindow(date: IsoDate, asOf: IsoDate): boolean {
  const day = dayNumber(date);
  const end = dayNumber(asOf);
  return day <= end && day > end - WINDOW_DAYS;
}

/** Valid closed transactions for the segment within the trailing 7-day window ending on `date`. */
export function resaleWindowTransactions<T extends ResaleTransaction>(
  segment: ResaleSegmentKey,
  date: IsoDate,
  transactions: readonly T[],
): T[] {
  return transactions.filter(
    (t) =>
      t.skuId === segment.skuId &&
      t.condition === segment.condition &&
      TRANSACTION_SOURCES.has(t.sourceId) &&
      Number.isFinite(t.priceJpy) &&
      t.priceJpy > 0 &&
      isInResaleWindow(t.closedAt, date),
  );
}

/** Median rounded to the yen, or null for no prices. */
export function resaleMedianJpy(prices: readonly number[]): number | null {
  const value = median(prices);
  return value === null ? null : Math.round(value);
}

/**
 * Drops prices >= 50% away from the raw median and summarizes the rest
 * (min / Q1 / median / Q3 / max). Null when nothing is left.
 */
export function summarizeResalePrices(prices: readonly number[]): ResalePriceSummary | null {
  const rawMedian = median(prices);
  if (rawMedian === null) return null;
  const kept = prices
    .filter((p) => Math.abs(p - rawMedian) / rawMedian < OUTLIER_BAND)
    .toSorted((a, b) => a - b);
  const minJpy = kept[0];
  const maxJpy = kept.at(-1);
  if (minJpy === undefined || maxJpy === undefined) return null;
  return {
    sampleCount: kept.length,
    outlierCount: prices.length - kept.length,
    minJpy,
    q1Jpy: Math.round(quantile(kept, 0.25)),
    medianJpy: Math.round(quantile(kept, 0.5)),
    q3Jpy: Math.round(quantile(kept, 0.75)),
    maxJpy,
  };
}

/**
 * Amazon new-price benchmark on `date`: the lowest active new Amazon listing
 * listed by then. Before any listing is active (history), the lowest price on
 * the latest Amazon listing date up to `date` carries forward.
 */
export function resaleAmazonNewPriceJpy(
  listings: readonly ResaleListing[],
  date: IsoDate,
): number | null {
  const candidates = listings.filter(
    (l) => l.sourceId === "amazon" && l.condition === "new" && l.priceJpy > 0 && l.listedAt <= date,
  );
  const active = candidates.filter((l) => l.status === "active");
  const latestListedAt = candidates.reduce<IsoDate | null>(
    (latest, l) => (latest === null || l.listedAt > latest ? l.listedAt : latest),
    null,
  );
  const prices = (
    active.length > 0 ? active : candidates.filter((l) => l.listedAt === latestListedAt)
  ).map((l) => l.priceJpy);
  return prices.length > 0 ? Math.min(...prices) : null;
}

export function resaleRiskLevel(score: number): ResaleRiskLevel {
  if (score >= 61) return "danger";
  if (score >= 31) return "caution";
  return "ok";
}

/**
 * Reference market price for the risk scorer: trailing 7-day median of all
 * closed transactions (before danger/outlier exclusion) for the segment.
 */
export function resaleMarketPriceJpy(
  segment: ResaleSegmentKey,
  date: IsoDate,
  transactions: readonly ScoredResaleTransaction[],
): number | null {
  return median(resaleWindowTransactions(segment, date, transactions).map((t) => t.priceJpy));
}

/**
 * Computes one day's `median_transactions_7d_trim50` index value.
 * Danger-scored transactions are dropped, then prices >= 50% away from the raw
 * median; the index is the median of the rest. With no valid transactions the
 * previous day's value is carried forward.
 */
export function computeResaleIndexValue(
  segment: ResaleSegmentKey,
  date: IsoDate,
  transactions: readonly ScoredResaleTransaction[],
  previousValueJpy: number | null,
): ResaleIndexValue {
  const inWindow = resaleWindowTransactions(segment, date, transactions);
  const safe = inWindow
    .filter((t) => resaleRiskLevel(t.riskScore) !== "danger")
    .map((t) => t.priceJpy);
  const summary = summarizeResalePrices(safe);
  const sampleCount = summary?.sampleCount ?? 0;

  return {
    segment: {
      skuId: segment.skuId,
      condition: segment.condition,
      region: "JP",
      currency: "JPY",
      method: RESALE_INDEX_METHOD,
    },
    date,
    valueJpy: summary === null ? previousValueJpy : summary.medianJpy,
    sampleCount,
    outlierCount: safe.length - sampleCount,
    riskExcludedCount: inWindow.length - safe.length,
    provisional: sampleCount < MIN_SAMPLES,
    carriedForward: summary === null,
    band: summary === null ? null : { q1Jpy: summary.q1Jpy, q3Jpy: summary.q3Jpy },
  };
}

export function classifyResalePrice(priceJpy: number, band: ResalePriceBand): ResalePricePosition {
  if (priceJpy < band.q1Jpy) return "cheap";
  if (priceJpy > band.q3Jpy) return "high";
  return "fair";
}

/** `rules-v1` suspicious listing risk scorer (0..100). */
export function scoreResaleListingRisk(input: ResaleRiskInput): ResaleRiskResult {
  const signals: ResaleRiskSignal[] = [];

  const ratio = input.marketPriceJpy > 0 ? input.priceJpy / input.marketPriceJpy : 1;
  const pricePoints = ratio < 0.6 ? 40 : ratio < 0.75 ? 20 : 0;
  if (pricePoints > 0) {
    signals.push({
      id: "price",
      points: pricePoints,
      reasons: [`${Math.round(ratio * 100)}% of market`],
    });
  }

  const { reviewCount, accountAgeDays, badRatingRate } = input.seller;
  const sellerReasons: string[] = [];
  let sellerPoints = 0;
  if (accountAgeDays <= 30) {
    sellerPoints += accountAgeDays <= 7 ? 20 : 15;
    sellerReasons.push(`account ${accountAgeDays} days old`);
  }
  if (reviewCount < 10) {
    sellerPoints += reviewCount === 0 ? 20 : 15;
    sellerReasons.push(`${reviewCount} ${reviewCount === 1 ? "review" : "reviews"}`);
  }
  if (badRatingRate >= 0.1) {
    sellerPoints += 15;
    sellerReasons.push(`${Math.round(badRatingRate * 100)}% negative reviews`);
  }
  if (sellerPoints > 0) {
    signals.push({ id: "seller", points: Math.min(35, sellerPoints), reasons: sellerReasons });
  }

  if (reviewCount < 10 && input.priceJpy >= HIGH_VALUE_JPY && input.sellerActiveUnits >= 2) {
    signals.push({
      id: "multi_listing",
      points: input.sellerActiveUnits >= 3 ? 25 : 10,
      reasons: [`${input.sellerActiveUnits} high-value units listed with ${reviewCount} reviews`],
    });
  }

  if (input.imageReused) {
    signals.push({ id: "image", points: 25, reasons: ["reused photo"] });
  }

  const textReasons = OFF_PLATFORM_CUES.filter((c) => c.pattern.test(input.description)).map(
    (c) => c.reason,
  );
  let textPoints = textReasons.length > 0 ? 25 : 0;
  if (input.descriptionDuplicated) {
    textPoints += 15;
    textReasons.push("same text as other sellers");
  }
  if (textPoints > 0) {
    signals.push({ id: "description", points: Math.min(30, textPoints), reasons: textReasons });
  }

  const score = Math.min(
    100,
    signals.reduce((sum, s) => sum + s.points, 0),
  );
  return {
    score,
    level: resaleRiskLevel(score),
    signals,
    reason: signals.length > 0 ? signals.flatMap((s) => s.reasons).join("; ") : "No risk signals",
    ruleVersion: RESALE_RISK_RULE_VERSION,
  };
}
