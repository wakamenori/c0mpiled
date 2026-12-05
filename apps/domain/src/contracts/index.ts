/**
 * @c0mpiled/domain — Contracts (Layer B - Protected)
 *
 * Single Source of Truth (SSOT) for GPU marketplace domain types,
 * branded primitives, parser/fetcher interfaces, and Zod schemas.
 *
 * Layer C parsers (`apps/domain/src/parsers/<site>/`) may ONLY import from here.
 */

import { z } from "zod";

declare const brandSymbol: unique symbol;
type Brand<T, Name extends string> = T & { readonly [brandSymbol]: Name };

export type SiteId = Brand<string, "SiteId">;
export type GpuModelId = Brand<string, "GpuModelId">;
export type ListingId = Brand<string, "ListingId">;
export type PriceJpy = Brand<number, "PriceJpy">;
export type TrustScore = Brand<number, "TrustScore">; // 0..100

const SITE_ID_RE = /^[a-z0-9][a-z0-9-]{1,31}$/;
const GPU_MODEL_ID_RE = /^[a-z0-9][a-z0-9-]{1,47}$/;

export function asSiteId(raw: string): SiteId {
  const normalized = raw.trim().toLowerCase();
  if (!SITE_ID_RE.test(normalized)) {
    throw new Error(`Invalid SiteId "${raw}". Expected lowercase kebab-case.`);
  }
  return normalized as SiteId;
}

export function asGpuModelId(raw: string): GpuModelId {
  const normalized = raw.trim().toLowerCase();
  if (!GPU_MODEL_ID_RE.test(normalized)) {
    throw new Error(`Invalid GpuModelId "${raw}". Expected lowercase kebab-case.`);
  }
  return normalized as GpuModelId;
}

export function asListingId(raw: string): ListingId {
  const normalized = raw.trim();
  if (normalized.length < 2 || normalized.length > 128) {
    throw new Error(`Invalid ListingId "${raw}".`);
  }
  return normalized as ListingId;
}

export function asPriceJpy(raw: number): PriceJpy | null {
  if (!Number.isFinite(raw) || raw <= 0) {
    return null;
  }
  return Math.round(raw) as PriceJpy;
}

export function asTrustScore(raw: number): TrustScore {
  if (!Number.isFinite(raw)) {
    return 0 as TrustScore;
  }
  const clamped = Math.max(0, Math.min(100, Math.round(raw)));
  return clamped as TrustScore;
}

export type CurrencyCode = "JPY" | "USD";

export type ItemCondition = "new" | "used" | "junk" | "unknown";

/**
 * Abstraction over page fetching (Fixture / Firecrawl local / HTTP fetch / Playwright).
 * Supports both raw HTML and Firecrawl-style Markdown so fetchers can be swapped freely.
 */
export interface FetchedPage {
  readonly siteId: SiteId;
  readonly gpuModelId: GpuModelId;
  readonly url: string;
  readonly html?: string;
  readonly markdown?: string;
  readonly fetchedAt: number;
}

export interface PageFetcher {
  readonly name: string;
  fetch(siteId: SiteId, gpuModelId: GpuModelId): Promise<FetchedPage>;
}

export interface RawListing {
  readonly listingId: ListingId;
  readonly siteId: SiteId;
  readonly gpuModelId: GpuModelId;
  readonly title: string;
  readonly priceAmount: number;
  readonly shippingAmount: number;
  readonly currency: CurrencyCode;
  readonly condition: ItemCondition;
  readonly sellerRatingRate: number; // 0..1
  readonly sellerReviewCount: number;
  readonly url: string;
  readonly observedAt: number;
}

export interface MarketplaceParser {
  readonly siteId: SiteId;
  readonly version: string;
  parse(page: FetchedPage): readonly RawListing[];
}

export interface NormalizedListing {
  readonly listingId: ListingId;
  readonly siteId: SiteId;
  readonly gpuModelId: GpuModelId;
  readonly title: string;
  readonly totalPriceJpy: PriceJpy;
  readonly condition: ItemCondition;
  readonly sellerRatingRate: number;
  readonly sellerReviewCount: number;
  readonly trustScore: TrustScore;
  readonly riskFlags: readonly string[];
  readonly url: string;
  readonly observedAt: number;
}

