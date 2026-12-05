import { DEFAULT_GPU_MODELS } from "@c0mpiled/domain";
import { createApp } from "./app.js";
import { createD1MarketRepository } from "./db/repository.js";
import { createD1ResaleRepository } from "./db/resale-repository.js";
import { resolvePageFetcher } from "./fetchers/index.js";
import { ingestGpuMarket } from "./jobs/ingest.js";

interface ApiBindings {
  readonly DB: D1Database;
  readonly BROWSER?: BrowserRun;
  readonly FETCHER_MODE?: string;
  readonly SCRAPE_API_KEY?: string;
}

export default {
  async fetch(request: Request, env: ApiBindings, ctx: ExecutionContext): Promise<Response> {
    const app = createApp({
      repo: createD1MarketRepository(env.DB),
      resaleRepo: createD1ResaleRepository(env.DB),
      fetcher: resolvePageFetcher(env),
      ...(env.BROWSER ? { browser: env.BROWSER } : {}),
      ...(env.SCRAPE_API_KEY ? { scrapeApiKey: env.SCRAPE_API_KEY } : {}),
    });
    return app.fetch(request, env, ctx);
  },

  async scheduled(
    _controller: ScheduledController,
    env: ApiBindings,
    ctx: ExecutionContext,
  ): Promise<void> {
    const repo = createD1MarketRepository(env.DB);
    const fetcher = resolvePageFetcher(env);
    ctx.waitUntil(Promise.all(DEFAULT_GPU_MODELS.map((m) => ingestGpuMarket(repo, fetcher, m.id))));
  },
};
