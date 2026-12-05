import type {
  MarketplaceParser,
  ResaleSourceId,
  ResaleSourceParser,
  SiteId,
} from "../contracts/index.js";
import amazonParser from "./amazon/index.js";
import ebayParser from "./ebay/index.js";
import mercariResaleParser from "./mercari-resale/index.js";
import mercariParser from "./mercari/index.js";
import yahooAuctionsParser from "./yahoo-auctions/index.js";

/**
 * Registered Layer C marketplace parsers.
 * Each parser lives in its own isolated folder `apps/domain/src/parsers/<site>/index.ts`
 * and may ONLY import from `../../contracts/index.js`.
 */
export const registeredParsers: readonly MarketplaceParser[] = [ebayParser, mercariParser];

export function getParserBySite(siteId: SiteId): MarketplaceParser | undefined {
  return registeredParsers.find((p) => p.siteId === siteId);
}

/** Registered Layer C resale source parsers (GPU Resale Price Index), one per source. */
export const registeredResaleParsers: readonly ResaleSourceParser[] = [
  mercariResaleParser,
  yahooAuctionsParser,
  amazonParser,
];

export function getResaleParser(sourceId: ResaleSourceId): ResaleSourceParser | undefined {
  return registeredResaleParsers.find((p) => p.sourceId === sourceId);
}
