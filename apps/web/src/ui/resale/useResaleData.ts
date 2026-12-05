import { useEffect, useState } from "react";
import type { InferResponseType } from "hono/client";
import type { ResaleCondition, ResaleSkuId, ResaleTransactionSourceId } from "@c0mpiled/domain";
import { apiClient } from "../../lib/api.js";
import { CONDITIONS, RANGES, SKU_ORDER, type RangeId } from "./labels.js";
import type { Market } from "./price-position.js";

type IndexData = InferResponseType<typeof apiClient.api.index.$get, 200>;
type ListingsData = InferResponseType<typeof apiClient.api.listings.$get, 200>;
type SourcesData = InferResponseType<typeof apiClient.api.sources.compare.$get, 200>;
type Responses = readonly [IndexData, ListingsData, SourcesData];

export type Listing = ListingsData["activeListings"][number];
export type Sale = ListingsData["recentTransactions"][number];

export interface ChartPoint {
  readonly date: string;
  readonly value: number;
  readonly benchmark: number | null;
  readonly sampleCount: number;
}

export interface SitePrice {
  readonly sourceId: ResaleTransactionSourceId;
  readonly typical: number | null;
  readonly sales: number;
}

export interface FinderView {
  readonly asOfDate: string;
  readonly market: Market;
  readonly sampleCount: number;
  readonly provisional: boolean;
  readonly riskExcludedCount: number;
  /** Change of the typical price over the last 30 days, as a ratio. */
  readonly trend30d: number | null;
  readonly amazonNew: number | null;
  /** Full history; the chart slices it by range. */
  readonly points: readonly ChartPoint[];
  /** For sale, risky listings removed, cheapest first. */
  readonly listings: readonly Listing[];
  readonly riskyListings: readonly Listing[];
  readonly sales: readonly Sale[];
  readonly sites: readonly SitePrice[];
}

type Remote = { readonly key: string } & (
  | { readonly data: Responses; readonly failed: false }
  | { readonly data: null; readonly failed: true }
);

const DEFAULT_SKU: ResaleSkuId = "rtx4090";
const DEFAULT_CONDITION: ResaleCondition = "used";
const DEFAULT_RANGE: RangeId = "3M";
const TREND_DAYS = 30;
const RECENT_SALES = 6;

export function parseFinderUrl(search: string) {
  const params = new URLSearchParams(search);
  return {
    sku: SKU_ORDER.find((s) => s === params.get("gpu")) ?? DEFAULT_SKU,
    condition: CONDITIONS.find((c) => c.id === params.get("seg"))?.id ?? DEFAULT_CONDITION,
    range: RANGES.find((r) => r.id === params.get("range"))?.id ?? DEFAULT_RANGE,
  };
}

/** hc rewrites a trailing `/index` segment to `/`; restore it so `/api/index` is reachable. */
const indexRouteFetch: typeof fetch = (input, init) =>
  fetch(String(input).replace(/\/api(?=\?|$)/, "/api/index"), init);

function httpError(status: number): Error {
  return new Error(`Request failed with HTTP ${status}`);
}

function fetchAll(
  sku: ResaleSkuId,
  condition: ResaleCondition,
  signal: AbortSignal,
): Promise<Responses> {
  const query = { sku, condition };
  const init = { signal };
  return Promise.all([
    apiClient.api.index
      .$get({ query: { ...query, range: "ALL" } }, { init, fetch: indexRouteFetch })
      .then((res) => {
        if (!res.ok) throw httpError(res.status);
        return res.json();
      }),
    apiClient.api.listings.$get({ query }, { init }).then((res) => {
      if (!res.ok) throw httpError(res.status);
      return res.json();
    }),
    apiClient.api.sources.compare.$get({ query }, { init }).then((res) => {
      if (!res.ok) throw httpError(res.status);
      return res.json();
    }),
  ]);
}

function toView([index, listings, sources]: Responses): FinderView | null {
  const typical = index.quote.valueJpy;
  if (typical === null || index.band === null || index.asOfDate === null) return null;

  const points = index.series.flatMap((p) =>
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
  const monthAgo = points.at(-1 - TREND_DAYS)?.value;
  const byPrice = listings.activeListings.toSorted((a, b) => a.priceJpy - b.priceJpy);

  return {
    asOfDate: index.asOfDate,
    market: { typical, low: index.band.low, high: index.band.high },
    sampleCount: index.quote.sampleCount,
    provisional: index.quote.provisional,
    riskExcludedCount: index.quote.riskExcludedCount,
    trend30d: monthAgo === undefined ? null : (typical - monthAgo) / monthAgo,
    amazonNew: index.quote.amazonNewPriceJpy,
    points,
    listings: byPrice.filter((l) => l.risk?.level !== "danger"),
    riskyListings: byPrice.filter((l) => l.risk?.level === "danger"),
    sales: listings.recentTransactions.slice(0, RECENT_SALES),
    sites: sources.sources
      .map((s) => ({
        sourceId: s.sourceId,
        typical: s.medianTransactionPriceJpy,
        sales: s.transactionCount7d,
      }))
      .toSorted((a, b) => (b.typical ?? 0) - (a.typical ?? 0)),
  };
}

export function useResaleData() {
  const [initial] = useState(() => parseFinderUrl(window.location.search));
  const [sku, setSku] = useState<ResaleSkuId>(initial.sku);
  const [condition, setCondition] = useState<ResaleCondition>(initial.condition);
  const [range, setRange] = useState<RangeId>(initial.range);

  useEffect(() => {
    const params = new URLSearchParams({ gpu: sku, seg: condition, range });
    window.history.replaceState(null, "", `${window.location.pathname}?${params}`);
  }, [sku, condition, range]);

  const key = `${sku}:${condition}`;
  const [state, setState] = useState<Remote | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetchAll(sku, condition, controller.signal).then(
      (data) => setState({ key, data, failed: false }),
      () => {
        if (!controller.signal.aborted) setState({ key, data: null, failed: true });
      },
    );
    return () => controller.abort();
  }, [key, sku, condition]);

  const remote = state?.key === key ? state : null;
  return {
    sku,
    setSku,
    condition,
    setCondition,
    range,
    setRange,
    loading: remote === null,
    failed: remote?.failed === true,
    view: remote?.data ? toView(remote.data) : null,
  };
}
