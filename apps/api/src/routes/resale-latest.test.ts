import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  RESALE_INDEX_METHOD,
  type ResaleCondition,
  type ResaleIndexValue,
  type ResaleListing,
  type ResaleSkuId,
} from "@c0mpiled/domain";
import { createApp } from "../app.js";
import { createD1MarketRepository } from "../db/repository.js";
import { createD1ResaleRepository } from "../db/resale-repository.js";

const CANONICAL_ORDER = ["rtx4090", "b300", "b200", "h200", "h100", "a100", "rtxpro6000"];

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

function indexValue(
  skuId: ResaleSkuId,
  condition: ResaleCondition,
  date: string,
  valueJpy: number,
  sampleCount: number,
): ResaleIndexValue {
  return {
    segment: { skuId, condition, region: "JP", currency: "JPY", method: RESALE_INDEX_METHOD },
    date,
    valueJpy,
    sampleCount,
    outlierCount: 0,
    riskExcludedCount: 0,
    provisional: sampleCount < 5,
    carriedForward: false,
    band: null,
  };
}

function amazonListing(listingId: string, priceJpy: number, status: ResaleListing["status"]) {
  return {
    listingId,
    sourceId: "amazon" as const,
    sellerId: "amz-retail",
    skuId: "rtx4090" as const,
    condition: "new" as const,
    title: "RTX 4090 New",
    description: "Retail",
    imageFingerprint: `fp-${listingId}`,
    status,
    listedAt: "2026-12-05",
    priceJpy,
    priceKind: "list_price" as const,
  };
}

interface LatestEntry {
  sku: string;
  name: string;
  memory: string;
  condition: string;
  valueJpy: number | null;
  dayChangeRatio: number | null;
  sampleCount: number;
  provisional: boolean;
  amazonNewPriceJpy: number | null;
  asOfDate: string | null;
}

async function fetchLatest(d1: D1Database) {
  const app = createApp({
    repo: createD1MarketRepository(d1),
    resaleRepo: createD1ResaleRepository(d1),
  });
  const res = await app.request("/api/index/latest");
  expect(res.status).toBe(200);
  return ((await res.json()) as { entries: LatestEntry[] }).entries;
}

describe("GET /api/index/latest", () => {
  it("returns all 14 segments in canonical order with fail-safe defaults on an empty DB", async () => {
    const entries = await fetchLatest(createTestD1());

    expect(entries).toHaveLength(14);
    expect(entries.map((e) => `${e.sku}:${e.condition}`)).toEqual(
      CANONICAL_ORDER.flatMap((sku) => [`${sku}:new`, `${sku}:used`]),
    );
    for (const e of entries) {
      expect(e).toMatchObject({
        valueJpy: null,
        dayChangeRatio: null,
        sampleCount: 0,
        provisional: true,
        amazonNewPriceJpy: null,
        asOfDate: null,
      });
      expect(e.name.length).toBeGreaterThan(0);
      expect(e.memory.length).toBeGreaterThan(0);
    }
  });

  it("summarizes the latest index value, day change, and Amazon new price per segment", async () => {
    const d1 = createTestD1();
    const resaleRepo = createD1ResaleRepository(d1);
    await resaleRepo.upsertSellers([
      {
        sellerId: "amz-retail",
        sourceId: "amazon",
        reviewCount: 1000,
        registeredAt: "2020-01-01",
        badRatingRate: 0,
      },
    ]);
    await resaleRepo.upsertListings([
      amazonListing("amz-1", 360_000, "active"),
      amazonListing("amz-2", 350_000, "active"),
      amazonListing("amz-3", 300_000, "ended"),
    ]);
    await resaleRepo.upsertIndexValues([
      indexValue("rtx4090", "used", "2026-12-04", 250_000, 6),
      indexValue("rtx4090", "used", "2026-12-05", 262_500, 7),
      indexValue("h100", "new", "2026-12-05", 3_140_000, 3),
    ]);

    const entries = await fetchLatest(d1);
    expect(entries).toHaveLength(14);

    const find = (sku: string, condition: string) =>
      entries.find((e) => e.sku === sku && e.condition === condition);

    expect(find("rtx4090", "used")).toEqual({
      sku: "rtx4090",
      name: "RTX 4090",
      memory: "24GB GDDR6X",
      condition: "used",
      valueJpy: 262_500,
      dayChangeRatio: 0.05,
      sampleCount: 7,
      provisional: false,
      amazonNewPriceJpy: 350_000,
      asOfDate: "2026-12-05",
    });
    expect(find("rtx4090", "new")).toMatchObject({
      valueJpy: null,
      amazonNewPriceJpy: 350_000,
      asOfDate: null,
    });
    expect(find("h100", "new")).toMatchObject({
      name: "H100",
      valueJpy: 3_140_000,
      dayChangeRatio: null,
      sampleCount: 3,
      provisional: true,
      amazonNewPriceJpy: null,
      asOfDate: "2026-12-05",
    });
    expect(find("b300", "used")).toMatchObject({ valueJpy: null, sampleCount: 0 });
  });
});
