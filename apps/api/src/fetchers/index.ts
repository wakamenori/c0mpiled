import type { PageFetcher } from "@c0mpiled/domain";
import type { BrowserRunLike } from "./browser-rendering.js";
import { createBrowserRenderingPageFetcher } from "./browser-rendering-fetcher.js";
import { createFixturePageFetcher } from "./fixture-fetcher.js";

export interface FetcherEnvConfig {
  readonly BROWSER?: BrowserRunLike;
  readonly FETCHER_MODE?: string;
}

/**
 * Resolves the active PageFetcher from Worker bindings.
 * Defaults to deterministic fixtures unless `FETCHER_MODE=browser-rendering`
 * is explicitly enabled and `BROWSER` is bound.
 */
export function resolvePageFetcher(env: FetcherEnvConfig): PageFetcher {
  if (env.FETCHER_MODE === "browser-rendering" && env.BROWSER) {
    return createBrowserRenderingPageFetcher(env.BROWSER);
  }
  return createFixturePageFetcher();
}
