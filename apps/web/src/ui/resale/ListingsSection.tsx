import {
  LEVEL_LABEL,
  OUTLIER_BAND,
  type Listing,
  type Quote,
  type Transaction,
  type WithRisk,
} from "./market.js";
import { jpy, shortDate } from "./format.js";
import { SourceTag } from "./SourceTag.js";

function RiskBadge({
  risk,
}: {
  risk: { score: number; level: "ok" | "caution" | "danger" } | undefined;
}) {
  if (!risk) return null;
  return (
    <span className={`risk risk-${risk.level}`}>
      {LEVEL_LABEL[risk.level]} {risk.score}
    </span>
  );
}

interface Props {
  readonly quote: Quote;
  readonly sales: readonly WithRisk<Transaction & { title: string }>[];
  readonly listings: readonly WithRisk<Listing>[];
}

export function ListingsSection({ quote: q, sales, listings }: Props) {
  const dangerActive = listings.filter((l) => l.risk?.level === "danger").length;
  return (
    <section className="lists">
      <div>
        <div className="block-head">
          <h2>Recent sales</h2>
          <span className="muted">
            {q.riskExcludedCount} high-risk excluded from the index (last 7 days)
          </span>
        </div>
        <ul className="items">
          {sales.map((t) => {
            const risky = t.risk?.level === "danger";
            const outlier = !risky && Math.abs(t.priceJpy / q.value - 1) >= OUTLIER_BAND;
            return (
              <li key={t.id} className={risky ? "danger" : outlier ? "outlier" : ""}>
                <div className="item-main">
                  <span className="item-title">{t.title}</span>
                  <span className="item-meta">
                    <SourceTag id={t.sourceId} /> · {t.sourceId === "mercari" ? "Sold" : "Won"}{" "}
                    {shortDate(t.closedAt)}
                    {outlier ? " · Excluded as outlier" : ""}
                    {risky ? " · Excluded from index" : ""}
                  </span>
                  {t.risk && t.risk.level !== "ok" ? (
                    <span className="item-reason">{t.risk.reason}</span>
                  ) : null}
                </div>
                <RiskBadge risk={t.risk} />
                <span className="item-price">{jpy(t.priceJpy)}</span>
              </li>
            );
          })}
        </ul>
      </div>
      <div>
        <div className="block-head">
          <h2>Active listings</h2>
          <span className="muted">
            {listings.length} listings · {dangerActive} high risk
          </span>
        </div>
        <ul className="items">
          {listings.map((l) => {
            const auction = l.sourceId === "yahoo_auctions";
            const risky = l.risk?.level === "danger";
            const gap = q.value - l.priceJpy;
            const cheap = !auction && gap > 0 && (l.risk?.level ?? "ok") === "ok";
            return (
              <li key={l.id} className={risky ? "danger" : ""}>
                <div className="item-main">
                  <span className="item-title">{l.title}</span>
                  <span className="item-meta">
                    <SourceTag id={l.sourceId} />
                    {auction
                      ? " · Current bid"
                      : l.sourceId === "amazon"
                        ? " · List price"
                        : " · Buy-now price"}
                  </span>
                  {cheap ? <span className="item-cheap">{jpy(gap)} below market</span> : null}
                  {l.risk && l.risk.level !== "ok" ? (
                    <span className="item-reason">{l.risk.reason}</span>
                  ) : null}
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
