import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { hc, InferResponseType } from "hono/client";
import { describe, expect, it } from "vitest";
import {
  RESALE_INDEX_METHOD,
  type ResaleIndexValue,
  type ResaleListing,
  type ResaleTransaction,
} from "@c0mpiled/domain";
import { createApp, type AppType } from "../app.js";
import { createD1MarketRepository } from "../db/repository.js";
import { createD1ResaleRepository } from "../db/resale-repository.js";

const AS_OF = "2026-12-05";
const DAY_MS = 86_400_000;

type IndexResponse = InferResponseType<ReturnType<typeof hc<AppType>>["api"]["index"]["$get"], 200>;

async function getIndex(app: ReturnType<typeof createApp>, url: string) {
  const res = await app.request(url);
  return { status: res.status, body: (await res.json()) as IndexResponse };
}

function createTestD1(): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of ["0000_initial.sql", "0001_resale_tables.sql"]) {
    sqlite.exec(readFileSync(resolve(import.meta.dirname, "../../drizzle", file), "utf8"));
  }
  const makeStmt = (sql: string, params: readonly SQLInputValue[] = []) => ({
    bind(...values: SQLInputValue[]) {
      return makeStmt(sql, values);
    },
    async all<T = Record<string, unknown>>() {
      return { results: sqlite.prepare(sql).all(...params) as T[], success: true, meta: {} };
    },
    async raw<T = unknown[]>() {
      const rows = sqlite.prepare(sql).all(...params) as Record<string, unknown>[];
      return rows.map((row) => Object.values(row)) as T[];
    },
    async run() {
      sqlite.prepare(sql).run(...params);
      return { results: [], success: true, meta: {} };
    },
    async first<T = Record<string, unknown>>() {
      return (sqlite.prepare(sql).get(...params) as T | undefined) ?? null;
    },
  });
  return { prepare: (sql: string) => makeStmt(sql) } as unknown as D1Database;
}

function daysAgo(n: number): string {
  return new Date(Date.parse(`${AS_OF}T00:00:00Z`) - n * DAY_MS).toISOString().slice(0, 10);
}

function indexValue(
  ago: number,
  overrides: Partial<Omit<ResaleIndexValue, "segment" | "date">> = {},
): ResaleIndexValue {
  return {
    segment: {
      skuId: "rtx4090",
      condition: "used",
      region: "JP",
      currency: "JPY",
      method: RESALE_INDEX_METHOD,
    },
    date: daysAgo(ago),
    valueJpy: 300_000 - ago * 100,
    sampleCount: 8,
    outlierCount: 0,
    riskExcludedCount: 0,
    provisional: false,
    carriedForward: false,
    band: { q1Jpy: 290_000, q3Jpy: 310_000 },
    ...overrides,
  };
}

function amazonListing(ago: number, priceJpy: number): ResaleListing {
  return {
    listingId: `amazon-rtx4090-new-${daysAgo(ago)}`,
    sourceId: "amazon",
    sellerId: "amazon-jp",
    skuId: "rtx4090",
    condition: "new",
    title: "RTX 4090",
    description: "Retail",
    imageFingerprint: "amazon-rtx4090",
    status: ago === 0 ? "active" : "ended",
    listedAt: daysAgo(ago),
    priceJpy,
    priceKind: "list_price",
  };
}

function transaction(id: string, ago: number, priceJpy: number): ResaleTransaction {
  return {
    transactionId: `tx-${id}`,
    listingId: id,
    sourceId: "mercari",
    skuId: "rtx4090",
    condition: "used",
    closedAt: daysAgo(ago),
    priceJpy,
  };
}

async function setup(seed: (repo: ReturnType<typeof createD1ResaleRepository>) => Promise<void>) {
  const d1 = createTestD1();
  const resaleRepo = createD1ResaleRepository(d1);
  await seed(resaleRepo);
  return createApp({ repo: createD1MarketRepository(d1), resaleRepo });
}

async function seedHistory(repo: ReturnType<typeof createD1ResaleRepository>) {
  await repo.upsertIndexValues(Array.from({ length: 180 }, (_, i) => indexValue(179 - i)));
  await repo.upsertListings(
    Array.from({ length: 180 }, (_, i) => amazonListing(179 - i, 340_000 + i)).filter(
      (l) => l.listedAt !== daysAgo(1),
    ),
  );
  await repo.upsertTransactions([
    transaction("a", 0, 290_000),
    transaction("b", 1, 295_000),
    transaction("c", 2, 300_000),
    transaction("d", 3, 305_000),
    transaction("e", 6, 310_000),
    transaction("old", 7, 100_000),
    transaction("outlier", 2, 900_000),
    transaction("scam", 1, 150_000),
  ]);
  await repo.upsertRiskScores([
    { listingId: "scam", score: 80, level: "danger", reason: "scam", ruleVersion: "rules-v1" },
  ]);
}

