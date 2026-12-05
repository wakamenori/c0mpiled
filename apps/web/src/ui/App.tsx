import { useMemo, useState } from "react";
import {
  AS_OF,
  CONDITIONS,
  REGIONS,
  SKUS,
  getQuote,
  marketChangePct,
  skuLabel,
  type Condition,
  type Region,
  type PricePoint,
} from "../modules/gpu-resale-index/market.js";
import { PriceChart } from "./gpu/PriceChart.js";
import { pct, trendClass, usd } from "./gpu/format.js";

type Range = "1M" | "3M";

// Optional deep link for demos: ?sku=b200-sxm&cond=Like+New&region=US&range=3M
const params = new URLSearchParams(window.location.search);
function pick<T extends string>(raw: string | null, allowed: readonly T[], fallback: T): T {
  return allowed.find((v) => v === raw) ?? fallback;
}
const INITIAL = {
  sku: pick(params.get("sku"), SKUS.map((s) => s.id), "h100-sxm"),
  condition: pick<Condition>(params.get("cond"), CONDITIONS, "Used"),
  region: pick<Region>(params.get("region"), REGIONS, "Tokyo"),
  range: pick<Range>(params.get("range"), ["1M", "3M"], "1M"),
};

function arrow(value: number): string {
  if (value > 0.005) return "▲";
  if (value < -0.005) return "▼";
  return "■";
}

