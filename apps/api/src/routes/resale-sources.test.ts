import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { RESALE_INDEX_METHOD, type ResaleListing, type ResaleTransaction } from "@c0mpiled/domain";
import { createApp } from "../app.js";
import { createD1MarketRepository } from "../db/repository.js";
import { createD1ResaleRepository } from "../db/resale-repository.js";
import type { StoredResaleRiskScore } from "../db/types.js";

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

function listing(
  overrides: Partial<ResaleListing> & Pick<ResaleListing, "listingId" | "priceJpy">,
): ResaleListing {
  return {
    sourceId: "mercari",
    sellerId: "seller-1",
    skuId: "rtx4090",
    condition: "used",
    title: "RTX 4090 24GB",
    description: "Clean card",
    imageFingerprint: `fp-${overrides.listingId}`,
    status: "active",
    listedAt: "2026-12-01",
    priceKind: "ask",
    ...overrides,
  };
}

function transaction(
  overrides: Partial<ResaleTransaction> & Pick<ResaleTransaction, "transactionId" | "priceJpy">,
): ResaleTransaction {
  return {
    listingId: overrides.transactionId,
    sourceId: "mercari",
    skuId: "rtx4090",
    condition: "used",
    closedAt: "2026-12-05",
    ...overrides,
  };
}

function risk(listingId: string, level: StoredResaleRiskScore["level"]): StoredResaleRiskScore {
  const score = level === "danger" ? 80 : level === "caution" ? 40 : 0;
  return { listingId, score, level, reason: level, ruleVersion: "rules-v1" };
}

interface CompareSource {
  sourceId: string;
  medianTransactionPriceJpy: number | null;
  transactionCount7d: number;
  riskExcludedTransactions7d: number;
  activeCount: number;
  riskExcludedActiveCount: number;
  minActivePriceJpy: number | null;
  medianActivePriceJpy: number | null;
}

interface CompareBody {
  sku: string;
  condition: string;
  asOfDate: string | null;
  sources: CompareSource[];
  amazon: { sourceId: string; lowestNewPriceJpy: number | null; activeCount: number };
}

async function seededApp() {
  const d1 = createTestD1();
  const resaleRepo = createD1ResaleRepository(d1);

  await resaleRepo.upsertListings([
    listing({ listingId: "m-a1", priceJpy: 300_000 }),
    listing({ listingId: "m-a2", priceJpy: 320_000 }),
    listing({ listingId: "m-a3", priceJpy: 340_000 }),
    listing({ listingId: "m-danger", priceJpy: 90_000 }),
    listing({ listingId: "m-sold", priceJpy: 280_000, status: "sold" }),
    listing({ listingId: "y-a1", sourceId: "yahoo_auctions", priceJpy: 250_000 }),
    listing({
      listingId: "y-danger",
      sourceId: "yahoo_auctions",
      priceJpy: 50_000,
      priceKind: "current_bid",
    }),
    listing({ listingId: "m-new", priceJpy: 400_000, condition: "new" }),
    listing({
      listingId: "amz-1",
      sourceId: "amazon",
      sellerId: "amz",
      condition: "new",
      priceJpy: 380_000,
      priceKind: "list_price",
    }),
    listing({
      listingId: "amz-2",
      sourceId: "amazon",
      sellerId: "amz",
      condition: "new",
      priceJpy: 360_000,
      priceKind: "list_price",
    }),
    listing({
      listingId: "amz-used",
      sourceId: "amazon",
      sellerId: "amz",
      priceJpy: 200_000,
      priceKind: "list_price",
    }),
  ]);
  await resaleRepo.upsertTransactions([
    transaction({ transactionId: "m-t1", priceJpy: 280_000, closedAt: "2026-12-05" }),
    transaction({ transactionId: "m-t2", priceJpy: 290_000, closedAt: "2026-12-03" }),
    transaction({ transactionId: "m-t3", priceJpy: 310_000, closedAt: "2026-11-29" }),
    transaction({ transactionId: "m-old", priceJpy: 500_000, closedAt: "2026-11-28" }),
    transaction({ transactionId: "m-tdanger", priceJpy: 60_000, closedAt: "2026-12-04" }),
    transaction({
      transactionId: "y-t1",
      sourceId: "yahoo_auctions",
      priceJpy: 270_000,
      closedAt: "2026-12-02",
    }),
    transaction({
      transactionId: "y-tdanger",
      sourceId: "yahoo_auctions",
      priceJpy: 40_000,
      closedAt: "2026-12-04",
    }),
  ]);
  await resaleRepo.upsertIndexValues([
    {
      segment: {
        skuId: "rtx4090",
        condition: "used",
        region: "JP",
        currency: "JPY",
        method: RESALE_INDEX_METHOD,
      },
      date: "2026-12-05",
      valueJpy: 290_000,
      sampleCount: 4,
      outlierCount: 0,
      riskExcludedCount: 2,
      provisional: true,
      carriedForward: false,
      band: { q1Jpy: 280_000, q3Jpy: 300_000 },
    },
  ]);
  await resaleRepo.upsertRiskScores([
    risk("m-a1", "ok"),
    risk("m-a2", "caution"),
    risk("m-danger", "danger"),
    risk("y-danger", "danger"),
    risk("m-tdanger", "danger"),
    risk("y-tdanger", "danger"),
  ]);

  return createApp({ repo: createD1MarketRepository(d1), resaleRepo });
}

