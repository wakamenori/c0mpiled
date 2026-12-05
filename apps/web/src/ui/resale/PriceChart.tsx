import { useState } from "react";
import { jpy, shortDate } from "./format.js";
import { RANGES, type RangeId } from "./labels.js";
import type { ChartPoint } from "./useResaleData.js";

const W = 320;
const H = 180;
const PAD = { top: 10, right: 6, bottom: 20, left: 38 };
const INNER_W = W - PAD.left - PAD.right;
const INNER_H = H - PAD.top - PAD.bottom;

function niceStep(span: number): number {
  const raw = span / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
}

function compactYen(v: number): string {
  return v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : `${Math.round(v / 1000)}k`;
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
  const labelEvery = Math.max(1, Math.ceil(points.length / 4));
  return {
    x,
    y,
    ticks,
    labels: points.flatMap((p, i) => (i % labelEvery === 0 ? [{ i, date: p.date }] : [])),
    resale: path((p) => p.value),
    benchmark: path((p) => p.benchmark),
  };
}

function Chart({ points }: { points: readonly ChartPoint[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const layout = chartLayout(points);
  const last = points.at(-1);
  if (!layout || !last) return <p className="empty">No price history yet.</p>;
  const { x, y } = layout;
  const lastIndex = points.length - 1;
  const hovered = hover === null ? undefined : points[hover];

  function onMove(e: React.MouseEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.round(((px - PAD.left) / INNER_W) * lastIndex);
    setHover(Math.min(lastIndex, Math.max(0, i)));
  }

  return (
    <>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="chart"
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
        role="img"
        aria-label="Typical sold price and Amazon new price over time"
      >
        {layout.ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="grid" />
            <text x={PAD.left - 5} y={y(t) + 3} textAnchor="end" className="axis">
              {compactYen(t)}
            </text>
          </g>
        ))}
        {layout.labels.map(({ i, date }) => (
          <text
            key={date}
            x={x(i)}
            y={H - 4}
            textAnchor={i === 0 ? "start" : "middle"}
            className="axis"
          >
            {shortDate(date)}
          </text>
        ))}
        <path d={layout.benchmark} className="line-new" />
        <path d={layout.resale} className="line-used" />
        <circle cx={x(lastIndex)} cy={y(last.value)} r={3.5} className="dot-used" />
        {hovered && hover !== null ? (
          <g>
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={PAD.top}
              y2={PAD.top + INNER_H}
              className="hover"
            />
            <circle cx={x(hover)} cy={y(hovered.value)} r={3.5} className="dot-used" />
          </g>
        ) : null}
      </svg>
      <p className="chart-note num">
        {hovered
          ? `${shortDate(hovered.date)} · ${jpy(hovered.value)} typical · ${hovered.sampleCount} sales`
          : "Hover the chart for daily values."}
      </p>
    </>
  );
}

interface Props {
  readonly points: readonly ChartPoint[];
  readonly conditionLabel: string;
  readonly range: RangeId;
  readonly onRange: (id: RangeId) => void;
}

export function PriceHistory({ points, conditionLabel, range, onRange }: Props) {
  const days = RANGES.find((r) => r.id === range)?.days ?? null;
  return (
    <section className="card">
      <div className="card-head">
        <h3>Price over time</h3>
        <div className="tabs">
          {RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              className={r.id === range ? "on" : ""}
              aria-pressed={r.id === range}
              onClick={() => onRange(r.id)}
            >
              {r.id}
            </button>
          ))}
        </div>
      </div>
      <div className="legend">
        <span>
          <i className="used" />
          {conditionLabel} typical
        </span>
        <span>
          <i className="new" />
          New (Amazon)
        </span>
      </div>
      <Chart points={days === null ? points : points.slice(-days)} />
    </section>
  );
}
