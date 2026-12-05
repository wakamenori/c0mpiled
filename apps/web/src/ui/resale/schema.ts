/**
 * Data model for the GPU resale price index (Japan, JPY).
 *
 * Tables:
 *   sources            master, fixed 3 rows (Mercari / Yahoo! Auctions / Amazon)
 *   skus               master, 7 GPUs (B300 ... RTX 4090)
 *   sellers            seller accounts (rating count, registration date, bad-rating rate)
 *   listings           one row per item page seen on a source (seller, image fingerprint, description)
 *   price_observations time series of a listing's displayed price (ask / current bid / list price)
 *   transactions       closed deals: Mercari "sold" and Yahoo! Auctions winning bids
 *   index_segments     sku x condition, all packaging combined (region JP, currency JPY)
 *   index_values       daily index value per segment, with sample_count
 *   listing_risk_scores risk score per listing (score, level, reason, rule version)
 */

export type SourceId = "mercari" | "yahoo_auctions" | "amazon";
export type Condition = "new" | "used";
/** complete = original box and accessories included; loose = missing box or accessories. */
export type Packaging = "complete" | "loose";
/** Index segments also exist for both packaging values combined. */
export type PackagingFilter = Packaging | "any";

export interface Source {
  readonly id: SourceId;
  readonly name: string;
  readonly kind: "flea_market" | "auction" | "retail";
  /** What a closed price on this source means; null when the source has no transactions. */
  readonly transactionType: "sold" | "winning_bid" | null;
}

export interface Sku {
  readonly id: string;
  readonly name: string;
  readonly memory: string;
}

export interface Seller {
  readonly id: string;
  readonly sourceId: SourceId;
  readonly ratingCount: number;
  readonly registeredAt: string; // YYYY-MM-DD
  /** 0..1 */
  readonly badRatingRate: number;
}

export interface Listing {
  readonly id: string;
  readonly sourceId: SourceId;
  readonly sellerId: string;
  /** Perceptual hash of the main photo; equal values mean the same picture. */
  readonly imageFingerprint: string;
  readonly description: string;
  readonly skuId: Sku["id"];
  readonly condition: Condition;
  readonly packaging: Packaging;
  readonly title: string;
  readonly status: "active" | "sold" | "ended";
  readonly listedAt: string; // YYYY-MM-DD
  /** Latest displayed price (ask, current bid, or Amazon list price). */
  readonly priceJpy: number;
}

export interface PriceObservation {
  readonly id: string;
  readonly listingId: string;
  readonly sourceId: SourceId;
  readonly observedAt: string;
  readonly priceJpy: number;
  readonly kind: "ask" | "current_bid" | "list_price";
}

export interface Transaction {
  readonly id: string;
  readonly listingId: string;
  readonly sourceId: Exclude<SourceId, "amazon">;
  readonly skuId: Sku["id"];
  readonly condition: Condition;
  readonly packaging: Packaging;
  readonly closedAt: string;
  readonly priceJpy: number;
}

export interface IndexSegment {
  readonly id: string;
  readonly skuId: Sku["id"];
  readonly condition: Condition;
  readonly packaging: PackagingFilter;
  readonly region: "JP";
  readonly currency: "JPY";
  readonly method: "median_transactions_7d_trim50";
}

export interface IndexValue {
  readonly segmentId: string;
  readonly date: string;
  readonly valueJpy: number;
  /** Deals used after outlier removal. */
  readonly sampleCount: number;
  /** Deals dropped because they were 50% or more away from the raw median. */
  readonly outlierCount: number;
  /** sampleCount below MIN_SAMPLES: shown as a reference value only. */
  readonly provisional: boolean;
  /** Deals in the window dropped because the listing was judged "danger". */
  readonly riskExcludedCount: number;
}

type RiskLevel = "ok" | "caution" | "danger";

export interface ListingRiskScore {
  readonly listingId: string;
  readonly score: number;
  readonly level: RiskLevel;
  readonly reason: string;
  readonly ruleVersion: string;
}

/** Input a risk scorer receives; mirrors modules/listing-risk RiskInput structurally. */
interface RiskScorerInput {
  readonly priceJpy: number;
  readonly marketPriceJpy: number;
  readonly seller: {
    readonly ratingCount: number;
    readonly accountAgeDays: number;
    readonly badRatingRate: number;
  };
  readonly sellerHighValueListings: number;
  readonly imageReused: boolean;
  readonly description: string;
  readonly descriptionDuplicated: boolean;
}

export type RiskScorer = (input: RiskScorerInput) => {
  readonly score: number;
  readonly level: RiskLevel;
  readonly reason: string;
  readonly ruleVersion: string;
};
