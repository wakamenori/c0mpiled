import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import {
  BrowserRenderingUpstreamError,
  firecrawlScrapeRequestSchema,
  ScrapeValidationError,
  scrapeWithBrowserRendering,
  type BrowserRunLike,
} from "../fetchers/browser-rendering.js";

export interface ScrapeRouteDeps {
  readonly browser?: BrowserRunLike;
  readonly apiKey?: string;
}

function isAuthorized(authHeader: string | undefined, expectedKey: string): boolean {
  if (!authHeader?.startsWith("Bearer ")) {
    return false;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (token.length !== expectedKey.length) {
    return false;
  }
  let mismatch = 0;
  for (let i = 0; i < token.length; i += 1) {
    mismatch |= token.charCodeAt(i) ^ expectedKey.charCodeAt(i);
  }
  return mismatch === 0;
}

/**
 * Firecrawl `/v1/scrape`-compatible endpoint backed by Cloudflare Browser Rendering.
 */
export function createScrapeRoutes({ browser, apiKey }: ScrapeRouteDeps) {
  return new Hono().post("/scrape", zValidator("json", firecrawlScrapeRequestSchema), async (c) => {
    if (apiKey && !isAuthorized(c.req.header("authorization"), apiKey)) {
      return c.json({ success: false as const, error: "Unauthorized" }, 401);
    }

    if (!browser) {
      return c.json(
        {
          success: false as const,
          error: "Cloudflare Browser Rendering binding (BROWSER) is not configured",
        },
        503,
      );
    }

    const input = c.req.valid("json");

    try {
      const result = await scrapeWithBrowserRendering(browser, input);
      return c.json(result, 200);
    } catch (error) {
      if (error instanceof ScrapeValidationError) {
        return c.json({ success: false as const, error: error.message }, 400);
      }
      if (error instanceof BrowserRenderingUpstreamError) {
        const status = error.status === 429 ? 429 : 502;
        return c.json({ success: false as const, error: error.message }, status);
      }
      const message = error instanceof Error ? error.message : "Unexpected scrape error";
      return c.json({ success: false as const, error: message }, 500);
    }
  });
}
