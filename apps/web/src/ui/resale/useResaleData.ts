import { useState } from "react";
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
  type PackagingFilter,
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

export const RANGES = [
  { id: "1W", days: 7 },
  { id: "1M", days: 30 },
  { id: "3M", days: 90 },
  { id: "ALL", days: Number.POSITIVE_INFINITY },
] as const;
export type RangeId = (typeof RANGES)[number]["id"];

// Optional deep link for demos: ?gpu=h100&seg=used&range=ALL&check=230000
const params = new URLSearchParams(window.location.search);
const INITIAL_SKU = SKUS.find((s) => s.id === params.get("gpu"))?.id ?? "rtx4090";
const INITIAL_SEG = SEGMENTS.find((s) => s.id === params.get("seg"))?.id ?? "used";
const INITIAL_RANGE = RANGES.find((r) => r.id === params.get("range"))?.id ?? "3M";
const INITIAL_CHECK = params.get("check") ?? "";

export function useResaleData() {
  const [skuId, setSkuId] = useState<string>(INITIAL_SKU);
  const [segId, setSegId] = useState<string>(INITIAL_SEG);
  const [range, setRange] = useState<RangeId>(INITIAL_RANGE);
  const [checkText, setCheckText] = useState<string>(INITIAL_CHECK);
  const seg = SEGMENTS.find((s) => s.id === segId) ?? SEGMENTS[1];
  const name = SKUS.find((s) => s.id === skuId)?.name ?? skuId;

  const q = quote(skuId, seg.condition, seg.packaging);
  const band = priceBand(skuId, seg.condition, seg.packaging);
  const days = RANGES.find((r) => r.id === range)?.days ?? 90;
  const visible = Number.isFinite(days) ? q.series.slice(-days) : q.series;
  const threeMonthsAgo = q.series[q.series.length - 91]?.valueJpy;
  const change3m = threeMonthsAgo ? (q.value / threeMonthsAgo - 1) * 100 : 0;

  const amazonRef = amazonSeries(skuId, "new", "complete");
  const amazonNew = amazonRef[amazonRef.length - 1]?.priceJpy ?? null;

  const listings = activeListings(skuId, seg.condition, seg.packaging);
  // Latest 8 deals, plus any deal in the index window that was excluded as "danger".
  const recent = recentTransactions(skuId, seg.condition, seg.packaging, 80);
  const windowStart = q.series[q.series.length - 7]?.date ?? AS_OF;
  const sales = recent.filter(
    (t, i) => i < 8 || (t.risk?.level === "danger" && t.closedAt >= windowStart),
  );
  const bySource = sourceComparison(skuId, seg.condition, seg.packaging);

  return {
    skuId,
    setSkuId,
    seg,
    setSegId,
    range,
    setRange,
    checkText,
    setCheckText,
    name,
    quote: q,
    band,
    visible,
    change3m,
    amazonNew,
    sales,
    listings,
    bySource,
  };
}
