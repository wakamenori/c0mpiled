/**
 * @c0mpiled/domain — Core Engine (Layer B - Protected)
 *
 * Pure deterministic pricing normalization, seller trust scoring,
 * append-only price history ledger, and buy/avoid/suspicious verdict engine.
 * All invariants here are enforced by `@tanstack/oracles` in `src/oracles/`.
 */

import {
  asPriceJpy,
  asTrustScore,
  type BuyVerdict,
  type CurrencyCode,
  type EvaluatedListing,
  type GpuModelId,
  type MarketSnapshot,
  type NormalizedListing,
  type PriceJpy,
  type RawListing,
  type TrustScore,
} from "../contracts/index.js";

const USD_TO_JPY_RATE = 155;
const MIN_TRUST_FOR_BUY = 65;
const BUY_DISCOUNT_THRESHOLD = 0.08; // >= 8% below market median
const WATCH_DISCOUNT_THRESHOLD = 0.02; // >= 2% below market median
const EXTREME_DISCOUNT_SUSPICION_THRESHOLD = 0.45; // > 45% below median -> likely scam

const JUNK_OR_BOX_ONLY_RE =
  /\b(box\s*only|empty\s*box|broken|for\s*parts|not\s*working|junk|defective)\b|箱のみ|空箱|ジャンク|動作未確認|部品取り/i;

function convertToJpy(amount: number, currency: CurrencyCode): number {
  if (!Number.isFinite(amount)) return Number.NaN;
  return currency === "USD" ? amount * USD_TO_JPY_RATE : amount;
}

function computeMedian(values: readonly number[]): number | null {
  const valid = values.filter((v) => Number.isFinite(v) && v > 0).toSorted((a, b) => a - b);

  if (valid.length === 0) return null;
  const mid = Math.floor(valid.length / 2);
  if (valid.length % 2 === 1) {
    return valid[mid] ?? null;
  }
  const left = valid[mid - 1];
  const right = valid[mid];
  if (left === undefined || right === undefined) return null;
  return (left + right) / 2;
}

/**
 * Scores seller credibility (0..100) and collects risk flags.
 */
export function evaluateSellerTrust(raw: RawListing): {
  trustScore: TrustScore;
  riskFlags: string[];
} {
  const riskFlags: string[] = [];

  if (raw.condition === "junk" || JUNK_OR_BOX_ONLY_RE.test(raw.title)) {
    riskFlags.push("junk_or_box_only");
  }

  const rate =
    Number.isFinite(raw.sellerRatingRate) && raw.sellerRatingRate >= 0 && raw.sellerRatingRate <= 1
      ? raw.sellerRatingRate
      : 0;
  const reviews =
    Number.isFinite(raw.sellerReviewCount) && raw.sellerReviewCount >= 0
      ? Math.floor(raw.sellerReviewCount)
      : 0;

  if (reviews < 5) {
    riskFlags.push("low_review_count");
  }
  if (rate < 0.9) {
    riskFlags.push("low_seller_rating");
  }

  // Base score: rating (up to 70 pts) + review volume confidence (up to 30 pts)
  const ratingPoints = rate * 70;
  const volumePoints = Math.min(30, Math.log10(reviews + 1) * 15);
  let score = ratingPoints + volumePoints;

  if (riskFlags.includes("junk_or_box_only")) {
    score = Math.min(score, 20);
  }
  if (reviews === 0) {
    score = Math.min(score, 35);
  }

  return {
    trustScore: asTrustScore(score),
    riskFlags,
  };
}

/**
 * Normalizes a raw marketplace listing into JPY total cost + trust metadata.
 * Returns null when price/shipping are invalid (fail-closed).
 */
export function normalizeListing(raw: RawListing): NormalizedListing | null {
  if (!raw.title.trim()) return null;
  if (!Number.isFinite(raw.priceAmount) || raw.priceAmount <= 0) return null;
  if (!Number.isFinite(raw.shippingAmount) || raw.shippingAmount < 0) {
    return null;
  }

  const totalJpy = asPriceJpy(convertToJpy(raw.priceAmount + raw.shippingAmount, raw.currency));
  if (totalJpy === null) return null;

  const { trustScore, riskFlags } = evaluateSellerTrust(raw);

  return {
    listingId: raw.listingId,
    siteId: raw.siteId,
    gpuModelId: raw.gpuModelId,
    title: raw.title.trim(),
    totalPriceJpy: totalJpy,
    condition: raw.condition,
    sellerRatingRate: raw.sellerRatingRate,
    sellerReviewCount: raw.sellerReviewCount,
    trustScore,
    riskFlags,
    url: raw.url,
    observedAt: raw.observedAt,
  };
}

/**
 * Evaluates a single normalized listing against the current market median.
 *
 * Core Safety Invariant:
 * - Junk/box-only or low-trust listings can NEVER receive verdict "BUY".
 * - Extreme discounts (>45% below median) are flagged as "SUSPICIOUS", never "BUY".
 */
