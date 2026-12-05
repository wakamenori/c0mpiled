import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { RESALE_CONDITIONS, RESALE_SKU_IDS, type IsoDate } from "@c0mpiled/domain";
import type { ResaleRepository, StoredResaleRiskScore } from "../db/types.js";

const querySchema = z.object({
  sku: z.enum(RESALE_SKU_IDS),
  condition: z.enum(RESALE_CONDITIONS).default("used"),
});

const RECENT_TRANSACTIONS_LIMIT = 20;
const DAY_MS = 86_400_000;

export interface ResaleListingsRouteDeps {
  readonly resaleRepo?: ResaleRepository;
}

function toRisk(stored: StoredResaleRiskScore | undefined) {
  if (!stored) return null;
  return {
    score: stored.score,
    level: stored.level,
    reason: stored.reason,
    ruleVersion: stored.ruleVersion,
  };
}

function countExcludedInWindow(
  transactions: readonly { readonly closedAt: IsoDate; readonly excludedFromIndex: boolean }[],
  asOf: IsoDate,
  days: number,
): number {
  const start = new Date(Date.parse(`${asOf}T00:00:00Z`) - (days - 1) * DAY_MS)
    .toISOString()
    .slice(0, 10);
  return transactions.filter((t) => {
    const day = t.closedAt.slice(0, 10);
    return t.excludedFromIndex && day >= start && day <= asOf;
  }).length;
}

export function createResaleListingsRoute({ resaleRepo }: ResaleListingsRouteDeps) {
  return new Hono().get("/", zValidator("query", querySchema), async (c) => {
    const { sku, condition } = c.req.valid("query");
    const [values, listings, transactions, sellers, riskScores] = resaleRepo
      ? await Promise.all([
          resaleRepo.listIndexValues(sku, condition),
          resaleRepo.listListings(sku, condition),
          resaleRepo.listTransactions(sku, condition),
          resaleRepo.listSellers(),
          resaleRepo.listRiskScores(),
        ])
      : [[], [], [], [], []];

    const latest = values.at(-1) ?? null;
    const marketPriceJpy = latest?.valueJpy ?? null;
    const sellerById = new Map(sellers.map((s) => [s.sellerId, s]));
    const riskByListing = new Map(riskScores.map((r) => [r.listingId, r]));

    const activeListings = listings
      .filter((l) => l.status === "active" && l.sourceId !== "amazon")
      .map((l) => {
        const risk = toRisk(riskByListing.get(l.listingId));
        const seller = sellerById.get(l.sellerId);
        const diffJpy = marketPriceJpy === null ? null : l.priceJpy - marketPriceJpy;
        return {
          listingId: l.listingId,
          sourceId: l.sourceId,
          title: l.title,
          listedAt: l.listedAt,
          priceJpy: l.priceJpy,
          priceKind: l.priceKind,
          seller: seller
            ? {
                sellerId: seller.sellerId,
                reviewCount: seller.reviewCount,
                registeredAt: seller.registeredAt,
                badRatingRate: seller.badRatingRate,
              }
            : null,
          diffJpy,
          diffRatio: diffJpy === null || !marketPriceJpy ? null : diffJpy / marketPriceJpy,
          risk,
          isBargain: risk?.level === "ok" && diffJpy !== null && diffJpy < 0,
        };
      });

    const scoredTransactions = transactions.map((t) => {
      const risk = toRisk(riskByListing.get(t.listingId));
      return {
        transactionId: t.transactionId,
        listingId: t.listingId,
        sourceId: t.sourceId,
        closedAt: t.closedAt,
        priceJpy: t.priceJpy,
        risk,
        excludedFromIndex: risk?.level === "danger",
      };
    });

    const asOf = latest?.date ?? scoredTransactions[0]?.closedAt.slice(0, 10) ?? null;
    const riskExcludedTransactions7d =
      asOf === null ? 0 : countExcludedInWindow(scoredTransactions, asOf, 7);

    return c.json({
      sku,
      condition,
      asOfDate: asOf,
      marketPriceJpy,
      riskExcludedTransactions7d,
      highRiskActiveCount: activeListings.filter((l) => l.risk?.level === "danger").length,
      activeListings,
      recentTransactions: scoredTransactions.slice(0, RECENT_TRANSACTIONS_LIMIT),
    });
  });
}
