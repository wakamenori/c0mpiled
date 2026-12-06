import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { RESALE_CONDITIONS, RESALE_SKU_IDS, resaleWindowTransactions } from "@c0mpiled/domain";
import type { ResaleRepository, StoredResaleRiskScore } from "../db/types.js";
import { isRiskExcluded, resaleAsOfDate, riskByListing } from "./resale-shared.js";

const querySchema = z.object({
  sku: z.enum(RESALE_SKU_IDS),
  condition: z.enum(RESALE_CONDITIONS).default("used"),
});

const RECENT_TRANSACTIONS_LIMIT = 20;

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

    const latest = values.at(-1);
    const asOfDate = resaleAsOfDate(latest);
    const marketPriceJpy = latest?.valueJpy ?? null;
    const sellerById = new Map(sellers.map((s) => [s.sellerId, s]));
    const risks = riskByListing(riskScores);

    const activeListings = listings
      .filter((l) => l.status === "active" && l.sourceId !== "amazon")
      .map((l) => {
        const risk = toRisk(risks.get(l.listingId));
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
      const risk = toRisk(risks.get(t.listingId));
      return {
        transactionId: t.transactionId,
        listingId: t.listingId,
        sourceId: t.sourceId,
        closedAt: t.closedAt,
        priceJpy: t.priceJpy,
        risk,
        excludedFromIndex: isRiskExcluded(risks.get(t.listingId)),
      };
    });

    const riskExcludedTransactions7d =
      asOfDate === null
        ? 0
        : resaleWindowTransactions({ skuId: sku, condition }, asOfDate, transactions).filter((t) =>
            isRiskExcluded(risks.get(t.listingId)),
          ).length;

    return c.json({
      sku,
      condition,
      asOfDate,
      marketPriceJpy,
      riskExcludedTransactions7d,
      highRiskActiveCount: activeListings.filter((l) => isRiskExcluded(risks.get(l.listingId)))
        .length,
      activeListings,
      recentTransactions: scoredTransactions.slice(0, RECENT_TRANSACTIONS_LIMIT),
    });
  });
}
