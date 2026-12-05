import {
  RESALE_SKU_IDS,
  type IsoDate,
  type ResaleListing,
  type ResaleParseResult,
  type ResaleRiskInput,
  type ResaleSeller,
  type ResaleSkuId,
  type ResaleTransaction,
} from "@c0mpiled/domain";

const DAY_MS = 86_400_000;
const HIGH_VALUE_JPY = 1_000_000;
const DANGER_TRANSACTION_EVERY_DAYS = 6;

/** Reference used-market prices the risky scenarios are priced against. */
export const RESALE_RISK_REFERENCE_USED_JPY: Readonly<Record<ResaleSkuId, number>> = {
  rtx4090: 280_000,
  b300: 7_800_000,
  b200: 6_200_000,
  h200: 4_800_000,
  h100: 3_600_000,
  a100: 1_300_000,
  rtxpro6000: 1_250_000,
};

const SKU_TITLES: Readonly<Record<ResaleSkuId, string>> = {
  rtx4090: "NVIDIA GeForce RTX 4090 24GB",
  b300: "NVIDIA B300 288GB",
  b200: "NVIDIA B200 192GB",
  h200: "NVIDIA H200 141GB",
  h100: "NVIDIA H100 80GB PCIe",
  a100: "NVIDIA A100 80GB PCIe",
  rtxpro6000: "NVIDIA RTX PRO 6000 Blackwell 96GB",
};

const DANGER_TRANSACTION_DESCRIPTION = "即決歓迎。詳細はLINEで連絡ください。";

export interface ResaleRiskScenarioOptions {
  readonly asOf: IsoDate;
  /** Length of the closed-transaction window ending on `asOf` (inclusive). */
  readonly days?: number;
  readonly seed?: number;
  readonly marketPriceJpy?: Partial<Record<ResaleSkuId, number>>;
}

