import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { beforeAll, describe, expect, it } from "vitest";
import {
  RESALE_CONDITIONS,
  RESALE_INDEX_METHOD,
  RESALE_SKU_IDS,
  type ResaleFetchedPage,
} from "@c0mpiled/domain";
import { createD1ResaleRepository } from "../db/resale-repository.js";
import { runResaleIngest } from "./resale-ingest.js";

const AS_OF = "2026-12-05";
const FETCHED_AT = Date.UTC(2026, 11, 5, 3);
const TABLES = [
  "resale_sellers",
  "resale_listings",
  "resale_transactions",
  "resale_listing_risk_scores",
  "resale_index_values",
] as const;

function createTestDb(): { d1: D1Database; count: (table: string) => number } {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of ["0000_initial.sql", "0001_resale_tables.sql"]) {
    sqlite.exec(readFileSync(resolve(import.meta.dirname, "../../drizzle", file), "utf8"));
  }

  const makeStmt = (sql: string, params: readonly SQLInputValue[] = []) => ({
    bind(...values: SQLInputValue[]) {
      return makeStmt(sql, values);
    },
    async all() {
      return { results: sqlite.prepare(sql).all(...params), success: true, meta: {} };
    },
    async raw() {
      return sqlite
        .prepare(sql)
        .all(...params)
        .map((row) => Object.values(row));
    },
    async run() {
      sqlite.prepare(sql).run(...params);
      return { results: [], success: true, meta: {} };
    },
    async first() {
      return sqlite.prepare(sql).get(...params) ?? null;
    },
  });

  const d1 = { prepare: (sql: string) => makeStmt(sql) } as unknown as D1Database;
  const count = (table: string) =>
    Number(sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.["n"]);
  return { d1, count };
}

const MOCK_PAGES: readonly ResaleFetchedPage[] = [
  {
    sourceId: "mercari",
    skuId: "h100",
    url: "https://jp.mercari.com/search?keyword=H100",
    fetchedAt: FETCHED_AT,
    html: `
      <li class="mercari-item" data-item-id="m900" data-status="sold">
        <span class="mercari-title">NVIDIA H100 80GB PCIe 中古</span>
        <span class="mercari-price">¥4,250,000</span>
        <span class="mercari-condition">目立った傷や汚れなし</span>
        <span class="mercari-listed-at">2026-11-30</span>
        <span class="mercari-sold-at">2026-12-04</span>
        <span class="mercari-image-fingerprint">ABCDEF0123456789</span>
        <div class="mercari-description">研究室で使用。動作確認済み。</div>
        <div class="mercari-seller" data-seller-id="lab01">
          <span class="mercari-seller-reviews">320</span>
          <span class="mercari-seller-registered">2020/02/01</span>
          <span class="mercari-seller-bad-rate">0.5%</span>
        </div>
      </li>`,
  },
  {
    sourceId: "yahoo_auctions",
    skuId: "h100",
    url: "https://auctions.yahoo.co.jp/closedsearch/closedsearch?p=H100",
    fetchedAt: FETCHED_AT,
    html: `
      <li class="ya-auction" data-auction-id="y900" data-status="sold">
        <h3 class="ya-title">NVIDIA H100 80GB PCIe</h3>
        <span class="ya-condition">目立った傷や汚れなし</span>
        <span class="ya-price">¥4,180,000</span>
        <time class="ya-listed-at">2026-11-28</time>
        <time class="ya-closed-at">2026/12/03 21:30</time>
        <div class="ya-seller">
          <span class="ya-seller-id">dc_outlet</span>
          <span class="ya-seller-ratings">1,204</span>
          <span class="ya-seller-registered">2019年4月1日</span>
          <span class="ya-seller-bad-rate">0.4%</span>
        </div>
        <span class="ya-image-fingerprint">0123456789ABCDEF</span>
        <p class="ya-description">データセンター撤去品。元箱なし。</p>
      </li>`,
  },
  {
    sourceId: "amazon",
    skuId: "h100",
    url: "https://www.amazon.co.jp/s?k=h100",
    fetchedAt: FETCHED_AT,
    html: `<div data-asin="B0H100TEST" data-index="1" data-component-type="s-search-result" class="s-result-item">
      <img class="s-image" src="https://m.media-amazon.com/images/I/B0H100TEST.jpg" alt="">
      <h2 class="a-size-mini"><a href="/dp/B0H100TEST"><span class="a-text-normal">NVIDIA H100 PCIe 80GB サーバー用 GPU</span></a></h2>
      <span class="a-price" data-a-size="xl"><span class="a-offscreen">￥5,280,000</span></span>
    </div>`,
  },
];

const INGEST_TIMEOUT_MS = 30_000;

describe("runResaleIngest", () => {
  const { d1, count } = createTestDb();
  const repo = createD1ResaleRepository(d1);
  let first: Awaited<ReturnType<typeof runResaleIngest>>;

  beforeAll(async () => {
    first = await runResaleIngest(repo, { asOf: AS_OF, pages: MOCK_PAGES });
  }, INGEST_TIMEOUT_MS);

  it(
    "is idempotent: a second run yields identical row counts and index values",
    async () => {
      const countsAfterFirst = TABLES.map(count);
      const seriesAfterFirst = await repo.listIndexValues("h100", "used");
      const latestAfterFirst = await repo.listAllLatestIndexValues();

      const second = await runResaleIngest(repo, { asOf: AS_OF, pages: MOCK_PAGES });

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
      expect(await repo.listAllLatestIndexValues()).toEqual(latestAfterFirst);
    },
    INGEST_TIMEOUT_MS,
  );

  it("ingests mock payloads from all three source parsers", async () => {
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
