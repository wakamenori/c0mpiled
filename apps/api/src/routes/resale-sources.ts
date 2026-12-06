import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import {
  RESALE_CONDITIONS,
  RESALE_SKU_IDS,
  resaleAmazonNewPriceJpy,
  resaleMedianJpy,
  resaleWindowTransactions,
  type ResaleListing,
  type ResaleTransactionSourceId,
} from "@c0mpiled/domain";
import type { ResaleRepository } from "../db/types.js";
import { isRiskExcluded, resaleAsOfDate, riskByListing } from "./resale-shared.js";

const querySchema = z.object({
  sku: z.enum(RESALE_SKU_IDS),
  condition: z.enum(RESALE_CONDITIONS).default("used"),
});

const TRANSACTION_SOURCE_IDS: readonly ResaleTransactionSourceId[] = ["mercari", "yahoo_auctions"];

function isActive(l: ResaleListing): boolean {
  return l.status === "active" && l.priceJpy > 0;
}

export interface ResaleSourcesRouteDeps {
  readonly resaleRepo?: ResaleRepository;
}

export function createResaleSourcesRoute({ resaleRepo }: ResaleSourcesRouteDeps) {
  return new Hono().get("/compare", zValidator("query", querySchema), async (c) => {
    const { sku, condition } = c.req.valid("query");
    const [values, listings, transactions, riskScores, amazonListings] = resaleRepo
      ? await Promise.all([
          resaleRepo.listIndexValues(sku, condition),
          resaleRepo.listListings(sku, condition),
          resaleRepo.listTransactions(sku, condition),
          resaleRepo.listRiskScores(),
          resaleRepo.listAmazonListings(sku),
        ])
      : [[], [], [], [], []];

    const asOfDate = resaleAsOfDate(values.at(-1));
    const risks = riskByListing(riskScores);
    const isSafe = (listingId: string) => !isRiskExcluded(risks.get(listingId));
    const windowTransactions =
      asOfDate === null
        ? []
        : resaleWindowTransactions({ skuId: sku, condition }, asOfDate, transactions);

    const sources = TRANSACTION_SOURCE_IDS.map((sourceId) => {
      const sourceTransactions = windowTransactions.filter((t) => t.sourceId === sourceId);
      const safeTransactionPrices = sourceTransactions
        .filter((t) => isSafe(t.listingId))
        .map((t) => t.priceJpy);
      const activeListings = listings.filter((l) => l.sourceId === sourceId && isActive(l));
      const safeActivePrices = activeListings
        .filter((l) => isSafe(l.listingId))
        .map((l) => l.priceJpy);

      return {
        sourceId,
        medianTransactionPriceJpy: resaleMedianJpy(safeTransactionPrices),
        transactionCount7d: safeTransactionPrices.length,
        riskExcludedTransactions7d: sourceTransactions.length - safeTransactionPrices.length,
        activeCount: safeActivePrices.length,
        riskExcludedActiveCount: activeListings.length - safeActivePrices.length,
        minActivePriceJpy: safeActivePrices.length > 0 ? Math.min(...safeActivePrices) : null,
        medianActivePriceJpy: resaleMedianJpy(safeActivePrices),
      };
    });

    return c.json({
      sku,
      condition,
      asOfDate,
      sources,
      amazon: {
        sourceId: "amazon" as const,
        lowestNewPriceJpy:
          asOfDate === null ? null : resaleAmazonNewPriceJpy(amazonListings, asOfDate),
        activeCount: amazonListings.filter((l) => l.condition === "new" && isActive(l)).length,
      },
    });
  });
}
