import type { PriceBand } from "./market.js";
import { jpy, signedYen } from "./format.js";

type Verdict = "cheap" | "fair" | "high";
const VERDICT_LABEL: Record<Verdict, string> = { cheap: "Cheap", fair: "Fair", high: "High" };

function verdictFor(price: number, band: PriceBand): Verdict {
  if (price < band.low) return "cheap";
  if (price > band.high) return "high";
  return "fair";
}

function BandBar({ band, check }: { band: PriceBand; check: number | null }) {
  // Scale a little beyond min/max so markers never sit on the edge.
  const pad = Math.max(1, (band.max - band.min) * 0.08);
  const lo = band.min - pad;
  const hi = band.max + pad;
  // Prices outside the observed range are pinned to the ends of the bar.
  const at = (v: number) => Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100));
  const pos = (v: number) => `${at(v).toFixed(2)}%`;
  return (
    <div className="band">
      <div className="band-track">
        <div className="band-zone cheap" style={{ left: 0, width: pos(band.low) }} />
        <div
          className="band-zone fair"
          style={{ left: pos(band.low), width: `${(at(band.high) - at(band.low)).toFixed(2)}%` }}
        />
        <div className="band-zone high" style={{ left: pos(band.high), right: 0 }} />
        <div className="band-median" style={{ left: pos(band.median) }} />
        {check !== null ? <div className="band-check" style={{ left: pos(check) }} /> : null}
      </div>
      <div className="band-labels">
        <span style={{ left: pos(band.low) }}>{jpy(band.low)}</span>
        <span style={{ left: pos(band.high) }}>{jpy(band.high)}</span>
      </div>
      <div className="band-zones">
        <span>Cheap</span>
        <span>Fair (middle 50% of sales)</span>
        <span>High</span>
      </div>
    </div>
  );
}

interface Props {
  readonly band: PriceBand;
  readonly market: number;
  readonly checkText: string;
  readonly onCheckText: (text: string) => void;
}

export function PriceRangeChecker({ band, market, checkText, onCheckText }: Props) {
  if (band.count === 0) return null;
  const checkDigits = checkText.replace(/[^0-9]/g, "");
  const check = checkDigits === "" ? null : Number(checkDigits);
  const verdict = check === null ? null : verdictFor(check, band);
  return (
    <div className="checker">
      <BandBar band={band} check={check} />
      <label className="check-input">
        <span>Check a price</span>
        <span className="yen">¥</span>
        <input
          inputMode="numeric"
          placeholder={String(band.median)}
          value={checkText}
          onChange={(e) => onCheckText(e.target.value)}
          aria-label="Enter a price"
        />
        {verdict !== null && check !== null ? (
          <span className={`verdict ${verdict}`}>
            {VERDICT_LABEL[verdict]}
            <small>vs. market {signedYen(check - market)}</small>
          </span>
        ) : (
          <small className="hint">Enter a price to see if it is cheap, fair or high</small>
        )}
      </label>
    </div>
  );
}
