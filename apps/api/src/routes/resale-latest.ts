import { Hono } from "hono";
import { RESALE_CONDITIONS, RESALE_SKU_IDS } from "@c0mpiled/domain";
import type { ResaleRepository } from "../db/types.js";

export interface ResaleLatestRouteDeps {
  readonly resaleRepo?: ResaleRepository;
}

export function createResaleLatestRoute({ resaleRepo }: ResaleLatestRouteDeps) {
  return new Hono().get("/", async (c) => {
    const latestValues = resaleRepo ? await resaleRepo.listAllLatestIndexValues() : [];
    const bySeg = new Map(
      latestValues.map((v) => [`${v.segment.skuId}:${v.segment.condition}`, v]),
    );

    const entries = RESALE_SKU_IDS.flatMap((sku) =>
      RESALE_CONDITIONS.map((condition) => {
        const val = bySeg.get(`${sku}:${condition}`);
        return {
          sku,
          condition,
          valueJpy: val?.valueJpy ?? null,
          dayChangeRatio: null as number | null,
          sampleCount: val?.sampleCount ?? 0,
          provisional: val?.provisional ?? true,
          amazonNewPriceJpy: null as number | null,
          asOfDate: val?.date ?? null,
        };
      }),
    );

    return c.json({ entries });
  });
}