function addDays(date: IsoDate, days: number): IsoDate {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

function hashSeed(text: string, seed: number): number {
  let h = seed >>> 0;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return h;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * Deterministic fraud/caution scenarios for every GPU (`used`): a LINE-lure
 * listing at ~45% of market, a reused-photo bank-transfer listing, a caution
 * listing, an H100 multi-unit seller, and one danger-scored closed transaction
 * every 6 days.
 */
export function generateResaleRiskScenarios(options: ResaleRiskScenarioOptions): ResaleParseResult {
  const { asOf, days = 30, seed = 16 } = options;
  const sellers: ResaleSeller[] = [];
  const listings: ResaleListing[] = [];
  const transactions: ResaleTransaction[] = [];

  for (const skuId of RESALE_SKU_IDS) {
    const rand = mulberry32(hashSeed(skuId, seed));
    const market = options.marketPriceJpy?.[skuId] ?? RESALE_RISK_REFERENCE_USED_JPY[skuId];
    const price = (ratio: number, jitter: number) =>
      Math.round((market * (ratio + (rand() * 2 - 1) * jitter)) / 1000) * 1000;
    const title = `${SKU_TITLES[skuId]} 中古`;
    const listing = (
      fields: Pick<ResaleListing, "listingId" | "sellerId" | "description" | "priceJpy"> &
        Partial<ResaleListing>,
    ): ResaleListing => ({
      sourceId: "mercari",
      skuId,
      condition: "used",
      title,
      imageFingerprint: `img-${fields.listingId}`,
      status: "active",
      listedAt: asOf,
      priceKind: "ask",
      ...fields,
    });

    sellers.push(
      {
        sellerId: `risk-${skuId}-line`,
        sourceId: "mercari",
        reviewCount: 0,
        registeredAt: addDays(asOf, -7),
        badRatingRate: 0,
      },
      {
        sellerId: `risk-${skuId}-photo-owner`,
        sourceId: "mercari",
        reviewCount: 214,
        registeredAt: addDays(asOf, -1200),
        badRatingRate: 0.01,
      },
      {
        sellerId: `risk-${skuId}-photo-thief`,
        sourceId: "mercari",
        reviewCount: 3,
        registeredAt: addDays(asOf, -21),
        badRatingRate: 0,
      },
      {
        sellerId: `risk-${skuId}-caution`,
        sourceId: "mercari",
        reviewCount: 4,
        registeredAt: addDays(asOf, -25),
        badRatingRate: 0,
      },
    );

    const sharedPhoto = `img-risk-${skuId}-shared`;
    listings.push(
      listing({
        listingId: `risk-${skuId}-line`,
        sellerId: `risk-${skuId}-line`,
        description: `${title}。動作確認済み。値引き相談はLINEで連絡ください。`,
        priceJpy: price(0.45, 0.02),
      }),
      listing({
        listingId: `risk-${skuId}-photo-owner`,
        sellerId: `risk-${skuId}-photo-owner`,
        description: `${title}。データセンター撤去品。動作確認済み、付属品あり。`,
        imageFingerprint: sharedPhoto,
        listedAt: addDays(asOf, -5),
        priceJpy: price(1, 0.03),
      }),
      listing({
        listingId: `risk-${skuId}-photo-thief`,
        sellerId: `risk-${skuId}-photo-thief`,
        description: `${title}。銀行振込なら値引きします。即日発送。`,
        imageFingerprint: sharedPhoto,
        priceJpy: price(0.9, 0.03),
      }),
      listing({
        listingId: `risk-${skuId}-caution`,
        sellerId: `risk-${skuId}-caution`,
        description: `${title}。使用期間半年。動作に問題ありません。`,
        listedAt: addDays(asOf, -2),
        priceJpy: price(0.7, 0.02),
      }),
    );

    if (skuId === "h100") {
      sellers.push({
        sellerId: "risk-h100-bulk",
        sourceId: "mercari",
        reviewCount: 0,
        registeredAt: addDays(asOf, -400),
        badRatingRate: 0,
      });
      for (let unit = 1; unit <= 3; unit++) {
        listings.push(
          listing({
            listingId: `risk-h100-bulk-${unit}`,
            sellerId: "risk-h100-bulk",
            description: `サーバー撤去品 ${unit}/3 台目。まとめ買い歓迎。`,
            listedAt: addDays(asOf, -unit),
            priceJpy: Math.max(HIGH_VALUE_JPY, price(0.92, 0.02)),
          }),
        );
      }
    }

    for (let offset = days - 1; offset >= 0; offset -= DANGER_TRANSACTION_EVERY_DAYS) {
      const closedAt = addDays(asOf, -offset);
      const id = `risk-${skuId}-tx-${closedAt}`;
      const sourceId =
        Math.floor(offset / DANGER_TRANSACTION_EVERY_DAYS) % 2 === 0 ? "mercari" : "yahoo_auctions";
      const priceJpy = price(0.85, 0.05);
      sellers.push({
        sellerId: id,
        sourceId,
        reviewCount: 0,
        registeredAt: addDays(closedAt, -3),
        badRatingRate: 0,
      });
      listings.push(
        listing({
          listingId: id,
          sellerId: id,
          sourceId,
          description: DANGER_TRANSACTION_DESCRIPTION,
          status: sourceId === "mercari" ? "sold" : "ended",
          listedAt: addDays(closedAt, -1),
          priceJpy,
          priceKind: sourceId === "mercari" ? "ask" : "current_bid",
        }),
      );
      transactions.push({
        transactionId: id,
        listingId: id,
        sourceId,
        skuId,
        condition: "used",
        closedAt,
        priceJpy,
      });
    }
  }

  return { sellers, listings, transactions };
}

/** Builds the `rules-v1` scorer input for `listing` from the surrounding dataset. */
export function deriveResaleRiskInput(
  listing: ResaleListing,
  data: ResaleParseResult,
  marketPriceJpy: number,
): ResaleRiskInput {
  const seller = data.sellers.find((s) => s.sellerId === listing.sellerId);
  const others = data.listings.filter((l) => l.sellerId !== listing.sellerId);
  return {
    priceJpy: listing.priceJpy,
    marketPriceJpy,
    seller: {
      reviewCount: seller?.reviewCount ?? 0,
      accountAgeDays: seller ? Math.max(0, daysBetween(seller.registeredAt, listing.listedAt)) : 0,
      badRatingRate: seller?.badRatingRate ?? 0,
    },
    sellerActiveUnits: data.listings.filter(
      (l) =>
        l.sellerId === listing.sellerId &&
        l.priceJpy >= HIGH_VALUE_JPY &&
        (l.status === "active" || l.listingId === listing.listingId),
    ).length,
    imageReused: others.some((l) => l.imageFingerprint === listing.imageFingerprint),
    description: listing.description,
    descriptionDuplicated: others.some((l) => l.description === listing.description),
  };
}
