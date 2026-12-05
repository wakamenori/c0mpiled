import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  asGpuModelId,
  asListingId,
  asPriceJpy,
  asSiteId,
  asTrustScore,
  type ItemCondition,
  type NormalizedListing,
} from "@c0mpiled/domain";
import { listingsTable, priceSnapshotsTable } from "./schema.js";
import type { MarketRepository } from "./types.js";

export function createD1MarketRepository(d1: D1Database): MarketRepository {
  const db = drizzle(d1);

  return {
    async upsertListings(listings) {
      await Promise.all(
        listings.map((item) =>
          db
            .insert(listingsTable)
            .values({
              listingId: item.listingId,
              siteId: item.siteId,
              gpuModelId: item.gpuModelId,
              title: item.title,
              totalPriceJpy: item.totalPriceJpy,
              condition: item.condition,
              sellerRatingRate: item.sellerRatingRate,
              sellerReviewCount: item.sellerReviewCount,
              trustScore: item.trustScore,
              riskFlagsJson: JSON.stringify(item.riskFlags),
              url: item.url,
              observedAt: item.observedAt,
            })
            .onConflictDoUpdate({
              target: listingsTable.listingId,
              set: {
                title: item.title,
                totalPriceJpy: item.totalPriceJpy,
                condition: item.condition,
                sellerRatingRate: item.sellerRatingRate,
                sellerReviewCount: item.sellerReviewCount,
                trustScore: item.trustScore,
                riskFlagsJson: JSON.stringify(item.riskFlags),
                observedAt: item.observedAt,
              },
            }),
        ),
      );
    },

    async appendSnapshot(input) {
      await db
        .insert(priceSnapshotsTable)
        .values({
          snapshotKey: input.snapshotKey,
          gpuModelId: input.gpuModelId,
          medianPriceJpy: input.medianPriceJpy,
          sampleCount: input.sampleCount,
          status: input.status,
          createdAt: input.createdAt,
        })
        .onConflictDoNothing({ target: priceSnapshotsTable.snapshotKey });
    },

    async listListingsByGpu(gpuModelId) {
      const rows = await db
        .select()
        .from(listingsTable)
        .where(eq(listingsTable.gpuModelId, gpuModelId));

      return rows
        .map((row): NormalizedListing | null => {
          const totalPriceJpy = asPriceJpy(row.totalPriceJpy);
          if (totalPriceJpy === null) return null;
          const condition: ItemCondition =
            row.condition === "new" || row.condition === "used" || row.condition === "junk"
              ? row.condition
              : "unknown";
          return {
            listingId: asListingId(row.listingId),
            siteId: asSiteId(row.siteId),
            gpuModelId: asGpuModelId(row.gpuModelId),
            title: row.title,
            totalPriceJpy,
            condition,
            sellerRatingRate: row.sellerRatingRate,
            sellerReviewCount: row.sellerReviewCount,
            trustScore: asTrustScore(row.trustScore),
            riskFlags: JSON.parse(row.riskFlagsJson) as string[],
            url: row.url,
            observedAt: row.observedAt,
          };
        })
        .filter((item): item is NormalizedListing => item !== null);
    },

    async listHistoricalMedians(gpuModelId) {
      const rows = await db
        .select({ medianPriceJpy: priceSnapshotsTable.medianPriceJpy })
        .from(priceSnapshotsTable)
        .where(eq(priceSnapshotsTable.gpuModelId, gpuModelId))
        .orderBy(asc(priceSnapshotsTable.createdAt));

      return rows.map((r) => r.medianPriceJpy);
    },
  };
}
