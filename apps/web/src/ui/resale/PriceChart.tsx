import { RESALE_CONDITIONS, RESALE_SKU_IDS } from "@c0mpiled/domain";
import { useEffect, useState } from "react";
import { apiClient } from "../../lib/api.js";
import { jpy, shortDate } from "./format.js";
import { amazonSeries, type IndexValue } from "./market.js";
import { RANGES, type RangeId } from "./useResaleData.js";

export interface ChartPoint {
  readonly date: string;
  readonly value: number;
  readonly benchmark: number | null;
  readonly sampleCount: number;
}

const RANGE_DAYS: Record<RangeId, number> = { "1W": 7, "1M": 30, "3M": 90, ALL: 180 };
const W = 900;
const H = 420;
const PAD = { top: 36, right: 84, bottom: 30, left: 4 };
const INNER_W = W - PAD.left - PAD.right;
const INNER_H = H - PAD.top - PAD.bottom;
const RESALE_COLOR = "#1f5eff";
const BENCHMARK_COLOR = "#8a8f98";

function niceStep(span: number): number {
  const raw = span / 5;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
}

export function chartLayout(points: readonly ChartPoint[]) {
  const values = points.flatMap((p) => (p.benchmark === null ? [p.value] : [p.value, p.benchmark]));
  if (values.length === 0) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const step = niceStep(Math.max(1000, max - min));
  const lo = Math.floor((min - step * 0.3) / step) * step;
  const hi = Math.ceil((max + step * 0.3) / step) * step;
  const x = (i: number) =>
    points.length < 2 ? PAD.left + INNER_W / 2 : PAD.left + (i / (points.length - 1)) * INNER_W;
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * INNER_H;
  const path = (pick: (p: ChartPoint) => number | null) => {
    let d = "";
    let pen = false;
    points.forEach((p, i) => {
      const v = pick(p);
      if (v === null) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
      pen = true;
    });
    return d.trim();
  };
  const ticks: number[] = [];
  for (let t = lo; t <= hi; t += step) ticks.push(t);
  const labelEvery = Math.max(1, Math.ceil(points.length / 5));
  return {
    x,
    y,
    ticks,
    labels: points.flatMap((p, i) => (i % labelEvery === 0 ? [{ i, date: p.date }] : [])),
    resale: path((p) => p.value),
    benchmark: path((p) => p.benchmark),
  };
}

function PriceChart({ points }: { points: readonly ChartPoint[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const layout = chartLayout(points);
  if (!layout) {
    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg" role="img" aria-label="No price data">
        <rect width={W} height={H} fill="#fff" />
        <text x={W / 2} y={H / 2} className="axis-label" textAnchor="middle">
          No price data for this range
        </text>
      </svg>
    );
  }
  const { x, y } = layout;
  const last = points[points.length - 1];
  const hovered = hover === null ? undefined : points[hover];

  function onMove(e: React.MouseEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.round(((px - PAD.left) / INNER_W) * (points.length - 1));
    setHover(Math.min(points.length - 1, Math.max(0, i)));
  }

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="chart-svg"
      onMouseMove={onMove}
      onMouseLeave={() => setHover(null)}
      role="img"
      aria-label="Daily resale index and Amazon new price history"
    >
      <defs>
        <linearGradient id="fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={RESALE_COLOR} stopOpacity="0.12" />
          <stop offset="100%" stopColor={RESALE_COLOR} stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width={W} height={H} fill="#fff" />
      <g className="axis-label">
        <line
          x1={PAD.left}
          x2={PAD.left + 18}
          y1={12}
          y2={12}
          stroke={RESALE_COLOR}
          strokeWidth={2}
        />
        <text x={PAD.left + 24} y={16}>
          Resale index
        </text>
        <line
          x1={PAD.left + 130}
          x2={PAD.left + 148}
          y1={12}
          y2={12}
          stroke={BENCHMARK_COLOR}
          strokeWidth={1.5}
          strokeDasharray="5 4"
        />
        <text x={PAD.left + 154} y={16}>
          Amazon new
        </text>
      </g>
      {layout.ticks.map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="grid-line" />
          <text x={W - PAD.right + 10} y={y(t) + 4} className="axis-label">
            {jpy(t)}
          </text>
        </g>
      ))}
      {layout.labels.map(({ i, date }) => (
        <text
          key={date}
          x={x(i)}
          y={H - 6}
          className="axis-label"
          textAnchor={i === 0 && points.length > 1 ? "start" : "middle"}
        >
          {shortDate(date)}
        </text>
      ))}
      {points.length > 1 ? (
        <path
          d={`${layout.resale} L${x(points.length - 1).toFixed(1)},${PAD.top + INNER_H} L${x(0).toFixed(1)},${PAD.top + INNER_H} Z`}
          fill="url(#fill)"
        />
      ) : null}
      <path
        d={layout.benchmark}
        fill="none"
        stroke={BENCHMARK_COLOR}
        strokeWidth={1.5}
        strokeDasharray="5 4"
      />
      <path d={layout.resale} className="chart-line" />
      {last ? (
        <g>
          <circle cx={x(points.length - 1)} cy={y(last.value)} r={3} className="chart-dot" />
          <rect
            x={W - PAD.right + 4}
            y={y(last.value) - 11}
            width={78}
            height={22}
            rx={3}
            className="last-box"
          />
          <text
            x={W - PAD.right + 43}
            y={y(last.value) + 4}
            className="last-label"
            textAnchor="middle"
          >
            {jpy(last.value)}
          </text>
        </g>
      ) : null}
      {hovered && hover !== null ? (
        <g>
          <line
            x1={x(hover)}
            x2={x(hover)}
            y1={PAD.top}
            y2={PAD.top + INNER_H}
            className="hover-line"
          />
          {hovered.benchmark === null ? null : (
            <circle cx={x(hover)} cy={y(hovered.benchmark)} r={3} fill={BENCHMARK_COLOR} />
          )}
          <circle cx={x(hover)} cy={y(hovered.value)} r={4} className="chart-dot" />
          <text
            x={Math.min(x(hover) + 8, W - PAD.right - 330)}
            y={PAD.top + 14}
            className="hover-label"
          >
            {shortDate(hovered.date)} · {jpy(hovered.value)} · {hovered.sampleCount} sales
            {hovered.benchmark === null ? "" : ` · Amazon new ${jpy(hovered.benchmark)}`}
          </text>
        </g>
      ) : null}
    </svg>
  );
}

