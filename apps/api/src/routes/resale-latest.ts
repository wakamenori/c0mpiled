import { Hono } from "hono";
import {
  RESALE_CONDITIONS,
  RESALE_SKU_IDS,
  resaleAmazonNewPriceJpy,
  type ResaleIndexValue,
  type ResaleSkuId,
} from "@c0mpiled/domain";
import type { ResaleRepository } from "../db/types.js";
import { resaleAsOfDate } from "./resale-shared.js";

const SKU_SPECS: Readonly<Record<ResaleSkuId, { readonly name: string; readonly memory: string }>> =
  {
    rtx4090: { name: "RTX 4090", memory: "24GB GDDR6X" },
    b300: { name: "B300", memory: "288GB HBM3e" },
    b200: { name: "B200", memory: "192GB HBM3e" },
    h200: { name: "H200", memory: "141GB HBM3e" },
    h100: { name: "H100", memory: "80GB HBM3" },
    a100: { name: "A100", memory: "80GB HBM2e" },
    rtxpro6000: { name: "RTX PRO 6000", memory: "96GB GDDR7" },
  };

export interface ResaleLatestRouteDeps {
  readonly resaleRepo?: ResaleRepository;
}

export function createResaleLatestRoute({ resaleRepo }: ResaleLatestRouteDeps) {
  return new Hono().get("/", async (c) => {
    const [recent, amazonListings] = resaleRepo
      ? await Promise.all([resaleRepo.listLatestIndexValues(2), resaleRepo.listAmazonListings()])
      : [[], []];
    const recentBySegment = new Map(
      recent.flatMap((values) => {
        const segment = values[0]?.segment;
        return segment ? [[`${segment.skuId}:${segment.condition}`, values] as const] : [];
      }),
    );

    const entries = RESALE_SKU_IDS.flatMap((sku) => {
      const skuAmazon = amazonListings.filter((l) => l.skuId === sku);
      return RESALE_CONDITIONS.map((condition) => {
        const [latest, previous]: readonly (ResaleIndexValue | undefined)[] =
          recentBySegment.get(`${sku}:${condition}`) ?? [];
        const asOfDate = resaleAsOfDate(latest);
        const valueJpy = latest?.valueJpy ?? null;
        const previousValue = previous?.valueJpy ?? null;
        return {
          sku,
          ...SKU_SPECS[sku],
          condition,
          valueJpy,
          dayChangeRatio:
            valueJpy !== null && previousValue !== null && previousValue > 0
              ? (valueJpy - previousValue) / previousValue
              : null,
          sampleCount: latest?.sampleCount ?? 0,
          provisional: latest?.provisional ?? true,
          amazonNewPriceJpy:
            asOfDate === null ? null : resaleAmazonNewPriceJpy(skuAmazon, asOfDate),
          asOfDate,
        };
      });
    });
    return c.json({ entries });
  });
}
