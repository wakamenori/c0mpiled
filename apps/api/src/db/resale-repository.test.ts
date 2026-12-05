import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { RESALE_INDEX_METHOD, type ResaleIndexValue } from "@c0mpiled/domain";
import { createApp } from "../app.js";
import { createD1MarketRepository } from "./repository.js";
import { createD1ResaleRepository } from "./resale-repository.js";
import type { StoredResaleRiskScore } from "./types.js";

function createTestD1WithResaleMigrations(): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of ["0000_initial.sql", "0001_resale_tables.sql"]) {
    const sql = readFileSync(resolve(import.meta.dirname, "../../drizzle", file), "utf8");
    sqlite.exec(sql);
  }

  const makeStmt = (sql: string, params: readonly SQLInputValue[] = []) => {
    const stmt = {
      bind(...values: SQLInputValue[]) {
        return makeStmt(sql, values);
      },
      async all<T = Record<string, unknown>>() {
        const rows = sqlite.prepare(sql).all(...params) as T[];
        return { results: rows, success: true, meta: {} };
      },
      async raw<T = unknown[]>() {
        const prepared = sqlite.prepare(sql);
        const rows = prepared.all(...params) as Record<string, unknown>[];
        return rows.map((row) => Object.values(row)) as T[];
      },
      async run() {
        sqlite.prepare(sql).run(...params);
        return { results: [], success: true, meta: {} };
      },
      async first<T = Record<string, unknown>>() {
        const row = sqlite.prepare(sql).get(...params) as T | undefined;
        return row ?? null;
      },
    };
    return stmt;
  };

  return {
    prepare(sql: string) {
      return makeStmt(sql);
    },
  } as unknown as D1Database;
}

describe("ResaleRepository & Wave 1 mounted routes", () => {
  it("persists sellers, listings, transactions, risk scores, and index values idempotently", async () => {
    const d1 = createTestD1WithResaleMigrations();
    const resaleRepo = createD1ResaleRepository(d1);

    const seller = {
      sellerId: "s-1",
      sourceId: "mercari" as const,
      reviewCount: 42,
      registeredAt: "2024-01-10",
      badRatingRate: 0.02,
    };
    const listing = {
      listingId: "l-1",
      sourceId: "mercari" as const,
      sellerId: "s-1",
      skuId: "rtx4090" as const,
      condition: "used" as const,
      title: "RTX 4090 24GB",
      description: "Clean card",
      imageFingerprint: "img-fp-1",
      status: "sold" as const,
      listedAt: "2026-12-04",
      priceJpy: 295_000,
      priceKind: "ask" as const,
    };
    const amazonListing = {
      listingId: "amz-1",
      sourceId: "amazon" as const,
      sellerId: "amz-retail",
      skuId: "rtx4090" as const,
      condition: "new" as const,
      title: "RTX 4090 New",
      description: "Retail",
      imageFingerprint: "amz-fp-1",
      status: "active" as const,
      listedAt: "2026-12-05",
      priceJpy: 350_000,
      priceKind: "list_price" as const,
    };
    const tx = {
      transactionId: "t-1",
      listingId: "l-1",
      sourceId: "mercari" as const,
      skuId: "rtx4090" as const,
      condition: "used" as const,
      closedAt: "2026-12-05",
      priceJpy: 295_000,
    };
    const risk: StoredResaleRiskScore = {
      listingId: "l-1",
      score: 0,
      level: "ok" as const,
      reason: "",
      ruleVersion: "rules-v1",
    };
    const indexVal: ResaleIndexValue = {
      segment: {
        skuId: "rtx4090" as const,
        condition: "used" as const,
        region: "JP" as const,
        currency: "JPY" as const,
        method: RESALE_INDEX_METHOD,
      },
      date: "2026-12-05",
      valueJpy: 295_000,
      sampleCount: 6,
      outlierCount: 1,
      riskExcludedCount: 1,
      provisional: false,
      carriedForward: false,
      band: { q1Jpy: 280_000, q3Jpy: 310_000 },
    };

    const persistOnce = async () => {
      await resaleRepo.upsertSellers([seller]);
      await resaleRepo.upsertListings([listing, amazonListing]);
      await resaleRepo.upsertTransactions([tx]);
      await resaleRepo.upsertRiskScores([risk]);
      await resaleRepo.upsertIndexValues([indexVal]);
    };

    await persistOnce();
    await persistOnce();

    expect(await resaleRepo.listSellers()).toHaveLength(1);
    expect(await resaleRepo.listListings("rtx4090", "used")).toHaveLength(1);
    expect(await resaleRepo.listAmazonListings("rtx4090")).toHaveLength(1);
    expect(await resaleRepo.listTransactions("rtx4090", "used")).toHaveLength(1);
    expect(await resaleRepo.listRiskScores()).toHaveLength(1);
    expect(await resaleRepo.listIndexValues("rtx4090", "used")).toHaveLength(1);
    expect(await resaleRepo.listLatestIndexValues(2)).toEqual([[indexVal]]);

    const app = createApp({ repo: createD1MarketRepository(d1), resaleRepo });
    expect((await app.request("/api/index?sku=rtx4090&condition=used&range=3M")).status).toBe(200);
    expect((await app.request("/api/index/latest")).status).toBe(200);
    expect((await app.request("/api/listings?sku=rtx4090&condition=used")).status).toBe(200);
    expect((await app.request("/api/sources/compare?sku=rtx4090&condition=used")).status).toBe(200);
  });
});
