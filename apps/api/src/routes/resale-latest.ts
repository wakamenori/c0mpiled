import { Hono } from "hono";
import { RESALE_CONDITIONS, RESALE_SKU_IDS, type ResaleSkuId } from "@c0mpiled/domain";
import type { ResaleRepository } from "../db/types.js";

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

async function loadSkuEntries(sku: ResaleSkuId, resaleRepo: ResaleRepository | undefined) {
  const amazonPrices = resaleRepo
    ? (await resaleRepo.listAmazonListings(sku))
        .filter((l) => l.condition === "new" && l.status === "active")
        .map((l) => l.priceJpy)
    : [];
  const amazonNewPriceJpy = amazonPrices.length > 0 ? Math.min(...amazonPrices) : null;

  return Promise.all(
    RESALE_CONDITIONS.map(async (condition) => {
      const values = resaleRepo ? await resaleRepo.listIndexValues(sku, condition) : [];
      const latest = values.at(-1);
      const previousValue = values.at(-2)?.valueJpy ?? null;
      const valueJpy = latest?.valueJpy ?? null;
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
        amazonNewPriceJpy,
        asOfDate: latest?.date ?? null,
      };
    }),
  );
}

export function createResaleLatestRoute({ resaleRepo }: ResaleLatestRouteDeps) {
  return new Hono().get("/", async (c) => {
    const perSku = await Promise.all(RESALE_SKU_IDS.map((sku) => loadSkuEntries(sku, resaleRepo)));
    return c.json({ entries: perSku.flat() });
  });
}
