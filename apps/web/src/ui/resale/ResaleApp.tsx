import { shortDate } from "./format.js";
import { CONDITIONS, SKU_NAMES, SKU_ORDER } from "./labels.js";
import { ListingFeed } from "./ListingFeed.js";
import { MarketSummary } from "./MarketSummary.js";
import { PriceCheck } from "./PriceCheck.js";
import { PriceHistory } from "./PriceChart.js";
import { RecentSales, SitePrices } from "./SoldEvidence.js";
import { useResaleData } from "./useResaleData.js";

export function ResaleApp() {
  const d = useResaleData();
  const v = d.view;
  const condition = CONDITIONS.find((c) => c.id === d.condition)?.label ?? "";
  const name = `${condition.toLowerCase()} ${SKU_NAMES[d.sku]}`;

  return (
    <>
      <header className="topbar">
        <div className="wrap bar">
          <div className="logo">
            <svg
              className="logo-mark"
              viewBox="0 0 20 20"
              width="20"
              height="20"
              aria-hidden="true"
            >
              <rect x="1" y="1" width="18" height="18" rx="5" />
              <path d="m6 10.5 2.6 2.5L14 7.5" />
            </svg>
            GPU Price Finder
          </div>
          <div className="meta">
            {v ? `Updated ${shortDate(v.asOfDate)} · ` : ""}listings from Mercari, Yahoo! Auctions
            &amp; Amazon
          </div>
        </div>
      </header>

      <main className="wrap">
        <div className="picker">
          <nav className="chips" aria-label="GPU model">
            {SKU_ORDER.map((id) => (
              <button
                key={id}
                type="button"
                className={id === d.sku ? "chip on" : "chip"}
                aria-pressed={id === d.sku}
                onClick={() => d.setSku(id)}
              >
                {SKU_NAMES[id]}
              </button>
            ))}
          </nav>
          <div className="seg" role="group" aria-label="Condition">
            {CONDITIONS.map((c) => (
              <button
                key={c.id}
                type="button"
                className={c.id === d.condition ? "on" : ""}
                aria-pressed={c.id === d.condition}
                onClick={() => d.setCondition(c.id)}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>

        {v ? (
          <>
            <MarketSummary view={v} title={`${condition} ${SKU_NAMES[d.sku]}`} />
            <div className="layout">
              <ListingFeed
                listings={v.listings}
                riskyListings={v.riskyListings}
                market={v.market}
                name={name}
              />
              <aside className="side">
                <PriceHistory
                  points={v.points}
                  conditionLabel={condition}
                  range={d.range}
                  onRange={d.setRange}
                />
                <RecentSales sales={v.sales} />
                <SitePrices sites={v.sites} />
                <PriceCheck market={v.market} />
              </aside>
            </div>
          </>
        ) : (
          <p className="status card" role="status">
            {d.loading
              ? "Loading market data…"
              : d.failed
                ? "Market data is unavailable right now. Please try again later."
                : `No sales of ${name} yet, so there is no typical price to compare against.`}
          </p>
        )}
      </main>

      <footer className="foot">
        <div className="wrap">
          All prices are generated for this demo and are not real Mercari, Yahoo! Auctions or Amazon
          prices. Typical price = median of sold prices in the last 7 days, after removing high-risk
          sales and outliers (±50% from the median). Listings are scored 0–100 for scam signals
          (price, seller history, listing pattern, photos, description); 61+ is hidden.
        </div>
      </footer>
    </>
  );
}
