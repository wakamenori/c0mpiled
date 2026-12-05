/**
 * GPU resale (secondary-market) price index — SAMPLE DATA ONLY.
 *
 * Every seller, listing, quantity and price here is fictional and generated
 * deterministically from a fixed seed. Nothing reflects real market prices.
 *
 * Index value for a segment = median of current listing prices (USD per card).
 * Segment = model x form factor x memory x condition x region.
 */

export type Region = "Tokyo" | "US" | "EU";
export type Condition = "Like New" | "Used" | "For Parts";
export type SellerKind = "Broker" | "Marketplace" | "ITAD";

export interface Sku {
  readonly id: string;
  readonly model: string;
  readonly form: "SXM" | "PCIe";
  readonly memory: string;
  /** Used / US reference price today (USD per card). */
  readonly basePrice: number;
  /** Average daily drift of the price over the last 90 days. */
  readonly dailyDrift: number;
}

export interface Segment {
  readonly key: string;
  readonly sku: Sku;
  readonly condition: Condition;
  readonly region: Region;
}

export interface Listing {
  readonly seller: string;
  readonly kind: SellerKind;
  readonly price: number;
  readonly quantity: number;
  readonly diffPct: number;
}

export interface PricePoint {
  readonly day: number; // 0 = 89 days ago, 89 = today
  readonly date: string; // YYYY-MM-DD
  readonly price: number;
}

export interface SegmentQuote {
  readonly segment: Segment;
  readonly price: number;
  readonly changePct: number;
  readonly history: readonly PricePoint[];
  readonly listings: readonly Listing[];
  readonly totalUnits: number;
}

export const AS_OF = "2026-12-05";
export const HISTORY_DAYS = 90;

export const SKUS: readonly Sku[] = [
  { id: "h100-sxm", model: "H100", form: "SXM", memory: "80GB", basePrice: 18500, dailyDrift: -0.0017 },
  { id: "h100-pcie", model: "H100", form: "PCIe", memory: "80GB", basePrice: 15200, dailyDrift: -0.0014 },
  { id: "h200-sxm", model: "H200", form: "SXM", memory: "141GB", basePrice: 27800, dailyDrift: -0.0004 },
  { id: "b200-sxm", model: "B200", form: "SXM", memory: "192GB", basePrice: 36400, dailyDrift: 0.0009 },
  { id: "a100-sxm", model: "A100", form: "SXM", memory: "80GB", basePrice: 8900, dailyDrift: -0.0022 },
  { id: "a100-pcie", model: "A100", form: "PCIe", memory: "40GB", basePrice: 4600, dailyDrift: -0.0026 },
  { id: "l40s-pcie", model: "L40S", form: "PCIe", memory: "48GB", basePrice: 6300, dailyDrift: -0.0008 },
];

export const CONDITIONS: readonly Condition[] = ["Like New", "Used", "For Parts"];
export const REGIONS: readonly Region[] = ["Tokyo", "US", "EU"];

const CONDITION_MULT: Record<Condition, number> = {
  "Like New": 1.13,
  Used: 1,
  "For Parts": 0.41,
};

// Tokyo carries an import / scarcity premium; EU sits between.
const REGION_MULT: Record<Region, number> = { Tokyo: 1.09, US: 1, EU: 1.045 };

const SELLERS: readonly { name: string; kind: SellerKind; regions: readonly Region[] }[] = [
  { name: "Kumo Hardware Exchange", kind: "Broker", regions: ["Tokyo"] },
  { name: "Hinode Marketplace", kind: "Marketplace", regions: ["Tokyo"] },
  { name: "Fuji Compute Resale", kind: "ITAD", regions: ["Tokyo"] },
  { name: "Sakura Silicon Trading", kind: "Broker", regions: ["Tokyo"] },
  { name: "Northwind GPU Brokers", kind: "Broker", regions: ["US"] },
  { name: "Ridgeline Asset Recovery", kind: "ITAD", regions: ["US"] },
  { name: "Mesa Compute Surplus", kind: "Broker", regions: ["US"] },
  { name: "Atlas Surplus", kind: "ITAD", regions: ["EU"] },
  { name: "Rhein Compute Brokerage", kind: "Broker", regions: ["EU"] },
  { name: "Nordlys Hardware", kind: "Broker", regions: ["EU"] },
  { name: "ByteBay Auctions", kind: "Marketplace", regions: ["Tokyo", "US", "EU"] },
  { name: "GridSwap", kind: "Marketplace", regions: ["US", "EU"] },
];

function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seedText: string): () => number {
  let a = hashString(seedText);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const hi = sorted[mid] ?? 0;
  if (sorted.length % 2 === 1) return hi;
  const lo = sorted[mid - 1] ?? hi;
  return (lo + hi) / 2;
}

