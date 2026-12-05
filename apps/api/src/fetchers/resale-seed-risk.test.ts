import { describe, expect, it } from "vitest";
import {
  RESALE_SKU_IDS,
  computeResaleIndexValue,
  scoreResaleListingRisk,
  type ResaleListing,
  type ResaleRiskResult,
} from "@c0mpiled/domain";
import {
  RESALE_RISK_REFERENCE_USED_JPY,
  deriveResaleRiskInput,
  generateResaleRiskScenarios,
} from "./resale-seed-risk.js";

const AS_OF = "2026-12-05";
const DAYS = 30;
const data = generateResaleRiskScenarios({ asOf: AS_OF, days: DAYS });

function listingById(id: string): ResaleListing {
  const listing = data.listings.find((l) => l.listingId === id);
  if (!listing) throw new Error(`missing listing ${id}`);
  return listing;
}

function score(listing: ResaleListing): ResaleRiskResult {
  return scoreResaleListingRisk(
    deriveResaleRiskInput(listing, data, RESALE_RISK_REFERENCE_USED_JPY[listing.skuId]),
  );
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

describe("generateResaleRiskScenarios", () => {
  it("is deterministic for the same options and varies with the seed", () => {
    expect(generateResaleRiskScenarios({ asOf: AS_OF, days: DAYS })).toEqual(data);
    expect(generateResaleRiskScenarios({ asOf: AS_OF, days: DAYS, seed: 99 })).not.toEqual(data);
  });

  it("produces unique ids and only used-condition items with known sellers", () => {
    const listingIds = data.listings.map((l) => l.listingId);
    expect(new Set(listingIds).size).toBe(listingIds.length);
    const sellerIds = new Set(data.sellers.map((s) => s.sellerId));
    expect(sellerIds.size).toBe(data.sellers.length);
    for (const l of data.listings) {
      expect(l.condition).toBe("used");
      expect(sellerIds.has(l.sellerId)).toBe(true);
    }
    for (const t of data.transactions) expect(new Set(listingIds).has(t.listingId)).toBe(true);
  });

  describe.each(RESALE_SKU_IDS)("%s", (skuId) => {
    it("LINE-lure listing at ~45% of market from a 7-day-old 0-review seller scores danger", () => {
      const listing = listingById(`risk-${skuId}-line`);
      const ratio = listing.priceJpy / RESALE_RISK_REFERENCE_USED_JPY[skuId];
      expect(ratio).toBeGreaterThan(0.42);
      expect(ratio).toBeLessThan(0.48);
      const result = score(listing);
      expect(result.level).toBe("danger");
      expect(result.score).toBe(100);
      expect(result.reason).toContain("asks to contact via LINE");
      expect(result.ruleVersion).toBe("rules-v1");
    });

    it("reused-photo bank-transfer listing scores danger; the photo owner stays ok", () => {
      const thief = listingById(`risk-${skuId}-photo-thief`);
      const owner = listingById(`risk-${skuId}-photo-owner`);
      expect(thief.imageFingerprint).toBe(owner.imageFingerprint);
      expect(thief.sellerId).not.toBe(owner.sellerId);
      const result = score(thief);
      expect(result.level).toBe("danger");
      expect(result.score).toBe(80);
      expect(result.reason).toContain("reused photo");
      expect(result.reason).toContain("asks for bank transfer");
      expect(score(owner)).toMatchObject({ level: "ok", score: 25 });
    });

    it("caution listing scores 31..60 despite a below-market price", () => {
      const result = score(listingById(`risk-${skuId}-caution`));
      expect(result.level).toBe("caution");
      expect(result.score).toBe(50);
    });

    it("injects a danger-scored closed transaction every 6 days", () => {
      const txs = data.transactions.filter((t) => t.skuId === skuId);
      expect(txs).toHaveLength(Math.ceil(DAYS / 6));
      const scored = txs.map((t) => {
        const result = score(listingById(t.listingId));
        expect(result).toMatchObject({ level: "danger", score: 65 });
        return { ...t, riskScore: result.score };
      });
      for (let offset = 0; offset < DAYS; offset++) {
        const value = computeResaleIndexValue(
          { skuId, condition: "used" },
          addDays(AS_OF, -offset),
          scored,
          null,
        );
        expect(value.riskExcludedCount).toBeGreaterThanOrEqual(1);
      }
    });
  });

  it("H100 has a 0-review seller listing 3 active units >= ¥1,000,000 (caution)", () => {
    const bulk = data.listings.filter((l) => l.sellerId === "risk-h100-bulk");
    expect(bulk).toHaveLength(3);
    for (const listing of bulk) {
      expect(listing.status).toBe("active");
      expect(listing.priceJpy).toBeGreaterThanOrEqual(1_000_000);
      const result = score(listing);
      expect(result).toMatchObject({ level: "caution", score: 45 });
      expect(result.signals.find((s) => s.id === "multi_listing")?.points).toBe(25);
    }
  });
});
