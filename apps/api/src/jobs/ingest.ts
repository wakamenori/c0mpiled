import {
  buildMarketSnapshot,
  registeredParsers,
  type GpuModelId,
  type MarketSnapshot,
  type PageFetcher,
} from "@c0mpiled/domain";
import type { MarketRepository } from "../db/types.js";

/**
 * Idempotent ingestion job shared by Cloudflare Cron Triggers and POST /api/market/ingest.
 * Fetches pages via the injected PageFetcher, runs all Layer C parsers,
 * evaluates through Layer B core, and persists normalized listings + price snapshot.
 */
export async function ingestGpuMarket(
  repo: MarketRepository,
  fetcher: PageFetcher,
  gpuModelId: GpuModelId,
  snapshotBucketMs = 30 * 60 * 1000,
): Promise<MarketSnapshot> {
  const pages = await Promise.all(
    registeredParsers.map((parser) => fetcher.fetch(parser.siteId, gpuModelId)),
  );

  const rawListings = pages.flatMap((page, idx) => {
    const parser = registeredParsers[idx];
    return parser ? [...parser.parse(page)] : [];
  });

  const historicalMedians = await repo.listHistoricalMedians(gpuModelId);
  const snapshot = buildMarketSnapshot(gpuModelId, rawListings, historicalMedians);

  const normalized = snapshot.evaluatedListings.map((e) => e.listing);
  await repo.upsertListings(normalized);

  if (snapshot.medianPriceJpy !== null) {
    const now = Date.now();
    const bucket = Math.floor(now / snapshotBucketMs);
    await repo.appendSnapshot({
      snapshotKey: `${gpuModelId}:${bucket}`,
      gpuModelId,
      medianPriceJpy: snapshot.medianPriceJpy,
      sampleCount: snapshot.sampleCount,
      status: snapshot.status,
      createdAt: now,
    });
  }

  return snapshot;
}
