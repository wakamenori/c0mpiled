import { hc } from "hono/client";
import { beforeAll, describe, expect, it } from "vitest";
import {
  RESALE_CONDITIONS,
  RESALE_SKU_IDS,
  classifyResalePrice,
  type ResaleCondition,
  type ResaleSkuId,
} from "@c0mpiled/domain";
import { createApp } from "../app.js";
import { createD1MarketRepository } from "../db/repository.js";
import { createD1ResaleRepository } from "../db/resale-repository.js";
import { createSqliteD1 } from "../db/test-d1.js";
import { runResaleIngest } from "../fetchers/resale-ingest.js";

const AS_OF = "2026-12-05";
const INGEST_TIMEOUT_MS = 30_000;
const SEGMENTS = RESALE_SKU_IDS.flatMap((sku) =>
  RESALE_CONDITIONS.map((condition) => [sku, condition] as const),
);

type RangeId = "1W" | "1M" | "3M" | "ALL";

/** Mirrors the web client: hc maps a trailing `/index` segment to `/`, so restore it. */
function indexUrl(input: RequestInfo | URL): string {
  return String(input).replace(/\/api(?=\?|$)/, "/api/index");
}

function createDemoClient() {
  const { d1 } = createSqliteD1();
  const resaleRepo = createD1ResaleRepository(d1);
  const app = createApp({ repo: createD1MarketRepository(d1), resaleRepo });
  const client = hc<typeof app>("http://demo.test", {
    fetch: (input: RequestInfo | URL, init?: RequestInit) => app.request(input, init),
  });
  return { resaleRepo, client, app };
}