function parseSegment(segmentId: string | undefined) {
  const [skuPart, conditionPart] = segmentId?.split(":") ?? [];
  const sku = RESALE_SKU_IDS.find((id) => id === skuPart);
  const condition = RESALE_CONDITIONS.find((c) => c === conditionPart);
  return sku && condition ? { sku, condition } : null;
}

function localPoints(series: readonly IndexValue[], range: RangeId): ChartPoint[] {
  const visible = series.slice(-RANGE_DAYS[range]);
  const skuId = visible[0]?.segmentId.split(":")[0];
  const amazon = skuId ? amazonSeries(skuId, "new", "complete") : [];
  let ai = 0;
  let benchmark: number | null = null;
  return visible.map((v) => {
    while (ai < amazon.length && (amazon[ai]?.date ?? "") <= v.date) {
      benchmark = amazon[ai]?.priceJpy ?? benchmark;
      ai += 1;
    }
    return { date: v.date, value: v.valueJpy, benchmark, sampleCount: v.sampleCount };
  });
}

function useApiPoints(segmentId: string | undefined, range: RangeId) {
  const [loaded, setLoaded] = useState<{ key: string; points: ChartPoint[] } | null>(null);
  const key = `${segmentId ?? ""}|${range}`;

  useEffect(() => {
    const segment = parseSegment(segmentId);
    if (!segment) return;
    let cancelled = false;
    apiClient.api.index
      .$get({ query: { ...segment, range } })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (cancelled) return;
        setLoaded({
          key,
          points: json.series.flatMap((v) =>
            v.valueJpy === null
              ? []
              : [
                  {
                    date: v.date,
                    value: v.valueJpy,
                    benchmark: v.amazonNewPriceJpy,
                    sampleCount: v.sampleCount,
                  },
                ],
          ),
        });
      })
      .catch(() => {
        if (!cancelled) setLoaded(null);
      });
    return () => {
      cancelled = true;
    };
  }, [key, segmentId, range]);

  return loaded?.key === key && loaded.points.length > 0 ? loaded.points : null;
}

interface PriceHistoryProps {
  readonly series: readonly IndexValue[];
  readonly range: RangeId;
  readonly onRange: (id: RangeId) => void;
}

export function PriceHistory({ series, range, onRange }: PriceHistoryProps) {
  const apiPoints = useApiPoints(series[0]?.segmentId, range);
  return (
    <section className="chart-block">
      <div className="block-head">
        <h2>Price history</h2>
        <div className="tabs">
          {RANGES.map((r) => (
            <button key={r.id} className={r.id === range ? "on" : ""} onClick={() => onRange(r.id)}>
              {r.id}
            </button>
          ))}
        </div>
      </div>
      <PriceChart points={apiPoints ?? localPoints(series, range)} />
    </section>
  );
}
