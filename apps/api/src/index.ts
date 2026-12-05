import { DEFAULT_GPU_MODELS } from "@c0mpiled/domain";
import { createApp } from "./app.js";
import { createD1MarketRepository } from "./db/repository.js";
import { createFixturePageFetcher } from "./fetchers/fixture-fetcher.js";
import { ingestGpuMarket } from "./jobs/ingest.js";

interface ApiBindings {
  readonly DB: D1Database;
}

export default {
  async fetch(request: Request, env: ApiBindings, ctx: ExecutionContext): Promise<Response> {
    const app = createApp({ repo: createD1MarketRepository(env.DB) });
    return app.fetch(request, env, ctx);
  },

  async scheduled(
    _controller: ScheduledController,
    env: ApiBindings,
    ctx: ExecutionContext,
  ): Promise<void> {
    const repo = createD1MarketRepository(env.DB);
    const fetcher = createFixturePageFetcher();
    ctx.waitUntil(Promise.all(DEFAULT_GPU_MODELS.map((m) => ingestGpuMarket(repo, fetcher, m.id))));
  },
};
