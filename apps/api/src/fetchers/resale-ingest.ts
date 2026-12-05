import {
  RESALE_CONDITIONS,
  RESALE_SKU_IDS,
  computeResaleIndexValue,
  getResaleParser,
  resaleMarketPriceJpy,
  scoreResaleListingRisk,
  type IsoDate,
  type ResaleFetchedPage,
  type ResaleIndexValue,
  type ResaleListing,
  type ResaleParseResult,
  type ResaleRiskInput,
  type ResaleSkuId,
  type ScoredResaleTransaction,
} from "@c0mpiled/domain";
import type { ResaleRepository, StoredResaleRiskScore } from "../db/types.js";
import { SEED_BASE_HISTORY_DAYS, generateResaleSeedBase } from "./resale-seed-base.js";
import { resaleFixturePages } from "./resale-fixture-pages.js";
import { generateResaleRiskScenarios } from "./resale-seed-risk.js";

const DAY_MS = 86_400_000;
const HIGH_VALUE_JPY = 1_000_000;

interface ResaleIngestOptions {
  readonly asOf: IsoDate;
  /** Source payloads parsed through the registered resale parsers; defaults to the saved fixture pages. */
  readonly pages?: readonly ResaleFetchedPage[];
  readonly seed?: number;
}

interface ResaleIngestSummary {
  readonly sellers: number;
  readonly listings: number;
  readonly transactions: number;
  readonly riskScores: number;
  readonly indexValues: number;
}

