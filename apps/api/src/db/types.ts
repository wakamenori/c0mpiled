import type {
  GpuModelId,
  NormalizedListing,
  PriceJpy,
  ResaleCondition,
  ResaleIndexValue,
  ResaleListing,
  ResaleParseResult,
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

/** Everything one resale ingest writes; replaces the resale tables wholesale. */
interface ResaleDataset extends ResaleParseResult {
  readonly riskScores: readonly StoredResaleRiskScore[];
  readonly indexValues: readonly ResaleIndexValue[];
}

export interface ResaleRepository {
  /** Atomically swaps every resale table for `data` (one D1 batch). */
  replaceResaleData(data: ResaleDataset): Promise<void>;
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
  /** Newest-first values per segment, at most `perSegment` each, in one query. */
  listLatestIndexValues(perSegment: number): Promise<readonly (readonly ResaleIndexValue[])[]>;
  /** Amazon listings for `skuId`, or for every SKU when omitted. */
  listAmazonListings(skuId?: ResaleSkuId): Promise<readonly ResaleListing[]>;
}