function roundPrice(value: number): number {
  return value >= 1000 ? Math.round(value / 10) * 10 : Math.round(value);
}

function dateFor(dayIndex: number): string {
  const today = Date.UTC(2026, 11, 5);
  const ms = today - (HISTORY_DAYS - 1 - dayIndex) * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function segmentKey(skuId: string, condition: Condition, region: Region): string {
  return `${skuId}|${condition}|${region}`;
}

export function skuLabel(sku: Sku): string {
  return `${sku.model} ${sku.form} ${sku.memory}`;
}

export function segmentLabel(segment: Segment): string {
  return `${skuLabel(segment.sku)} · ${segment.condition} · ${segment.region}`;
}

function buildListings(segment: Segment, reference: number): Listing[] {
  const rand = rng(`listings:${segment.key}`);
  const pool = SELLERS.filter((s) => s.regions.includes(segment.region));
  const count = Math.min(pool.length, 4 + Math.floor(rand() * 3));
  const chosen = pool
    .map((s) => ({ s, order: rand() }))
    .toSorted((a, b) => a.order - b.order)
    .slice(0, count)
    .map(({ s }) => s);
  const spread = segment.condition === "For Parts" ? 0.14 : 0.06;
  const raw = chosen.map((s) => {
    const kindBias = s.kind === "Marketplace" ? -0.02 : s.kind === "ITAD" ? -0.01 : 0.015;
    const price = roundPrice(reference * (1 + kindBias + (rand() * 2 - 1) * spread));
    const maxQty = segment.condition === "For Parts" ? 6 : s.kind === "ITAD" ? 64 : 24;
    const quantity = 1 + Math.floor(rand() * maxQty);
    return { seller: s.name, kind: s.kind, price, quantity };
  });
  const index = median(raw.map((l) => l.price));
  return raw
    .map((l) => ({ ...l, diffPct: (l.price / index - 1) * 100 }))
    .toSorted((a, b) => a.price - b.price);
}

function buildHistory(segment: Segment, today: number): PricePoint[] {
  const rand = rng(`history:${segment.key}`);
  // Shared market-wide shocks per SKU so regions/conditions move together.
  const shock = rng(`shock:${segment.sku.id}`);
  const vol = segment.condition === "For Parts" ? 0.012 : 0.006;
  const steps: number[] = [];
  for (let i = 0; i < HISTORY_DAYS - 1; i += 1) {
    const common = (shock() * 2 - 1) * 0.008;
    steps.push(segment.sku.dailyDrift + common + (rand() * 2 - 1) * vol);
  }
  // Walk backwards from today's price.
  const prices = Array.from<number>({ length: HISTORY_DAYS }).fill(today);
  for (let i = HISTORY_DAYS - 2; i >= 0; i -= 1) {
    const next = prices[i + 1] ?? today;
    prices[i] = next / (1 + (steps[i] ?? 0));
  }
  return prices.map((p, day) => ({
    day,
    date: dateFor(day),
    price: day === HISTORY_DAYS - 1 ? today : roundPrice(p),
  }));
}

function buildQuote(sku: Sku, condition: Condition, region: Region): SegmentQuote {
  const segment: Segment = { key: segmentKey(sku.id, condition, region), sku, condition, region };
  const reference = sku.basePrice * CONDITION_MULT[condition] * REGION_MULT[region];
  const listings = buildListings(segment, reference);
  const price = roundPrice(median(listings.map((l) => l.price)));
  const history = buildHistory(segment, price);
  const prev = history[HISTORY_DAYS - 2]?.price ?? price;
  return {
    segment,
    price,
    changePct: (price / prev - 1) * 100,
    history,
    listings,
    totalUnits: listings.reduce((sum, l) => sum + l.quantity, 0),
  };
}

const QUOTES: ReadonlyMap<string, SegmentQuote> = new Map(
  SKUS.flatMap((sku) =>
    CONDITIONS.flatMap((condition) =>
      REGIONS.map((region) => {
        const quote = buildQuote(sku, condition, region);
        return [quote.segment.key, quote] as const;
      }),
    ),
  ),
);

export function getQuote(skuId: string, condition: Condition, region: Region): SegmentQuote {
  const quote = QUOTES.get(segmentKey(skuId, condition, region));
  if (!quote) throw new Error(`Unknown segment ${skuId}/${condition}/${region}`);
  return quote;
}

export function allQuotes(): readonly SegmentQuote[] {
  return [...QUOTES.values()];
}

/** Composite: average day change across all Used segments, for the header. */
export function marketChangePct(): number {
  const used = allQuotes().filter((q) => q.segment.condition === "Used");
  return used.reduce((s, q) => s + q.changePct, 0) / Math.max(1, used.length);
}
