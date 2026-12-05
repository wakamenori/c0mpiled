import { useEffect, useState } from "react";
import type { InferResponseType } from "hono/client";
import type { ResaleSkuId } from "@c0mpiled/domain";
import { apiClient } from "../../lib/api.js";
import {
  AS_OF,
  SKUS,
  activeListings,
  amazonSeries,
  priceBand,
  quote,
  recentTransactions,
  sourceComparison,
  type Condition,
  type IndexValue,
  type Listing,
  type PackagingFilter,
  type PriceBand,
  type Quote,
  type SourceStat,
  type Transaction,
  type WithRisk,
} from "./market.js";

interface SegmentDef {
  readonly id: string;
  readonly label: string;
  readonly condition: Condition;
  readonly packaging: PackagingFilter;
}

export const SEGMENTS = [
  { id: "new", label: "New", condition: "new", packaging: "any" },
  { id: "used", label: "Used", condition: "used", packaging: "any" },
] as const satisfies readonly SegmentDef[];
type SegmentId = (typeof SEGMENTS)[number]["id"];

export const RANGES = [
  { id: "1W", days: 7 },
  { id: "1M", days: 30 },
  { id: "3M", days: 90 },
  { id: "ALL", days: Number.POSITIVE_INFINITY },
] as const;
export type RangeId = (typeof RANGES)[number]["id"];

type IndexData = InferResponseType<typeof apiClient.api.index.$get, 200>;
type ListingsData = InferResponseType<typeof apiClient.api.listings.$get, 200>;
type SourcesData = InferResponseType<typeof apiClient.api.sources.compare.$get, 200>;
type LatestData = InferResponseType<typeof apiClient.api.index.latest.$get, 200>;
type SegmentData = readonly [ListingsData, SourcesData];

type Remote<T> = { readonly key: string } & (
  | { readonly data: T; readonly failed: false }
  | { readonly data: null; readonly failed: true }
);

const DEFAULT_SKU: ResaleSkuId = "rtx4090";
const DEFAULT_SEG: SegmentId = "used";
const DEFAULT_RANGE: RangeId = "3M";
const RECENT_SALES = 8;

function parseSku(id: string | null): ResaleSkuId {
  return SKUS.find((s): s is typeof s & { id: ResaleSkuId } => s.id === id)?.id ?? DEFAULT_SKU;
}

function parseSeg(id: string | null): SegmentId {
  return SEGMENTS.find((s) => s.id === id)?.id ?? DEFAULT_SEG;
}

function parseRange(id: string | null): RangeId {
  return RANGES.find((r) => r.id === id)?.id ?? DEFAULT_RANGE;
}

function readUrl() {
  const params = new URLSearchParams(window.location.search);
  return {
    sku: parseSku(params.get("gpu")),
    seg: parseSeg(params.get("seg")),
    range: parseRange(params.get("range")),
    check: params.get("check") ?? "",
  };
}

function httpError(status: number): Error {
  return new Error(`Request failed with HTTP ${status}`);
}

async function fetchIndex(
  sku: ResaleSkuId,
  condition: Condition,
  range: RangeId,
  signal: AbortSignal,
): Promise<IndexData> {
  const res = await apiClient.api.index.$get(
    { query: { sku, condition, range } },
    { init: { signal } },
  );
  if (!res.ok) throw httpError(res.status);
  return res.json();
}

async function fetchListings(
  sku: ResaleSkuId,
  condition: Condition,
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
  condition: Condition,
  signal: AbortSignal,
): Promise<SourcesData> {
  const res = await apiClient.api.sources.compare.$get(
    { query: { sku, condition } },
    { init: { signal } },
  );
  if (!res.ok) throw httpError(res.status);
  return res.json();
}

