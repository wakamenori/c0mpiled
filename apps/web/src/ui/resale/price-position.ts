import { classifyResalePrice } from "@c0mpiled/domain";

/** Mirrors the strongest price signal of `rules-v1`: under 60% of market is a scam red flag. */
const TOO_LOW_RATIO = 0.6;
const SCALE_FLOOR_RATIO = 0.4;
const SCALE_CEIL_RATIO = 1.25;

export interface Market {
  /** 7-day median of valid sales. */
  readonly typical: number;
  /** 25th percentile of valid sales. */
  readonly low: number;
  /** 75th percentile of valid sales. */
  readonly high: number;
}

export type PricePosition = "too_low" | "good" | "fair" | "high";

export const POSITION_LABELS: Readonly<Record<PricePosition, string>> = {
  too_low: "Too low",
  good: "Good deal",
  fair: "Fair",
  high: "High",
};

export function pricePosition(price: number, market: Market): PricePosition {
  if (price < market.typical * TOO_LOW_RATIO) return "too_low";
  const position = classifyResalePrice(price, { q1Jpy: market.low, q3Jpy: market.high });
  return position === "cheap" ? "good" : position;
}

/** Zones of the price scale as [position, from%, to%] on a 0–100 axis. */
export function priceScale(market: Market) {
  const lo = market.typical * SCALE_FLOOR_RATIO;
  const hi = Math.max(market.typical * SCALE_CEIL_RATIO, market.high * 1.05);
  const at = (price: number) => Math.min(100, Math.max(0, ((price - lo) / (hi - lo)) * 100));
  const tooLow = at(market.typical * TOO_LOW_RATIO);
  const zones: readonly (readonly [PricePosition, number, number])[] = [
    ["too_low", 0, tooLow],
    ["good", tooLow, at(market.low)],
    ["fair", at(market.low), at(market.high)],
    ["high", at(market.high), 100],
  ];
  return { at, zones };
}
