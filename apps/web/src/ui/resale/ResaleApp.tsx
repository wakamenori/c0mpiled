import { GpuSelector } from "./GpuSelector.js";
import { ListingsSection, OUTLIER_BAND } from "./ListingsSection.js";
import { MarketHero } from "./MarketHero.js";
import { PriceHistory } from "./PriceChart.js";
import { PriceRangeChecker } from "./PriceRangeChecker.js";
import { SourceComparison } from "./SourceComparison.js";
import { useResaleData } from "./useResaleData.js";

const MIN_SAMPLES = 5;

export function ResaleApp() {
  const d = useResaleData();
  const v = d.view;
  const title = `${d.name} ${d.seg.label} market price`;
  return (
    <main className="resale-page">
      <GpuSelector
        skuId={d.skuId}
        segId={d.seg.id}
        asOfDate={v?.asOfDate ?? null}
        onSku={d.setSkuId}
        onSeg={d.setSegId}
      />
      {v ? (
        <>
          <MarketHero title={title} quote={v.quote} change3m={v.change3m} amazonNew={v.amazonNew}>
            {v.band ? (
              <PriceRangeChecker
                band={v.band}
                market={v.quote.value}
                checkText={d.checkText}
                onCheckText={d.setCheckText}
              />
            ) : null}
          </MarketHero>
          <PriceHistory points={v.points} range={d.range} onRange={d.setRange} />
          <ListingsSection quote={v.quote} sales={v.sales} listings={v.listings} />
          <SourceComparison bySource={v.bySource} market={v.quote.value} />
        </>
      ) : (
        <MarketHero title={title} quote={null} change3m={0} amazonNew={null}>
          <p className="hint" role="status">
            {d.loading
              ? "Loading market data…"
              : d.error
                ? "Market data is unavailable right now. Please try again later."
                : "No market data for this GPU yet."}
          </p>
        </MarketHero>
      )}

      <footer className="foot">
        <p>
          Market price = 7-day median of Mercari sold prices and Yahoo! Auctions winning bids. Sales
          ±{OUTLIER_BAND * 100}% or more from the median are excluded as outliers; fewer than{" "}
          {MIN_SAMPLES} sales is shown as provisional. Amazon new prices are used only for &quot;vs.
          new&quot;. Risk is scored 0–100 from five signals (price, seller history, listing pattern,
          photos, description); 61+ (high risk) is excluded from the index. The price band is the
          25th–75th percentile of the remaining sales.
        </p>
      </footer>
    </main>
  );
}
