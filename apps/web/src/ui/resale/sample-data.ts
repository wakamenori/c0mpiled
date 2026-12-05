/**
 * GPU resale price index (Japan, JPY) — SAMPLE DATA ONLY.
 *
 * All listings, transactions and prices are fictional, generated
 * deterministically from a fixed seed. They are not real prices on
 * Mercari, Yahoo! Auctions or Amazon.
 *
 * Index = median of closed deals (Mercari sold + Yahoo! Auctions winning bids)
 * over the trailing 7 days. Amazon has no closed deals; its list price is shown
 * as the new-price reference.
 */
import type {
  Condition,
  IndexSegment,
  IndexValue,
  Listing,
  ListingRiskScore,
  RiskScorer,
  Seller,
  Packaging,
  PackagingFilter,
  PriceObservation,
  Sku,
  Source,
  SourceId,
  Transaction,
} from "./schema.js";

export type * from "./schema.js";

export const AS_OF = "2026-12-05";
const HISTORY_DAYS = 180;
const WINDOW_DAYS = 7;
export const MIN_SAMPLES = 5;
export const OUTLIER_BAND = 0.5;

const SOURCES: readonly Source[] = [
  { id: "mercari", name: "Mercari", kind: "flea_market", transactionType: "sold" },
  {
    id: "yahoo_auctions",
    name: "Yahoo! Auctions",
    kind: "auction",
    transactionType: "winning_bid",
  },
  { id: "amazon", name: "Amazon", kind: "retail", transactionType: null },
];

interface SkuSpec extends Sku {
  /** Used, box + accessories, today (JPY). Fictional. */
  readonly usedPrice: number;
  /** Average daily drift of the fair price. */
  readonly drift: number;
  readonly variants: readonly string[];
}

const SKU_SPECS: readonly SkuSpec[] = [
  {
    id: "b300",
    name: "B300",
    memory: "288GB HBM3e",
    usedPrice: 6_480_000,
    drift: 0.0006,
    variants: ["NVIDIA B300 SXM", "HGX B300 pull", "B300 288GB module"],
  },
  {
    id: "b200",
    name: "B200",
    memory: "192GB HBM3e",
    usedPrice: 5_120_000,
    drift: -0.0003,
    variants: ["NVIDIA B200 SXM", "HGX B200 pull", "B200 192GB module"],
  },
  {
    id: "h200",
    name: "H200",
    memory: "141GB HBM3e",
    usedPrice: 4_260_000,
    drift: -0.0009,
    variants: ["NVIDIA H200 SXM", "H200 NVL PCIe", "HGX H200 pull"],
  },
  {
    id: "h100",
    name: "H100",
    memory: "80GB HBM3",
    usedPrice: 3_140_000,
    drift: -0.0016,
    variants: ["NVIDIA H100 SXM5", "H100 PCIe 80GB", "HGX H100 pull"],
  },
  {
    id: "a100",
    name: "A100",
    memory: "80GB HBM2e",
    usedPrice: 1_320_000,
    drift: -0.0021,
    variants: ["NVIDIA A100 SXM4", "A100 PCIe 80GB", "A100 40GB PCIe"],
  },
  {
    id: "rtxpro6000",
    name: "RTX PRO 6000",
    memory: "96GB GDDR7",
    usedPrice: 1_240_000,
    drift: 0.0004,
    variants: ["RTX PRO 6000 Blackwell", "RTX PRO 6000 Workstation", "RTX PRO 6000 Max-Q"],
  },
  {
    id: "rtx4090",
    name: "RTX 4090",
    memory: "24GB GDDR6X",
    usedPrice: 262_000,
    drift: 0.0011,
    variants: [
      "NVIDIA Founders Edition",
      "ASUS TUF Gaming OC",
      "MSI GAMING X TRIO",
      "MSI SUPRIM X",
      "GIGABYTE GAMING OC",
      "KUROUTOSHIKOU GG-RTX4090",
    ],
  },
];

export const SKUS: readonly Sku[] = SKU_SPECS.map(({ id, name, memory }) => ({ id, name, memory }));

function spec(skuId: string): SkuSpec {
  const found = SKU_SPECS.find((s) => s.id === skuId) ?? SKU_SPECS[SKU_SPECS.length - 1];
  if (!found) throw new Error("no SKUs");
  return found;
}

const CONDITIONS: readonly Condition[] = ["new", "used", "junk"];
const PACKAGING_FILTERS: readonly PackagingFilter[] = ["any", "complete", "loose"];
const PACKAGINGS: readonly Packaging[] = ["complete", "loose"];

