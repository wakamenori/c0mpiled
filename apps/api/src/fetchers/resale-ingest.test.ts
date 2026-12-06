import { beforeAll, describe, expect, it } from "vitest";
import {
  RESALE_CONDITIONS,
  RESALE_INDEX_METHOD,
  RESALE_SKU_IDS,
  getResaleParser,
} from "@c0mpiled/domain";
import { createD1ResaleRepository } from "../db/resale-repository.js";
import { createSqliteD1 } from "../db/test-d1.js";
import { resaleFixturePages } from "./resale-fixture-pages.js";
import { runResaleIngest } from "./resale-ingest.js";

const AS_OF = "2026-12-05";
const NEXT_AS_OF = "2026-12-06";
const TABLES = [
  "resale_sellers",
  "resale_listings",
  "resale_transactions",
  "resale_listing_risk_scores",
  "resale_index_values",
] as const;

const INGEST_TIMEOUT_MS = 30_000;

describe("runResaleIngest", () => {
  const { d1, count } = createSqliteD1();
  const repo = createD1ResaleRepository(d1);
  let first: Awaited<ReturnType<typeof runResaleIngest>>;

  beforeAll(async () => {
    first = await runResaleIngest(repo, { asOf: AS_OF });
  }, INGEST_TIMEOUT_MS);

  it(
    "is idempotent: a second run yields identical row counts and index values",
    async () => {
      const countsAfterFirst = TABLES.map(count);
      const seriesAfterFirst = await repo.listIndexValues("h100", "used");
      const latestAfterFirst = await repo.listLatestIndexValues(1);

      const second = await runResaleIngest(repo, { asOf: AS_OF });

      expect(second).toEqual(first);
      expect(countsAfterFirst).toEqual([
        first.sellers,
        first.listings,
        first.transactions,
        first.riskScores,
        first.indexValues,
      ]);
      expect(TABLES.map(count)).toEqual(countsAfterFirst);
      expect(await repo.listIndexValues("h100", "used")).toEqual(seriesAfterFirst);
      expect(await repo.listLatestIndexValues(1)).toEqual(latestAfterFirst);
    },
    INGEST_TIMEOUT_MS,
  );

  it("ingests the saved fixture pages through all three source parsers", async () => {
    const used = await repo.listListings("h100", "used");
    expect(used.some((l) => l.listingId.includes("m900"))).toBe(true);
    expect(used.some((l) => l.listingId.includes("y900"))).toBe(true);
    const transactions = await repo.listTransactions("h100", "used");
    expect(transactions.some((t) => t.listingId.includes("m900"))).toBe(true);
    expect(transactions.some((t) => t.listingId.includes("y900"))).toBe(true);
    const amazon = await repo.listAmazonListings("h100");
    expect(amazon.some((l) => l.listingId.includes("B0H100TEST"))).toBe(true);
  });

  it("flags the H100 seller listing 3 high-value units with no reviews", async () => {
    const scores = new Map((await repo.listRiskScores()).map((s) => [s.listingId, s]));
    expect(scores.size).toBe(first.listings);
    for (const unit of [1, 2, 3]) {
      const score = scores.get(`risk-h100-bulk-${unit}`);
      expect(score?.ruleVersion).toBe("rules-v1");
      expect(score?.reason).toContain("3 high-value units listed with 0 reviews");
      expect(score?.level).not.toBe("ok");
    }
    expect(scores.get("risk-h100-line")?.level).toBe("danger");
    expect(scores.get("risk-h100-photo-thief")?.reason).toContain("reused photo");
    expect(scores.get("risk-h100-photo-owner")?.reason).toContain("reused photo");
  });

  it("persists 180 daily index values for each of the 14 segments", async () => {
    expect(first.indexValues).toBe(14 * 180);
    const allSeries = await Promise.all(
      RESALE_SKU_IDS.flatMap((skuId) =>
        RESALE_CONDITIONS.map((condition) => repo.listIndexValues(skuId, condition)),
      ),
    );
    expect(allSeries).toHaveLength(14);
    for (const series of allSeries) {
      expect(series).toHaveLength(180);
      expect(series[0]?.date).toBe("2026-06-09");
      expect(series.at(-1)?.date).toBe(AS_OF);
      expect(series.at(-1)?.valueJpy).toBeGreaterThan(0);
      for (const v of series) expect(v.segment.method).toBe(RESALE_INDEX_METHOD);
    }
    const h100Used = await repo.listIndexValues("h100", "used");
    expect(h100Used.some((v) => v.riskExcludedCount > 0)).toBe(true);
  });
});

describe("resale fixture pages", () => {
  it("parse into listings for every page through the registered parsers", () => {
    const pages = resaleFixturePages(AS_OF);
    expect(new Set(pages.map((p) => p.sourceId))).toEqual(
      new Set(["mercari", "yahoo_auctions", "amazon"]),
    );
    for (const page of pages) {
      const parsed = getResaleParser(page.sourceId)?.parse(page);
      expect(parsed?.listings.length).toBeGreaterThan(0);
    }
  });
});

describe("runResaleIngest replacement", () => {
  it(
    "replaces every resale table when the as-of date moves forward",
    async () => {
      const { d1, count } = createSqliteD1();
      const repo = createD1ResaleRepository(d1);
      await runResaleIngest(repo, { asOf: AS_OF });
      const next = await runResaleIngest(repo, { asOf: NEXT_AS_OF });

      expect(TABLES.map(count)).toEqual([
        next.sellers,
        next.listings,
        next.transactions,
        next.riskScores,
        next.indexValues,
      ]);
      const series = await repo.listIndexValues("rtx4090", "used");
      expect(series).toHaveLength(180);
      expect(series[0]?.date).toBe("2026-06-10");
      expect(series.at(-1)?.date).toBe(NEXT_AS_OF);
      const amazon = await repo.listAmazonListings("rtx4090");
      expect(amazon.every((l) => l.listedAt >= "2026-06-10")).toBe(true);
      expect(amazon.filter((l) => l.status === "active").map((l) => l.listedAt)).toEqual(
        expect.arrayContaining([NEXT_AS_OF]),
      );
      expect(amazon.some((l) => l.status === "active" && l.listedAt === AS_OF)).toBe(false);
    },
    INGEST_TIMEOUT_MS,
  );

  it("keeps the previous data when the replacement batch fails", async () => {
    const { d1, count } = createSqliteD1();
    const repo = createD1ResaleRepository(d1);
    const seller = {
      sellerId: "s-1",
      sourceId: "mercari" as const,
      reviewCount: 3,
      registeredAt: "2024-01-01",
      badRatingRate: 0,
    };
    await repo.replaceResaleData({
      sellers: [seller],
      listings: [],
      transactions: [],
      riskScores: [],
      indexValues: [],
    });

    await expect(
      repo.replaceResaleData({
        sellers: [
          { ...seller, sellerId: "s-2" },
          { ...seller, sellerId: "s-2" },
        ],
        listings: [],
        transactions: [],
        riskScores: [],
        indexValues: [],
      }),
    ).rejects.toThrow(/UNIQUE constraint failed/);
    expect(await repo.listSellers()).toEqual([seller]);
    expect(count("resale_sellers")).toBe(1);
  });
});
