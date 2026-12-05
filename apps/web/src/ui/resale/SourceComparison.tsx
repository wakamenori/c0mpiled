import type { SourceStat } from "./useResaleData.js";
import { jpy, signedYen } from "./format.js";
import { SourceTag } from "./SourceTag.js";

interface Props {
  readonly bySource: readonly SourceStat[];
  readonly market: number;
}

export function SourceComparison({ bySource, market }: Props) {
  return (
    <section className="sources">
      <div className="block-head">
        <h2>By marketplace</h2>
        <span className="muted">High risk excluded</span>
      </div>
      <div className="source-grid">
        {bySource.map((s) => (
          <div key={s.sourceId}>
            <SourceTag id={s.sourceId} />
            <span className="source-price">{s.priceJpy === null ? "—" : jpy(s.priceJpy)}</span>
            <span className="muted">
              {s.label}
              {s.sourceId === "amazon"
                ? " (reference only, not in index)"
                : ` · ${s.sampleCount} sales`}
              {s.priceJpy !== null ? ` · vs. market ${signedYen(s.priceJpy - market)}` : ""}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
