/**
 * Suspicious listing / seller detection (rule-based, v1).
 *
 * Five signals, each with a capped weight; the sum (max 100) is the risk score.
 *   0-30  ok       OK
 *   31-60 caution  Caution
 *   61+   danger   High risk (excluded from the price index)
 *
 * Pure functions only, so the rules can later be replaced by a learned model
 * that returns the same RiskResult shape.
 */

const RULE_VERSION = "rules-v1";

export type RiskLevel = "ok" | "caution" | "danger";

export interface RiskInput {
  readonly priceJpy: number;
  /** Market reference (index / median of recent deals) for the same segment. */
  readonly marketPriceJpy: number;
  readonly seller: {
    readonly ratingCount: number;
    readonly accountAgeDays: number;
    /** 0..1 */
    readonly badRatingRate: number;
  };
  /** Active listings of high-value GPUs by the same seller, including this one. */
  readonly sellerHighValueListings: number;
  /** True when the same image fingerprint appears on another seller's listing. */
  readonly imageReused: boolean;
  readonly description: string;
  /** True when the same description text appears on another seller's listing. */
  readonly descriptionDuplicated: boolean;
}

interface RiskSignal {
  readonly id: "price" | "seller" | "pattern" | "image" | "text";
  readonly points: number;
  readonly reasons: readonly string[];
}

export interface RiskResult {
  readonly score: number;
  readonly level: RiskLevel;
  readonly signals: readonly RiskSignal[];
  /** One-line reason for the UI, e.g. "45% of market · account 7 days old · 0 reviews". */
  readonly reason: string;
  readonly ruleVersion: string;
}

const WEIGHTS = {
  price: { under60: 40, under75: 20 },
  seller: { cap: 35, noRatings: 20, fewRatings: 15, age7: 20, age30: 15, badRate: 15 },
  pattern: { many: 25, two: 10 },
  image: { reused: 25 },
  text: { cap: 30, offPlatform: 25, duplicated: 15 },
} as const;

const HIGH_VALUE_JPY = 1_000_000;

const OFF_PLATFORM: readonly { pattern: RegExp; reason: string }[] = [
  { pattern: /LINE|ライン|line\.me/i, reason: "asks to contact via LINE" },
  { pattern: /振込|振り込み|銀行|bank transfer/i, reason: "asks for bank transfer" },
  {
    pattern: /直接取引|外部で取引|メールで連絡|off-platform|contact by email/i,
    reason: "pushes an off-platform deal",
  },
];

export function levelFor(score: number): RiskLevel {
  if (score >= 61) return "danger";
  if (score >= 31) return "caution";
  return "ok";
}

export function scoreListing(input: RiskInput): RiskResult {
  const signals: RiskSignal[] = [];
  const ratio = input.marketPriceJpy > 0 ? input.priceJpy / input.marketPriceJpy : 1;
  const pctLabel = `${Math.round(ratio * 100)}% of market`;

  // 1. Price far below market.
  if (ratio < 0.6)
    signals.push({ id: "price", points: WEIGHTS.price.under60, reasons: [pctLabel] });
  else if (ratio < 0.75)
    signals.push({ id: "price", points: WEIGHTS.price.under75, reasons: [pctLabel] });

  // 2. Seller track record.
  const s = input.seller;
  const sellerReasons: string[] = [];
  let sellerPoints = 0;
  if (s.accountAgeDays <= 7) {
    sellerPoints += WEIGHTS.seller.age7;
    sellerReasons.push(`account ${s.accountAgeDays} days old`);
  } else if (s.accountAgeDays <= 30) {
    sellerPoints += WEIGHTS.seller.age30;
    sellerReasons.push(`account ${s.accountAgeDays} days old`);
  }
  if (s.ratingCount === 0) {
    sellerPoints += WEIGHTS.seller.noRatings;
    sellerReasons.push("0 reviews");
  } else if (s.ratingCount < 10) {
    sellerPoints += WEIGHTS.seller.fewRatings;
    sellerReasons.push(`${s.ratingCount} ${s.ratingCount === 1 ? "review" : "reviews"}`);
  }
  if (s.badRatingRate >= 0.1) {
    sellerPoints += WEIGHTS.seller.badRate;
    sellerReasons.push(`${Math.round(s.badRatingRate * 100)}% negative reviews`);
  }
  if (sellerPoints > 0) {
    signals.push({
      id: "seller",
      points: Math.min(WEIGHTS.seller.cap, sellerPoints),
      reasons: sellerReasons,
    });
  }

  // 3. New account listing several high-value GPUs.
  if (s.ratingCount < 10 && input.priceJpy >= HIGH_VALUE_JPY) {
    if (input.sellerHighValueListings >= 3) {
      signals.push({
        id: "pattern",
        points: WEIGHTS.pattern.many,
        reasons: [`${input.sellerHighValueListings} units listed with ${s.ratingCount} reviews`],
      });
    } else if (input.sellerHighValueListings === 2) {
      signals.push({
        id: "pattern",
        points: WEIGHTS.pattern.two,
        reasons: ["2 units listed with few reviews"],
      });
    }
  }

  // 4. Reused image.
  if (input.imageReused)
    signals.push({ id: "image", points: WEIGHTS.image.reused, reasons: ["reused photo"] });

  // 5. Description: off-platform contact / payment, or copied text.
  const textReasons: string[] = [];
  let textPoints = 0;
  const offPlatform = OFF_PLATFORM.filter((r) => r.pattern.test(input.description));
  if (offPlatform.length > 0) {
    textPoints += WEIGHTS.text.offPlatform;
    textReasons.push(...offPlatform.map((r) => r.reason));
  }
  if (input.descriptionDuplicated) {
    textPoints += WEIGHTS.text.duplicated;
    textReasons.push("same text as other listings");
  }
  if (textPoints > 0)
    signals.push({
      id: "text",
      points: Math.min(WEIGHTS.text.cap, textPoints),
      reasons: textReasons,
    });

  const score = Math.min(
    100,
    signals.reduce((sum, sig) => sum + sig.points, 0),
  );
  return {
    score,
    level: levelFor(score),
    signals,
    reason: signals.flatMap((sig) => sig.reasons).join(" · "),
    ruleVersion: RULE_VERSION,
  };
}

export const LEVEL_LABEL: Record<RiskLevel, string> = {
  ok: "OK",
  caution: "Caution",
  danger: "High risk",
};
