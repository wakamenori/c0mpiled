import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { createD1MarketRepository } from "./db/repository.js";
import { createApp } from "./app.js";

/**
 * Minimal D1-compatible adapter backed by real in-memory SQLite (`node:sqlite`)
 * with real Drizzle migration SQL applied. Zero mocks.
 */
function createTestD1WithMigrations(): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  const migrationSql = readFileSync(
    resolve(import.meta.dirname, "../drizzle/0000_initial.sql"),
    "utf8",
  );
  sqlite.exec(migrationSql);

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

describe("apps/api integration (real SQLite + Drizzle migrations + Hono routes)", () => {
  it("ingests eBay & Mercari listings, persists idempotently, and serves buy decisions", async () => {
    const repo = createD1MarketRepository(createTestD1WithMigrations());
    const app = createApp({ repo });

    const healthRes = await app.request("/health");
    expect(healthRes.status).toBe(200);

    const emptyRes = await app.request("/api/market/snapshot?gpuModelId=rtx-4090");
    expect(emptyRes.status).toBe(200);
    const emptyJson = (await emptyRes.json()) as {
      snapshot: { status: string; sampleCount: number };
    };
    expect(emptyJson.snapshot.status).toBe("circuit_open");
    expect(emptyJson.snapshot.sampleCount).toBe(0);

    const ingest1 = await app.request("/api/market/ingest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gpuModelId: "rtx-4090" }),
    });
    expect(ingest1.status).toBe(201);

    const ingest2 = await app.request("/api/market/ingest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gpuModelId: "rtx-4090" }),
    });
    expect(ingest2.status).toBe(201);

    const snapRes = await app.request("/api/market/snapshot?gpuModelId=rtx-4090");
    expect(snapRes.status).toBe(200);
    const data = (await snapRes.json()) as {
      snapshot: {
        status: string;
        medianPriceJpy: number | null;
        evaluatedListings: Array<{
          verdict: string;
          listing: { listingId: string; title: string };
        }>;
      };
      history: number[];
    };

    expect(data.snapshot.status).toBe("healthy");
    expect(data.snapshot.medianPriceJpy).toBeGreaterThan(250_000);
    expect(data.history.length).toBe(1); // Idempotent snapshot bucket

    const byId = new Map(data.snapshot.evaluatedListings.map((e) => [e.listing.listingId, e]));
    // Box-only item must NEVER be BUY
    expect(byId.get("ebay:eb-4090-box")?.verdict).toBe("AVOID");
    // Low-trust extreme discount item must NEVER be BUY
    expect(byId.get("mercari:mc-4090-scam")?.verdict).toBe("SUSPICIOUS");
    // Trusted discounted item should be BUY
    expect(byId.get("mercari:mc-4090-deal")?.verdict).toBe("BUY");
  });
});
