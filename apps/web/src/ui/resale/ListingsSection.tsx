import type { ResaleRiskLevel } from "@c0mpiled/domain";
import type { ActiveListing, Quote, RecentSale } from "./useResaleData.js";
import { jpy, shortDate } from "./format.js";
import { SourceTag } from "./SourceTag.js";

export const OUTLIER_BAND = 0.5;

const LEVEL_LABEL: Readonly<Record<ResaleRiskLevel, string>> = {
  ok: "OK",
  caution: "Caution",
  danger: "High risk",
};

type Risk = ActiveListing["risk"];

function RiskBadge({ risk }: { risk: Risk }) {
  if (!risk) return null;
  return (
    <span className={`risk risk-${risk.level}`}>
      {LEVEL_LABEL[risk.level]} {risk.score}
    </span>
  );
}

function RiskReason({ risk }: { risk: Risk }) {
  if (!risk || risk.level === "ok") return null;
  return (
    <span className="item-reason" title={risk.reason}>
      {risk.reason}
    </span>
  );
}

interface Props {
  readonly quote: Quote;
  readonly sales: readonly RecentSale[];
  readonly listings: readonly ActiveListing[];
}

export function ListingsSection({ quote: q, sales, listings }: Props) {
  const dangerActive = listings.filter((l) => l.risk?.level === "danger").length;
  return (
    <section className="lists">
      <div>
        <div className="block-head">
          <h2>Recent sales</h2>
          <span className="muted">
            {q.riskExcludedCount} High risk excluded from the index (last 7 days)
          </span>
        </div>
        <ul className="items">
          {sales.map((t) => {
            const risky = t.excludedFromIndex;
            const outlier = !risky && Math.abs(t.priceJpy / q.value - 1) >= OUTLIER_BAND;
            return (
              <li key={t.transactionId} className={risky ? "danger" : outlier ? "outlier" : ""}>
                <div className="item-main">
                  <span className="item-title">{t.title}</span>
                  <span className="item-meta">
                    <SourceTag id={t.sourceId} /> · {t.sourceId === "mercari" ? "Sold" : "Won"}{" "}
                    {shortDate(t.closedAt)}
                    {outlier ? " · Excluded as outlier" : ""}
                    {risky ? " · Excluded from index" : ""}
                  </span>
                  <RiskReason risk={t.risk} />
                </div>
                <RiskBadge risk={t.risk} />
                <span className="item-price">
                  {risky ? <s>{jpy(t.priceJpy)}</s> : jpy(t.priceJpy)}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      <div>
        <div className="block-head">
          <h2>Active listings</h2>
          <span className="muted">
            {listings.length} listings · {dangerActive} High risk
          </span>
        </div>
        <ul className="items">
          {listings.map((l) => {
            const auction = l.sourceId === "yahoo_auctions";
            const below = l.isBargain && !auction ? l.diffJpy : null;
            return (
              <li key={l.listingId} className={l.risk?.level === "danger" ? "danger" : ""}>
                <div className="item-main">
                  <span className="item-title">{l.title}</span>
                  <span className="item-meta">
                    <SourceTag id={l.sourceId} />
                    {auction ? " · Current bid" : " · Buy-now price"}
                  </span>
                  {below === null ? null : (
                    <span className="item-cheap">{jpy(-below)} below market</span>
                  )}
                  <RiskReason risk={l.risk} />
                </div>
                <RiskBadge risk={l.risk} />
                <span className="item-price">{jpy(l.priceJpy)}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
