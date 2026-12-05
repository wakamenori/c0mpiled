import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import {
  asGpuModelId,
  DEFAULT_GPU_MODELS,
  gpuModelQuerySchema,
  ingestRequestSchema,
  summarizeNormalizedListings,
  type PageFetcher,
} from "@c0mpiled/domain";
import type { MarketRepository } from "../db/types.js";
import { ingestGpuMarket } from "../jobs/ingest.js";

export interface MarketRouteDeps {
  readonly repo: MarketRepository;
  readonly fetcher: PageFetcher;
}

export function createMarketRoutes({ repo, fetcher }: MarketRouteDeps) {
  return new Hono()
    .get("/gpus", (c) => c.json({ models: DEFAULT_GPU_MODELS }))
    .get("/snapshot", zValidator("query", gpuModelQuerySchema), async (c) => {
      const gpuModelId = asGpuModelId(c.req.valid("query").gpuModelId);
      const [listings, history] = await Promise.all([
        repo.listListingsByGpu(gpuModelId),
        repo.listHistoricalMedians(gpuModelId),
      ]);

      const snapshot = summarizeNormalizedListings(gpuModelId, listings, history);
      return c.json({ snapshot, history });
    })
    .post("/ingest", zValidator("json", ingestRequestSchema), async (c) => {
      const gpuModelId = asGpuModelId(c.req.valid("json").gpuModelId);
      const snapshot = await ingestGpuMarket(repo, fetcher, gpuModelId);
      return c.json({ snapshot }, 201);
    });
}
