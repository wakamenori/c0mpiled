import { MIN_SAMPLES, OUTLIER_BAND, tableCounts } from "./market.js";
import { GpuSelector } from "./GpuSelector.js";
import { ListingsSection } from "./ListingsSection.js";
import { MarketHero } from "./MarketHero.js";
import { PriceHistory } from "./PriceChart.js";
import { PriceRangeChecker } from "./PriceRangeChecker.js";
import { SourceComparison } from "./SourceComparison.js";
import { useResaleData } from "./useResaleData.js";

export function ResaleApp() {
  const d = useResaleData();
  return (
    <main className="resale-page">
      <GpuSelector skuId={d.skuId} segId={d.seg.id} onSku={d.setSkuId} onSeg={d.setSegId} />
      <MarketHero
        title={`${d.name} ${d.seg.label} market price`}
        quote={d.quote}
        change3m={d.change3m}
        amazonNew={d.amazonNew}
      >
        <PriceRangeChecker
          band={d.band}
          market={d.quote.value}
          checkText={d.checkText}
          onCheckText={d.setCheckText}
        />
      </MarketHero>
      <PriceHistory series={d.visible} range={d.range} onRange={d.setRange} />
      <ListingsSection quote={d.quote} sales={d.sales} listings={d.listings} />
      <SourceComparison bySource={d.bySource} market={d.quote.value} />

      <footer className="foot">
        <p>
          Market price = 7-day median of Mercari sold prices and Yahoo! Auctions winning bids. Sales
          ±{OUTLIER_BAND * 100}% or more from the median are excluded as outliers; fewer than{" "}
          {MIN_SAMPLES} sales is shown as provisional. Amazon new prices are used only for &quot;vs.
          new&quot;. Risk is scored 0–100 from five signals (price, seller history, listing pattern,
          photos, description); 61+ (high risk) is excluded from the index. The price band is the
          25th–75th percentile of the remaining sales.
        </p>
        <p className="schema">
          {tableCounts()
            .map((t) => `${t.table} ${t.rows.toLocaleString("en-US")}`)
            .join(" · ")}
        </p>
      </footer>
    </main>
  );
}
