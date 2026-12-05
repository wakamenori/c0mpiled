import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { RESALE_CONDITIONS, RESALE_SKU_IDS, RESALE_SOURCE_IDS } from "@c0mpiled/domain";
import type { ResaleRepository } from "../db/types.js";

const querySchema = z.object({
  sku: z.enum(RESALE_SKU_IDS),
  condition: z.enum(RESALE_CONDITIONS).default("used"),
});

export interface ResaleSourcesRouteDeps {
  readonly resaleRepo?: ResaleRepository;
}

export function createResaleSourcesRoute({ resaleRepo }: ResaleSourcesRouteDeps) {
  return new Hono().get("/compare", zValidator("query", querySchema), async (c) => {
    const { sku, condition } = c.req.valid("query");
    if (resaleRepo) {
      await resaleRepo.listListings(sku, condition);
    }

    return c.json({
      sku,
      condition,
      sources: RESALE_SOURCE_IDS.map((sourceId) => ({
        sourceId,
        medianTransactionPriceJpy: null as number | null,
        transactionCount7d: 0,
        activeCount: 0,
        minActivePriceJpy: null as number | null,
        medianActivePriceJpy: null as number | null,
      })),
    });
  });
}
