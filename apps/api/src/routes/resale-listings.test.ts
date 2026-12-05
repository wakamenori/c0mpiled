import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { testClient } from "hono/testing";
import { describe, expect, it } from "vitest";
import {
  RESALE_INDEX_METHOD,
  type ResaleListing,
  type ResaleRiskLevel,
  type ResaleTransaction,
} from "@c0mpiled/domain";
import { createD1ResaleRepository } from "../db/resale-repository.js";
import type { ResaleRepository } from "../db/types.js";
import { createResaleListingsRoute } from "./resale-listings.js";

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

const MARKET = 300_000;

function listing(
  listingId: string,
  priceJpy: number,
  overrides: Partial<ResaleListing> = {},
): ResaleListing {
  return {
    listingId,
    sourceId: "mercari",
    sellerId: "s-1",
    skuId: "rtx4090",
    condition: "used",
    title: `RTX 4090 ${listingId}`,
    description: "desc",
    imageFingerprint: `fp-${listingId}`,
    status: "active",
    listedAt: "2026-12-04",
    priceJpy,
    priceKind: "ask",
    ...overrides,
  };
}

function tx(transactionId: string, listingId: string, closedAt: string): ResaleTransaction {
  return {
    transactionId,
    listingId,
    sourceId: "mercari",
    skuId: "rtx4090",
    condition: "used",
    closedAt,
    priceJpy: 290_000,
  };
}

function risk(listingId: string, level: ResaleRiskLevel) {
  const score = level === "danger" ? 80 : level === "caution" ? 45 : 5;
  return { listingId, score, level, reason: `${level} reason`, ruleVersion: "rules-v1" };
}

async function seed(repo: ResaleRepository) {
  await repo.upsertSellers([
    {
      sellerId: "s-1",
      sourceId: "mercari",
      reviewCount: 120,
      registeredAt: "2022-01-01",
      badRatingRate: 0.01,
    },
  ]);
  await repo.upsertListings([
    listing("a-ok-cheap", 270_000),
    listing("a-ok-high", 320_000, { sourceId: "yahoo_auctions", priceKind: "current_bid" }),
    listing("a-caution-cheap", 260_000),
    listing("a-danger-cheap", 150_000, { sellerId: "s-unknown" }),
    listing("a-danger-2", 200_000),
    listing("amz", 350_000, { sourceId: "amazon", priceKind: "list_price" }),
    listing("sold-ok", 290_000, { status: "sold" }),
    listing("sold-danger-in", 150_000, { status: "sold" }),
    listing("sold-danger-edge", 150_000, { status: "sold" }),
    listing("sold-danger-old", 150_000, { status: "sold" }),
    listing("other-sku", 100_000, { skuId: "h100" }),
  ]);
  await repo.upsertTransactions([
    tx("t-ok", "sold-ok", "2026-12-05"),
    tx("t-danger-in", "sold-danger-in", "2026-12-03"),
    tx("t-danger-edge", "sold-danger-edge", "2026-11-29"),
    tx("t-danger-old", "sold-danger-old", "2026-11-28"),
  ]);
  await repo.upsertRiskScores([
    risk("a-ok-cheap", "ok"),
    risk("a-ok-high", "ok"),
    risk("a-caution-cheap", "caution"),
    risk("a-danger-cheap", "danger"),
    risk("a-danger-2", "danger"),
    risk("amz", "ok"),
    risk("sold-ok", "ok"),
    risk("sold-danger-in", "danger"),
    risk("sold-danger-edge", "danger"),
    risk("sold-danger-old", "danger"),
    risk("other-sku", "danger"),
  ]);
  await repo.upsertIndexValues([
    {
      segment: {
        skuId: "rtx4090",
        condition: "used",
        region: "JP",
        currency: "JPY",
        method: RESALE_INDEX_METHOD,
      },
      date: "2026-12-05",
      valueJpy: MARKET,
      sampleCount: 6,
      outlierCount: 0,
      riskExcludedCount: 2,
      provisional: false,
      carriedForward: false,
      band: null,
    },
  ]);
}

