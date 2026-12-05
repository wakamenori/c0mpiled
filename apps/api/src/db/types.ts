import type {
  GpuModelId,
  NormalizedListing,
  PriceJpy,
  ResaleCondition,
  ResaleIndexValue,
  ResaleListing,
  ResaleRiskLevel,
  ResaleSeller,
  ResaleSkuId,
  ResaleTransaction,
} from "@c0mpiled/domain";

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

export interface StoredResaleRiskScore {
  readonly listingId: string;
  readonly score: number;
  readonly level: ResaleRiskLevel;
  readonly reason: string;
  readonly ruleVersion: string;
}

export interface ResaleRepository {
  upsertSellers(sellers: readonly ResaleSeller[]): Promise<void>;
  upsertListings(listings: readonly ResaleListing[]): Promise<void>;
  upsertTransactions(transactions: readonly ResaleTransaction[]): Promise<void>;
  upsertRiskScores(scores: readonly StoredResaleRiskScore[]): Promise<void>;
  upsertIndexValues(values: readonly ResaleIndexValue[]): Promise<void>;
  listSellers(): Promise<readonly ResaleSeller[]>;
  listListings(skuId: ResaleSkuId, condition: ResaleCondition): Promise<readonly ResaleListing[]>;
  listTransactions(
    skuId: ResaleSkuId,
    condition: ResaleCondition,
  ): Promise<readonly ResaleTransaction[]>;
  listRiskScores(): Promise<readonly StoredResaleRiskScore[]>;
  listIndexValues(
    skuId: ResaleSkuId,
    condition: ResaleCondition,
  ): Promise<readonly ResaleIndexValue[]>;
  listAllLatestIndexValues(): Promise<readonly ResaleIndexValue[]>;
  listAmazonListings(skuId: ResaleSkuId): Promise<readonly ResaleListing[]>;
}
