import {
  EMPTY_RESALE_PARSE_RESULT,
  RESALE_SKU_IDS,
  type IsoDate,
  type ResaleFetchedPage,
  type ResaleListing,
  type ResaleParseResult,
  type ResaleSkuId,
  type ResaleSourceParser,
} from "../../contracts/index.js";

const SELLER_ID = "amazon";
const MIN_PRICE_JPY = 100_000;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

const SKU_PATTERNS: Readonly<Record<ResaleSkuId, RegExp>> = {
  rtx4090: /RTX\s*-?\s*4090(?![0-9]|\s*D\b)/i,
  b300: /(?<![a-z0-9])B300(?![0-9])/i,
  b200: /(?<![a-z0-9])B200(?![0-9])/i,
  h200: /(?<![a-z0-9])H200(?![0-9])/i,
  h100: /(?<![a-z0-9])H100(?![0-9])/i,
  a100: /(?<![a-z0-9])A100(?![0-9])/i,
  rtxpro6000: /RTX\s*PRO\s*6000(?![0-9])/i,
};

const CARD_START_RE = /<div\b[^>]*\bdata-component-type="s-search-result"[^>]*>/gi;
const ASIN_RE = /\bdata-asin="([A-Z0-9]{10})"/;
const TITLE_RE = /<h2\b[^>]*>([\s\S]*?)<\/h2>/i;
const PRICE_RE = /<span class="a-price"(?:\s[^>]*)?>\s*<span class="a-offscreen">([^<]*)<\/span>/i;
const IMAGE_RE = /<img\b[^>]*\bclass="s-image"[^>]*\bsrc="([^"]+)"/i;
const YEN_RE = /^[￥¥]\s*(\d{1,3}(?:,\d{3})+|\d+)$/;
const OUT_OF_STOCK_RE = /在庫切れ|入荷時期は未定|現在お取り扱いできません|Currently unavailable/i;
const NOT_NEW_RE = /中古|整備済|再生品|リファービッシュ|renewed|refurbished|\bused\b/i;
const NOT_GPU_RE =
  /ケーブル|ブラケット|ホルダー|ライザー|水冷ブロック|ウォーターブロック|ゲーミングPC|デスクトップPC|ノートPC|パソコン|cable|bracket|riser|water\s?block|laptop/i;

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#39": "'",
  nbsp: " ",
};

function decodeText(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name] ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseYen(raw: string): number | null {
  const digits = YEN_RE.exec(raw.trim())?.[1];
  if (!digits) return null;
  const price = Number(digits.replaceAll(",", ""));
  return Number.isSafeInteger(price) && price >= MIN_PRICE_JPY ? price : null;
}

function isResaleSkuId(raw: string): raw is ResaleSkuId {
  return RESALE_SKU_IDS.some((id) => id === raw);
}

function toJstDate(epochMs: number): IsoDate | null {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return null;
  const date = new Date(epochMs + JST_OFFSET_MS);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function splitCards(html: string): string[] {
  const starts = [...html.matchAll(CARD_START_RE)].map((m) => m.index);
  return starts.map((start, i) => html.slice(start, starts[i + 1] ?? html.length));
}

function parseCard(card: string, skuId: ResaleSkuId, listedAt: IsoDate): ResaleListing | null {
  const asin = ASIN_RE.exec(card.slice(0, card.indexOf(">") + 1))?.[1];
  const title = decodeText(TITLE_RE.exec(card)?.[1] ?? "");
  const priceJpy = parseYen(decodeText(PRICE_RE.exec(card)?.[1] ?? ""));
  if (!asin || !title || priceJpy === null) return null;
  if (OUT_OF_STOCK_RE.test(card) || NOT_NEW_RE.test(title) || NOT_GPU_RE.test(title)) return null;
  if (!SKU_PATTERNS[skuId].test(title)) return null;

  return {
    listingId: `amazon:${asin}`,
    sourceId: "amazon",
    sellerId: SELLER_ID,
    skuId,
    condition: "new",
    title,
    description: "",
    imageFingerprint: IMAGE_RE.exec(card)?.[1] ?? "",
    status: "active",
    listedAt,
    priceJpy,
    priceKind: "list_price",
  };
}

function parseAmazon(page: ResaleFetchedPage): ResaleParseResult {
  const html = page.html ?? "";
  const listedAt = toJstDate(page.fetchedAt);
  if (page.sourceId !== "amazon" || !isResaleSkuId(page.skuId) || !listedAt || !html.trim()) {
    return EMPTY_RESALE_PARSE_RESULT;
  }

  const byAsin = new Map<string, ResaleListing>();
  for (const card of splitCards(html)) {
    const listing = parseCard(card, page.skuId, listedAt);
    if (!listing) continue;
    const existing = byAsin.get(listing.listingId);
    if (!existing || listing.priceJpy < existing.priceJpy) byAsin.set(listing.listingId, listing);
  }

  if (byAsin.size === 0) return EMPTY_RESALE_PARSE_RESULT;
  return {
    sellers: [],
    listings: [...byAsin.values()].toSorted((a, b) => a.priceJpy - b.priceJpy),
    transactions: [],
  };
}

const amazonParser: ResaleSourceParser = {
  sourceId: "amazon",
  version: "1.0.0",
  parse: parseAmazon,
};

export default amazonParser;
