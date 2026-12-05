import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import {
  RESALE_CONDITIONS,
  RESALE_SKU_IDS,
  type ResaleListing,
  type ResaleTransaction,
  type ResaleTransactionSourceId,
} from "@c0mpiled/domain";
import type { ResaleRepository } from "../db/types.js";

const querySchema = z.object({
  sku: z.enum(RESALE_SKU_IDS),
  condition: z.enum(RESALE_CONDITIONS).default("used"),
});

const TRANSACTION_SOURCE_IDS: readonly ResaleTransactionSourceId[] = ["mercari", "yahoo_auctions"];
const WINDOW_DAYS = 7;
const DAY_MS = 86_400_000;

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / DAY_MS;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const hi = sorted[mid] ?? 0;
  return sorted.length % 2 === 1 ? hi : Math.round(((sorted[mid - 1] ?? hi) + hi) / 2);
}

function isActive(l: ResaleListing): boolean {
  return l.status === "active" && l.priceJpy > 0;
}

function latestDate(transactions: readonly ResaleTransaction[]): string | null {
  return transactions.reduce<string | null>(
    (latest, t) => (latest === null || t.closedAt > latest ? t.closedAt : latest),
    null,
  );
}

export interface ResaleSourcesRouteDeps {
  readonly resaleRepo?: ResaleRepository;
}

export function createResaleSourcesRoute({ resaleRepo }: ResaleSourcesRouteDeps) {
  return new Hono().get("/compare", zValidator("query", querySchema), async (c) => {
    const { sku, condition } = c.req.valid("query");
    const [listings, transactions, riskScores, amazonListings] = resaleRepo
      ? await Promise.all([
          resaleRepo.listListings(sku, condition),
          resaleRepo.listTransactions(sku, condition),
          resaleRepo.listRiskScores(),
          resaleRepo.listAmazonListings(sku),
        ])
      : [[], [], [], []];

    const dangerListingIds = new Set(
      riskScores.filter((r) => r.level === "danger").map((r) => r.listingId),
    );
    const asOfDate = latestDate(transactions);
    const windowEnd = asOfDate === null ? Number.NaN : dayNumber(asOfDate);
    const inWindow = (t: ResaleTransaction) => {
      const day = dayNumber(t.closedAt);
      return day <= windowEnd && day > windowEnd - WINDOW_DAYS;
    };

    const sources = TRANSACTION_SOURCE_IDS.map((sourceId) => {
      const sourceTransactions = transactions.filter(
        (t) => t.sourceId === sourceId && t.priceJpy > 0 && inWindow(t),
      );
      const safeTransactionPrices = sourceTransactions
        .filter((t) => !dangerListingIds.has(t.listingId))
        .map((t) => t.priceJpy);
      const activeListings = listings.filter((l) => l.sourceId === sourceId && isActive(l));
      const safeActivePrices = activeListings
        .filter((l) => !dangerListingIds.has(l.listingId))
        .map((l) => l.priceJpy);

      return {
        sourceId,
        medianTransactionPriceJpy: median(safeTransactionPrices),
        transactionCount7d: safeTransactionPrices.length,
        riskExcludedTransactions7d: sourceTransactions.length - safeTransactionPrices.length,
        activeCount: safeActivePrices.length,
        riskExcludedActiveCount: activeListings.length - safeActivePrices.length,
        minActivePriceJpy: safeActivePrices.length > 0 ? Math.min(...safeActivePrices) : null,
        medianActivePriceJpy: median(safeActivePrices),
      };
    });

    const amazonNewPrices = amazonListings
      .filter((l) => l.condition === "new" && isActive(l))
      .map((l) => l.priceJpy);

    return c.json({
      sku,
      condition,
      asOfDate,
      sources,
      amazon: {
        sourceId: "amazon" as const,
        lowestNewPriceJpy: amazonNewPrices.length > 0 ? Math.min(...amazonNewPrices) : null,
        activeCount: amazonNewPrices.length,
      },
    });
  });
}
