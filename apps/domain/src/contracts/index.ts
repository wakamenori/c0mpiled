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
