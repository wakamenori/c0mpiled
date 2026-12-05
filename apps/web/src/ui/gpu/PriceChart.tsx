import { useState } from "react";
import type { PricePoint } from "../../modules/gpu-resale-index/market.js";
import { pct, trendClass, usd } from "./format.js";

const W = 640;
const H = 280;
const PAD = { top: 16, right: 64, bottom: 28, left: 12 };

export function PriceChart({ points }: { points: readonly PricePoint[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const prices = points.map((p) => p.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const span = Math.max(1, max - min);
  const lo = min - span * 0.12;
  const hi = max + span * 0.12;
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (i / Math.max(1, points.length - 1)) * innerW;
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * innerH;

  const first = points[0];
  const last = points[points.length - 1];
  const change = first && last ? (last.price / first.price - 1) * 100 : 0;
  const tone = trendClass(change);

  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.price).toFixed(1)}`).join(" ");
  const area = `${line} L${x(points.length - 1).toFixed(1)},${PAD.top + innerH} L${x(0).toFixed(1)},${PAD.top + innerH} Z`;

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => lo + (hi - lo) * t);
  const labelEvery = Math.ceil(points.length / 5);
  const hovered = hover === null ? null : points[hover];

  function onMove(e: React.MouseEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.round(((px - PAD.left) / innerW) * (points.length - 1));
    setHover(Math.min(points.length - 1, Math.max(0, i)));
  }

  return (
    <div className="chart">
      <div className="chart-stats">
        <span>
          Period <b className={tone}>{pct(change)}</b>
        </span>
        <span>
          High <b>{usd(max)}</b>
        </span>
        <span>
          Low <b>{usd(min)}</b>
        </span>
        {hovered ? (
          <span className="chart-hover">
            {hovered.date} <b>{usd(hovered.price)}</b>
          </span>
        ) : null}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={`chart-svg ${tone}`}
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
        role="img"
        aria-label="Price history"
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="grid-line" />
            <text x={W - PAD.right + 6} y={y(t) + 4} className="axis-label">
              {usd(t)}
            </text>
          </g>
        ))}
        {points.map((p, i) =>
          i % labelEvery === 0 ? (
            <text key={p.date} x={x(i)} y={H - 8} className="axis-label" textAnchor={i === 0 ? "start" : "middle"}>
              {p.date.slice(5)}
            </text>
          ) : null,
        )}
        <path d={area} className="chart-area" />
        <path d={line} className="chart-line" />
        {last ? (
          <g>
            <circle cx={x(points.length - 1)} cy={y(last.price)} r={4} className="chart-dot" />
          </g>
        ) : null}
        {hovered && hover !== null ? (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + innerH} className="hover-line" />
            <circle cx={x(hover)} cy={y(hovered.price)} r={4} className="chart-dot" />
          </g>
        ) : null}
      </svg>
    </div>
  );
}