export type BuyVerdict = "BUY" | "WATCH" | "AVOID" | "SUSPICIOUS";

export interface EvaluatedListing {
  readonly listing: NormalizedListing;
  readonly verdict: BuyVerdict;
  readonly spreadJpy: number;
  readonly discountRatio: number;
  readonly reasons: readonly string[];
}

export interface MarketSnapshot {
  readonly gpuModelId: GpuModelId;
  readonly status: "healthy" | "degraded" | "circuit_open";
  readonly medianPriceJpy: PriceJpy | null;
  readonly movingAvgPriceJpy: PriceJpy | null;
  readonly trendRatio: number; // positive = rising, negative = falling
  readonly sampleCount: number;
  readonly evaluatedListings: readonly EvaluatedListing[];
}

export const gpuModelQuerySchema = z.object({
  gpuModelId: z.string().trim().regex(GPU_MODEL_ID_RE),
});

export const ingestRequestSchema = z.object({
  gpuModelId: z.string().trim().regex(GPU_MODEL_ID_RE).default("rtx-4090"),
});

export const DEFAULT_GPU_MODELS: readonly {
  readonly id: GpuModelId;
  readonly displayName: string;
  readonly referenceResaleJpy: PriceJpy;
}[] = [
  {
    id: asGpuModelId("rtx-4090"),
    displayName: "NVIDIA GeForce RTX 4090 24GB",
    referenceResaleJpy: 300_000 as PriceJpy,
  },
  {
    id: asGpuModelId("rtx-5090"),
    displayName: "NVIDIA GeForce RTX 5090 32GB",
    referenceResaleJpy: 460_000 as PriceJpy,
  },
];

// ---------------------------------------------------------------------------
// GPU Resale Price Index (docs/product-spec.md)
// ---------------------------------------------------------------------------

export const RESALE_SKU_IDS = [
  "rtx4090",
  "b300",
  "b200",
  "h200",
  "h100",
  "a100",
  "rtxpro6000",
] as const;
export type ResaleSkuId = (typeof RESALE_SKU_IDS)[number];

export const RESALE_CONDITIONS = ["new", "used"] as const;
export type ResaleCondition = (typeof RESALE_CONDITIONS)[number];

export const RESALE_SOURCE_IDS = ["mercari", "yahoo_auctions", "amazon"] as const;
export type ResaleSourceId = (typeof RESALE_SOURCE_IDS)[number];
/** Sources with closed transactions (Mercari sold, Yahoo! Auctions winning bids). Amazon is retail-only. */
export type ResaleTransactionSourceId = Exclude<ResaleSourceId, "amazon">;

export const RESALE_INDEX_METHOD = "median_transactions_7d_trim50";
export const RESALE_RISK_RULE_VERSION = "rules-v1";

/** Calendar day in `YYYY-MM-DD` (JST business date). */
export type IsoDate = string;

export interface ResaleIndexSegment {
  readonly skuId: ResaleSkuId;
  readonly condition: ResaleCondition;
  readonly region: "JP";
  readonly currency: "JPY";
  readonly method: typeof RESALE_INDEX_METHOD;
}

export interface ResaleSeller {
  readonly sellerId: string;
  readonly sourceId: ResaleSourceId;
  readonly reviewCount: number;
  readonly registeredAt: IsoDate;
  /** 0..1 */
  readonly badRatingRate: number;
}

export interface ResaleListing {
  readonly listingId: string;
  readonly sourceId: ResaleSourceId;
  readonly sellerId: string;
  readonly skuId: ResaleSkuId;
  readonly condition: ResaleCondition;
  readonly title: string;
  readonly description: string;
  /** Perceptual hash of the main photo; equal values mean the same picture. */
  readonly imageFingerprint: string;
  readonly status: "active" | "sold" | "ended";
  readonly listedAt: IsoDate;
  /** Latest displayed price: ask, current bid, or Amazon list price. */
  readonly priceJpy: number;
  readonly priceKind: "ask" | "current_bid" | "list_price";
}

