import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import {
  RESALE_CONDITIONS,
  RESALE_SKU_IDS,
  resaleAmazonNewPriceJpy,
  type IsoDate,
  type ResaleIndexValue,
} from "@c0mpiled/domain";
import type { ResaleRepository } from "../db/types.js";
import { resaleAsOfDate, riskByListing, summarizeSafeWindow } from "./resale-shared.js";

const RANGE_DAYS = { "1W": 7, "1M": 30, "3M": 90, ALL: 180 } as const;
const THREE_MONTH_DAYS = 90;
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

function change(current: number | null, base: number | null) {
  if (current === null || base === null || base === 0) return { jpy: null, ratio: null };
  return { jpy: current - base, ratio: (current - base) / base };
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

    const latest: ResaleIndexValue | undefined = values.at(-1);
    const asOfDate = resaleAsOfDate(latest);
    const asOfDay = asOfDate === null ? 0 : dayNumber(asOfDate);
    const valueJpy = latest?.valueJpy ?? null;
    const publishedBand = valueJpy === null ? null : (latest?.band ?? null);
    const amazonNewPriceJpy =
      asOfDate === null ? null : resaleAmazonNewPriceJpy(amazonListings, asOfDate);
    const threeMonthBase =
      values.findLast(
        (v) => v.valueJpy !== null && dayNumber(v.date) <= asOfDay - THREE_MONTH_DAYS,
      ) ?? null;
    const day = change(valueJpy, values.at(-2)?.valueJpy ?? null);
    const threeMonth = change(valueJpy, threeMonthBase?.valueJpy ?? null);
    const vsAmazon = change(valueJpy, amazonNewPriceJpy);
    const stats =
      asOfDate === null || publishedBand === null
        ? null
        : summarizeSafeWindow(
            { skuId: sku, condition },
            asOfDate,
            transactions,
            riskByListing(riskScores),
          );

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
        sampleCount: latest?.sampleCount ?? 0,
        outlierCount: latest?.outlierCount ?? 0,
        riskExcludedCount: latest?.riskExcludedCount ?? 0,
        provisional: latest?.provisional ?? true,
        carriedForward: latest?.carriedForward ?? false,
      },
      band:
        valueJpy === null || publishedBand === null || stats === null
          ? null
          : {
              min: stats.minJpy,
              low: publishedBand.q1Jpy,
              median: valueJpy,
              high: publishedBand.q3Jpy,
              max: stats.maxJpy,
            },
      series: values
        .filter((v) => dayNumber(v.date) > asOfDay - RANGE_DAYS[range])
        .map((v) => ({
          date: v.date,
          valueJpy: v.valueJpy,
          amazonNewPriceJpy: resaleAmazonNewPriceJpy(amazonListings, v.date),
          sampleCount: v.sampleCount,
          provisional: v.provisional,
          carriedForward: v.carriedForward,
        })),
    });
  });
}
