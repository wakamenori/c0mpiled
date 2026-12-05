import { describe, expect, it } from "vitest";
import { RESALE_CONDITIONS, RESALE_SKU_IDS } from "@c0mpiled/domain";
import { SEED_BASE_HISTORY_DAYS, generateResaleSeedBase } from "./resale-seed-base.js";

const AS_OF = "2026-12-05";
const START = "2026-06-09";
const DAY_MS = 86_400_000;
const data = generateResaleSeedBase(AS_OF);

function dateOffset(date: string): number {
  return (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${START}T00:00:00Z`)) / DAY_MS;
}

/** Trailing 7-day deal counts per day, from the first full window onward. */
function trailing7dCounts(skuId: string, condition: string): number[] {
  const closedAt = data.transactions
    .filter((t) => t.skuId === skuId && t.condition === condition)
    .map((t) => t.closedAt);
  const daily = Array.from({ length: SEED_BASE_HISTORY_DAYS }, () => 0);
  for (const date of closedAt) daily[dateOffset(date)] = (daily[dateOffset(date)] ?? 0) + 1;
  return daily
    .map((_, d) => daily.slice(Math.max(0, d - 6), d + 1).reduce((sum, n) => sum + n, 0))
    .slice(6);
}

function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

describe("generateResaleSeedBase", () => {
  it("is deterministic for the same seed and varies with a different seed", () => {
    expect(generateResaleSeedBase(AS_OF)).toEqual(data);
    expect(generateResaleSeedBase(AS_OF, 7)).not.toEqual(data);
  });

  it("covers exactly 180 days ending on the as-of date", () => {
    const closed = new Set(data.transactions.map((t) => t.closedAt));
    expect([...closed].toSorted().at(0)).toBe(START);
    expect([...closed].toSorted().at(-1)).toBe(AS_OF);
    for (const skuId of RESALE_SKU_IDS) {
      const amazonDates = data.listings
        .filter((l) => l.sourceId === "amazon" && l.skuId === skuId)
        .map((l) => l.listedAt);
      expect(new Set(amazonDates).size).toBe(SEED_BASE_HISTORY_DAYS);
      expect(amazonDates.every((d) => d >= START && d <= AS_OF)).toBe(true);
    }
  });

  it("covers all 7 GPUs × New/Used across Mercari, Yahoo! Auctions and Amazon", () => {
    for (const skuId of RESALE_SKU_IDS) {
      for (const condition of RESALE_CONDITIONS) {
        const txs = data.transactions.filter((t) => t.skuId === skuId && t.condition === condition);
        expect(new Set(txs.map((t) => t.sourceId))).toEqual(new Set(["mercari", "yahoo_auctions"]));
        const active = data.listings.filter(
          (l) => l.skuId === skuId && l.condition === condition && l.status === "active",
        );
        expect(new Set(active.map((l) => l.sourceId)).size).toBe(condition === "new" ? 3 : 2);
      }
    }
    expect(
      data.listings.filter((l) => l.sourceId === "amazon").every((l) => l.condition === "new"),
    ).toBe(true);
  });

  it("produces positive integer JPY prices with consistent references", () => {
    const listingIds = new Set(data.listings.map((l) => l.listingId));
    expect(listingIds.size).toBe(data.listings.length);
    for (const item of [...data.listings, ...data.transactions]) {
      expect(Number.isInteger(item.priceJpy)).toBe(true);
      expect(item.priceJpy).toBeGreaterThan(0);
    }
    for (const t of data.transactions) expect(listingIds.has(t.listingId)).toBe(true);
    const sellerIds = new Set(data.sellers.map((s) => s.sellerId));
    for (const l of data.listings) expect(sellerIds.has(l.sellerId)).toBe(true);
  });

  it("uses only healthy sellers", () => {
    for (const s of data.sellers) {
      expect(dateOffset(s.registeredAt)).toBeLessThan(SEED_BASE_HISTORY_DAYS - 1 - 60);
      expect(s.reviewCount).toBeGreaterThanOrEqual(20);
      expect(s.badRatingRate).toBeLessThan(0.05);
    }
  });

  it("keeps used prices below new and within a natural spread", () => {
    for (const skuId of RESALE_SKU_IDS) {
      const recent = (condition: string) =>
        data.transactions
          .filter(
            (t) => t.skuId === skuId && t.condition === condition && t.closedAt >= "2026-11-06",
          )
          .map((t) => t.priceJpy);
      const used = recent("used");
      const usedMedian = median(used);
      expect(median(recent("new"))).toBeGreaterThan(usedMedian);
      expect(Math.min(...used)).toBeGreaterThan(usedMedian * 0.75);
      expect(Math.max(...used)).toBeLessThan(usedMedian * 1.3);
    }
  });

  it("includes both liquid and low-volume (provisional) segment-days", () => {
    expect(trailing7dCounts("rtx4090", "used").every((n) => n >= 5)).toBe(true);
    expect(trailing7dCounts("b300", "used").some((n) => n < 5)).toBe(true);
  });
});