export function evaluateBuyDecision(
  listing: NormalizedListing,
  marketMedianJpy: PriceJpy,
): EvaluatedListing {
  const spreadJpy = marketMedianJpy - listing.totalPriceJpy;
  const discountRatio = spreadJpy / marketMedianJpy;
  const reasons: string[] = [];

  if (listing.riskFlags.includes("junk_or_box_only")) {
    return {
      listing,
      verdict: "AVOID",
      spreadJpy,
      discountRatio: Number(discountRatio.toFixed(4)),
      reasons: ["Listing appears to be junk, broken, or box-only."],
    };
  }

  if (discountRatio > EXTREME_DISCOUNT_SUSPICION_THRESHOLD) {
    return {
      listing,
      verdict: "SUSPICIOUS",
      spreadJpy,
      discountRatio: Number(discountRatio.toFixed(4)),
      reasons: [
        `Price is ${(discountRatio * 100).toFixed(1)}% below market median (possible scam or mislabeled item).`,
      ],
    };
  }

  if (listing.trustScore < MIN_TRUST_FOR_BUY) {
    return {
      listing,
      verdict: "SUSPICIOUS",
      spreadJpy,
      discountRatio: Number(discountRatio.toFixed(4)),
      reasons: [
        `Seller trust score (${listing.trustScore}/100) is below minimum threshold (${MIN_TRUST_FOR_BUY}).`,
      ],
    };
  }

  let verdict: BuyVerdict = "AVOID";
  if (discountRatio >= BUY_DISCOUNT_THRESHOLD) {
    verdict = "BUY";
    reasons.push(
      `${(discountRatio * 100).toFixed(1)}% below market median with trusted seller (${listing.trustScore}/100).`,
    );
  } else if (discountRatio >= WATCH_DISCOUNT_THRESHOLD) {
    verdict = "WATCH";
    reasons.push(
      `Slightly below median (${(discountRatio * 100).toFixed(1)}%); monitor for further drop.`,
    );
  } else {
    verdict = "AVOID";
    reasons.push("At or above current market median.");
  }

  return {
    listing,
    verdict,
    spreadJpy,
    discountRatio: Number(discountRatio.toFixed(4)),
    reasons,
  };
}

export function summarizeNormalizedListings(
  gpuModelId: GpuModelId,
  normalized: readonly NormalizedListing[],
  historicalMediansJpy: readonly number[] = [],
  rejectedCount = 0,
): MarketSnapshot {
  const crediblePrices = normalized
    .filter((n) => !n.riskFlags.includes("junk_or_box_only") && n.trustScore >= MIN_TRUST_FOR_BUY)
    .map((n) => n.totalPriceJpy);

  const medianRaw = computeMedian(crediblePrices);
  const medianPriceJpy = medianRaw !== null ? asPriceJpy(medianRaw) : null;

  if (medianPriceJpy === null) {
    return {
      gpuModelId,
      status: "circuit_open",
      medianPriceJpy: null,
      movingAvgPriceJpy: null,
      trendRatio: 0,
      sampleCount: 0,
      evaluatedListings: [],
    };
  }

  const validHistory = historicalMediansJpy.filter((v) => Number.isFinite(v) && v > 0);
  const series = [...validHistory, medianPriceJpy];
  const avgRaw = series.reduce((sum, v) => sum + v, 0) / series.length;
  const movingAvgPriceJpy = asPriceJpy(avgRaw);

  const baseline = validHistory[0] ?? medianPriceJpy;
  const trendRatio = Number(((medianPriceJpy - baseline) / Math.max(baseline, 1)).toFixed(4));

  const evaluatedListings = normalized
    .map((n) => evaluateBuyDecision(n, medianPriceJpy))
    .toSorted((a, b) => b.spreadJpy - a.spreadJpy);

  return {
    gpuModelId,
    status: rejectedCount > 0 ? "degraded" : "healthy",
    medianPriceJpy,
    movingAvgPriceJpy,
    trendRatio,
    sampleCount: crediblePrices.length,
    evaluatedListings,
  };
}

export function buildMarketSnapshot(
  gpuModelId: GpuModelId,
  rawListings: readonly RawListing[],
  historicalMediansJpy: readonly number[] = [],
): MarketSnapshot {
  const matching = rawListings.filter((r) => r.gpuModelId === gpuModelId);
  const normalized = matching
    .map(normalizeListing)
    .filter((n): n is NormalizedListing => n !== null);

  return summarizeNormalizedListings(
    gpuModelId,
    normalized,
    historicalMediansJpy,
    matching.length - normalized.length,
  );
}

/**
 * Append-only price history ledger (idempotent by snapshotId, strictly monotonic seq).
 */
export interface PriceLedgerEntry {
  readonly seq: number;
  readonly snapshotId: string;
  readonly gpuModelId: GpuModelId;
  readonly medianPriceJpy: PriceJpy;
}

export class PriceHistoryLedger {
  private readonly entries: PriceLedgerEntry[] = [];
  private readonly seenIds = new Set<string>();

  append(snapshotId: string, gpuModelId: GpuModelId, medianPriceRaw: number): boolean {
    if (!snapshotId.trim()) return false;
    if (this.seenIds.has(snapshotId)) return false;

    const medianPriceJpy = asPriceJpy(medianPriceRaw);
    if (medianPriceJpy === null) return false;

    this.seenIds.add(snapshotId);
    this.entries.push({
      seq: this.entries.length + 1,
      snapshotId,
      gpuModelId,
      medianPriceJpy,
    });
    return true;
  }

  getEntries(): readonly PriceLedgerEntry[] {
    return [...this.entries];
  }
}
export * from "./resale.js";