async function fetchLatest(signal: AbortSignal): Promise<LatestData> {
  const res = await apiClient.api.index.latest.$get(undefined, { init: { signal } });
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

function sampleData(skuId: string, seg: SegmentDef, days: number) {
  const q = quote(skuId, seg.condition, seg.packaging);
  const threeMonthsAgo = q.series[q.series.length - 91]?.valueJpy;
  const amazonRef = amazonSeries(skuId, "new", "complete");
  const recent = recentTransactions(skuId, seg.condition, seg.packaging, 80);
  const windowStart = q.series[q.series.length - 7]?.date ?? AS_OF;
  return {
    quote: q,
    band: priceBand(skuId, seg.condition, seg.packaging),
    visible: Number.isFinite(days) ? q.series.slice(-days) : q.series,
    change3m: threeMonthsAgo ? (q.value / threeMonthsAgo - 1) * 100 : 0,
    amazonNew: amazonRef[amazonRef.length - 1]?.priceJpy ?? null,
    // Latest deals, plus any deal in the index window that was excluded as "danger".
    sales: recent.filter(
      (t, i) => i < RECENT_SALES || (t.risk?.level === "danger" && t.closedAt >= windowStart),
    ),
    listings: activeListings(skuId, seg.condition, seg.packaging),
    bySource: sourceComparison(skuId, seg.condition, seg.packaging),
  };
}

type ResaleView = ReturnType<typeof sampleData>;

function liveData(
  seg: SegmentDef,
  index: IndexData,
  [listingsData, sourcesData]: SegmentData,
  fallback: ResaleView,
  name: string,
): ResaleView | null {
  const value = index.quote.valueJpy;
  if (value === null) return null;
  const { sku, condition } = index;
  const segmentId = `${sku}_${condition}_${seg.packaging}`;
  const series: IndexValue[] = index.series.flatMap((p) =>
    p.valueJpy === null
      ? []
      : [
          {
            segmentId,
            date: p.date,
            valueJpy: p.valueJpy,
            sampleCount: p.sampleCount,
            outlierCount: 0,
            provisional: p.provisional,
            riskExcludedCount: 0,
          },
        ],
  );
  const q: Quote = {
    condition,
    packaging: seg.packaging,
    value,
    changePct: (index.quote.dayChangeRatio ?? 0) * 100,
    sampleCount: index.quote.sampleCount,
    outlierCount: index.quote.outlierCount,
    provisional: index.quote.provisional,
    riskExcludedCount: index.quote.riskExcludedCount,
    series,
  };
  const band: PriceBand = index.band
    ? { ...index.band, count: index.quote.sampleCount }
    : { low: 0, median: 0, high: 0, min: 0, max: 0, count: 0 };

  const listings: WithRisk<Listing>[] = listingsData.activeListings
    .map((l) => ({
      id: l.listingId,
      sourceId: l.sourceId,
      sellerId: l.seller?.sellerId ?? "",
      imageFingerprint: "",
      description: "",
      skuId: sku,
      condition,
      packaging: "complete" as const,
      title: l.title,
      status: "active" as const,
      listedAt: l.listedAt,
      priceJpy: l.priceJpy,
      risk: l.risk ? { listingId: l.listingId, ...l.risk } : undefined,
    }))
    .toSorted((a, b) => a.priceJpy - b.priceJpy);

  const titles = new Map(listings.map((l) => [l.id, l.title]));
  const windowStart = series[series.length - 7]?.date ?? index.asOfDate ?? AS_OF;
  const sales: WithRisk<Transaction & { title: string }>[] = listingsData.recentTransactions
    .filter((t, i) => i < RECENT_SALES || (t.excludedFromIndex && t.closedAt >= windowStart))
    .map((t) => ({
      id: t.transactionId,
      listingId: t.listingId,
      sourceId: t.sourceId,
      skuId: sku,
      condition,
      packaging: "complete",
      closedAt: t.closedAt,
      priceJpy: t.priceJpy,
      title: titles.get(t.listingId) ?? name,
      risk: t.risk ? { listingId: t.listingId, ...t.risk } : undefined,
    }));

  const bySource: SourceStat[] = fallback.bySource.map((s) => {
    if (s.source.id === "amazon") {
      return {
        ...s,
        label: "Lowest new listing price",
        priceJpy: sourcesData.amazon.lowestNewPriceJpy,
        sampleCount: sourcesData.amazon.activeCount,
        changePct: null,
      };
    }
    const live = sourcesData.sources.find((x) => x.sourceId === s.source.id);
    return {
      ...s,
      priceJpy: live?.medianTransactionPriceJpy ?? null,
      sampleCount: live?.transactionCount7d ?? 0,
      changePct: null,
    };
  });

  return {
    quote: q,
    band,
    visible: series,
    change3m: (index.quote.threeMonthChangeRatio ?? 0) * 100,
    amazonNew: index.quote.amazonNewPriceJpy,
    sales,
    listings,
    bySource,
  };
}

export function useResaleData() {
  const [initial] = useState(readUrl);
  const [skuId, setSku] = useState<ResaleSkuId>(initial.sku);
  const [segId, setSeg] = useState<SegmentId>(initial.seg);
  const [range, setRange] = useState<RangeId>(initial.range);
  const [checkText, setCheckText] = useState<string>(initial.check);
  const seg = SEGMENTS.find((s) => s.id === segId) ?? SEGMENTS[1];

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.set("gpu", skuId);
    params.set("seg", segId);
    params.set("range", range);
    if (checkText) params.set("check", checkText);
    else params.delete("check");
    window.history.replaceState(null, "", `${window.location.pathname}?${params}`);
  }, [skuId, segId, range, checkText]);

  const { condition } = seg;
  const indexKey = `${skuId}:${condition}:${range}`;
  const segmentKey = `${skuId}:${condition}`;
  const [indexState, setIndexState] = useState<Remote<IndexData> | null>(null);
  const [segmentState, setSegmentState] = useState<Remote<SegmentData> | null>(null);
  const [latest, setLatest] = useState<Remote<LatestData> | null>(null);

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
  useEffect(() => track("latest", setLatest, fetchLatest), []);

  const index = current(indexState, indexKey);
  const segment = current(segmentState, segmentKey);

  const name =
    latest?.data?.entries.find((e) => e.sku === skuId)?.name ??
    SKUS.find((s) => s.id === skuId)?.name ??
    skuId;
  const fallback = sampleData(skuId, seg, RANGES.find((r) => r.id === range)?.days ?? 90);
  const live =
    index?.data && segment?.data ? liveData(seg, index.data, segment.data, fallback, name) : null;
  const status = live ? "live" : index && segment ? "fallback" : "loading";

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
    status,
    error: index?.failed === true || segment?.failed === true,
    ...(live ?? fallback),
  };
}
