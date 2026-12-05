import { useState } from "react";
import type { ResaleTransactionSourceId } from "@c0mpiled/domain";
import { jpy, shortDate } from "./format.js";
import { SOURCE_NAMES } from "./labels.js";
import { POSITION_LABELS, pricePosition, type Market } from "./price-position.js";
import { PriceScale } from "./PriceScale.js";
import type { Listing } from "./useResaleData.js";

type SiteFilter = "all" | ResaleTransactionSourceId;

const SITE_FILTERS: readonly { readonly id: SiteFilter; readonly label: string }[] = [
  { id: "all", label: "All sites" },
  { id: "mercari", label: SOURCE_NAMES.mercari },
  { id: "yahoo_auctions", label: SOURCE_NAMES.yahoo_auctions },
];

function ListingRow({
  listing,
  market,
  best,
}: {
  listing: Listing;
  market: Market;
  best: boolean;
}) {
  const diff = market.typical - listing.priceJpy;
  const position = pricePosition(listing.priceJpy, market);
  const caution = listing.risk && listing.risk.level !== "ok" ? listing.risk : null;
  const flagged = listing.risk?.level === "danger";
  return (
    <article className={`item${best ? " best" : ""}${flagged ? " flagged" : ""}`}>
      <div className="item-main">
        <div className="t">{listing.title}</div>
        <div className="s">
          <span className="src">{SOURCE_NAMES[listing.sourceId]}</span>
          {listing.seller ? ` · ${listing.seller.reviewCount.toLocaleString("en-US")} ratings` : ""}
          {listing.priceKind === "current_bid" ? " · Current bid" : ""} · Listed{" "}
          {shortDate(listing.listedAt)}
        </div>
        {caution ? <div className="s reason">{caution.reason}</div> : null}
      </div>
      <div className="item-scale">
        <PriceScale market={market} price={listing.priceJpy} />
        <div className="cap num">
          {jpy(Math.abs(diff))} {diff >= 0 ? "below" : "above"} typical
        </div>
      </div>
      <div className="price">
        <div className="p num">{jpy(listing.priceJpy)}</div>
        {caution ? (
          <span className={`badge b-${caution.level}`}>
            {caution.level === "danger" ? "High risk" : "Caution"} {caution.score}
          </span>
        ) : (
          <span className={`badge b-${position}`}>{POSITION_LABELS[position]}</span>
        )}
      </div>
    </article>
  );
}

interface Props {
  readonly listings: readonly Listing[];
  readonly riskyListings: readonly Listing[];
  readonly market: Market;
  readonly name: string;
}

export function ListingFeed({ listings, riskyListings, market, name }: Props) {
  const [site, setSite] = useState<SiteFilter>("all");
  const [showRisky, setShowRisky] = useState(false);
  const bySite = (l: Listing) => site === "all" || l.sourceId === site;
  const shown = (showRisky ? [...listings, ...riskyListings] : listings)
    .filter(bySite)
    .toSorted((a, b) => a.priceJpy - b.priceJpy);
  const hidden = riskyListings.filter(bySite);
  const bestId = shown.find((l) => l.risk?.level === "ok" && l.priceJpy < market.low)?.listingId;

  return (
    <section className="feed">
      <h2>
        For sale now · {shown.length} {shown.length === 1 ? "listing" : "listings"}
      </h2>
      <p className="lead">
        Best value first. Each price is compared with what {name} units actually sold for.
      </p>
      <div className="toolbar">
        <div className="sort">
          Sort: <b>Best value</b>
        </div>
        <div className="filters" role="group" aria-label="Site">
          {SITE_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={f.id === site ? "on" : ""}
              aria-pressed={f.id === site}
              onClick={() => setSite(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 ? <p className="empty">No listings on this site right now.</p> : null}
      {shown.map((l) => (
        <ListingRow key={l.listingId} listing={l} market={market} best={l.listingId === bestId} />
      ))}
      {hidden.length > 0 ? (
        <div className="hidden-risky">
          <b>
            ⚠ {hidden.length} risky {hidden.length === 1 ? "listing" : "listings"}{" "}
            {showRisky ? "shown" : "hidden"}
          </b>
          <span className="num">
            {jpy(Math.min(...hidden.map((l) => l.priceJpy)))}–
            {jpy(Math.max(...hidden.map((l) => l.priceJpy)))} from accounts and listings that match
            scam patterns. Not real deals.
          </span>
          <button type="button" className="link" onClick={() => setShowRisky(!showRisky)}>
            {showRisky ? "Hide again" : "Show anyway"}
          </button>
        </div>
      ) : null}
    </section>
  );
}
