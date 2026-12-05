import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { RESALE_CONDITIONS, RESALE_SKU_IDS } from "@c0mpiled/domain";
import type { ResaleRepository } from "../db/types.js";

const querySchema = z.object({
  sku: z.enum(RESALE_SKU_IDS),
  condition: z.enum(RESALE_CONDITIONS).default("used"),
});

export interface ResaleListingsRouteDeps {
  readonly resaleRepo?: ResaleRepository;
}

export function createResaleListingsRoute({ resaleRepo }: ResaleListingsRouteDeps) {
  return new Hono().get("/", zValidator("query", querySchema), async (c) => {
    const { sku, condition } = c.req.valid("query");
    const values = resaleRepo ? await resaleRepo.listIndexValues(sku, condition) : [];
    const latest = values.at(-1) ?? null;

    return c.json({
      sku,
      condition,
      marketPriceJpy: latest?.valueJpy ?? null,
      riskExcludedTransactions7d: latest?.riskExcludedCount ?? 0,
      highRiskActiveCount: 0,
      activeListings: [] as readonly Record<string, unknown>[],
      recentTransactions: [] as readonly Record<string, unknown>[],
    });
  });
}
