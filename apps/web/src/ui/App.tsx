import { useState } from "react";
import {
  AS_OF,
  CONDITIONS,
  CONDITION_LABEL,
  HISTORY_DAYS,
  PACKAGING_FILTERS,
  PACKAGING_LABEL,
  PACKAGING_SHORT,
  SKUS,
  activeListings,
  amazonSeries,
  quote,
  recentTransactions,
  sourceComparison,
  sourceName,
  tableCounts,
  transactionsSince,
  type Condition,
  type PackagingFilter,
  type SourceId,
} from "../modules/rtx4090-index/sample-data.js";
import { PriceChart } from "./gpu/PriceChart.js";
import { arrow, jpy, pct, trendClass } from "./gpu/format.js";

type Range = "1M" | "3M";
type BookView = "active" | "sold";

// Optional deep link for demos: ?cond=used&pack=complete&range=3M&book=sold
const params = new URLSearchParams(window.location.search);
function pick<T extends string>(raw: string | null, allowed: readonly T[], fallback: T): T {
  return allowed.find((v) => v === raw) ?? fallback;
}
const INITIAL = {
  condition: pick<Condition>(params.get("cond"), CONDITIONS, "used"),
  packaging: pick<PackagingFilter>(params.get("pack"), PACKAGING_FILTERS, "any"),
  range: pick<Range>(params.get("range"), ["1M", "3M"], "1M"),
  book: pick<BookView>(params.get("book"), ["active", "sold"], "active"),
};

const SKU = SKUS[0];

function Sparkline({ values }: { values: readonly number[] }) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);
  const d = values
    .map((v, i) => `${i === 0 ? "M" : "L"}${((i / Math.max(1, values.length - 1)) * 100).toFixed(1)},${(28 - ((v - min) / span) * 26).toFixed(1)}`)
    .join(" ");
  const first = values[0] ?? 0;
  const last = values[values.length - 1] ?? 0;
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className={`spark ${trendClass(last - first)}`}>
      <path d={d} />
    </svg>
  );
}

function SourceTag({ id }: { id: SourceId }) {
  return <span className={`src src-${id}`}>{sourceName(id)}</span>;
}

