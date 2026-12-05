import {
  asListingId,
  asSiteId,
  type FetchedPage,
  type ItemCondition,
  type MarketplaceParser,
  type RawListing,
} from "../../contracts/index.js";

const SITE_ID = asSiteId("mercari");

const CARD_RE = /<li\s+class="mercari-card"[^>]*data-item-id="([^"]+)"[^>]*>([\s\S]*?)<\/li>/gi;

function extractAttrOrText(block: string, className: string): string {
  const re = new RegExp(`<[^>]+class="${className}"[^>]*>([\\s\\S]*?)<\\/[^>]+>`, "i");
  const match = re.exec(block);
  return match?.[1]?.replace(/<[^>]+>/g, "").trim() ?? "";
}

function parseNumber(raw: string): number {
  const cleaned = raw.replace(/[^0-9.-]/g, "");
  return cleaned ? Number(cleaned) : Number.NaN;
}

function parseCondition(raw: string): ItemCondition {
  if (/新品|未使用/.test(raw)) return "new";
  if (/ジャンク|全体的に状態が悪い|部品/.test(raw)) return "junk";
  if (/目立った傷|やや傷|中古/.test(raw)) return "used";
  return "unknown";
}

const mercariParser: MarketplaceParser = {
  siteId: SITE_ID,
  version: "1.0.0",
  parse(page: FetchedPage): readonly RawListing[] {
    const html = page.html ?? "";
    if (!html.trim()) return [];

    const listings: RawListing[] = [];
    for (const match of html.matchAll(CARD_RE)) {
      const rawId = match[1]?.trim() ?? "";
      const body = match[2] ?? "";
      if (!rawId) continue;

      const title = extractAttrOrText(body, "mercari-title");
      const priceJpy = parseNumber(extractAttrOrText(body, "mercari-price-jpy"));
      const ratingPct = parseNumber(extractAttrOrText(body, "mercari-seller-rating"));
      const reviewCount = parseNumber(extractAttrOrText(body, "mercari-seller-reviews"));
      const condition = parseCondition(extractAttrOrText(body, "mercari-condition"));

      if (!title || !Number.isFinite(priceJpy) || priceJpy <= 0) continue;

      try {
        listings.push({
          listingId: asListingId(`mercari:${rawId}`),
          siteId: SITE_ID,
          gpuModelId: page.gpuModelId,
          title,
          priceAmount: priceJpy,
          shippingAmount: 0, // Mercari listings typically include shipping (送料込み)
          currency: "JPY",
          condition,
          sellerRatingRate: Number.isFinite(ratingPct) ? ratingPct / 100 : 0,
          sellerReviewCount:
            Number.isFinite(reviewCount) && reviewCount >= 0 ? Math.floor(reviewCount) : 0,
          url: `${page.url.replace(/\/$/, "")}/item/${encodeURIComponent(rawId)}`,
          observedAt: page.fetchedAt,
        });
      } catch {
        // Ignore malformed listing IDs
      }
    }

    return listings;
  },
};

export default mercariParser;
