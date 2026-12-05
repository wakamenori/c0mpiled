import {
  asListingId,
  asSiteId,
  type FetchedPage,
  type ItemCondition,
  type MarketplaceParser,
  type RawListing,
} from "../../contracts/index.js";

const SITE_ID = asSiteId("ebay");

const ITEM_BLOCK_RE =
  /<article\s+class="ebay-item"[^>]*data-id="([^"]+)"[^>]*>([\s\S]*?)<\/article>/gi;

function extractTag(block: string, className: string): string {
  const re = new RegExp(`<[^>]+class="${className}"[^>]*>([\\s\\S]*?)<\\/[^>]+>`, "i");
  const match = re.exec(block);
  return match?.[1]?.replace(/<[^>]+>/g, "").trim() ?? "";
}

function parseNumber(raw: string): number {
  const cleaned = raw.replace(/[^0-9.-]/g, "");
  return cleaned ? Number(cleaned) : Number.NaN;
}

function parseCondition(raw: string): ItemCondition {
  const lower = raw.toLowerCase();
  if (lower.includes("new") || lower.includes("brand new")) return "new";
  if (lower.includes("parts") || lower.includes("junk") || lower.includes("broken")) {
    return "junk";
  }
  if (lower.includes("used") || lower.includes("pre-owned")) return "used";
  return "unknown";
}

const ebayParser: MarketplaceParser = {
  siteId: SITE_ID,
  version: "1.0.0",
  parse(page: FetchedPage): readonly RawListing[] {
    const html = page.html ?? "";
    if (!html.trim()) return [];

    const listings: RawListing[] = [];
    for (const match of html.matchAll(ITEM_BLOCK_RE)) {
      const rawId = match[1]?.trim() ?? "";
      const body = match[2] ?? "";
      if (!rawId) continue;

      const title = extractTag(body, "ebay-title");
      const priceUsd = parseNumber(extractTag(body, "ebay-price-usd"));
      const shippingUsd = parseNumber(extractTag(body, "ebay-shipping-usd"));
      const ratingPct = parseNumber(extractTag(body, "ebay-seller-rating"));
      const reviewCount = parseNumber(extractTag(body, "ebay-seller-reviews"));
      const condition = parseCondition(extractTag(body, "ebay-condition"));

      if (!title || !Number.isFinite(priceUsd) || priceUsd <= 0) continue;

      try {
        listings.push({
          listingId: asListingId(`ebay:${rawId}`),
          siteId: SITE_ID,
          gpuModelId: page.gpuModelId,
          title,
          priceAmount: priceUsd,
          shippingAmount: Number.isFinite(shippingUsd) && shippingUsd >= 0 ? shippingUsd : 0,
          currency: "USD",
          condition,
          sellerRatingRate: Number.isFinite(ratingPct) ? ratingPct / 100 : 0,
          sellerReviewCount:
            Number.isFinite(reviewCount) && reviewCount >= 0 ? Math.floor(reviewCount) : 0,
          url: `${page.url.replace(/\/$/, "")}/itm/${encodeURIComponent(rawId)}`,
          observedAt: page.fetchedAt,
        });
      } catch {
        // Ignore malformed listing IDs
      }
    }

    return listings;
  },
};

export default ebayParser;