describe("resale demo scenarios (end-to-end through the API)", () => {
  const { resaleRepo, client, app } = createDemoClient();

  async function index(sku: ResaleSkuId, condition: ResaleCondition, range: RangeId = "3M") {
    const res = await client.api.index.$get(
      { query: { sku, condition, range } },
      {
        fetch: (input: RequestInfo | URL, init?: RequestInit) => app.request(indexUrl(input), init),
      },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function listings(sku: ResaleSkuId, condition: ResaleCondition) {
    const res = await client.api.listings.$get({ query: { sku, condition } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function sources(sku: ResaleSkuId, condition: ResaleCondition) {
    const res = await client.api.sources.compare.$get({ query: { sku, condition } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  beforeAll(async () => {
    await runResaleIngest(resaleRepo, { asOf: AS_OF });
  }, INGEST_TIMEOUT_MS);

  it("serves the default RTX 4090 × Used × 3M view", async () => {
    const body = await index("rtx4090", "used");
    expect(body).toMatchObject({ sku: "rtx4090", condition: "used", range: "3M", asOfDate: AS_OF });
    expect(body.series).toHaveLength(90);
    expect(body.quote.valueJpy).toBeGreaterThan(0);
    const latest = await (await client.api.index.latest.$get()).json();
    expect(latest.entries.find((e) => e.sku === "rtx4090" && e.condition === "used")).toMatchObject(
      { name: "RTX 4090", valueJpy: body.quote.valueJpy, asOfDate: AS_OF },
    );
  });

  it("serves non-empty data from all four endpoints for RTX 4090 Used after ingest", async () => {
    const [idx, list, src, latest] = await Promise.all([
      index("rtx4090", "used"),
      listings("rtx4090", "used"),
      sources("rtx4090", "used"),
      client.api.index.latest.$get().then((res) => res.json()),
    ]);
    const entry = latest.entries.find((e) => e.sku === "rtx4090" && e.condition === "used");
    expect(idx.quote.valueJpy).not.toBeNull();
    expect(idx.quote.sampleCount).toBeGreaterThanOrEqual(5);
    expect(entry?.valueJpy).not.toBeNull();
    expect(entry?.sampleCount).toBeGreaterThanOrEqual(5);
    expect(list.activeListings.length).toBeGreaterThan(0);
    expect(list.asOfDate).toBe(AS_OF);
    expect(src.asOfDate).toBe(AS_OF);
    expect(src.sources.every((s) => s.transactionCount7d > 0)).toBe(true);
  });

  it.each(SEGMENTS)(
    "publishes the stored band and one Amazon price / as-of date for %s %s",
    async (sku, condition) => {
      const [idx, latest, stored] = await Promise.all([
        index(sku, condition),
        client.api.index.latest.$get().then((res) => res.json()),
        resaleRepo.listIndexValues(sku, condition),
      ]);
      const storedLatest = stored.at(-1);
      expect(idx.asOfDate).toBe(storedLatest?.date);
      expect({ q1Jpy: idx.band?.low, q3Jpy: idx.band?.high }).toEqual(storedLatest?.band);
      expect(idx.band?.median).toBe(storedLatest?.valueJpy);
      const entry = latest.entries.find((e) => e.sku === sku && e.condition === condition);
      expect(entry?.asOfDate).toBe(idx.asOfDate);
      expect(entry?.amazonNewPriceJpy).toBe(idx.quote.amazonNewPriceJpy);
      expect(idx.series.at(-1)?.amazonNewPriceJpy).toBe(idx.quote.amazonNewPriceJpy);
    },
  );

  it.each(SEGMENTS)(
    "returns headline, deltas, band, chart, listings and sources for %s %s",
    async (sku, condition) => {
      const [idx, list, src] = await Promise.all([
        index(sku, condition),
        listings(sku, condition),
        sources(sku, condition),
      ]);
      expect(idx.quote.valueJpy).toBeGreaterThan(0);
      expect(idx.quote.dayChangeRatio).not.toBeNull();
      expect(idx.quote.threeMonthChangeRatio).not.toBeNull();
      expect(idx.quote.amazonNewPriceJpy).toBeGreaterThan(0);
      expect(idx.band).not.toBeNull();
      const band = idx.band ?? { min: 0, low: 0, median: 0, high: 0, max: 0 };
      expect(band.min).toBeLessThanOrEqual(band.low);
      expect(band.low).toBeLessThanOrEqual(band.median);
      expect(band.median).toBeLessThanOrEqual(band.high);
      expect(band.high).toBeLessThanOrEqual(band.max);
      expect(idx.series.at(-1)).toMatchObject({ date: AS_OF, valueJpy: idx.quote.valueJpy });

      expect(list.marketPriceJpy).toBe(idx.quote.valueJpy);
      expect(list.activeListings.length).toBeGreaterThan(0);
      expect(list.recentTransactions.length).toBeGreaterThan(0);

      expect(src.sources.map((s) => s.sourceId)).toEqual(["mercari", "yahoo_auctions"]);
      expect(src.sources.some((s) => (s.medianTransactionPriceJpy ?? 0) > 0)).toBe(true);
      expect(src.amazon.lowestNewPriceJpy).toBe(idx.quote.amazonNewPriceJpy);
    },
  );

  it("returns distinct headline prices across GPUs and conditions", async () => {
    const values = await Promise.all(
      SEGMENTS.map(async ([sku, condition]) => (await index(sku, condition)).quote.valueJpy),
    );
    expect(new Set(values).size).toBe(SEGMENTS.length);
  });

  it("flags the H100 Used seller listing 3 high-value units with 0 reviews", async () => {
    const body = await listings("h100", "used");
    const bulk = body.activeListings.filter((l) => l.listingId.startsWith("risk-h100-bulk-"));
    expect(bulk).toHaveLength(3);
    for (const l of bulk) {
      expect(l.seller?.reviewCount).toBe(0);
      expect(l.risk?.level).not.toBe("ok");
      expect(l.isBargain).toBe(false);
      expect(l.risk?.reason).toContain("3 high-value units listed with 0 reviews");
    }
    expect(body.highRiskActiveCount).toBeGreaterThan(0);
  });

  it("classifies checked prices against the Q1–Q3 band with a signed spread", async () => {
    const { band, quote } = await index("h100", "used", "ALL");
    expect(band).not.toBeNull();
    const q1Jpy = band?.low ?? 0;
    const q3Jpy = band?.high ?? 0;
    const market = quote.valueJpy ?? 0;
    expect(classifyResalePrice(q1Jpy - 1, { q1Jpy, q3Jpy })).toBe("cheap");
    expect(classifyResalePrice(q1Jpy, { q1Jpy, q3Jpy })).toBe("fair");
    expect(classifyResalePrice(q3Jpy, { q1Jpy, q3Jpy })).toBe("fair");
    expect(classifyResalePrice(q3Jpy + 1, { q1Jpy, q3Jpy })).toBe("high");
    expect(Math.sign(q1Jpy - 1 - market)).toBe(-1);
    expect(Math.sign(q3Jpy + 1 - market)).toBe(1);
  });

  it.each(SEGMENTS)(
    "excludes High risk deals and withholds bargains from risky listings for %s %s",
    async (sku, condition) => {
      const [idx, body] = await Promise.all([index(sku, condition), listings(sku, condition)]);
      for (const t of body.recentTransactions) {
        expect(t.excludedFromIndex).toBe(t.risk?.level === "danger");
      }
      const riskyBargains = body.activeListings.filter(
        (l) => l.risk?.level !== "ok" && l.isBargain,
      );
      expect(riskyBargains).toEqual([]);
      expect(body.riskExcludedTransactions7d).toBe(idx.quote.riskExcludedCount);
    },
  );

  it("records High risk exclusions for H100 Used and keeps them out of the band", async () => {
    const [idx, body] = await Promise.all([index("h100", "used"), listings("h100", "used")]);
    const excluded = body.recentTransactions.filter((t) => t.excludedFromIndex);
    expect(excluded.length).toBeGreaterThan(0);
    expect(body.activeListings.some((l) => l.risk?.level === "caution")).toBe(true);
    const band = idx.band ?? { min: 0, max: 0 };
    const windowStart = idx.series.at(-7)?.date ?? AS_OF;
    for (const t of excluded.filter((x) => x.closedAt >= windowStart)) {
      expect(t.priceJpy < band.min || t.priceJpy > band.max).toBe(true);
    }
  });

  it.each([
    ["1W", 7],
    ["1M", 30],
    ["3M", 90],
    ["ALL", 180],
  ] as const)("serves the %s deep-link range for H100 Used", async (range, length) => {
    const body = await index("h100", "used", range);
    expect(body.range).toBe(range);
    expect(body.series).toHaveLength(length);
  });
});
