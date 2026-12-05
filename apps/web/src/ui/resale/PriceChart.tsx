import { useState } from "react";
import { jpy, shortDate } from "./format.js";
import type { IndexValue } from "./market.js";
import { RANGES, type RangeId } from "./useResaleData.js";

interface ChartPoint {
  readonly date: string;
  readonly value: number;
  readonly sampleCount: number;
}

const W = 900;
const H = 420;
const PAD = { top: 16, right: 84, bottom: 30, left: 4 };

function niceStep(span: number): number {
  const raw = span / 5;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
}

function PriceChart({ points }: { points: readonly ChartPoint[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const step = niceStep(Math.max(1000, max - min));
  const lo = Math.floor((min - step * 0.3) / step) * step;
  const hi = Math.ceil((max + step * 0.3) / step) * step;
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (i / Math.max(1, points.length - 1)) * innerW;
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * innerH;

  const line = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`)
    .join(" ");
  const area = `${line} L${x(points.length - 1).toFixed(1)},${PAD.top + innerH} L${x(0).toFixed(1)},${PAD.top + innerH} Z`;
  const ticks: number[] = [];
  for (let t = lo; t <= hi + 1; t += step) ticks.push(t);
  const labelEvery = Math.max(1, Math.ceil(points.length / 4));
  const last = points[points.length - 1];
  const hovered = hover === null ? null : points[hover];

  function onMove(e: React.MouseEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.round(((px - PAD.left) / innerW) * (points.length - 1));
    setHover(Math.min(points.length - 1, Math.max(0, i)));
  }

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="chart-svg"
      onMouseMove={onMove}
      onMouseLeave={() => setHover(null)}
      role="img"
      aria-label="Market price history"
    >
      <defs>
        <linearGradient id="fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="#1f5eff" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#1f5eff" stopOpacity="0" />
        </linearGradient>
      </defs>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="grid-line" />
          <text x={W - PAD.right + 10} y={y(t) + 4} className="axis-label">
            {jpy(t)}
          </text>
        </g>
      ))}
      {points.map((p, i) =>
        i % labelEvery === 0 && i > 0 ? (
          <text key={p.date} x={x(i)} y={H - 6} className="axis-label" textAnchor="middle">
            {shortDate(p.date)}
          </text>
        ) : null,
      )}
      <path d={area} fill="url(#fill)" />
      <path d={line} className="chart-line" />
      {last ? (
        <g>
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
            y2={PAD.top + innerH}
            className="hover-line"
          />
          <circle cx={x(hover)} cy={y(hovered.value)} r={4} className="chart-dot" />
          <text
            x={Math.min(x(hover) + 8, W - PAD.right - 170)}
            y={PAD.top + 14}
            className="hover-label"
          >
            {shortDate(hovered.date)} · {jpy(hovered.value)} · {hovered.sampleCount} sales
          </text>
        </g>
      ) : null}
    </svg>
  );
}

interface PriceHistoryProps {
  readonly series: readonly IndexValue[];
  readonly range: RangeId;
  readonly onRange: (id: RangeId) => void;
}

export function PriceHistory({ series, range, onRange }: PriceHistoryProps) {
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
      <PriceChart
        points={series.map((v) => ({
          date: v.date,
          value: v.valueJpy,
          sampleCount: v.sampleCount,
        }))}
      />
    </section>
  );
}
