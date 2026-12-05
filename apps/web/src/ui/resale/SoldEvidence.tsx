import { jpy, shortDate } from "./format.js";
import { SOURCE_NAMES } from "./labels.js";
import type { Sale, SitePrice } from "./useResaleData.js";

export function RecentSales({ sales }: { sales: readonly Sale[] }) {
  return (
    <section className="card">
      <h3>Recently sold</h3>
      <p className="lead small">The sales behind the typical price.</p>
      {sales.length === 0 ? <p className="empty">No sales in the last 7 days.</p> : null}
      <ul className="rows">
        {sales.map((s) => (
          <li key={s.transactionId} className={s.excludedFromIndex ? "risky" : ""}>
            <span>
              {SOURCE_NAMES[s.sourceId]}
              <span className="s">
                {shortDate(s.closedAt)}
                {s.excludedFromIndex ? " · High risk, excluded" : ""}
              </span>
            </span>
            <b className="num">{jpy(s.priceJpy)}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SitePrices({ sites }: { sites: readonly SitePrice[] }) {
  return (
    <section className="card">
      <h3>Typical sold price by site</h3>
      <ul className="rows">
        {sites.map((s) => (
          <li key={s.sourceId}>
            <span>
              {SOURCE_NAMES[s.sourceId]} · {s.sales} sales
            </span>
            <b className="num">{s.typical === null ? "—" : jpy(s.typical)}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}
