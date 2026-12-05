import { jpy } from "./format.js";
import { PriceScale } from "./PriceScale.js";
import type { FinderView } from "./useResaleData.js";

const FLAT_TREND = 0.01;

function trendNote(trend: number): string {
  if (trend <= -FLAT_TREND) return "Prices are easing. No need to rush.";
  if (trend >= FLAT_TREND) return "Prices are rising. Good deals go fast.";
  return "Holding steady.";
}

interface Props {
  readonly view: FinderView;
  readonly title: string;
}

export function MarketSummary({ view, title }: Props) {
  const { market, trend30d, amazonNew } = view;
  return (
    <section className="market card">
      <div>
        <div className="k">{title} sells for</div>
        <div className="big num">
          {jpy(market.typical)} <span className="unit">/ unit typical</span>
        </div>
        <div className="d num">
          Most sold between{" "}
          <b>
            {jpy(market.low)} – {jpy(market.high)}
          </b>{" "}
          this week
        </div>
        <PriceScale market={market} labeled />
      </div>
      <div className="stat">
        <div className="k">Based on</div>
        <div className="v num">
          {view.sampleCount} sales{" "}
          {view.provisional ? (
            <span className="pill warn">Provisional</span>
          ) : (
            <span className="pill ok">Reliable</span>
          )}
        </div>
        <div className="d">
          Last 7 days
          {view.riskExcludedCount > 0
            ? ` · ${view.riskExcludedCount} risky ${view.riskExcludedCount === 1 ? "sale" : "sales"} left out`
            : ""}
        </div>
      </div>
      <div className="stat">
        <div className="k">Trend</div>
        {trend30d === null ? (
          <div className="v">—</div>
        ) : (
          <>
            <div className="v">
              <span className={trend30d < 0 ? "down num" : trend30d > 0 ? "up num" : "num"}>
                {trend30d < 0 ? "▼" : trend30d > 0 ? "▲" : ""}{" "}
                {(Math.abs(trend30d) * 100).toFixed(1)}%
              </span>{" "}
              / 30 days
            </div>
            <div className="d">{trendNote(trend30d)}</div>
          </>
        )}
      </div>
      <div className="stat">
        <div className="k">vs. new</div>
        {amazonNew === null ? (
          <div className="v">—</div>
        ) : (
          <>
            <div className="v num">
              {market.typical <= amazonNew ? "−" : "+"}
              {jpy(Math.abs(amazonNew - market.typical))}
            </div>
            <div className="d num">New on Amazon from {jpy(amazonNew)}</div>
          </>
        )}
      </div>
    </section>
  );
}
