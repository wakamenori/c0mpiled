import type { ReactNode } from "react";
import type { Quote } from "./market.js";
import { jpy, pct, trendClass } from "./format.js";

interface Props {
  readonly title: string;
  readonly quote: Quote;
  readonly change3m: number;
  readonly amazonNew: number | null;
  readonly children?: ReactNode;
}

export function MarketHero({ title, quote: q, change3m, amazonNew, children }: Props) {
  const vsNew = amazonNew === null ? null : (q.value / amazonNew - 1) * 100;
  return (
    <section className="hero">
      <h1>
        {title}
        {q.provisional ? <span className="prov">Provisional</span> : null}
      </h1>
      <div className="price">
        {jpy(q.value)}
        <span className="unit">/ unit</span>
      </div>
      <p className="facts">
        1D <b className={trendClass(q.changePct)}>{pct(q.changePct, 2)}</b>
        <span className="dot"> · </span>3M{" "}
        <b className={trendClass(change3m)}>{pct(change3m, 1)}</b>
        {vsNew !== null && amazonNew !== null ? (
          <>
            <span className="dot"> · </span>vs. new <b>{pct(vsNew, 0)}</b> (Amazon new{" "}
            {jpy(amazonNew)})
          </>
        ) : null}
        <span className="dot"> · </span>Median of {q.sampleCount} sales in the last 7 days
      </p>
      {children}
    </section>
  );
}
