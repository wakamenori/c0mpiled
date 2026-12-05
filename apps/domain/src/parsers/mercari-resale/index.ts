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

const SOURCE_ID = "mercari";

const ITEM_RE = /<li\s+class="mercari-item"([^>]*)>([\s\S]*?)<\/li>/gi;
const ID_RE = /^[A-Za-z0-9_-]{2,64}$/;
const FINGERPRINT_RE = /^[0-9a-f]{8,64}$/;
const PRICE_RE = /^[¥￥]?\s*(\d{1,3}(?:,\d{3})+|\d+)\s*円?$/;
const DATE_RE = /^(\d{4})[-/](\d{2})[-/](\d{2})$/;
const PERCENT_RE = /^(\d+(?:\.\d+)?)\s*%$/;
const JUNK_RE = /ジャンク|動作未確認|部品取り|通電のみ|全体的に状態が悪い/;

const SKU_PATTERNS: readonly (readonly [ResaleSkuId, RegExp])[] = [
  ["rtxpro6000", /RTX\s*PRO\s*6000/i],
  ["rtx4090", /RTX\s*4090/i],
  ["b300", /\bB300\b/i],
  ["b200", /\bB200\b/i],
  ["h200", /\bH200\b/i],
  ["h100", /\bH100\b/i],
  ["a100", /\bA100\b/i],
];

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#39": "'",
  nbsp: " ",
};

function decodeText(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name] ?? "")
    .trim();
}

function attr(attrs: string, name: string): string {
  const match = new RegExp(`\\s${name}="([^"]*)"`, "i").exec(attrs);
  return match?.[1]?.trim() ?? "";
}

function field(block: string, className: string): string {
  const re = new RegExp(`<(\\w+)[^>]*\\sclass="${className}"[^>]*>([\\s\\S]*?)<\\/\\1>`, "i");
  return decodeText(re.exec(block)?.[2] ?? "");
}

function parsePrice(raw: string): number | null {
  const digits = PRICE_RE.exec(raw)?.[1]?.replace(/,/g, "");
  const value = digits ? Number(digits) : Number.NaN;
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function parseDate(raw: string): IsoDate | null {
  const match = DATE_RE.exec(raw);
  if (!match) return null;
  const iso = `${match[1]}-${match[2]}-${match[3]}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

function parseCount(raw: string): number | null {
  const digits = raw.replace(/,/g, "");
  return /^\d{1,9}$/.test(digits) ? Number(digits) : null;
}

function parseRate(raw: string): number | null {
  const pct = PERCENT_RE.exec(raw)?.[1];
  if (pct === undefined) return null;
  const rate = Number(pct) / 100;
  return rate <= 1 ? rate : null;
}

function parseCondition(raw: string): ResaleCondition | null {
  if (/未使用に近い|目立った傷|やや傷|傷や汚れあり/.test(raw)) return "used";
  if (/新品|未使用/.test(raw)) return "new";
  return null;
}

function detectSku(title: string): ResaleSkuId | null {
  const matches = SKU_PATTERNS.filter(([, re]) => re.test(title)).map(([sku]) => sku);
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

function parseStatus(raw: string): "active" | "sold" | null {
  if (raw === "sold" || raw === "sold_out") return "sold";
  if (raw === "on_sale" || raw === "active") return "active";
  return null;
}

interface ParsedItem {
  readonly seller: ResaleSeller;
  readonly listing: ResaleListing;
  readonly transaction: ResaleTransaction | null;
}

function parseItem(attrs: string, body: string, page: ResaleFetchedPage): ParsedItem | null {
  const rawId = attr(attrs, "data-item-id");
  const status = parseStatus(attr(attrs, "data-status"));
  if (!ID_RE.test(rawId) || !status) return null;

  const title = field(body, "mercari-title");
  const description = field(body, "mercari-description");
  const conditionText = field(body, "mercari-condition");
  if (!title || JUNK_RE.test(`${title}\n${conditionText}\n${description}`)) return null;

  const skuId = detectSku(title);
  const condition = parseCondition(conditionText);
  const priceJpy = parsePrice(field(body, "mercari-price"));
  const listedAt = parseDate(field(body, "mercari-listed-at"));
  const imageFingerprint = field(body, "mercari-image-fingerprint").toLowerCase();
  if (
    skuId !== page.skuId ||
    !condition ||
    priceJpy === null ||
    !listedAt ||
    !FINGERPRINT_RE.test(imageFingerprint)
  ) {
    return null;
  }

  const closedAt = status === "sold" ? parseDate(field(body, "mercari-sold-at")) : null;
  if (status === "sold" && (!closedAt || closedAt < listedAt)) return null;

  const rawSellerId = attr(body, "data-seller-id");
  const reviewCount = parseCount(field(body, "mercari-seller-reviews"));
  const registeredAt = parseDate(field(body, "mercari-seller-registered"));
  const badRatingRate = parseRate(field(body, "mercari-seller-bad-rate"));
  if (!ID_RE.test(rawSellerId) || reviewCount === null || !registeredAt || badRatingRate === null) {
    return null;
  }

  const listingId = `mercari:${rawId}`;
  const sellerId = `mercari:${rawSellerId}`;
  return {
    seller: { sellerId, sourceId: SOURCE_ID, reviewCount, registeredAt, badRatingRate },
    listing: {
      listingId,
      sourceId: SOURCE_ID,
      sellerId,
      skuId,
      condition,
      title,
      description,
      imageFingerprint,
      status,
      listedAt,
      priceJpy,
      priceKind: "ask",
    },
    transaction: closedAt
      ? {
          transactionId: listingId,
          listingId,
          sourceId: SOURCE_ID,
          skuId,
          condition,
          closedAt,
          priceJpy,
        }
      : null,
  };
}

function parsePage(page: ResaleFetchedPage): ResaleParseResult {
  const html = page.html ?? "";
  if (page.sourceId !== SOURCE_ID || !html.trim()) return EMPTY_RESALE_PARSE_RESULT;

  const sellers = new Map<string, ResaleSeller>();
  const listings = new Map<string, ResaleListing>();
  const transactions: ResaleTransaction[] = [];
  for (const match of html.matchAll(ITEM_RE)) {
    const item = parseItem(match[1] ?? "", match[2] ?? "", page);
    if (!item || listings.has(item.listing.listingId)) continue;
    if (!sellers.has(item.seller.sellerId)) sellers.set(item.seller.sellerId, item.seller);
    listings.set(item.listing.listingId, item.listing);
    if (item.transaction) transactions.push(item.transaction);
  }

  return { sellers: [...sellers.values()], listings: [...listings.values()], transactions };
}

const mercariResaleParser: ResaleSourceParser = {
  sourceId: SOURCE_ID,
  version: "1.0.0",
  parse(page) {
    try {
      return parsePage(page);
    } catch {
      return EMPTY_RESALE_PARSE_RESULT;
    }
  },
};

export default mercariResaleParser;