describe("GET /api/sources/compare", () => {
  it("compares Mercari / Yahoo! Auctions resale metrics and the Amazon new benchmark", async () => {
    const app = await seededApp();
    const res = await app.request("/api/sources/compare?sku=rtx4090&condition=used");
    expect(res.status).toBe(200);
    const body = (await res.json()) as CompareBody;

    expect(body.sku).toBe("rtx4090");
    expect(body.condition).toBe("used");
    expect(body.asOfDate).toBe("2026-12-05");
    expect(body.sources).toEqual([
      {
        sourceId: "mercari",
        medianTransactionPriceJpy: 290_000,
        transactionCount7d: 3,
        riskExcludedTransactions7d: 1,
        activeCount: 3,
        riskExcludedActiveCount: 1,
        minActivePriceJpy: 300_000,
        medianActivePriceJpy: 320_000,
      },
      {
        sourceId: "yahoo_auctions",
        medianTransactionPriceJpy: 270_000,
        transactionCount7d: 1,
        riskExcludedTransactions7d: 1,
        activeCount: 1,
        riskExcludedActiveCount: 1,
        minActivePriceJpy: 250_000,
        medianActivePriceJpy: 250_000,
      },
    ]);
    expect(body.amazon).toEqual({ sourceId: "amazon", lowestNewPriceJpy: 360_000, activeCount: 2 });
  });

  it("never lets danger listings or transactions drive comparison metrics", async () => {
    const app = await seededApp();
    const body = (await (
      await app.request("/api/sources/compare?sku=rtx4090")
    ).json()) as CompareBody;

    for (const source of body.sources) {
      expect(source.minActivePriceJpy).toBeGreaterThanOrEqual(250_000);
      expect(source.medianTransactionPriceJpy).toBeGreaterThanOrEqual(270_000);
    }
    expect(body.condition).toBe("used");
  });

  it("returns no as-of date, window metrics, or Amazon benchmark for a segment without an index", async () => {
    const app = await seededApp();
    const body = (await (
      await app.request("/api/sources/compare?sku=rtx4090&condition=new")
    ).json()) as CompareBody;

    expect(body.asOfDate).toBeNull();
    expect(body.sources[0]).toMatchObject({
      sourceId: "mercari",
      medianTransactionPriceJpy: null,
      transactionCount7d: 0,
      activeCount: 1,
      minActivePriceJpy: 400_000,
    });
    expect(body.sources[1]).toMatchObject({ sourceId: "yahoo_auctions", activeCount: 0 });
    expect(body.amazon).toEqual({ sourceId: "amazon", lowestNewPriceJpy: null, activeCount: 2 });
  });

  it("rejects unknown SKUs and conditions", async () => {
    const app = await seededApp();
    expect((await app.request("/api/sources/compare?sku=rtx5090")).status).toBe(400);
    expect((await app.request("/api/sources/compare?sku=h100&condition=refurb")).status).toBe(400);
  });
});
