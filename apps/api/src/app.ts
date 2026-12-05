import { Hono } from "hono";
import { cors } from "hono/cors";
import type { PageFetcher } from "@c0mpiled/domain";
import type { MarketRepository } from "./db/types.js";
import { createFixturePageFetcher } from "./fetchers/fixture-fetcher.js";
import { createMarketRoutes } from "./routes/market.js";

export function createApp(deps: {
  readonly repo: MarketRepository;
  readonly fetcher?: PageFetcher;
}) {
  const fetcher = deps.fetcher ?? createFixturePageFetcher();

  return new Hono()
    .use("*", cors())
    .get("/health", (c) => c.json({ ok: true, service: "c0mpiled-api" }))
    .route("/api/market", createMarketRoutes({ repo: deps.repo, fetcher }));
}

export type AppType = ReturnType<typeof createApp>;
