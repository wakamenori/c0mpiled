import {
  RESALE_CONDITIONS,
  RESALE_SKU_IDS,
  type IsoDate,
  type ResaleCondition,
  type ResaleListing,
  type ResaleParseResult,
  type ResaleSeller,
  type ResaleSkuId,
  type ResaleSourceId,
  type ResaleTransaction,
  type ResaleTransactionSourceId,
} from "@c0mpiled/domain";

export const SEED_BASE_HISTORY_DAYS = 180;
const DAY_MS = 86_400_000;
const SELLERS_PER_SOURCE = 16;
const ACTIVE_LISTINGS_PER_SOURCE = 3;

interface SkuProfile {
  readonly name: string;
  /** Fair used price on the as-of date (JPY). Fictional. */
  readonly usedJpy: number;
  /** New price premium over used. */
  readonly newPremium: number;
  /** Total drift of the fair price over the history window (e.g. -0.1 = 10% cheaper today). */
  readonly drift: number;
  /** Expected closed deals per day across Mercari + Yahoo! Auctions. */
  readonly dailyDeals: Readonly<Record<ResaleCondition, number>>;
}

const SKU_PROFILES: Readonly<Record<ResaleSkuId, SkuProfile>> = {
  rtx4090: {
    name: "NVIDIA GeForce RTX 4090 24GB",
    usedJpy: 298_000,
    newPremium: 1.12,
    drift: -0.08,
    dailyDeals: { new: 2.5, used: 6 },
  },
  rtxpro6000: {
    name: "NVIDIA RTX PRO 6000 Blackwell 96GB",
    usedJpy: 1_380_000,
    newPremium: 1.1,
    drift: 0.04,
    dailyDeals: { new: 1.2, used: 1.5 },
  },
  a100: {
    name: "NVIDIA A100 80GB PCIe",
    usedJpy: 1_450_000,
    newPremium: 1.2,
    drift: -0.15,
    dailyDeals: { new: 0.8, used: 2 },
  },
  h100: {
    name: "NVIDIA H100 80GB PCIe",
    usedJpy: 4_300_000,
    newPremium: 1.15,
    drift: -0.1,
    dailyDeals: { new: 1, used: 1.8 },
  },
  h200: {
    name: "NVIDIA H200 141GB NVL",
    usedJpy: 5_600_000,
    newPremium: 1.12,
    drift: 0.02,
    dailyDeals: { new: 0.9, used: 1 },
  },
  b200: {
    name: "NVIDIA B200 192GB",
    usedJpy: 7_200_000,
    newPremium: 1.1,
    drift: 0.06,
    dailyDeals: { new: 0.8, used: 0.7 },
  },
  b300: {
    name: "NVIDIA B300 288GB",
    usedJpy: 8_800_000,
    newPremium: 1.08,
    drift: 0.12,
    dailyDeals: { new: 0.5, used: 0.4 },
  },
};

const TRANSACTION_SOURCES: readonly ResaleTransactionSourceId[] = ["mercari", "yahoo_auctions"];

const DESCRIPTIONS: Readonly<Record<ResaleCondition, readonly string[]>> = {
  new: [
    "新品未開封です。国内正規品、保証書付き。",
    "未使用品。購入後開封のみ、付属品完備。",
    "新品・メーカー保証残あり。丁寧に梱包して発送します。",
  ],
  used: [
    "動作確認済みの中古品です。箱・付属品あり。",
    "個人で使用していました。目立つ傷なし、動作良好。",
    "検証用に短期間使用。ベンチマーク完走確認済み。",
    "中古品。冷却ファン清掃済み、元箱付き。",
  ],
};

type Rng = () => number;

function mulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function gaussian(rng: Rng): number {
  const u = Math.max(rng(), Number.EPSILON);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

function randInt(rng: Rng, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function pick<T>(rng: Rng, items: readonly T[]): T {
  const item = items[Math.floor(rng() * items.length)];
  if (item === undefined) throw new Error("pick from empty list");
  return item;
}

function roundYen(value: number): number {
  return Math.max(100, Math.round(value / 100) * 100);
}

function addDays(date: IsoDate, days: number): IsoDate {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function fingerprint(rng: Rng): string {
  return Array.from({ length: 4 }, () =>
    Math.floor(rng() * 0x10000)
      .toString(16)
      .padStart(4, "0"),
  ).join("");
}

function generateSellers(rng: Rng, asOf: IsoDate): Record<ResaleSourceId, ResaleSeller[]> {
  const healthy = (sourceId: ResaleTransactionSourceId, i: number): ResaleSeller => ({
    sellerId: `${sourceId}-seller-${String(i + 1).padStart(2, "0")}`,
    sourceId,
    reviewCount: randInt(rng, 20, 900),
    registeredAt: addDays(asOf, -randInt(rng, 90, 2_400)),
    badRatingRate: Math.round(rng() * 0.03 * 1000) / 1000,
  });
  return {
    mercari: Array.from({ length: SELLERS_PER_SOURCE }, (_, i) => healthy("mercari", i)),
    yahoo_auctions: Array.from({ length: SELLERS_PER_SOURCE }, (_, i) =>
      healthy("yahoo_auctions", i),
    ),
    amazon: [
      {
        sellerId: "amazon-jp",
        sourceId: "amazon",
        reviewCount: 250_000,
        registeredAt: "2000-11-01",
        badRatingRate: 0.01,
      },
    ],
  };
}

/** Fair price path ending at `todayJpy`, with drift, a slow seasonal wave and a mild random walk. */
function fairPricePath(rng: Rng, todayJpy: number, drift: number, days: number): number[] {
  const phase = rng() * 2 * Math.PI;
  const walk: number[] = [];
  let level = 0;
  for (let d = 0; d < days; d++) {
    level = level * 0.97 + gaussian(rng) * 0.006;
    walk.push(level);
  }
  const last = days - 1;
  const lastWalk = walk[last] ?? 0;
  return walk.map((w, d) => {
    const trend = Math.exp(-drift * ((last - d) / last));
    const wave =
      0.025 *
      (Math.sin((2 * Math.PI * d) / 45 + phase) - Math.sin((2 * Math.PI * last) / 45 + phase));
    return todayJpy * trend * (1 + wave + w - lastWalk);
  });
}

function dealsOnDay(rng: Rng, rate: number): number {
  const base = Math.floor(rate);
  return base + (rng() < rate - base ? 1 : 0);
}

/**
 * Deterministic 180-day synthetic baseline for all 7 GPUs × New/Used:
 * Mercari sold + active listings, Yahoo! Auctions winning bids + active listings,
 * and daily Amazon new retail list prices. Every seller has a healthy track record.
 */
export function generateResaleSeedBase(asOf: IsoDate, seed = 20_261_205): ResaleParseResult {
  const rng = mulberry32(seed);
  const sellersBySource = generateSellers(rng, asOf);
  const startDate = addDays(asOf, -(SEED_BASE_HISTORY_DAYS - 1));
  const listings: ResaleListing[] = [];
  const transactions: ResaleTransaction[] = [];

  for (const skuId of RESALE_SKU_IDS) {
    const profile = SKU_PROFILES[skuId];
    for (const condition of RESALE_CONDITIONS) {
      const todayJpy = profile.usedJpy * (condition === "new" ? profile.newPremium : 1);
      const path = fairPricePath(rng, todayJpy, profile.drift, SEED_BASE_HISTORY_DAYS);
      const title = `${profile.name} ${condition === "new" ? "新品" : "中古"}`;
      const spread = condition === "new" ? 0.035 : 0.06;
      let serial = 0;

      const listing = (
        sourceId: ResaleTransactionSourceId,
        status: ResaleListing["status"],
        listedAt: IsoDate,
        priceJpy: number,
      ): ResaleListing => {
        serial += 1;
        return {
          listingId: `${sourceId}-${skuId}-${condition}-${String(serial).padStart(4, "0")}`,
          sourceId,
          sellerId: pick(rng, sellersBySource[sourceId]).sellerId,
          skuId,
          condition,
          title,
          description: pick(rng, DESCRIPTIONS[condition]),
          imageFingerprint: fingerprint(rng),
          status,
          listedAt,
          priceJpy,
          priceKind: sourceId === "yahoo_auctions" ? "current_bid" : "ask",
        };
      };

      path.forEach((fairJpy, day) => {
        const closedAt = addDays(startDate, day);
        const count = dealsOnDay(rng, profile.dailyDeals[condition]);
        for (let i = 0; i < count; i++) {
          const sourceId = pick(rng, TRANSACTION_SOURCES);
          const discount = sourceId === "yahoo_auctions" ? 0.98 : 1;
          const priceJpy = roundYen(fairJpy * discount * (1 + gaussian(rng) * spread));
          const sold = listing(
            sourceId,
            sourceId === "mercari" ? "sold" : "ended",
            addDays(closedAt, -randInt(rng, 1, 14)),
            priceJpy,
          );
          listings.push(sold);
          transactions.push({
            transactionId: `tx-${sold.listingId}`,
            listingId: sold.listingId,
            sourceId,
            skuId,
            condition,
            closedAt,
            priceJpy,
          });
        }
      });

      const currentJpy = path[path.length - 1] ?? todayJpy;
      for (const sourceId of TRANSACTION_SOURCES) {
        for (let i = 0; i < ACTIVE_LISTINGS_PER_SOURCE; i++) {
          const markup = sourceId === "yahoo_auctions" ? 0.9 + rng() * 0.08 : 1.02 + rng() * 0.1;
          listings.push(
            listing(
              sourceId,
              "active",
              addDays(asOf, -randInt(rng, 0, 10)),
              roundYen(currentJpy * markup),
            ),
          );
        }
      }

      if (condition === "new") {
        path.forEach((fairJpy, day) => {
          const date = addDays(startDate, day);
          listings.push({
            listingId: `amazon-${skuId}-new-${date}`,
            sourceId: "amazon",
            sellerId: "amazon-jp",
            skuId,
            condition: "new",
            title: `${profile.name} 国内正規品`,
            description: "Amazon.co.jp 販売・発送。メーカー保証付き。",
            imageFingerprint: `amazon-${skuId}`,
            status: date === asOf ? "active" : "ended",
            listedAt: date,
            priceJpy: roundYen(fairJpy * (1.06 + gaussian(rng) * 0.008)),
            priceKind: "list_price",
          });
        });
      }
    }
  }

  return {
    sellers: Object.values(sellersBySource).flat(),
    listings,
    transactions,
  };
}
