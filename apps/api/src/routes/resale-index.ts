import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import {
  RESALE_CONDITIONS,
  RESALE_SKU_IDS,
  resaleRiskLevel,
  type IsoDate,
  type ResaleListing,
  type ResaleTransaction,
} from "@c0mpiled/domain";
import type { ResaleRepository } from "../db/types.js";

const RANGE_DAYS = { "1W": 7, "1M": 30, "3M": 90, ALL: 180 } as const;
const THREE_MONTH_DAYS = 90;
const WINDOW_DAYS = 7;
const OUTLIER_BAND = 0.5;
const MIN_SAMPLES = 5;
const DAY_MS = 86_400_000;

const querySchema = z.object({
  sku: z.enum(RESALE_SKU_IDS),
  condition: z.enum(RESALE_CONDITIONS).default("used"),
  range: z.enum(["1W", "1M", "3M", "ALL"]).default("3M"),
});

export interface ResaleIndexRouteDeps {
  readonly resaleRepo?: ResaleRepository;
}

function dayNumber(date: IsoDate): number {
  return Date.parse(`${date}T00:00:00Z`) / DAY_MS;
}

function quantile(sorted: readonly number[], p: number): number {
  const pos = (sorted.length - 1) * p;
  const lo = sorted[Math.floor(pos)] ?? 0;
  const hi = sorted[Math.ceil(pos)] ?? lo;
  return Math.round(lo + (hi - lo) * (pos - Math.floor(pos)));
}

function change(current: number | null, base: number | null) {
  if (current === null || base === null || base === 0) return { jpy: null, ratio: null };
  return { jpy: current - base, ratio: (current - base) / base };
}

function trailingBand(
  transactions: readonly ResaleTransaction[],
  riskScores: ReadonlyMap<string, number>,
  asOf: IsoDate,
) {
  const end = dayNumber(asOf);
  const safe = transactions
    .filter((t) => {
      const day = dayNumber(t.closedAt);
      return day <= end && day > end - WINDOW_DAYS && t.priceJpy > 0;
    })
    .filter((t) => resaleRiskLevel(riskScores.get(t.listingId) ?? 0) !== "danger")
    .map((t) => t.priceJpy)
    .toSorted((a, b) => a - b);
  if (safe.length === 0) return null;
  const rawMedian = quantile(safe, 0.5);
  const kept = safe.filter((p) => Math.abs(p - rawMedian) / rawMedian < OUTLIER_BAND);
  const min = kept[0];
  const max = kept.at(-1);
  if (min === undefined || max === undefined) return null;
  return {
    min,
    low: quantile(kept, 0.25),
    median: quantile(kept, 0.5),
    high: quantile(kept, 0.75),
    max,
  };
}

function amazonNewByDate(listings: readonly ResaleListing[]): ReadonlyMap<IsoDate, number> {
  const byDate = new Map<IsoDate, number>();
  for (const l of listings) {
    if (l.condition !== "new" || l.priceJpy <= 0) continue;
    const prev = byDate.get(l.listedAt);
    byDate.set(l.listedAt, prev === undefined ? l.priceJpy : Math.min(prev, l.priceJpy));
  }
  return byDate;
}

export function createResaleIndexRoute({ resaleRepo }: ResaleIndexRouteDeps) {
  return new Hono().get("/", zValidator("query", querySchema), async (c) => {
    const { sku, condition, range } = c.req.valid("query");
    const [values, transactions, riskScores, amazonListings] = resaleRepo
      ? await Promise.all([
          resaleRepo.listIndexValues(sku, condition),
          resaleRepo.listTransactions(sku, condition),
          resaleRepo.listRiskScores(),
          resaleRepo.listAmazonListings(sku),
        ])
      : [[], [], [], []];

    const latest = values.at(-1) ?? null;
    const asOfDate = latest?.date ?? null;
    const asOfDay = asOfDate === null ? 0 : dayNumber(asOfDate);

    const amazonByDate = amazonNewByDate(amazonListings);
    let lastAmazon: number | null = null;
    const amazonForDate = new Map<IsoDate, number | null>();
    for (const date of [
      ...new Set([...amazonByDate.keys(), ...values.map((v) => v.date)]),
    ].toSorted()) {
      lastAmazon = amazonByDate.get(date) ?? lastAmazon;
      amazonForDate.set(date, lastAmazon);
    }

    const valueJpy = latest?.valueJpy ?? null;
    const amazonNewPriceJpy = asOfDate === null ? null : (amazonForDate.get(asOfDate) ?? null);
    const threeMonthBase =
      values.findLast(
        (v) => v.valueJpy !== null && dayNumber(v.date) <= asOfDay - THREE_MONTH_DAYS,
      ) ?? null;
    const day = change(valueJpy, values.at(-2)?.valueJpy ?? null);
    const threeMonth = change(valueJpy, threeMonthBase?.valueJpy ?? null);
    const vsAmazon = change(valueJpy, amazonNewPriceJpy);
    const sampleCount = latest?.sampleCount ?? 0;

    return c.json({
      sku,
      condition,
      range,
      asOfDate,
      quote: {
        valueJpy,
        dayChangeJpy: day.jpy,
        dayChangeRatio: day.ratio,
        threeMonthChangeJpy: threeMonth.jpy,
        threeMonthChangeRatio: threeMonth.ratio,
        amazonNewPriceJpy,
        amazonNewDiffJpy: vsAmazon.jpy,
        amazonNewDiffRatio: vsAmazon.ratio,
        sampleCount,
        outlierCount: latest?.outlierCount ?? 0,
        riskExcludedCount: latest?.riskExcludedCount ?? 0,
        provisional: sampleCount < MIN_SAMPLES,
        carriedForward: latest?.carriedForward ?? false,
      },
      band:
        asOfDate === null
          ? null
          : trailingBand(
              transactions,
              new Map(riskScores.map((r) => [r.listingId, r.score])),
              asOfDate,
            ),
      series: values
        .filter((v) => dayNumber(v.date) > asOfDay - RANGE_DAYS[range])
        .map((v) => ({
          date: v.date,
          valueJpy: v.valueJpy,
          amazonNewPriceJpy: amazonForDate.get(v.date) ?? null,
          sampleCount: v.sampleCount,
          provisional: v.sampleCount < MIN_SAMPLES,
          carriedForward: v.carriedForward,
        })),
    });
  });
}
