import {
  EMPTY_RESALE_PARSE_RESULT,
  type IsoDate,
  type ResaleCondition,
  type ResaleFetchedPage,
  type ResaleListing,
  type ResaleParseResult,
  type ResaleSeller,
  type ResaleSkuId,
  type ResaleSourceParser,
  type ResaleTransaction,
} from "../../contracts/index.js";

const SOURCE_ID = "yahoo_auctions";

const AUCTION_RE = /<li\s+class="ya-auction"([^>]*)>([\s\S]*?)<\/li>/gi;

const SKU_PATTERNS: readonly (readonly [ResaleSkuId, RegExp])[] = [
  ["rtxpro6000", /rtx\s*-?\s*pro\s*-?\s*6000/i],
  ["rtx4090", /rtx\s*-?\s*4090/i],
  ["b300", /(?<![a-z0-9])b300(?![0-9])/i],
  ["b200", /(?<![a-z0-9])b200(?![0-9])/i],
  ["h200", /(?<![a-z0-9])h200(?![0-9])/i],
  ["h100", /(?<![a-z0-9])h100(?![0-9])/i],
  ["a100", /(?<![a-z0-9])a100(?![0-9])/i],
];

const JUNK_RE = /ジャンク|部品取り|動作未確認|通電のみ|故障|\bjunk\b|for\s+parts/i;
const NEW_RE = /新品|未使用|未開封|\bnew\b/i;
const USED_RE = /中古|未使用に近い|目立った傷|傷や汚れ|状態が悪い|\bused\b/i;

const ENTITIES: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&nbsp;": " ",
};

function decodeText(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity] ?? entity)
    .trim();
}

function attr(attrs: string, name: string): string {
  return new RegExp(`\\b${name}="([^"]*)"`, "i").exec(attrs)?.[1]?.trim() ?? "";
}

function field(block: string, className: string): string {
  const re = new RegExp(
    `<([a-z][a-z0-9]*)[^>]*\\bclass="${className}"[^>]*>([\\s\\S]*?)<\\/\\1>`,
    "i",
  );
  return decodeText(re.exec(block)?.[2] ?? "");
}

function detectSku(title: string): ResaleSkuId | null {
  const matches = SKU_PATTERNS.filter(([, re]) => re.test(title));
  return matches.length === 1 ? (matches[0]?.[0] ?? null) : null;
}

function detectCondition(title: string, conditionText: string): ResaleCondition | null {
  if (JUNK_RE.test(title) || JUNK_RE.test(conditionText)) return null;
  if (USED_RE.test(conditionText)) return "used";
  if (NEW_RE.test(conditionText)) return "new";
  return null;
}

function parsePriceJpy(raw: string): number | null {
  const match = /^[¥￥]?\s*(\d{1,3}(?:,\d{3})*|\d+)\s*円?$/.exec(raw);
  if (!match?.[1]) return null;
  const value = Number(match[1].replaceAll(",", ""));
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function parseIsoDate(raw: string): IsoDate | null {
  const match = /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?/.exec(raw);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

function parseCount(raw: string): number | null {
  if (!/^\d{1,3}(?:,\d{3})*$|^\d+$/.test(raw)) return null;
  const value = Number(raw.replaceAll(",", ""));
  return Number.isSafeInteger(value) ? value : null;
}

function parseRate(raw: string): number | null {
  const match = /^(\d+(?:\.\d+)?)\s*%$/.exec(raw);
  if (!match) return null;
  const rate = Number(match[1]) / 100;
  return rate >= 0 && rate <= 1 ? rate : null;
}

function parseSeller(block: string): ResaleSeller | null {
  const sellerId = field(block, "ya-seller-id");
  const reviewCount = parseCount(field(block, "ya-seller-ratings"));
  const registeredAt = parseIsoDate(field(block, "ya-seller-registered"));
  const badRatingRate = parseRate(field(block, "ya-seller-bad-rate"));
  if (!/^[\w.-]{2,64}$/.test(sellerId) || reviewCount === null) return null;
  if (registeredAt === null || badRatingRate === null) return null;
  return { sellerId, sourceId: SOURCE_ID, reviewCount, registeredAt, badRatingRate };
}

interface ParsedAuction {
  readonly seller: ResaleSeller;
  readonly listing: ResaleListing;
  readonly transaction: ResaleTransaction | null;
}

function parseAuction(attrs: string, block: string): ParsedAuction | null {
  const listingId = attr(attrs, "data-auction-id");
  const status = attr(attrs, "data-status");
  if (!/^[a-z0-9]{2,32}$/i.test(listingId)) return null;
  if (status !== "active" && status !== "sold") return null;

  const title = field(block, "ya-title");
  const skuId = detectSku(title);
  const condition = detectCondition(title, field(block, "ya-condition"));
  const priceJpy = parsePriceJpy(field(block, "ya-price"));
  const listedAt = parseIsoDate(field(block, "ya-listed-at"));
  const imageFingerprint = field(block, "ya-image-fingerprint").toLowerCase();
  const seller = parseSeller(block);
  if (skuId === null || condition === null || priceJpy === null || listedAt === null) return null;
  if (seller === null || !/^[0-9a-f]{8,64}$/.test(imageFingerprint)) return null;

  const closedAt = status === "sold" ? parseIsoDate(field(block, "ya-closed-at")) : null;
  if (status === "sold" && (closedAt === null || closedAt < listedAt)) return null;

  const listing: ResaleListing = {
    listingId,
    sourceId: SOURCE_ID,
    sellerId: seller.sellerId,
    skuId,
    condition,
    title,
    description: field(block, "ya-description"),
    imageFingerprint,
    status,
    listedAt,
    priceJpy,
    priceKind: "current_bid",
  };
  const transaction: ResaleTransaction | null =
    closedAt === null
      ? null
      : {
          transactionId: `${SOURCE_ID}:${listingId}`,
          listingId,
          sourceId: SOURCE_ID,
          skuId,
          condition,
          closedAt,
          priceJpy,
        };
  return { seller, listing, transaction };
}

function parse(page: ResaleFetchedPage): ResaleParseResult {
  const html = page.html ?? "";
  if (page.sourceId !== SOURCE_ID || !html.trim()) return EMPTY_RESALE_PARSE_RESULT;

  const sellers = new Map<string, ResaleSeller>();
  const listings = new Map<string, ResaleListing>();
  const transactions: ResaleTransaction[] = [];
  for (const match of html.matchAll(AUCTION_RE)) {
    const parsed = parseAuction(match[1] ?? "", match[2] ?? "");
    if (parsed === null || listings.has(parsed.listing.listingId)) continue;
    if (!sellers.has(parsed.seller.sellerId)) sellers.set(parsed.seller.sellerId, parsed.seller);
    listings.set(parsed.listing.listingId, parsed.listing);
    if (parsed.transaction) transactions.push(parsed.transaction);
  }

  if (listings.size === 0) return EMPTY_RESALE_PARSE_RESULT;
  return { sellers: [...sellers.values()], listings: [...listings.values()], transactions };
}

const yahooAuctionsParser: ResaleSourceParser = {
  sourceId: SOURCE_ID,
  version: "1.0.0",
  parse(page) {
    try {
      return parse(page);
    } catch {
      return EMPTY_RESALE_PARSE_RESULT;
    }
  },
};

export default yahooAuctionsParser;
