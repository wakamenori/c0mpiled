import { POSITION_LABELS, priceScale, type Market } from "./price-position.js";

/** Narrower zones keep their color but drop the label so neighbours stay readable. */
const MIN_LABELED_ZONE_PCT = 9;

interface Props {
  readonly market: Market;
  readonly price?: number;
  readonly labeled?: boolean;
}

export function PriceScale({ market, price, labeled = false }: Props) {
  const { at, zones } = priceScale(market);
  return (
    <div className={labeled ? "scale labeled" : "scale"}>
      <div className="track">
        {zones.map(([position, from, to]) => (
          <i key={position} className={`z-${position}`} style={{ width: `${to - from}%` }} />
        ))}
      </div>
      {price === undefined ? null : <b className="dot" style={{ left: `${at(price)}%` }} />}
      {labeled ? (
        <div className="zone-labels">
          {zones.map(([position, from, to]) => (
            <span key={position} style={{ width: `${to - from}%` }}>
              {to - from >= MIN_LABELED_ZONE_PCT ? POSITION_LABELS[position] : ""}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