async function getListings(
  repo: ResaleRepository | undefined,
  query: { sku: "rtx4090" | "h100"; condition?: "new" | "used" },
) {
  const res = await testClient(createResaleListingsRoute({ resaleRepo: repo })).index.$get({
    query,
  });
  if (res.status !== 200) throw new Error(`unexpected status ${res.status}`);
  return res.json();
}

async function seededBody() {
  const repo = createD1ResaleRepository(createTestD1());
  await seed(repo);
  return getListings(repo, { sku: "rtx4090", condition: "used" });
}

describe("GET /api/listings", () => {
  it("returns active Mercari/Yahoo! listings with seller, diff vs index, and risk", async () => {
    const body = await seededBody();
    expect(body.marketPriceJpy).toBe(MARKET);
    expect(body.asOfDate).toBe("2026-12-05");
    const ids = body.activeListings.map((l) => l.listingId).toSorted();
    expect(ids).toEqual([
      "a-caution-cheap",
      "a-danger-2",
      "a-danger-cheap",
      "a-ok-cheap",
      "a-ok-high",
    ]);

    const okCheap = body.activeListings.find((l) => l.listingId === "a-ok-cheap");
    expect(okCheap).toMatchObject({
      sourceId: "mercari",
      priceJpy: 270_000,
      diffJpy: -30_000,
      diffRatio: -0.1,
      seller: { sellerId: "s-1", reviewCount: 120, badRatingRate: 0.01 },
      risk: { score: 5, level: "ok", reason: "ok reason", ruleVersion: "rules-v1" },
      isBargain: true,
    });
    const dangerCheap = body.activeListings.find((l) => l.listingId === "a-danger-cheap");
    expect(dangerCheap?.seller).toBeNull();
  });

  it("sets isBargain only for ok-risk listings priced below the index", async () => {
    const body = await seededBody();
    const bargains = Object.fromEntries(body.activeListings.map((l) => [l.listingId, l.isBargain]));
    expect(bargains).toEqual({
      "a-ok-cheap": true,
      "a-ok-high": false,
      "a-caution-cheap": false,
      "a-danger-cheap": false,
      "a-danger-2": false,
    });
  });

  it("flags danger transactions as excluded and counts trailing 7-day exclusions", async () => {
    const body = await seededBody();
    const excluded = Object.fromEntries(
      body.recentTransactions.map((t) => [t.transactionId, t.excludedFromIndex]),
    );
    expect(excluded).toEqual({
      "t-ok": false,
      "t-danger-in": true,
      "t-danger-edge": true,
      "t-danger-old": true,
    });
    expect(body.recentTransactions[0]).toMatchObject({
      transactionId: "t-ok",
      closedAt: "2026-12-05",
      priceJpy: 290_000,
      risk: { level: "ok" },
    });
    expect(body.riskExcludedTransactions7d).toBe(2);
    expect(body.highRiskActiveCount).toBe(2);
  });

  it("never marks listings as bargains when no index value exists", async () => {
    const repo = createD1ResaleRepository(createTestD1());
    await repo.upsertListings([listing("a", 100_000)]);
    await repo.upsertRiskScores([risk("a", "ok")]);
    const body = await getListings(repo, { sku: "rtx4090" });
    expect(body.condition).toBe("used");
    expect(body.marketPriceJpy).toBeNull();
    expect(body.activeListings[0]).toMatchObject({ diffJpy: null, isBargain: false });
  });

  it("returns empty results without a repository and rejects unknown SKUs", async () => {
    const body = await getListings(undefined, { sku: "h100", condition: "new" });
    expect(body).toMatchObject({
      activeListings: [],
      recentTransactions: [],
      riskExcludedTransactions7d: 0,
      highRiskActiveCount: 0,
    });
    expect((await createResaleListingsRoute({}).request("/?sku=rtx9999")).status).toBe(400);
    expect(
      (await createResaleListingsRoute({}).request("/?sku=h100&condition=refurb")).status,
    ).toBe(400);
  });
});
