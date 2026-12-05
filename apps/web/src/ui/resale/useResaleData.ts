import { useEffect, useState } from "react";
import type { InferResponseType } from "hono/client";
import {
  RESALE_SKU_IDS,
  type ResaleCondition,
  type ResaleSkuId,
  type ResaleSourceId,
} from "@c0mpiled/domain";
import { apiClient } from "../../lib/api.js";
import type { ChartPoint } from "./PriceChart.js";

export const SEGMENTS = [
  { id: "new", label: "New" },
  { id: "used", label: "Used" },
] as const satisfies readonly { readonly id: ResaleCondition; readonly label: string }[];

export const RANGES = ["1W", "1M", "3M", "ALL"] as const;
export type RangeId = (typeof RANGES)[number];

type IndexData = InferResponseType<typeof apiClient.api.index.$get, 200>;
type ListingsData = InferResponseType<typeof apiClient.api.listings.$get, 200>;
type SourcesData = InferResponseType<typeof apiClient.api.sources.compare.$get, 200>;
type SegmentData = readonly [ListingsData, SourcesData];

export type ActiveListing = ListingsData["activeListings"][number];
export type RecentSale = ListingsData["recentTransactions"][number] & { readonly title: string };
export type PriceBand = NonNullable<IndexData["band"]> & { readonly count: number };

export interface Quote {
  readonly value: number;
  readonly changePct: number;
  readonly sampleCount: number;
  readonly provisional: boolean;
  readonly riskExcludedCount: number;
}

export interface SourceStat {
  readonly sourceId: ResaleSourceId;
  readonly label: string;
  readonly priceJpy: number | null;
  readonly sampleCount: number;
}

type Remote<T> = { readonly key: string } & (
  | { readonly data: T; readonly failed: false }
  | { readonly data: null; readonly failed: true }
);

const DEFAULT_SKU: ResaleSkuId = "rtx4090";
const DEFAULT_SEG: ResaleCondition = "used";
const DEFAULT_RANGE: RangeId = "3M";
const RECENT_SALES = 8;
const WINDOW_DAYS = 7;

export const SKU_NAMES: Readonly<Record<ResaleSkuId, string>> = {
  rtx4090: "RTX 4090",
  b300: "B300",
  b200: "B200",
  h200: "H200",
  h100: "H100",
  a100: "A100",
  rtxpro6000: "RTX PRO 6000",
};

function parseSku(id: string | null): ResaleSkuId {
  return RESALE_SKU_IDS.find((s) => s === id) ?? DEFAULT_SKU;
}

function parseSeg(id: string | null): ResaleCondition {
  return SEGMENTS.find((s) => s.id === id)?.id ?? DEFAULT_SEG;
}

function parseRange(id: string | null): RangeId {
  return RANGES.find((r) => r === id) ?? DEFAULT_RANGE;
}

export function parseResaleUrl(search: string) {
  const params = new URLSearchParams(search);
  return {
    sku: parseSku(params.get("gpu")),
    seg: parseSeg(params.get("seg")),
    range: parseRange(params.get("range")),
    check: params.get("check") ?? "",
  };
}

/** hc rewrites a trailing `/index` segment to `/`; restore it so `/api/index` is reachable. */
const indexRouteFetch: typeof fetch = (input, init) =>
  fetch(String(input).replace(/\/api(?=\?|$)/, "/api/index"), init);

function httpError(status: number): Error {
  return new Error(`Request failed with HTTP ${status}`);
}

async function fetchIndex(
  sku: ResaleSkuId,
  condition: ResaleCondition,
  range: RangeId,
  signal: AbortSignal,
): Promise<IndexData> {
  const res = await apiClient.api.index.$get(
    { query: { sku, condition, range } },
    { init: { signal }, fetch: indexRouteFetch },
  );
  if (!res.ok) throw httpError(res.status);
  return res.json();
}

async function fetchListings(
  sku: ResaleSkuId,
  condition: ResaleCondition,
  signal: AbortSignal,
): Promise<ListingsData> {
  const res = await apiClient.api.listings.$get(
    { query: { sku, condition } },
    { init: { signal } },
  );
  if (!res.ok) throw httpError(res.status);
  return res.json();
}

async function fetchSources(
  sku: ResaleSkuId,
  condition: ResaleCondition,
  signal: AbortSignal,
): Promise<SourcesData> {
  const res = await apiClient.api.sources.compare.$get(
    { query: { sku, condition } },
    { init: { signal } },
  );
  if (!res.ok) throw httpError(res.status);
  return res.json();
}

