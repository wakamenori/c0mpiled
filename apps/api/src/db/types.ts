import type { GpuModelId, NormalizedListing, PriceJpy } from "@c0mpiled/domain";

export interface MarketRepository {
  upsertListings(listings: readonly NormalizedListing[]): Promise<void>;
  appendSnapshot(input: {
    snapshotKey: string;
    gpuModelId: GpuModelId;
    medianPriceJpy: PriceJpy;
    sampleCount: number;
    status: string;
    createdAt: number;
  }): Promise<void>;
  listListingsByGpu(gpuModelId: GpuModelId): Promise<NormalizedListing[]>;
  listHistoricalMedians(gpuModelId: GpuModelId): Promise<number[]>;
}
