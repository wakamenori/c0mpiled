import { Hono } from "hono";
import { cors } from "hono/cors";
import type { PageFetcher } from "@c0mpiled/domain";
import type { MarketRepository, ResaleRepository } from "./db/types.js";
import type { BrowserRunLike } from "./fetchers/browser-rendering.js";
import { createFixturePageFetcher } from "./fetchers/fixture-fetcher.js";
import { createMarketRoutes } from "./routes/market.js";
import { createResaleIndexRoute } from "./routes/resale-index.js";
import { createResaleLatestRoute } from "./routes/resale-latest.js";
import { createResaleListingsRoute } from "./routes/resale-listings.js";
import { createResaleSourcesRoute } from "./routes/resale-sources.js";
import { createScrapeRoutes } from "./routes/scrape.js";

export function createApp(deps: {
  readonly repo: MarketRepository;
  readonly resaleRepo?: ResaleRepository;
  readonly fetcher?: PageFetcher;
  readonly browser?: BrowserRunLike;
  readonly scrapeApiKey?: string;
}) {
  const fetcher = deps.fetcher ?? createFixturePageFetcher();

  return new Hono()
    .use("*", cors())
    .get("/health", (c) => c.json({ ok: true, service: "c0mpiled-api" }))
    .route("/api/market", createMarketRoutes({ repo: deps.repo, fetcher }))
    .route("/api/index/latest", createResaleLatestRoute({ resaleRepo: deps.resaleRepo }))
    .route("/api/index", createResaleIndexRoute({ resaleRepo: deps.resaleRepo }))
    .route("/api/listings", createResaleListingsRoute({ resaleRepo: deps.resaleRepo }))
    .route("/api/sources", createResaleSourcesRoute({ resaleRepo: deps.resaleRepo }))
    .route("/v1", createScrapeRoutes({ browser: deps.browser, apiKey: deps.scrapeApiKey }));
}

export type AppType = ReturnType<typeof createApp>;