function Sparkline({ points }: { points: readonly PricePoint[] }) {
  const prices = points.map((p) => p.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const span = Math.max(1, max - min);
  const d = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${((i / (points.length - 1)) * 100).toFixed(1)},${(28 - ((p.price - min) / span) * 26).toFixed(1)}`)
    .join(" ");
  const first = points[0]?.price ?? 0;
  const last = points[points.length - 1]?.price ?? 0;
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className={`spark ${trendClass(last - first)}`}>
      <path d={d} />
    </svg>
  );
}

export function App() {
  const [skuId, setSkuId] = useState<string>(INITIAL.sku);
  const [condition, setCondition] = useState<Condition>(INITIAL.condition);
  const [region, setRegion] = useState<Region>(INITIAL.region);
  const [range, setRange] = useState<Range>(INITIAL.range);

  const quote = getQuote(skuId, condition, region);
  const sku = quote.segment.sku;
  const history = useMemo(
    () => (range === "1M" ? quote.history.slice(-30) : quote.history),
    [quote, range],
  );
  const tickers = SKUS.map((s) => getQuote(s.id, condition, region));
  const regional = REGIONS.map((r) => getQuote(skuId, condition, r));
  const usPrice = regional.find((q) => q.segment.region === "US")?.price ?? quote.price;
  const regionalMax = Math.max(...regional.map((q) => q.price));
  const lowest = quote.listings[0];
  const medianIdx = quote.listings.reduce(
    (best, l, i, arr) => (Math.abs(l.diffPct) < Math.abs(arr[best]?.diffPct ?? Infinity) ? i : best),
    0,
  );
  const market = marketChangePct();

  return (
    <main className="terminal">
      <header className="topbar">
        <div className="brand">
          <span className="logo">GRX</span>
          <div>
            <h1>GPU Resale Index</h1>
            <p className="sub">Secondary-market prices for data-center GPUs · USD per card</p>
          </div>
        </div>
        <div className="topbar-right">
          <span className="sample-badge">SAMPLE DATA · fictional sellers &amp; prices</span>
          <span className="asof">
            As of {AS_OF} · Market (Used, all) <b className={trendClass(market)}>{pct(market, 2)}</b>
          </span>
        </div>
      </header>

      <nav className="selectors" aria-label="Segment">
        <div className="sel-group">
          <span className="sel-label">Condition</span>
          {CONDITIONS.map((c) => (
            <button key={c} className={c === condition ? "seg on" : "seg"} onClick={() => setCondition(c)}>
              {c}
            </button>
          ))}
        </div>
        <div className="sel-group">
          <span className="sel-label">Region</span>
          {REGIONS.map((r) => (
            <button key={r} className={r === region ? "seg on" : "seg"} onClick={() => setRegion(r)}>
              {r}
            </button>
          ))}
        </div>
      </nav>

      <section className="ticker" aria-label="Index ticker">
        {tickers.map((q) => (
          <button
            key={q.segment.key}
            className={q.segment.sku.id === skuId ? "tick on" : "tick"}
            onClick={() => setSkuId(q.segment.sku.id)}
          >
            <span className="tick-name">
              {q.segment.sku.model} <em>{q.segment.sku.form}</em> {q.segment.sku.memory}
            </span>
            <span className="tick-price">{usd(q.price)}</span>
            <span className={`tick-chg ${trendClass(q.changePct)}`}>
              {arrow(q.changePct)} {pct(q.changePct)}
            </span>
            <Sparkline points={q.history.slice(-30)} />
          </button>
        ))}
      </section>

      <section className="hero">
        <div>
          <div className="hero-label">
            {skuLabel(sku)} · {condition} · {region}
          </div>
          <div className="hero-price">
            {usd(quote.price)}
            <span className={`hero-chg ${trendClass(quote.changePct)}`}>
              {arrow(quote.changePct)} {pct(quote.changePct, 2)} 1D
            </span>
          </div>
        </div>
        <div className="hero-meta">
          <div>
            <span>Listings</span>
            <b>{quote.listings.length}</b>
          </div>
          <div>
            <span>Units offered</span>
            <b>{quote.totalUnits}</b>
          </div>
          <div>
            <span>Best ask</span>
            <b className="best">{lowest ? usd(lowest.price) : "—"}</b>
          </div>
          <div>
            <span>vs US</span>
            <b className={trendClass(quote.price - usPrice)}>{pct((quote.price / usPrice - 1) * 100)}</b>
          </div>
        </div>
      </section>

      <section className="middle">
        <article className="panel">
          <div className="panel-head">
            <h2>Index history</h2>
            <div className="range">
              {(["1M", "3M"] as const).map((r) => (
                <button key={r} className={r === range ? "seg on" : "seg"} onClick={() => setRange(r)}>
                  {r}
                </button>
              ))}
            </div>
          </div>
          <PriceChart points={history} />
        </article>

        <article className="panel">
          <div className="panel-head">
            <h2>Seller listings</h2>
            <span className="panel-note">Index = median ask</span>
          </div>
          <table className="book">
            <thead>
              <tr>
                <th>Seller</th>
                <th>Type</th>
                <th className="num">Ask / card</th>
                <th className="num">Qty</th>
                <th className="num">vs Index</th>
              </tr>
            </thead>
            <tbody>
              {quote.listings.map((l, i) => {
                const isLow = i === 0;
                const isMedian = i === medianIdx;
                return (
                  <tr key={l.seller} className={isLow ? "row-low" : isMedian ? "row-median" : ""}>
                    <td>
                      {l.seller}
                      {isLow ? <span className="tag low">LOWEST</span> : null}
                      {isMedian ? <span className="tag med">MEDIAN</span> : null}
                    </td>
                    <td className="muted">{l.kind}</td>
                    <td className="num strong">{usd(l.price)}</td>
                    <td className="num">{l.quantity}</td>
                    <td className={`num ${trendClass(l.diffPct)}`}>{pct(l.diffPct)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2}>Index (median)</td>
                <td className="num strong">{usd(quote.price)}</td>
                <td className="num">{quote.totalUnits}</td>
                <td className="num">—</td>
              </tr>
            </tfoot>
          </table>
        </article>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>
            Regional spread · {skuLabel(sku)} · {condition}
          </h2>
          <span className="panel-note">Same configuration, different market</span>
        </div>
        <div className="regions">
          {regional.map((q) => {
            const vsUs = (q.price / usPrice - 1) * 100;
            return (
              <button
                key={q.segment.region}
                className={q.segment.region === region ? "region on" : "region"}
                onClick={() => setRegion(q.segment.region)}
              >
                <div className="region-top">
                  <span className="region-name">{q.segment.region}</span>
                  <span className={`tick-chg ${trendClass(q.changePct)}`}>{pct(q.changePct)} 1D</span>
                </div>
                <div className="region-price">{usd(q.price)}</div>
                <div className="bar">
                  <div style={{ width: `${(q.price / regionalMax) * 100}%` }} />
                </div>
                <div className="region-foot">
                  <span>
                    vs US{" "}
                    <b className={trendClass(vsUs)}>{q.segment.region === "US" ? "base" : pct(vsUs)}</b>
                  </span>
                  <span>
                    {q.listings.length} sellers · {q.totalUnits} units
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <footer className="foot">
        Sample data for a hackathon demo. All sellers (Kumo Hardware Exchange, Northwind GPU Brokers, ByteBay Auctions, …),
        listings and prices are fictional and do not reflect real market prices.
      </footer>
    </main>
  );
}
