import type { MarketplaceParser, SiteId } from "../contracts/index.js";
import ebayParser from "./ebay/index.js";
import mercariParser from "./mercari/index.js";

/**
 * Registered Layer C marketplace parsers.
 * Each parser lives in its own isolated folder `apps/domain/src/parsers/<site>/index.ts`
 * and may ONLY import from `../../contracts/index.js`.
 */
export const registeredParsers: readonly MarketplaceParser[] = [ebayParser, mercariParser];

export function getParserBySite(siteId: SiteId): MarketplaceParser | undefined {
  return registeredParsers.find((p) => p.siteId === siteId);
}