function addDays(date: IsoDate, days: number): IsoDate {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

function byId<T>(items: readonly T[], id: (item: T) => string): T[] {
  return [...new Map(items.map((item) => [id(item), item])).values()];
}

function mergeResaleData(parts: readonly ResaleParseResult[]): ResaleParseResult {
  return {
    sellers: byId(
      parts.flatMap((p) => p.sellers),
      (s) => s.sellerId,
    ),
    listings: byId(
      parts.flatMap((p) => p.listings),
      (l) => l.listingId,
    ),
    transactions: byId(
      parts.flatMap((p) => p.transactions),
      (t) => t.transactionId,
    ),
  };
}

function parseResalePages(pages: readonly ResaleFetchedPage[]): ResaleParseResult[] {
  return pages.flatMap((page) => {
    const parser = getResaleParser(page.sourceId);
    return parser ? [parser.parse(page)] : [];
  });
}

/** Baseline + risk scenarios + parsed source payloads, deduplicated by id (later sources win). */
function buildResaleDataset(options: ResaleIngestOptions): ResaleParseResult {
  const base = generateResaleSeedBase(options.asOf, options.seed);
  const marketPriceJpy: Partial<Record<ResaleSkuId, number>> = {};
  for (const skuId of RESALE_SKU_IDS) {
    const price = resaleMarketPriceJpy(
      { skuId, condition: "used" },
      options.asOf,
      base.transactions.map((t) => ({ ...t, riskScore: 0 })),
    );
    if (price !== null) marketPriceJpy[skuId] = price;
  }
  const risk = generateResaleRiskScenarios({
    asOf: options.asOf,
    days: SEED_BASE_HISTORY_DAYS,
    marketPriceJpy,
  });
  return mergeResaleData([
    base,
    risk,
    ...parseResalePages(options.pages ?? resaleFixturePages(options.asOf)),
  ]);
}

function groupSellers(map: Map<string, Set<string>>, key: string, sellerId: string): void {
  const sellers = map.get(key) ?? new Set<string>();
  sellers.add(sellerId);
  map.set(key, sellers);
}

function sharedWithOtherSeller(
  map: ReadonlyMap<string, ReadonlySet<string>>,
  key: string,
  sellerId: string,
): boolean {
  const sellers = map.get(key);
  return sellers !== undefined && (sellers.size > 1 || !sellers.has(sellerId));
}

/** `rules-v1` scores for every listing, priced against the trailing 7-day market median. */
function scoreResaleDataset(data: ResaleParseResult): StoredResaleRiskScore[] {
  const sellers = new Map(data.sellers.map((s) => [s.sellerId, s]));
  const imageSellers = new Map<string, Set<string>>();
  const descriptionSellers = new Map<string, Set<string>>();
  const activeHighValue = new Map<string, number>();
  for (const l of data.listings) {
    groupSellers(imageSellers, l.imageFingerprint, l.sellerId);
    groupSellers(descriptionSellers, l.description, l.sellerId);
    if (l.status === "active" && l.priceJpy >= HIGH_VALUE_JPY) {
      activeHighValue.set(l.sellerId, (activeHighValue.get(l.sellerId) ?? 0) + 1);
    }
  }

  const unscoredBySegment = new Map<string, ScoredResaleTransaction[]>();
  for (const t of data.transactions) {
    const key = `${t.skuId}:${t.condition}`;
    const group = unscoredBySegment.get(key) ?? [];
    group.push({ ...t, riskScore: 0 });
    unscoredBySegment.set(key, group);
  }
  const marketCache = new Map<string, number>();
  const marketPrice = (l: ResaleListing): number => {
    const segmentKey = `${l.skuId}:${l.condition}`;
    const key = `${segmentKey}:${l.listedAt}`;
    const cached = marketCache.get(key);
    if (cached !== undefined) return cached;
    const price = resaleMarketPriceJpy(l, l.listedAt, unscoredBySegment.get(segmentKey) ?? []) ?? 0;
    marketCache.set(key, price);
    return price;
  };

  return data.listings.map((l) => {
    const seller = sellers.get(l.sellerId);
    const ownActive = activeHighValue.get(l.sellerId) ?? 0;
    const input: ResaleRiskInput = {
      priceJpy: l.priceJpy,
      marketPriceJpy: marketPrice(l),
      seller: {
        reviewCount: seller?.reviewCount ?? 0,
        accountAgeDays: seller ? Math.max(0, daysBetween(seller.registeredAt, l.listedAt)) : 0,
        badRatingRate: seller?.badRatingRate ?? 0,
      },
      sellerActiveUnits:
        l.priceJpy >= HIGH_VALUE_JPY && l.status !== "active" ? ownActive + 1 : ownActive,
      imageReused: sharedWithOtherSeller(imageSellers, l.imageFingerprint, l.sellerId),
      description: l.description,
      descriptionDuplicated: sharedWithOtherSeller(descriptionSellers, l.description, l.sellerId),
    };
    const { score, level, reason, ruleVersion } = scoreResaleListingRisk(input);
    return { listingId: l.listingId, score, level, reason, ruleVersion };
  });
}

/** Daily `median_transactions_7d_trim50` values for all 14 segments over the 180-day window. */
function computeResaleIndexSeries(
  data: ResaleParseResult,
  scores: readonly StoredResaleRiskScore[],
  asOf: IsoDate,
): ResaleIndexValue[] {
  const scoreById = new Map(scores.map((s) => [s.listingId, s.score]));
  const scored: ScoredResaleTransaction[] = data.transactions.map((t) => ({
    ...t,
    riskScore: scoreById.get(t.listingId) ?? 0,
  }));
  const startDate = addDays(asOf, -(SEED_BASE_HISTORY_DAYS - 1));

  return RESALE_SKU_IDS.flatMap((skuId) =>
    RESALE_CONDITIONS.flatMap((condition) => {
      const segment = { skuId, condition };
      const segmentTransactions = scored.filter(
        (t) => t.skuId === skuId && t.condition === condition,
      );
      let previous: number | null = null;
      return Array.from({ length: SEED_BASE_HISTORY_DAYS }, (_, day) => {
        const value = computeResaleIndexValue(
          segment,
          addDays(startDate, day),
          segmentTransactions,
          previous,
        );
        previous = value.valueJpy;
        return value;
      });
    }),
  );
}

/**
 * Seed + parse, score with `rules-v1`, compute 180 days of index values, and
 * atomically replace the resale tables. The same `asOf` always yields the same rows.
 */
export async function runResaleIngest(
  repo: ResaleRepository,
  options: ResaleIngestOptions,
): Promise<ResaleIngestSummary> {
  const data = buildResaleDataset(options);
  const riskScores = scoreResaleDataset(data);
  const indexValues = computeResaleIndexSeries(data, riskScores, options.asOf);

  await repo.replaceResaleData({ ...data, riskScores, indexValues });

  return {
    sellers: data.sellers.length,
    listings: data.listings.length,
    transactions: data.transactions.length,
    riskScores: riskScores.length,
    indexValues: indexValues.length,
  };
}