describe("GET /api/index", () => {
  it.each([
    ["1W", 7],
    ["1M", 30],
    ["3M", 90],
    ["ALL", 180],
  ])("returns the %s daily series", async (range, length) => {
    const app = await setup(seedHistory);
    const { status, body } = await getIndex(
      app,
      `/api/index?sku=rtx4090&condition=used&range=${range}`,
    );
    expect(status).toBe(200);
    expect(body.series).toHaveLength(length);
    expect(body.series.at(-1)).toEqual({
      date: AS_OF,
      valueJpy: 300_000,
      amazonNewPriceJpy: 340_179,
      sampleCount: 8,
      provisional: false,
      carriedForward: false,
    });
    expect(body.series[0]?.date).toBe(daysAgo(length - 1));
  });

  it("defaults to used condition and 3M range with quote, deltas and band", async () => {
    const app = await setup(seedHistory);
    const { status, body } = await getIndex(app, "/api/index?sku=rtx4090");
    expect(status).toBe(200);
    expect(body).toMatchObject({ sku: "rtx4090", condition: "used", range: "3M", asOfDate: AS_OF });
    expect(body.series).toHaveLength(90);
    expect(body.quote).toEqual({
      valueJpy: 300_000,
      dayChangeJpy: 100,
      dayChangeRatio: 100 / 299_900,
      threeMonthChangeJpy: 9_000,
      threeMonthChangeRatio: 9_000 / 291_000,
      amazonNewPriceJpy: 340_179,
      amazonNewDiffJpy: -40_179,
      amazonNewDiffRatio: -40_179 / 340_179,
      sampleCount: 8,
      outlierCount: 0,
      riskExcludedCount: 0,
      provisional: false,
      carriedForward: false,
    });
    expect(body.band).toEqual({
      min: 290_000,
      low: 295_000,
      median: 300_000,
      high: 305_000,
      max: 310_000,
    });
  });

  it("carries the Amazon benchmark forward over days without a retail price", async () => {
    const app = await setup(seedHistory);
    const { body } = await getIndex(app, "/api/index?sku=rtx4090&range=1W");
    expect(body.series.at(-2)).toMatchObject({ date: daysAgo(1), amazonNewPriceJpy: 340_177 });
  });

  it("flags provisional and carried-forward values", async () => {
    const app = await setup(async (repo) => {
      await repo.upsertIndexValues([
        indexValue(2, { sampleCount: 6 }),
        indexValue(1, {
          valueJpy: 299_000,
          sampleCount: 3,
          provisional: true,
          riskExcludedCount: 2,
        }),
        indexValue(0, {
          valueJpy: 299_000,
          sampleCount: 0,
          outlierCount: 1,
          provisional: true,
          carriedForward: true,
          band: null,
        }),
      ]);
    });
    const { status, body } = await getIndex(app, "/api/index?sku=rtx4090&condition=used&range=1W");
    expect(status).toBe(200);
    expect(body.quote).toMatchObject({
      valueJpy: 299_000,
      dayChangeJpy: 0,
      dayChangeRatio: 0,
      threeMonthChangeJpy: null,
      threeMonthChangeRatio: null,
      amazonNewPriceJpy: null,
      amazonNewDiffJpy: null,
      sampleCount: 0,
      outlierCount: 1,
      provisional: true,
      carriedForward: true,
    });
    expect(body.band).toBeNull();
    expect(body.series.map((p) => p.provisional)).toEqual([false, true, true]);
    expect(body.series.at(-1)?.carriedForward).toBe(true);
  });

  it("returns an empty payload when the segment has no data", async () => {
    const app = await setup(seedHistory);
    const { status, body } = await getIndex(app, "/api/index?sku=b300&condition=new&range=ALL");
    expect(status).toBe(200);
    expect(body).toMatchObject({ sku: "b300", condition: "new", asOfDate: null, band: null });
    expect(body.series).toEqual([]);
    expect(body.quote).toMatchObject({ valueJpy: null, sampleCount: 0, provisional: true });
  });

  it("works without a resale repository", async () => {
    const app = createApp({ repo: createD1MarketRepository(createTestD1()) });
    const { status, body } = await getIndex(app, "/api/index?sku=h100");
    expect(status).toBe(200);
    expect(body.series).toEqual([]);
  });

  it.each([
    "/api/index",
    "/api/index?sku=rtx5090",
    "/api/index?sku=rtx4090&condition=refurbished",
    "/api/index?sku=rtx4090&range=1Y",
    "/api/index?sku=rtx4090&range=1w",
  ])("returns 400 for %s", async (url) => {
    const app = await setup(seedHistory);
    expect((await app.request(url)).status).toBe(400);
  });
});
