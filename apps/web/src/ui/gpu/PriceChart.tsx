import { useState } from "react";
import { jpy, pct, trendClass } from "./format.js";

export interface ChartPoint {
  readonly date: string;
  readonly value: number;
  readonly sampleCount: number;
}

export interface ChartDeal {
  readonly id: string;
  readonly date: string;
  readonly price: number;
  readonly source: "mercari" | "yahoo_auctions";
}

const W = 680;
const H = 300;
const PAD = { top: 14, right: 78, bottom: 28, left: 12 };

export function PriceChart({
  points,
  deals,
  reference,
}: {
  points: readonly ChartPoint[];
  deals: readonly ChartDeal[];
  reference: readonly { date: string; priceJpy: number }[];
}) {
  const [hover, setHover] = useState<number | null>(null);
  const dateIndex = new Map(points.map((p, i) => [p.date, i]));
  const refInRange = reference.filter((r) => dateIndex.has(r.date));
  const dealsInRange = deals.filter((d) => dateIndex.has(d.date));

  const lineValues = points.map((p) => p.value);
  const all = [...lineValues, ...dealsInRange.map((d) => d.price), ...refInRange.map((r) => r.priceJpy)];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = Math.max(1, max - min);
  const lo = min - span * 0.06;
  const hi = max + span * 0.06;
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (i / Math.max(1, points.length - 1)) * innerW;
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * innerH;

  const first = points[0];
  const last = points[points.length - 1];
  const change = first && last ? (last.value / first.value - 1) * 100 : 0;
  const tone = trendClass(change);
  const path = (vals: readonly { i: number; v: number }[]) =>
    vals.map((p, k) => `${k === 0 ? "M" : "L"}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const line = path(points.map((p, i) => ({ i, v: p.value })));
  const area = `${line} L${x(points.length - 1).toFixed(1)},${PAD.top + innerH} L${x(0).toFixed(1)},${PAD.top + innerH} Z`;
  const refLine = path(refInRange.map((r) => ({ i: dateIndex.get(r.date) ?? 0, v: r.priceJpy })));

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => lo + (hi - lo) * t);
  const labelEvery = Math.ceil(points.length / 5);
  const hovered = hover === null ? null : points[hover];
  const totalDeals = dealsInRange.length;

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
          High <b>{jpy(Math.max(...lineValues))}</b>
        </span>
        <span>
          Low <b>{jpy(Math.min(...lineValues))}</b>
        </span>
        <span>
          Deals <b>{totalDeals}</b>
        </span>
        {hovered ? (
          <span className="chart-hover">
            {hovered.date} <b>{jpy(hovered.value)}</b> · n={hovered.sampleCount}
          </span>
        ) : null}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={`chart-svg ${tone}`}
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
        role="img"
        aria-label="Index history"
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="grid-line" />
            <text x={W - PAD.right + 6} y={y(t) + 4} className="axis-label">
              {jpy(Math.round(t / 1000) * 1000)}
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
        {dealsInRange.map((d) => (
          <circle
            key={d.id}
            cx={x(dateIndex.get(d.date) ?? 0)}
            cy={y(d.price)}
            r={2.4}
            className={`deal ${d.source}`}
          />
        ))}
        {refInRange.length > 0 ? <path d={refLine} className="ref-line" /> : null}
        <path d={line} className="chart-line" />
        {last ? <circle cx={x(points.length - 1)} cy={y(last.value)} r={4} className="chart-dot" /> : null}
        {hovered && hover !== null ? (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + innerH} className="hover-line" />
            <circle cx={x(hover)} cy={y(hovered.value)} r={4} className="chart-dot" />
          </g>
        ) : null}
      </svg>
      <div className="legend">
        <span>
          <i className="lg-line" /> Index (7-day median of deals)
        </span>
        <span>
          <i className="lg-dot mercari" /> Mercari sold
        </span>
        <span>
          <i className="lg-dot yahoo_auctions" /> Yahoo! Auctions winning bid
        </span>
        {refInRange.length > 0 ? (
          <span>
            <i className="lg-ref" /> Amazon lowest list price
          </span>
        ) : null}
      </div>
    </div>
  );
}