export interface ResaleTransaction {
  readonly transactionId: string;
  readonly listingId: string;
  readonly sourceId: ResaleTransactionSourceId;
  readonly skuId: ResaleSkuId;
  readonly condition: ResaleCondition;
  readonly closedAt: IsoDate;
  readonly priceJpy: number;
}

export interface ResaleFetchedPage {
  readonly sourceId: ResaleSourceId;
  readonly skuId: ResaleSkuId;
  readonly url: string;
  readonly html?: string;
  readonly markdown?: string;
  readonly fetchedAt: number;
}

export interface ResaleParseResult {
  readonly sellers: readonly ResaleSeller[];
  readonly listings: readonly ResaleListing[];
  /** Always empty for `amazon` (retail benchmark only). */
  readonly transactions: readonly ResaleTransaction[];
}

export const EMPTY_RESALE_PARSE_RESULT: ResaleParseResult = {
  sellers: [],
  listings: [],
  transactions: [],
};

/**
 * Layer C resale source parser (`apps/domain/src/parsers/<source>/index.ts`).
 * Must never throw; malformed input yields `EMPTY_RESALE_PARSE_RESULT` or partial results.
 */
export interface ResaleSourceParser {
  readonly sourceId: ResaleSourceId;
  readonly version: string;
  parse(page: ResaleFetchedPage): ResaleParseResult;
}

export type ResaleRiskLevel = "ok" | "caution" | "danger";

export interface ResaleRiskInput {
  readonly priceJpy: number;
  /** Trailing 7-day pre-exclusion transaction median for the same sku × condition. */
  readonly marketPriceJpy: number;
  readonly seller: {
    readonly reviewCount: number;
    readonly accountAgeDays: number;
    /** 0..1 */
    readonly badRatingRate: number;
  };
  /** Active high-value units listed by the same seller, including this one. */
  readonly sellerActiveUnits: number;
  /** Same image fingerprint appears on another seller's listing. */
  readonly imageReused: boolean;
  readonly description: string;
  /** Same description text appears on another seller's listing. */
  readonly descriptionDuplicated: boolean;
}

export interface ResaleRiskSignal {
  readonly id: "price" | "seller" | "multi_listing" | "image" | "description";
  readonly points: number;
  readonly reasons: readonly string[];
}

export interface ResaleRiskResult {
  readonly score: number;
  readonly level: ResaleRiskLevel;
  readonly signals: readonly ResaleRiskSignal[];
  readonly reason: string;
  readonly ruleVersion: typeof RESALE_RISK_RULE_VERSION;
}

/** A closed transaction paired with its listing's risk score. */
export interface ScoredResaleTransaction extends ResaleTransaction {
  readonly riskScore: number;
}

export interface ResalePriceBand {
  /** 25th percentile of post-exclusion trailing 7-day transactions. */
  readonly q1Jpy: number;
  /** 75th percentile of post-exclusion trailing 7-day transactions. */
  readonly q3Jpy: number;
}

/** Post-exclusion trailing 7-day transaction prices, rounded to the yen. */
export interface ResalePriceSummary {
  readonly sampleCount: number;
  readonly outlierCount: number;
  readonly minJpy: number;
  readonly q1Jpy: number;
  readonly medianJpy: number;
  readonly q3Jpy: number;
  readonly maxJpy: number;
}

export type ResalePricePosition = "cheap" | "fair" | "high";

export interface ResaleIndexValue {
  readonly segment: ResaleIndexSegment;
  readonly date: IsoDate;
  /** null only when no value has ever been computed for the segment. */
  readonly valueJpy: number | null;
  /** Valid transactions after danger and outlier exclusion. */
  readonly sampleCount: number;
  readonly outlierCount: number;
  readonly riskExcludedCount: number;
  /** sampleCount < 5: shown as a reference value. */
  readonly provisional: boolean;
  /** No valid transactions in the window; valueJpy is the previous day's value. */
  readonly carriedForward: boolean;
  readonly band: ResalePriceBand | null;
}