// ---------------------------------------------------------------- helpers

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
  if (values.length === 0) return 0;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const hi = sorted[mid] ?? 0;
  if (sorted.length % 2 === 1) return hi;
  return ((sorted[mid - 1] ?? hi) + hi) / 2;
}

function yen(value: number, step = 100): number {
  return Math.round(value / step) * step;
}

function dateFor(day: number): string {
  const ms = Date.UTC(2026, 11, 5) - (HISTORY_DAYS - 1 - day) * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function segmentId(skuId: string, condition: Condition, packaging: PackagingFilter): string {
  return `${skuId}:${condition}:${packaging}`;
}

// ------------------------------------------------------- latent market price

const CONDITION_MULT: Record<Condition, number> = { new: 1.25, used: 1, junk: 0.34 };
const LOOSE_MULT: Record<Condition, number> = { new: 0.95, used: 0.93, junk: 0.86 };

/** Fair price per condition per day: random walk backwards from today. */
function buildFair(sku: SkuSpec): Record<Condition, number[]> {
  const shock = rng(`market:${sku.id}`);
  const out: Record<Condition, number[]> = { new: [], used: [], junk: [] };
  const steps = Array.from({ length: HISTORY_DAYS }, (_, i) => {
    // Gentle uptrend (discontinued card) with a dip in early November.
    const event = i > 145 && i < 153 ? -0.006 : i > 40 && i < 60 ? 0.002 : 0;
    return sku.drift + event + (shock() * 2 - 1) * 0.006;
  });
  for (const c of CONDITIONS) {
    const own = rng(`fair:${sku.id}:${c}`);
    const today = sku.usedPrice * CONDITION_MULT[c];
    const series = Array.from<number>({ length: HISTORY_DAYS }).fill(today);
    for (let i = HISTORY_DAYS - 2; i >= 0; i -= 1) {
      const step = (steps[i + 1] ?? 0) * (c === "junk" ? 1.4 : 1) + (own() * 2 - 1) * 0.003;
      series[i] = (series[i + 1] ?? today) / (1 + step);
    }
    out[c] = series;
  }
  return out;
}

function title(
  rand: () => number,
  sku: SkuSpec,
  condition: Condition,
  packaging: Packaging,
): string {
  const variant = sku.variants[Math.floor(rand() * sku.variants.length)] ?? sku.name;
  const cond =
    condition === "new"
      ? "New, sealed"
      : condition === "used"
        ? "Used, tested"
        : "For parts, not detected";
  const box = packaging === "complete" ? "with box & accessories" : "card only";
  return `${sku.name} ${variant} ${cond} ${box}`;
}

// ------------------------------------------------------------------ sellers

const SELLERS: Seller[] = [];

function daysBefore(date: string, days: number): string {
  const ms = Date.parse(`${date}T00:00:00Z`) - days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

const SELLER_POOL: Record<SourceId, Seller[]> = (() => {
  const pool: Record<SourceId, Seller[]> = { mercari: [], yahoo_auctions: [], amazon: [] };
  for (const sourceId of ["mercari", "yahoo_auctions", "amazon"] as const) {
    const rand = rng(`sellers:${sourceId}`);
    const n = sourceId === "amazon" ? 6 : 60;
    for (let i = 0; i < n; i += 1) {
      const small = sourceId !== "amazon" && rand() < 0.12;
      const seller: Seller = {
        id: `slr_${sourceId}_${i.toString().padStart(3, "0")}`,
        sourceId,
        ratingCount: small ? 1 + Math.floor(rand() * 9) : 10 + Math.floor(rand() ** 2 * 3000),
        registeredAt: daysBefore(dateFor(0), 120 + Math.floor(rand() * 2800)),
        badRatingRate: rand() < 0.05 ? 0.05 + rand() * 0.04 : rand() * 0.03,
      };
      pool[sourceId].push(seller);
      SELLERS.push(seller);
    }
  }
  return pool;
})();

const USAGE = [
  "Used about a year in my own PC",
  "Used about six months for gaming",
  "Used briefly for AI training",
  "Only used a few times for testing",
  "Pulled from a server",
];
const NOTES = [
  "Tested and working",
  "No visible scratches",
  "No fan noise",
  "Temperatures are fine",
  "Lightly cleaned",
];
const SHIP = [
  "Carefully packed",
  "Ships with tracked delivery",
  "Ships within 2 business days",
  "Packed with extra padding",
];

function normalDescription(rand: () => number, listingTitle: string): string {
  const pickFrom = (xs: readonly string[]) => xs[Math.floor(rand() * xs.length)] ?? "";
  const serial = Math.floor(rand() * 10_000)
    .toString()
    .padStart(4, "0");
  return `${listingTitle}. ${pickFrom(USAGE)}. ${pickFrom(NOTES)}. ${pickFrom(SHIP)}. Serial ends in ${serial}.`;
}

const SCAM_TEXT_LINE =
  "Buy now OK. Several in stock. For discounts or questions, contact me on LINE.";
const SCAM_TEXT_TRANSFER =
  "[Bulk stock] Tested, ships same day. Discount for bank transfer. Bulk orders welcome.";

// ----------------------------------------------------------------- risk hook

const NO_RISK: RiskScorer = () => ({ score: 0, level: "ok", reason: "", ruleVersion: "none" });
let riskScorer: RiskScorer = NO_RISK;

/**
 * Inject the listing risk scorer (modules/listing-risk) from the UI layer.
 * Injected so the sample data stays independent of the scoring rules.
 */
export function setRiskScorer(scorer: RiskScorer): void {
  riskScorer = scorer;
  TABLES_BY_SKU.clear();
}

// -------------------------------------------------------------- generation

/** Expected closed deals per day: [mercari, yahoo]. */
const DAILY_RATE: Record<Condition, Record<Packaging, readonly [number, number]>> = {
  new: { complete: [0.7, 0.4], loose: [0.3, 0.25] },
  used: { complete: [1.5, 0.9], loose: [0.8, 0.6] },
  junk: { complete: [0.25, 0.3], loose: [0.4, 0.55] },
};
const SOURCE_BIAS = { mercari: 0.985, yahoo_auctions: 0.995 } as const;
const NOISE: Record<Condition, number> = { new: 0.03, used: 0.045, junk: 0.16 };

function buildTables(sku: SkuSpec) {
  const FAIR = buildFair(sku);
  const fair = (condition: Condition, packaging: Packaging, day: number): number => {
    const base = FAIR[condition][day] ?? sku.usedPrice;
    return packaging === "complete" ? base : base * LOOSE_MULT[condition];
  };
  const step = (sourceId: SourceId) =>
    sku.usedPrice > 1_000_000 ? 1_000 : sourceId === "mercari" ? 500 : 100;
  const listings: Listing[] = [];
  const observations: PriceObservation[] = [];
  const transactions: Transaction[] = [];
  let seq = 0;
  const nextId = (prefix: string) =>
    `${prefix}_${sku.id}_${(seq += 1).toString().padStart(5, "0")}`;
  const scamSeller = (
    rand: () => number,
    sourceId: SourceId,
    listedAt: string,
    ageDays: number,
    ratingCount: number,
  ): Seller => {
    const seller: Seller = {
      id: nextId(`slr_new_${sourceId}`),
      sourceId,
      ratingCount,
      registeredAt: daysBefore(listedAt, ageDays),
      badRatingRate: ratingCount > 0 && rand() < 0.3 ? 0.2 : 0,
    };
    SELLERS.push(seller);
    return seller;
  };

  interface NewListing {
    readonly sourceId: SourceId;
    readonly condition: Condition;
    readonly packaging: Packaging;
    readonly status: Listing["status"];
    readonly listedAt: string;
    readonly priceJpy: number;
    readonly title?: string;
    readonly seller?: Seller;
    readonly description?: string;
    readonly imageFingerprint?: string;
  }
  const addListing = (rand: () => number, l: NewListing): Listing => {
    const id = nextId("lst");
    const pool = SELLER_POOL[l.sourceId];
    const seller = l.seller ?? pool[Math.floor(rand() * pool.length)];
    const listingTitle = l.title ?? title(rand, sku, l.condition, l.packaging);
    const listing: Listing = {
      id,
      sourceId: l.sourceId,
      sellerId: seller?.id ?? "unknown",
      imageFingerprint: l.imageFingerprint ?? `img:${id}`,
      description: l.description ?? normalDescription(rand, listingTitle),
      skuId: sku.id,
      condition: l.condition,
      packaging: l.packaging,
      title: listingTitle,
      status: l.status,
      listedAt: l.listedAt,
      priceJpy: l.priceJpy,
    };
    listings.push(listing);
    return listing;
  };
  const addDeal = (listing: Listing & { sourceId: "mercari" | "yahoo_auctions" }, day: number) => {
    transactions.push({
      id: nextId("txn"),
      listingId: listing.id,
      sourceId: listing.sourceId,
      skuId: sku.id,
      condition: listing.condition,
      packaging: listing.packaging,
      closedAt: dateFor(day),
      priceJpy: listing.priceJpy,
    });
  };

  // Closed deals (Mercari sold, Yahoo! Auctions winning bids).
  for (let day = 0; day < HISTORY_DAYS; day += 1) {
    for (const condition of CONDITIONS) {
      for (const packaging of PACKAGINGS) {
        const sources = ["mercari", "yahoo_auctions"] as const;
        sources.forEach((sourceId, si) => {
          const rand = rng(`tx:${sku.id}:${day}:${condition}:${packaging}:${sourceId}`);
          const rate = DAILY_RATE[condition][packaging][si] ?? 0;
          const count = Math.floor(rate + rand());
          for (let k = 0; k < count; k += 1) {
            const spread = NOISE[condition] * (sourceId === "yahoo_auctions" ? 1.3 : 1);
            // ~3% of deals are outliers (box-only sales, bundles, typos) so the filter has work to do.
            const roll = rand();
            const outlier = roll < 0.015 ? 0.3 : roll < 0.03 ? 1.7 : 1;
            const price = yen(
              fair(condition, packaging, day) *
                SOURCE_BIAS[sourceId] *
                outlier *
                (1 + (rand() * 2 - 1) * spread),
              step(sourceId),
            );
            const listedDay = Math.max(0, day - 1 - Math.floor(rand() * 6));
            const listing = addListing(rand, {
              sourceId,
              condition,
              packaging,
              status: "sold",
              listedAt: dateFor(listedDay),
              priceJpy: price,
            });
            observations.push({
              id: nextId("obs"),
              listingId: listing.id,
              sourceId,
              observedAt: dateFor(listedDay),
              priceJpy: yen(
                sourceId === "mercari"
                  ? price * (1.02 + rand() * 0.05)
                  : price * (0.7 + rand() * 0.15),
                500,
              ),
              kind: sourceId === "mercari" ? "ask" : "current_bid",
            });
            addDeal({ ...listing, sourceId }, day);
          }
        });
      }
    }
    // Scam deals that slipped through: cheap (62-70% of market), brand-new seller, off-platform text.
    if (day % 6 === 3) {
      const rand = rng(`scam-deal:${sku.id}:${day}`);
      const listedAt = dateFor(Math.max(0, day - 1));
      const listing = addListing(rand, {
        sourceId: "mercari",
        condition: "used",
        packaging: "complete",
        status: "sold",
        listedAt,
        priceJpy: yen(fair("used", "complete", day) * (0.62 + rand() * 0.08), step("mercari")),
        seller: scamSeller(
          rand,
          "mercari",
          listedAt,
          2 + Math.floor(rand() * 12),
          Math.floor(rand() * 3),
        ),
        description: rand() < 0.5 ? SCAM_TEXT_LINE : SCAM_TEXT_TRANSFER,
      });
      observations.push({
        id: nextId("obs"),
        listingId: listing.id,
        sourceId: "mercari",
        observedAt: listedAt,
        priceJpy: listing.priceJpy,
        kind: "ask",
      });
      addDeal({ ...listing, sourceId: "mercari" }, day);
    }
  }

  // Active listings today on Mercari (asks) and Yahoo! Auctions (current bids).
  const today = HISTORY_DAYS - 1;
  for (const condition of CONDITIONS) {
    for (const packaging of PACKAGINGS) {
      const rand = rng(`active:${sku.id}:${condition}:${packaging}`);
      const plan = [
        {
          sourceId: "mercari" as const,
          n: 3 + Math.floor(rand() * 4),
          mult: 1.03,
          kind: "ask" as const,
        },
        {
          sourceId: "yahoo_auctions" as const,
          n: 2 + Math.floor(rand() * 3),
          mult: 0.93,
          kind: "current_bid" as const,
        },
      ];
      for (const p of plan) {
        for (let k = 0; k < p.n; k += 1) {
          const price = yen(
            fair(condition, packaging, today) * p.mult * (1 + (rand() * 2 - 1) * NOISE[condition]),
            step(p.sourceId),
          );
          const listing = addListing(rand, {
            sourceId: p.sourceId,
            condition,
            packaging,
            status: "active",
            listedAt: dateFor(today - Math.floor(rand() * 5)),
            priceJpy: price,
          });
          observations.push({
            id: nextId("obs"),
            listingId: listing.id,
            sourceId: p.sourceId,
            observedAt: AS_OF,
            priceJpy: price,
            kind: p.kind,
          });
        }
      }
    }
  }

  // Suspicious active listings (used, box + accessories).
  {
    const rand = rng(`scam-active:${sku.id}`);
    const market = fair("used", "complete", today);
    const firstLegit = listings.find(
      (l) => l.status === "active" && l.condition === "used" && l.packaging === "complete",
    );
    const add = (l: Omit<NewListing, "condition" | "packaging" | "status" | "listedAt">) => {
      const listing = addListing(rand, {
        ...l,
        condition: "used",
        packaging: "complete",
        status: "active",
        listedAt: AS_OF,
      });
      observations.push({
        id: nextId("obs"),
        listingId: listing.id,
        sourceId: listing.sourceId,
        observedAt: AS_OF,
        priceJpy: listing.priceJpy,
        kind: "ask",
      });
    };
    // 45% of market · account 7 days old · 0 reviews · LINE
    add({
      sourceId: "mercari",
      priceJpy: yen(market * 0.45, step("mercari")),
      seller: scamSeller(rand, "mercari", AS_OF, 7, 0),
      description: SCAM_TEXT_LINE,
    });
    // Reused photo of a legit listing + copied text pushing bank transfer
    add({
      sourceId: "mercari",
      priceJpy: yen(market * 0.83, step("mercari")),
      seller: scamSeller(rand, "mercari", AS_OF, 25, 3),
      description: SCAM_TEXT_TRANSFER,
      imageFingerprint: firstLegit?.imageFingerprint,
    });
    add({
      sourceId: "yahoo_auctions",
      priceJpy: yen(market * 0.9, step("yahoo_auctions")),
      seller: scamSeller(rand, "yahoo_auctions", AS_OF, 15, 1),
      description: SCAM_TEXT_TRANSFER,
    });
    // Merely cautious: young account with few ratings, a bit cheap
    add({
      sourceId: "mercari",
      priceJpy: yen(market * 0.66, step("mercari")),
      seller: scamSeller(rand, "mercari", AS_OF, 20, 4),
    });
    // Zero-rating account listing three H100s
    if (sku.id === "h100") {
      const seller = scamSeller(rand, "mercari", AS_OF, 12, 0);
      for (let k = 0; k < 3; k += 1)
        add({
          sourceId: "mercari",
          priceJpy: yen(market * (0.68 + k * 0.01), step("mercari")),
          seller,
        });
    }
  }

  // Amazon: fixed product pages, list price observed daily (new + used offers).
  const amazonPages: { condition: Condition; packaging: Packaging; board: string; mult: number }[] =
    [
      { condition: "new", packaging: "complete", board: sku.variants[0] ?? sku.name, mult: 1.08 },
      { condition: "new", packaging: "complete", board: sku.variants[1] ?? sku.name, mult: 1.1 },
      { condition: "new", packaging: "complete", board: sku.variants[2] ?? sku.name, mult: 1.065 },
      { condition: "used", packaging: "complete", board: sku.variants[0] ?? sku.name, mult: 1.07 },
      { condition: "used", packaging: "loose", board: sku.variants[1] ?? sku.name, mult: 1.06 },
    ];
  for (const page of amazonPages) {
    const rand = rng(`amazon:${sku.id}:${page.board}:${page.condition}`);
    let last = 0;
    const series: { day: number; price: number }[] = [];
    for (let day = 0; day < HISTORY_DAYS; day += 1) {
      // Retail prices move in steps, not every day.
      if (day === 0 || rand() < 0.12) {
        last =
          yen(
            fair(page.condition, page.packaging, day) * page.mult * (1 + (rand() * 2 - 1) * 0.02),
            1000,
          ) - 20;
      }
      series.push({ day, price: last });
    }
    const listing = addListing(rand, {
      sourceId: "amazon",
      condition: page.condition,
      packaging: page.packaging,
      status: "active",
      listedAt: dateFor(0),
      priceJpy: last,
      title: `${sku.name} ${page.board} ${page.condition === "new" ? "New" : "Used (Amazon Marketplace)"}`,
    });
    for (const o of series) {
      observations.push({
        id: nextId("obs"),
        listingId: listing.id,
        sourceId: "amazon",
        observedAt: dateFor(o.day),
        priceJpy: o.price,
        kind: "list_price",
      });
    }
  }

  // ------------------------------------------------------------ risk scores
  const byDate = new Map<string, Transaction[]>();
  for (const t of transactions) {
    const list = byDate.get(t.closedAt) ?? [];
    list.push(t);
    byDate.set(t.closedAt, list);
  }
  const rawMedianCache = new Map<string, number>();
  /** Median of all deals (before any filtering) in the 7 days up to `day`, same condition/packaging. */
  const rawMarket = (condition: Condition, packaging: Packaging, day: number): number => {
    const key = `${condition}|${packaging}|${day}`;
    const hit = rawMedianCache.get(key);
    if (hit !== undefined) return hit;
    const sample: number[] = [];
    for (let w = Math.max(0, day - WINDOW_DAYS + 1); w <= day; w += 1) {
      for (const t of byDate.get(dateFor(w)) ?? []) {
        if (t.condition === condition && t.packaging === packaging) sample.push(t.priceJpy);
      }
    }
    const value = sample.length > 0 ? median(sample) : fair(condition, packaging, day);
    rawMedianCache.set(key, value);
    return value;
  };
  const sellerById = new Map(SELLERS.map((s) => [s.id, s]));
  const sellersPerImage = new Map<string, Set<string>>();
  const sellersPerText = new Map<string, Set<string>>();
  const highValueBySeller = new Map<string, number>();
  for (const l of listings) {
    sellersPerImage.set(
      l.imageFingerprint,
      (sellersPerImage.get(l.imageFingerprint) ?? new Set()).add(l.sellerId),
    );
    sellersPerText.set(
      l.description,
      (sellersPerText.get(l.description) ?? new Set()).add(l.sellerId),
    );
    if (l.status === "active" && l.priceJpy >= 1_000_000)
      highValueBySeller.set(l.sellerId, (highValueBySeller.get(l.sellerId) ?? 0) + 1);
  }
  const closedDay = new Map(transactions.map((t) => [t.listingId, t.closedAt]));
  const riskScores: ListingRiskScore[] = listings.map((l) => {
    const seller = sellerById.get(l.sellerId);
    const date = closedDay.get(l.id) ?? AS_OF;
    const day = HISTORY_DAYS - 1 - daysBetween(date, AS_OF);
    const result = riskScorer({
      priceJpy: l.priceJpy,
      marketPriceJpy: rawMarket(l.condition, l.packaging, Math.max(0, day)),
      seller: {
        ratingCount: seller?.ratingCount ?? 0,
        accountAgeDays: seller ? daysBetween(seller.registeredAt, l.listedAt) : 0,
        badRatingRate: seller?.badRatingRate ?? 0,
      },
      sellerHighValueListings: highValueBySeller.get(l.sellerId) ?? 0,
      imageReused: (sellersPerImage.get(l.imageFingerprint)?.size ?? 0) > 1,
      description: l.description,
      descriptionDuplicated: (sellersPerText.get(l.description)?.size ?? 0) > 1,
    });
    return { listingId: l.id, ...result };
  });
  const riskByListing = new Map(riskScores.map((r) => [r.listingId, r]));

  // Index segments and daily values.
  const segments: IndexSegment[] = CONDITIONS.flatMap((condition) =>
    PACKAGING_FILTERS.map((packaging) => ({
      id: segmentId(sku.id, condition, packaging),
      skuId: sku.id,
      condition,
      packaging,
      region: "JP" as const,
      currency: "JPY" as const,
      method: "median_transactions_7d_trim50" as const,
    })),
  );
  const values: IndexValue[] = [];
  for (const seg of segments) {
    let carry = 0;
    for (let day = 0; day < HISTORY_DAYS; day += 1) {
      const sample: number[] = [];
      let riskExcluded = 0;
      for (let w = Math.max(0, day - WINDOW_DAYS + 1); w <= day; w += 1) {
        for (const t of byDate.get(dateFor(w)) ?? []) {
          if (
            t.condition !== seg.condition ||
            (seg.packaging !== "any" && t.packaging !== seg.packaging)
          )
            continue;
          if (riskByListing.get(t.listingId)?.level === "danger") riskExcluded += 1;
          else sample.push(t.priceJpy);
        }
      }
      const raw = median(sample);
      const kept = sample.filter((v) => Math.abs(v / raw - 1) < OUTLIER_BAND);
      if (kept.length > 0) carry = yen(median(kept));
      values.push({
        segmentId: seg.id,
        date: dateFor(day),
        valueJpy: carry,
        sampleCount: kept.length,
        outlierCount: sample.length - kept.length,
        provisional: kept.length < MIN_SAMPLES,
        riskExcludedCount: riskExcluded,
      });
    }
  }

  return { listings, observations, transactions, segments, values, riskScores, riskByListing };
}

type Tables = ReturnType<typeof buildTables>;
const TABLES_BY_SKU = new Map<string, Tables>();

function tables(skuId: string): Tables {
  const sku = spec(skuId);
  let t = TABLES_BY_SKU.get(sku.id);
  if (!t) {
    t = buildTables(sku);
    TABLES_BY_SKU.set(sku.id, t);
  }
  return t;
}

// ----------------------------------------------------------------- queries

function indexSeries(
  skuId: string,
  condition: Condition,
  packaging: PackagingFilter,
): readonly IndexValue[] {
  const id = segmentId(skuId, condition, packaging);
  return tables(skuId).values.filter((v) => v.segmentId === id && v.valueJpy > 0);
}

export interface Quote {
  readonly condition: Condition;
  readonly packaging: PackagingFilter;
  readonly value: number;
  readonly changePct: number;
  readonly sampleCount: number;
  readonly outlierCount: number;
  readonly provisional: boolean;
  readonly riskExcludedCount: number;
  readonly series: readonly IndexValue[];
}

export function quote(skuId: string, condition: Condition, packaging: PackagingFilter): Quote {
  const series = indexSeries(skuId, condition, packaging);
  const last = series[series.length - 1];
  const prev = series[series.length - 2];
  const value = last?.valueJpy ?? 0;
  return {
    condition,
    packaging,
    value,
    changePct: prev && prev.valueJpy > 0 ? (value / prev.valueJpy - 1) * 100 : 0,
    sampleCount: last?.sampleCount ?? 0,
    outlierCount: last?.outlierCount ?? 0,
    provisional: last?.provisional ?? true,
    riskExcludedCount: last?.riskExcludedCount ?? 0,
    series,
  };
}

function matches(
  row: { condition: Condition; packaging: Packaging },
  condition: Condition,
  packaging: PackagingFilter,
) {
  return row.condition === condition && (packaging === "any" || row.packaging === packaging);
}

export function sourceName(id: SourceId): string {
  return SOURCES.find((s) => s.id === id)?.name ?? id;
}

export type WithRisk<T> = T & { readonly risk: ListingRiskScore | undefined };

export function activeListings(
  skuId: string,
  condition: Condition,
  packaging: PackagingFilter,
): readonly WithRisk<Listing>[] {
  const t = tables(skuId);
  return t.listings
    .filter((l) => l.status === "active" && matches(l, condition, packaging))
    .toSorted((a, b) => a.priceJpy - b.priceJpy)
    .map((l) => ({ ...l, risk: t.riskByListing.get(l.id) }));
}

export function recentTransactions(
  skuId: string,
  condition: Condition,
  packaging: PackagingFilter,
  limit: number,
): readonly WithRisk<Transaction & { title: string }>[] {
  const t = tables(skuId);
  const titles = new Map(t.listings.map((l) => [l.id, l.title]));
  return t.transactions
    .filter((x) => matches(x, condition, packaging))
    .toSorted((a, b) => b.closedAt.localeCompare(a.closedAt) || b.id.localeCompare(a.id))
    .slice(0, limit)
    .map((x) => ({
      ...x,
      title: titles.get(x.listingId) ?? "",
      risk: t.riskByListing.get(x.listingId),
    }));
}

/** Amazon list price per day (lowest offer) for a condition. */
export function amazonSeries(
  skuId: string,
  condition: Condition,
  packaging: PackagingFilter,
): readonly { date: string; priceJpy: number }[] {
  const t = tables(skuId);
  const pageIds = new Set(
    t.listings
      .filter((l) => l.sourceId === "amazon" && matches(l, condition, packaging))
      .map((l) => l.id),
  );
  if (pageIds.size === 0) return [];
  const byDate = new Map<string, number>();
  for (const o of t.observations) {
    if (!pageIds.has(o.listingId)) continue;
    const cur = byDate.get(o.observedAt);
    byDate.set(o.observedAt, cur === undefined ? o.priceJpy : Math.min(cur, o.priceJpy));
  }
  return [...byDate.entries()]
    .map(([date, priceJpy]) => ({ date, priceJpy }))
    .toSorted((a, b) => a.date.localeCompare(b.date));
}

export interface SourceStat {
  readonly source: Source;
  readonly label: string;
  readonly priceJpy: number | null;
  readonly sampleCount: number;
  readonly changePct: number | null;
}

/** Same condition, per source: 7-day median closed price, or Amazon's lowest list price. */
export function sourceComparison(
  skuId: string,
  condition: Condition,
  packaging: PackagingFilter,
): readonly SourceStat[] {
  const T = tables(skuId);
  const from = dateFor(HISTORY_DAYS - WINDOW_DAYS);
  const prevFrom = dateFor(HISTORY_DAYS - 2 * WINDOW_DAYS);
  return SOURCES.map((source) => {
    if (source.id === "amazon") {
      const series = amazonSeries(skuId, condition, packaging);
      const last = series[series.length - 1];
      const weekAgo = series[series.length - 1 - WINDOW_DAYS];
      return {
        source,
        label:
          condition === "new"
            ? "Lowest new listing price"
            : condition === "junk"
              ? "No for-parts listings"
              : "Lowest used listing price",
        priceJpy: last?.priceJpy ?? null,
        sampleCount: T.listings.filter(
          (l) => l.sourceId === "amazon" && matches(l, condition, packaging),
        ).length,
        changePct: last && weekAgo ? (last.priceJpy / weekAgo.priceJpy - 1) * 100 : null,
      };
    }
    const rows = T.transactions.filter(
      (t) =>
        t.sourceId === source.id &&
        matches(t, condition, packaging) &&
        T.riskByListing.get(t.listingId)?.level !== "danger",
    );
    const cur = rows.filter((t) => t.closedAt >= from).map((t) => t.priceJpy);
    const prev = rows
      .filter((t) => t.closedAt >= prevFrom && t.closedAt < from)
      .map((t) => t.priceJpy);
    const trim = (xs: number[]) => {
      const raw = median(xs);
      return xs.filter((v) => Math.abs(v / raw - 1) < OUTLIER_BAND);
    };
    const curKept = trim(cur);
    const prevKept = trim(prev);
    const curMed = curKept.length > 0 ? yen(median(curKept)) : null;
    const prevMed = prevKept.length > 0 ? median(prevKept) : null;
    return {
      source,
      label: source.id === "mercari" ? "Sold price · 7-day median" : "Winning bid · 7-day median",
      priceJpy: curMed,
      sampleCount: curKept.length,
      changePct: curMed !== null && prevMed !== null ? (curMed / prevMed - 1) * 100 : null,
    };
  });
}

export function tableCounts(): readonly { table: string; rows: number }[] {
  const all = SKU_SPECS.map((s) => tables(s.id));
  const sum = (f: (t: Tables) => number) => all.reduce((n, t) => n + f(t), 0);
  return [
    { table: "sources", rows: SOURCES.length },
    { table: "skus", rows: SKUS.length },
    { table: "sellers", rows: SELLERS.length },
    { table: "listings", rows: sum((t) => t.listings.length) },
    { table: "price_observations", rows: sum((t) => t.observations.length) },
    { table: "transactions", rows: sum((t) => t.transactions.length) },
    { table: "index_segments", rows: sum((t) => t.segments.length) },
    { table: "index_values", rows: sum((t) => t.values.length) },
    { table: "listing_risk_scores", rows: sum((t) => t.riskScores.length) },
  ];
}

function quantile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const a = sorted[lo] ?? 0;
  const b = sorted[hi] ?? a;
  return a + (b - a) * (pos - lo);
}

export interface PriceBand {
  readonly low: number; // 25th percentile
  readonly median: number;
  readonly high: number; // 75th percentile
  readonly min: number;
  readonly max: number;
  readonly count: number;
}

/** Spread of the deals behind today's index (same exclusions as the index). */
export function priceBand(
  skuId: string,
  condition: Condition,
  packaging: PackagingFilter,
): PriceBand {
  const t = tables(skuId);
  const from = dateFor(HISTORY_DAYS - WINDOW_DAYS);
  const prices = t.transactions
    .filter(
      (x) =>
        x.closedAt >= from &&
        matches(x, condition, packaging) &&
        t.riskByListing.get(x.listingId)?.level !== "danger",
    )
    .map((x) => x.priceJpy);
  const raw = median(prices);
  const kept = prices.filter((v) => Math.abs(v / raw - 1) < OUTLIER_BAND).toSorted((a, b) => a - b);
  return {
    low: yen(quantile(kept, 0.25)),
    median: yen(quantile(kept, 0.5)),
    high: yen(quantile(kept, 0.75)),
    min: kept[0] ?? 0,
    max: kept[kept.length - 1] ?? 0,
    count: kept.length,
  };
}
