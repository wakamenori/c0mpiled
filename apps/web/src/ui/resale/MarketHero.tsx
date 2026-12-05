import type { ReactNode } from "react";
import type { Quote } from "./useResaleData.js";
import { jpy, pct, trendClass } from "./format.js";

interface Props {
  readonly title: string;
  readonly quote: Quote | null;
  readonly change3m: number;
  readonly amazonNew: number | null;
  readonly children?: ReactNode;
}

const DASH = "—";

export function MarketHero({ title, quote: q, change3m, amazonNew, children }: Props) {
  const ready = q !== null && q.value > 0;
  const vsNew =
    ready && amazonNew !== null && amazonNew > 0 ? (q.value / amazonNew - 1) * 100 : null;
  return (
    <section className="hero" aria-busy={q === null}>
      <h1>
        {title}
        {q?.provisional ? (
          <span className="prov" title="Fewer than 5 valid deals in the last 7 days">
            Reference
          </span>
        ) : null}
      </h1>
      <div className="price">
        {ready ? jpy(q.value) : "¥" + DASH}
        <span className="unit">/ unit</span>
      </div>
      <p className="facts">
        1D{" "}
        <b className={ready ? trendClass(q.changePct) : "flat"}>
          {ready ? pct(q.changePct, 2) : DASH}
        </b>
        <span className="dot"> · </span>3M{" "}
        <b className={ready ? trendClass(change3m) : "flat"}>{ready ? pct(change3m, 1) : DASH}</b>
        <span className="dot"> · </span>vs. Amazon new{" "}
        <b>{vsNew === null ? DASH : pct(vsNew, 0)}</b>
        {amazonNew === null ? null : ` (${jpy(amazonNew)})`}
        <span className="dot"> · </span>
        {q === null ? DASH : q.sampleCount} valid deals in the last 7 days
      </p>
      {children}
    </section>
  );
}
