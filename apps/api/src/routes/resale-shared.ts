import {
  resaleWindowTransactions,
  summarizeResalePrices,
  type IsoDate,
  type ResaleCondition,
  type ResaleIndexValue,
  type ResalePriceSummary,
  type ResaleSkuId,
  type ResaleTransaction,
} from "@c0mpiled/domain";
import type { StoredResaleRiskScore } from "../db/types.js";

export type RiskByListing = ReadonlyMap<string, StoredResaleRiskScore>;

/** A segment's as-of date is the date of its latest stored index value. */
export function resaleAsOfDate(latest: ResaleIndexValue | undefined): IsoDate | null {
  return latest?.date ?? null;
}

export function riskByListing(scores: readonly StoredResaleRiskScore[]): RiskByListing {
  return new Map(scores.map((r) => [r.listingId, r]));
}

/** Listings whose stored `listing_risk_scores` level is danger stay out of every price. */
export function isRiskExcluded(risk: StoredResaleRiskScore | undefined): boolean {
  return risk?.level === "danger";
}

/** Core window/trim/quantiles over the segment's 7-day transactions, minus stored-danger deals. */
export function summarizeSafeWindow(
  segment: { readonly skuId: ResaleSkuId; readonly condition: ResaleCondition },
  asOf: IsoDate,
  transactions: readonly ResaleTransaction[],
  risks: RiskByListing,
): ResalePriceSummary | null {
  return summarizeResalePrices(
    resaleWindowTransactions(segment, asOf, transactions)
      .filter((t) => !isRiskExcluded(risks.get(t.listingId)))
      .map((t) => t.priceJpy),
  );
}