/** Starts one request for `key`; the returned cleanup aborts it when the selection changes. */
function track<T>(
  key: string,
  setState: (state: Remote<T>) => void,
  load: (signal: AbortSignal) => Promise<T>,
): () => void {
  const controller = new AbortController();
  load(controller.signal).then(
    (data) => setState({ key, data, failed: false }),
    () => {
      if (!controller.signal.aborted) setState({ key, data: null, failed: true });
    },
  );
  return () => controller.abort();
}

function current<T>(state: Remote<T> | null, key: string): Remote<T> | null {
  return state?.key === key ? state : null;
}

function toView(index: IndexData, [listingsData, sourcesData]: SegmentData, name: string) {
  const value = index.quote.valueJpy;
  if (value === null) return null;

  const quote: Quote = {
    value,
    changePct: (index.quote.dayChangeRatio ?? 0) * 100,
    sampleCount: index.quote.sampleCount,
    provisional: index.quote.provisional,
    riskExcludedCount: index.quote.riskExcludedCount,
  };
  const band: PriceBand | null = index.band
    ? { ...index.band, count: index.quote.sampleCount }
    : null;

  const points: ChartPoint[] = index.series.flatMap((p) =>
    p.valueJpy === null
      ? []
      : [
          {
            date: p.date,
            value: p.valueJpy,
            benchmark: p.amazonNewPriceJpy,
            sampleCount: p.sampleCount,
          },
        ],
  );

  const listings = listingsData.activeListings.toSorted((a, b) => a.priceJpy - b.priceJpy);
  const titles = new Map(listings.map((l) => [l.listingId, l.title]));
  const windowStart = points[points.length - WINDOW_DAYS]?.date ?? index.asOfDate ?? "";
  const sales: RecentSale[] = listingsData.recentTransactions
    .filter((t, i) => i < RECENT_SALES || (t.excludedFromIndex && t.closedAt >= windowStart))
    .map((t) => ({ ...t, title: titles.get(t.listingId) ?? name }));

  const bySource: SourceStat[] = [
    ...sourcesData.sources.map((s) => ({
      sourceId: s.sourceId,
      label: s.sourceId === "mercari" ? "Sold price · 7-day median" : "Winning bid · 7-day median",
      priceJpy: s.medianTransactionPriceJpy,
      sampleCount: s.transactionCount7d,
    })),
    {
      sourceId: "amazon",
      label: "Lowest new listing price",
      priceJpy: sourcesData.amazon.lowestNewPriceJpy,
      sampleCount: sourcesData.amazon.activeCount,
    },
  ];

  return {
    asOfDate: index.asOfDate,
    quote,
    band,
    points,
    change3m: (index.quote.threeMonthChangeRatio ?? 0) * 100,
    amazonNew: index.quote.amazonNewPriceJpy,
    sales,
    listings,
    bySource,
  };
}

export function useResaleData() {
  const [initial] = useState(() => parseResaleUrl(window.location.search));
  const [skuId, setSku] = useState<ResaleSkuId>(initial.sku);
  const [condition, setSeg] = useState<ResaleCondition>(initial.seg);
  const [range, setRange] = useState<RangeId>(initial.range);
  const [checkText, setCheckText] = useState<string>(initial.check);
  const seg = SEGMENTS.find((s) => s.id === condition) ?? SEGMENTS[1];

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.set("gpu", skuId);
    params.set("seg", condition);
    params.set("range", range);
    if (checkText) params.set("check", checkText);
    else params.delete("check");
    window.history.replaceState(null, "", `${window.location.pathname}?${params}`);
  }, [skuId, condition, range, checkText]);

  const indexKey = `${skuId}:${condition}:${range}`;
  const segmentKey = `${skuId}:${condition}`;
  const [indexState, setIndexState] = useState<Remote<IndexData> | null>(null);
  const [segmentState, setSegmentState] = useState<Remote<SegmentData> | null>(null);

  useEffect(
    () => track(indexKey, setIndexState, (signal) => fetchIndex(skuId, condition, range, signal)),
    [indexKey, skuId, condition, range],
  );
  useEffect(
    () =>
      track(segmentKey, setSegmentState, (signal) =>
        Promise.all([
          fetchListings(skuId, condition, signal),
          fetchSources(skuId, condition, signal),
        ]),
      ),
    [segmentKey, skuId, condition],
  );

  const index = current(indexState, indexKey);
  const segment = current(segmentState, segmentKey);
  const name = SKU_NAMES[skuId];
  const view = index?.data && segment?.data ? toView(index.data, segment.data, name) : null;

  return {
    skuId,
    setSkuId: (id: string) => setSku(parseSku(id)),
    seg,
    setSegId: (id: string) => setSeg(parseSeg(id)),
    range,
    setRange,
    checkText,
    setCheckText,
    name,
    loading: index === null || segment === null,
    error: index?.failed === true || segment?.failed === true,
    view,
  };
}
