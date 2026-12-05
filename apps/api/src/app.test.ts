import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { createD1MarketRepository } from "./db/repository.js";
import type { BrowserRunLike, BrowserSnapshotOptions } from "./fetchers/browser-rendering.js";
import { resolvePageFetcher } from "./fetchers/index.js";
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

function createFakeBrowserRun(handler: (options: BrowserSnapshotOptions) => Response): {
  readonly browser: BrowserRunLike;
  readonly calls: BrowserSnapshotOptions[];
} {
  const calls: BrowserSnapshotOptions[] = [];
  return {
    calls,
    browser: {
      async quickAction(_action, options) {
        calls.push(options);
        return handler(options);
      },
    },
  };
}

describe("Firecrawl-compatible /v1/scrape & Browser Rendering PageFetcher", () => {
  it("returns 503 when BROWSER binding is not configured", async () => {
    const repo = createD1MarketRepository(createTestD1WithMigrations());
    const app = createApp({ repo });

    const res = await app.request("/v1/scrape", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://example.com" }),
    });
    expect(res.status).toBe(503);
    const body = (await res.json()) as { success: boolean; error: string };
    expect(body.success).toBe(false);
    expect(body.error).toContain("BROWSER");
  });

  it("enforces optional bearer auth, blocks SSRF targets, and returns Firecrawl v1 payload", async () => {
    const repo = createD1MarketRepository(createTestD1WithMigrations());
    const fake = createFakeBrowserRun((options) =>
      Response.json({
        success: true,
        result: {
          markdown: "# GPU Market\nRTX 4090",
          content: "<html><body><h1>GPU Market</h1></body></html>",
          links: ["https://example.com/rtx-4090"],
        },
        meta: {
          status: 200,
          title: "GPU Market",
          finalUrl: "url" in options ? options.url : undefined,
        },
      }),
    );

    const app = createApp({
      repo,
      browser: fake.browser,
      scrapeApiKey: "secret-token",
    });

    // Unauthorized request
    const unauth = await app.request("/v1/scrape", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://example.com" }),
    });
    expect(unauth.status).toBe(401);

    // SSRF target must be rejected before calling Browser Rendering
    const ssrf = await app.request("/v1/scrape", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer secret-token",
      },
      body: JSON.stringify({ url: "http://169.254.169.254/latest/meta-data/" }),
    });
    expect(ssrf.status).toBe(400);
    expect(fake.calls.length).toBe(0);

    // Valid scrape request
    const ok = await app.request("/v1/scrape", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer secret-token",
      },
      body: JSON.stringify({
        url: "https://example.com/gpus",
        formats: ["markdown", "html", "links"],
        waitFor: 500,
      }),
    });
    expect(ok.status).toBe(200);
    expect(fake.calls.length).toBe(1);
    expect(fake.calls[0]?.formats).toEqual(["markdown", "content", "links"]);
    expect(fake.calls[0]?.waitForTimeout).toBe(500);

    const json = (await ok.json()) as {
      success: true;
      data: {
        markdown: string;
        html: string;
        links: string[];
        metadata: { title: string; sourceURL: string; statusCode: number };
      };
    };
    expect(json.success).toBe(true);
    expect(json.data.markdown).toContain("RTX 4090");
    expect(json.data.html).toContain("<h1>GPU Market</h1>");
    expect(json.data.links).toEqual(["https://example.com/rtx-4090"]);
    expect(json.data.metadata.title).toBe("GPU Market");
    expect(json.data.metadata.statusCode).toBe(200);
  });

  it("propagates Browser Rendering upstream failures as 502", async () => {
    const repo = createD1MarketRepository(createTestD1WithMigrations());
    const fake = createFakeBrowserRun(() =>
      Response.json(
        { success: false, errors: [{ message: "Navigation timed out" }] },
        { status: 500 },
      ),
    );
    const app = createApp({ repo, browser: fake.browser });

    const res = await app.request("/v1/scrape", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://example.com/slow" }),
    });
    expect(res.status).toBe(502);
    const body = (await res.json()) as { success: boolean; error: string };
    expect(body.success).toBe(false);
    expect(body.error).toContain("Navigation timed out");
  });

  it("ingests live Browser Rendering pages end-to-end when FETCHER_MODE=browser-rendering", async () => {
    const repo = createD1MarketRepository(createTestD1WithMigrations());
    const fake = createFakeBrowserRun((options) => {
      const targetUrl = "url" in options ? options.url : "";
      const html = targetUrl.includes("ebay.com")
        ? `
          <article class="ebay-item" data-id="live-eb-1">
            <h3 class="ebay-title">NVIDIA RTX 4090 24GB</h3>
            <span class="ebay-price-usd">$1,800</span>
            <span class="ebay-shipping-usd">$40</span>
            <span class="ebay-seller-rating">99.2%</span>
            <span class="ebay-seller-reviews">250</span>
            <span class="ebay-condition">Used</span>
          </article>
        `
        : `
          <li class="mercari-card" data-item-id="live-mc-1">
            <span class="mercari-title">RTX 4090 24GB 美品</span>
            <span class="mercari-price-jpy">¥290,000</span>
            <span class="mercari-seller-rating">99.5%</span>
            <span class="mercari-seller-reviews">120</span>
            <span class="mercari-condition">目立った傷や汚れなし</span>
          </li>
          <li class="mercari-card" data-item-id="live-mc-2">
            <span class="mercari-title">RTX 4090 24GB 動作良好</span>
            <span class="mercari-price-jpy">¥260,000</span>
            <span class="mercari-seller-rating">99.0%</span>
            <span class="mercari-seller-reviews">95</span>
            <span class="mercari-condition">目立った傷や汚れなし</span>
          </li>
        `;

      return Response.json({
        success: true,
        result: { content: html, markdown: "" },
        meta: { status: 200, title: "Search", finalUrl: targetUrl },
      });
    });

    const fetcher = resolvePageFetcher({
      FETCHER_MODE: "browser-rendering",
      BROWSER: fake.browser,
    });
    expect(fetcher.name).toBe("browser-rendering-fetcher");

    const app = createApp({ repo, fetcher, browser: fake.browser });
    const ingestRes = await app.request("/api/market/ingest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gpuModelId: "rtx-4090" }),
    });
    expect(ingestRes.status).toBe(201);
    expect(fake.calls.length).toBe(2);
    expect(fake.calls.some((c) => "url" in c && c.url.includes("ebay.com"))).toBe(true);
    expect(fake.calls.some((c) => "url" in c && c.url.includes("mercari.com"))).toBe(true);

    const snapRes = await app.request("/api/market/snapshot?gpuModelId=rtx-4090");
    expect(snapRes.status).toBe(200);
    const snapJson = (await snapRes.json()) as {
      snapshot: { status: string; sampleCount: number };
    };
    expect(snapJson.snapshot.status).toBe("healthy");
    expect(snapJson.snapshot.sampleCount).toBe(3);
  });
});
