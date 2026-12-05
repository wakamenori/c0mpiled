import type { FetchedPage, GpuModelId, PageFetcher, SiteId } from "@c0mpiled/domain";
import { scrapeWithBrowserRendering, type BrowserRunLike } from "./browser-rendering.js";

/**
 * Maps a `(siteId, gpuModelId)` pair to its live marketplace search URL.
 * New Layer C marketplace sites register their URL builder here.
 */
const SITE_SEARCH_URL_BUILDERS: Readonly<Record<string, (gpuModelId: GpuModelId) => string>> = {
  ebay: (gpuModelId) => {
    const query = encodeURIComponent(gpuModelId.replaceAll("-", " "));
    return `https://www.ebay.com/sch/i.html?_nkw=${query}`;
  },
  mercari: (gpuModelId) => {
    const query = encodeURIComponent(gpuModelId.replaceAll("-", " "));
    return `https://jp.mercari.com/search?keyword=${query}`;
  },
};

function buildMarketplaceSearchUrl(siteId: SiteId, gpuModelId: GpuModelId): string | null {
  const builder = SITE_SEARCH_URL_BUILDERS[siteId];
  return builder ? builder(gpuModelId) : null;
}

/**
 * Live PageFetcher backed by Cloudflare Browser Rendering (`env.BROWSER`).
 * Fetches both rendered HTML and Markdown in a single browser snapshot call so
 * any Layer C parser can consume whichever representation it prefers.
 */
export function createBrowserRenderingPageFetcher(
  browser: BrowserRunLike,
  now = () => Date.now(),
): PageFetcher {
  return {
    name: "browser-rendering-fetcher",
    async fetch(siteId: SiteId, gpuModelId: GpuModelId): Promise<FetchedPage> {
      const url = buildMarketplaceSearchUrl(siteId, gpuModelId);
      if (!url) {
        return {
          siteId,
          gpuModelId,
          url: `https://unsupported.invalid/${siteId}/${gpuModelId}`,
          html: "",
          markdown: "",
          fetchedAt: now(),
        };
      }

      const scraped = await scrapeWithBrowserRendering(browser, {
        url,
        formats: ["html", "markdown"],
        blockHeavyAssets: true,
      });

      return {
        siteId,
        gpuModelId,
        url: scraped.data.metadata.finalURL ?? scraped.data.metadata.sourceURL,
        ...(scraped.data.html !== undefined ? { html: scraped.data.html } : {}),
        ...(scraped.data.markdown !== undefined ? { markdown: scraped.data.markdown } : {}),
        fetchedAt: now(),
      };
    },
  };
}
