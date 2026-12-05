import { useId } from "react";
import type { PriceBand } from "./useResaleData.js";
import { jpy, signedYen } from "./format.js";

type Verdict = "cheap" | "fair" | "high";
const VERDICT_LABEL: Record<Verdict, string> = { cheap: "Cheap", fair: "Fair", high: "High" };

export function verdictFor(price: number, band: PriceBand): Verdict {
  if (price < band.low) return "cheap";
  if (price > band.high) return "high";
  return "fair";
}

export function parsePrice(text: string): number | null {
  const digits = text.replace(/[^0-9]/g, "");
  return digits === "" ? null : Number(digits);
}

/** Position on the min..max bar as a percentage; prices outside the range are pinned to the edges. */
export function barPercent(value: number, band: PriceBand): number {
  const span = band.max - band.min;
  if (span <= 0) return 50;
  return Math.min(100, Math.max(0, ((value - band.min) / span) * 100));
}

function BandBar({ band, check }: { band: PriceBand; check: number | null }) {
  const at = (v: number) => barPercent(v, band);
  const pos = (v: number) => `${at(v).toFixed(2)}%`;
  const summary =
    `Fair price band ${jpy(band.low)} to ${jpy(band.high)}, median ${jpy(band.median)}` +
    (check === null ? "" : `, your price ${jpy(check)}`);
  return (
    <div className="band">
      <div className="band-track" role="img" aria-label={summary}>
        <div className="band-zone cheap" style={{ left: 0, width: pos(band.low) }} />
        <div
          className="band-zone fair"
          style={{ left: pos(band.low), width: `${(at(band.high) - at(band.low)).toFixed(2)}%` }}
        />
        <div className="band-zone high" style={{ left: pos(band.high), right: 0 }} />
        <div
          className="band-median"
          style={{ left: pos(band.median) }}
          title={`Median ${jpy(band.median)}`}
        />
        {check !== null ? (
          <div
            className="band-check"
            style={{ left: pos(check) }}
            title={`Your price ${jpy(check)}`}
          />
        ) : null}
      </div>
      <div className="band-labels" aria-hidden="true">
        <span style={{ left: pos(band.low) }}>{jpy(band.low)}</span>
        <span style={{ left: pos(band.high) }}>{jpy(band.high)}</span>
      </div>
      <div className="band-zones" aria-hidden="true">
        <span>Cheap (below {jpy(band.low)})</span>
        <span>Fair — median {jpy(band.median)}</span>
        <span>High (above {jpy(band.high)})</span>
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
  const inputId = useId();
  const resultId = useId();
  if (band.count === 0) return null;
  const check = parsePrice(checkText);
  const verdict = check === null ? null : verdictFor(check, band);
  return (
    <section className="checker" aria-label="Price range checker">
      <p className="hint">
        Fair price band from the last 7 days ({band.count} sales): the middle 50% between Q1 and Q3.
      </p>
      <BandBar band={band} check={check} />
      <div className="check-input">
        <label htmlFor={inputId}>Check a price (JPY)</label>
        <span className="yen" aria-hidden="true">
          ¥
        </span>
        <input
          id={inputId}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder={String(band.median)}
          value={checkText}
          onChange={(e) => onCheckText(e.target.value)}
          aria-describedby={resultId}
        />
        <output id={resultId} htmlFor={inputId} aria-live="polite">
          {verdict !== null && check !== null ? (
            <span className={`verdict ${verdict}`}>
              {VERDICT_LABEL[verdict]}
              <small>{signedYen(check - market)} vs. market index</small>
            </span>
          ) : (
            <small className="hint">Enter a price to see if it is cheap, fair or high</small>
          )}
        </output>
      </div>
    </section>
  );
}