export function App() {
  const [condition, setCondition] = useState<Condition>(INITIAL.condition);
  const [packaging, setPackaging] = useState<PackagingFilter>(INITIAL.packaging);
  const [range, setRange] = useState<Range>(INITIAL.range);
  const [book, setBook] = useState<BookView>(INITIAL.book);

  const q = quote(condition, packaging);
  const visible = range === "1M" ? q.series.slice(-30) : q.series;
  const fromDate = visible[0]?.date ?? AS_OF;
  const deals = transactionsSince(condition, packaging, fromDate).map((t) => ({
    id: t.id,
    date: t.closedAt,
    price: t.priceJpy,
    source: t.sourceId,
  }));
  const amazonRef = amazonSeries("new", "complete");
  const amazonNew = amazonRef[amazonRef.length - 1]?.priceJpy ?? null;
  const amazonSame = amazonSeries(condition, packaging);

  const tickers = CONDITIONS.flatMap((c) =>
    (["complete", "loose"] as const).map((p) => quote(c, p)),
  );
  const listings = activeListings(condition, packaging);
  const sales = recentTransactions(condition, packaging, 10);
  // Auction current bids are not buy-now prices, so "lowest" and "≈ index" use fixed-price asks only.
  const fixedPrice = listings.filter((l) => l.sourceId !== "yahoo_auctions");
  const cheapest = fixedPrice[0];
  const nearIndex = fixedPrice.reduce<(typeof fixedPrice)[number] | undefined>(
    (best, l) => (best === undefined || Math.abs(l.priceJpy - q.value) < Math.abs(best.priceJpy - q.value) ? l : best),
    undefined,
  );
  const bySource = sourceComparison(condition, packaging);
  const sourceMax = Math.max(...bySource.map((s) => s.priceJpy ?? 0));

  return (
    <main className="terminal">
      <header className="topbar">
        <div className="brand">
          <span className="logo">4090</span>
          <div>
            <h1>RTX 4090 Resale Index · Japan</h1>
            <p className="sub">
              {SKU?.name} {SKU?.memory} · JPY per card · built from Mercari, Yahoo! Auctions and Amazon
            </p>
          </div>
        </div>
        <div className="topbar-right">
          <span className="sample-badge">SAMPLE DATA · not real Mercari / Yahoo! Auctions / Amazon prices</span>
          <span className="asof">
            As of {AS_OF} · Index = 7-day median of closed deals (Mercari sold + Yahoo! Auctions winning bids)
          </span>
        </div>
      </header>

      <section className="ticker" aria-label="Index ticker">
        {tickers.map((t) => {
          const on = t.condition === condition && t.packaging === packaging;
          return (
            <button
              key={`${t.condition}-${t.packaging}`}
              className={on ? "tick on" : "tick"}
              onClick={() => {
                setCondition(t.condition);
                setPackaging(t.packaging);
              }}
            >
              <span className="tick-name">
                <em>{CONDITION_LABEL[t.condition]}</em> · {PACKAGING_SHORT[t.packaging]}
              </span>
              <span className="tick-price">{jpy(t.value)}</span>
              <span className={`tick-chg ${trendClass(t.changePct)}`}>
                {arrow(t.changePct)} {pct(t.changePct)} <span className="muted">n={t.sampleCount}</span>
              </span>
              <Sparkline values={t.series.slice(-30).map((v) => v.valueJpy)} />
            </button>
          );
        })}
        <div className="tick ref">
          <span className="tick-name">
            <em>Amazon</em> · New reference
          </span>
          <span className="tick-price">{amazonNew === null ? "—" : jpy(amazonNew)}</span>
          <span className="tick-chg flat">Lowest list price</span>
          <Sparkline values={amazonRef.slice(-30).map((v) => v.priceJpy)} />
        </div>
      </section>

      <nav className="selectors" aria-label="Segment">
        <div className="sel-group">
          <span className="sel-label">Condition</span>
          {CONDITIONS.map((c) => (
            <button key={c} className={c === condition ? "seg on" : "seg"} onClick={() => setCondition(c)}>
              {CONDITION_LABEL[c]}
            </button>
          ))}
        </div>
        <div className="sel-group">
          <span className="sel-label">Box &amp; accessories</span>
          {PACKAGING_FILTERS.map((p) => (
            <button key={p} className={p === packaging ? "seg on" : "seg"} onClick={() => setPackaging(p)}>
              {PACKAGING_LABEL[p]}
            </button>
          ))}
        </div>
      </nav>

      <section className="hero">
        <div>
          <div className="hero-label">
            RTX 4090 · {CONDITION_LABEL[condition]} · {PACKAGING_LABEL[packaging]} · Japan
          </div>
          <div className="hero-price">
            {jpy(q.value)}
            <span className={`hero-chg ${trendClass(q.changePct)}`}>
              {arrow(q.changePct)} {pct(q.changePct, 2)} 1D
            </span>
          </div>
        </div>
        <div className="hero-meta">
          <div>
            <span>Sample (7d deals)</span>
            <b>{q.sampleCount}</b>
          </div>
          <div>
            <span>Active listings</span>
            <b>{listings.length}</b>
          </div>
          <div>
            <span>Cheapest buy-now</span>
            <b className="best">{cheapest ? jpy(cheapest.priceJpy) : "—"}</b>
          </div>
          <div>
            <span>vs Amazon new</span>
            <b className={amazonNew === null ? "flat" : trendClass(q.value - amazonNew)}>
              {amazonNew === null ? "—" : pct((q.value / amazonNew - 1) * 100)}
            </b>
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
          <PriceChart
            points={visible.map((v) => ({ date: v.date, value: v.valueJpy, sampleCount: v.sampleCount }))}
            deals={deals}
            reference={amazonSame}
          />
        </article>

        <article className="panel">
          <div className="panel-head">
            <h2>Listings</h2>
            <div className="range">
              <button className={book === "active" ? "seg on" : "seg"} onClick={() => setBook("active")}>
                Active asks
              </button>
              <button className={book === "sold" ? "seg on" : "seg"} onClick={() => setBook("sold")}>
                Recent deals
              </button>
            </div>
          </div>
          <div className="book-wrap">
            <table className="book">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Item</th>
                  <th className="num">{book === "active" ? "Price" : "Closed"}</th>
                  <th className="num">vs Index</th>
                </tr>
              </thead>
              <tbody>
                {book === "active"
                  ? listings.map((l) => {
                      const isLow = l.id === cheapest?.id;
                      const isMedian = l.id === nearIndex?.id && !isLow;
                      const diff = (l.priceJpy / q.value - 1) * 100;
                      return (
                        <tr key={l.id} className={isLow ? "row-low" : isMedian ? "row-median" : ""}>
                          <td>
                            <SourceTag id={l.sourceId} />
                          </td>
                          <td className="item">
                            {l.title}
                            {isLow ? <span className="tag low">LOWEST</span> : null}
                            {isMedian ? <span className="tag med">≈ INDEX</span> : null}
                            <span className="sub-note">
                              {l.sourceId === "yahoo_auctions" ? "current bid" : l.sourceId === "amazon" ? "list price" : "ask"}
                            </span>
                          </td>
                          <td className="num strong">{jpy(l.priceJpy)}</td>
                          <td className={`num ${trendClass(diff)}`}>{pct(diff)}</td>
                        </tr>
                      );
                    })
                  : sales.map((t) => {
                      const diff = (t.priceJpy / q.value - 1) * 100;
                      return (
                        <tr key={t.id}>
                          <td>
                            <SourceTag id={t.sourceId} />
                          </td>
                          <td className="item">
                            {t.title}
                            <span className="sub-note">
                              {t.sourceId === "mercari" ? "sold" : "winning bid"} · {t.closedAt.slice(5)}
                            </span>
                          </td>
                          <td className="num strong">{jpy(t.priceJpy)}</td>
                          <td className={`num ${trendClass(diff)}`}>{pct(diff)}</td>
                        </tr>
                      );
                    })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2}>Index (7-day median of deals, n={q.sampleCount})</td>
                  <td className="num strong">{jpy(q.value)}</td>
                  <td className="num">—</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </article>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>
            By source · {CONDITION_LABEL[condition]} · {PACKAGING_LABEL[packaging]}
          </h2>
          <span className="panel-note">Same condition, different marketplace</span>
        </div>
        <div className="regions">
          {bySource.map((s) => {
            const diff = s.priceJpy === null ? null : (s.priceJpy / q.value - 1) * 100;
            return (
              <div key={s.source.id} className={`region src-card-${s.source.id}`}>
                <div className="region-top">
                  <span className="region-name">
                    <SourceTag id={s.source.id} />
                  </span>
                  <span className={`tick-chg ${s.changePct === null ? "flat" : trendClass(s.changePct)}`}>
                    {s.changePct === null ? "" : `${pct(s.changePct)} 7D`}
                  </span>
                </div>
                <div className="region-label">{s.label}</div>
                <div className="region-price">{s.priceJpy === null ? "No data" : jpy(s.priceJpy)}</div>
                <div className="bar">
                  <div style={{ width: `${s.priceJpy === null ? 0 : (s.priceJpy / sourceMax) * 100}%` }} />
                </div>
                <div className="region-foot">
                  <span>
                    vs Index <b className={diff === null ? "flat" : trendClass(diff)}>{diff === null ? "—" : pct(diff)}</b>
                  </span>
                  <span>
                    {s.source.id === "amazon"
                      ? `${s.sampleCount} product pages · reference only`
                      : `${s.sampleCount} deals in 7 days`}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <footer className="foot">
        <div>
          SAMPLE DATA for a hackathon demo. Every listing, deal and price is fictional and generated; it is not data from Mercari,
          Yahoo! Auctions or Amazon. {HISTORY_DAYS} days of history.
        </div>
        <div className="schema">
          {tableCounts().map((t) => (
            <span key={t.table}>
              {t.table} <b>{t.rows.toLocaleString("en-US")}</b>
            </span>
          ))}
        </div>
      </footer>
    </main>
  );
}
