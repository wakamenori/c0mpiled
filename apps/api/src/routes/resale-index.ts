import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { RESALE_CONDITIONS, RESALE_SKU_IDS } from "@c0mpiled/domain";
import type { ResaleRepository } from "../db/types.js";

const querySchema = z.object({
  sku: z.enum(RESALE_SKU_IDS),
  condition: z.enum(RESALE_CONDITIONS).default("used"),
  range: z.enum(["1W", "1M", "3M", "ALL"]).default("3M"),
});

export interface ResaleIndexRouteDeps {
  readonly resaleRepo?: ResaleRepository;
}

export function createResaleIndexRoute({ resaleRepo }: ResaleIndexRouteDeps) {
  return new Hono().get("/", zValidator("query", querySchema), async (c) => {
    const { sku, condition, range } = c.req.valid("query");
    const values = resaleRepo ? await resaleRepo.listIndexValues(sku, condition) : [];
    const latest = values.at(-1) ?? null;

    return c.json({
      sku,
      condition,
      range,
      asOfDate: latest?.date ?? null,
      quote: {
        valueJpy: latest?.valueJpy ?? null,
        dayChangeJpy: null as number | null,
        dayChangeRatio: null as number | null,
        threeMonthChangeJpy: null as number | null,
        threeMonthChangeRatio: null as number | null,
        amazonNewPriceJpy: null as number | null,
        sampleCount: latest?.sampleCount ?? 0,
        outlierCount: latest?.outlierCount ?? 0,
        riskExcludedCount: latest?.riskExcludedCount ?? 0,
        provisional: latest?.provisional ?? true,
      },
      band: latest?.band ?? null,
      series: values.map((v) => ({
        date: v.date,
        valueJpy: v.valueJpy,
        amazonNewPriceJpy: null as number | null,
        sampleCount: v.sampleCount,
        provisional: v.provisional,
      })),
    });
  });
}
