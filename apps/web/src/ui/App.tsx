import { useState } from "react";
import {
  AS_OF,
  SKUS,
  MIN_SAMPLES,
  OUTLIER_BAND,
  activeListings,
  amazonSeries,
  quote,
  recentTransactions,
  sourceComparison,
  sourceName,
  tableCounts,
  type Condition,
  type PackagingFilter,
  type SourceId,
} from "../modules/gpu-index/sample-data.js";
import { PriceChart } from "./gpu/PriceChart.js";
import { jpy, pct, trendClass } from "./gpu/format.js";

interface SegmentDef {
  readonly id: string;
  readonly label: string;
  readonly condition: Condition;
  readonly packaging: PackagingFilter;
}

const SEGMENTS: readonly SegmentDef[] = [
  { id: "new", label: "新品", condition: "new", packaging: "any" },
  { id: "used-complete", label: "中古・付属品あり", condition: "used", packaging: "complete" },
  { id: "used-loose", label: "中古・付属品なし", condition: "used", packaging: "loose" },
  { id: "junk", label: "ジャンク", condition: "junk", packaging: "any" },
];

const RANGES = [
  { id: "1W", days: 7 },
  { id: "1M", days: 30 },
  { id: "3M", days: 90 },
  { id: "ALL", days: Number.POSITIVE_INFINITY },
] as const;
type RangeId = (typeof RANGES)[number]["id"];

// Optional deep link for demos: ?seg=junk&range=ALL&open=1
const params = new URLSearchParams(window.location.search);
const INITIAL_SKU = SKUS.find((s) => s.id === params.get("gpu"))?.id ?? "rtx4090";
const INITIAL_SEG = SEGMENTS.find((s) => s.id === params.get("seg"))?.id ?? "used-complete";
const INITIAL_RANGE = RANGES.find((r) => r.id === params.get("range"))?.id ?? "3M";
const INITIAL_OPEN = params.get("open") === "1";

function signedYen(v: number): string {
  return v >= 0 ? `+${jpy(v)}` : `−${jpy(-v)}`;
}

function Sparkline({ values }: { values: readonly number[] }) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);
  const pts = values.map((v, i) => [(i / Math.max(1, values.length - 1)) * 100, 30 - ((v - min) / span) * 26] as const);
  const d = pts.map(([px, py], i) => `${i === 0 ? "M" : "L"}${px.toFixed(1)},${py.toFixed(1)}`).join(" ");
  const tone = trendClass((values[values.length - 1] ?? 0) - (values[0] ?? 0));
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className={`spark ${tone}`}>
      <path d={`${d} L100,32 L0,32 Z`} className="spark-fill" />
      <path d={d} className="spark-line" />
    </svg>
  );
}

function SourceTag({ id }: { id: SourceId }) {
  return <span className={`src src-${id}`}>{sourceName(id)}</span>;
}

export function App() {
  const [skuId, setSkuId] = useState<string>(INITIAL_SKU);
  const [segId, setSegId] = useState<string>(INITIAL_SEG);
  const sku = SKUS.find((s) => s.id === skuId);
  const [range, setRange] = useState<RangeId>(INITIAL_RANGE);
  const seg = SEGMENTS.find((s) => s.id === segId) ?? SEGMENTS[1] ?? SEGMENTS[0];
  if (!seg) return null;

  const q = quote(skuId, seg.condition, seg.packaging);
  const days = RANGES.find((r) => r.id === range)?.days ?? 90;
  const visible = Number.isFinite(days) ? q.series.slice(-days) : q.series;
  const threeMonthsAgo = q.series[q.series.length - 91]?.valueJpy;
  const change3m = threeMonthsAgo ? (q.value / threeMonthsAgo - 1) * 100 : 0;

  const amazonRef = amazonSeries(skuId, "new", "complete");
  const amazonNew = amazonRef[amazonRef.length - 1]?.priceJpy ?? null;
  const vsNew = amazonNew === null ? null : (q.value / amazonNew - 1) * 100;

  const listings = activeListings(skuId, seg.condition, seg.packaging);
  const sales = recentTransactions(skuId, seg.condition, seg.packaging, 8);
  const bySource = sourceComparison(skuId, seg.condition, seg.packaging);

  return (
    <main className="app">
      <div className="notice">
        <span>SAMPLE DATA：表示している出品・成約・価格はすべて架空のサンプルです</span>
        <span>{AS_OF} 時点</span>
      </div>

      <div className="layout">
        <section className="card main">
          <div className="main-head">
            <label className="seg-select">
              <span className="product">{sku?.name ?? skuId}</span>
              <select value={seg.id} onChange={(e) => setSegId(e.target.value)}>
                {SEGMENTS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <span className="head-title">相場</span>
          </div>

          <div className="price-row">
            <div className="price">
              {jpy(q.value)}
              <span className="unit">/枚</span>
            </div>
            <div className="stat">
              <span>24時間の変化</span>
              <b className={trendClass(q.changePct)}>{pct(q.changePct, 2)}</b>
            </div>
            <div className="stat">
              <span>3か月の変化</span>
              <b className={trendClass(change3m)}>{pct(change3m, 2)}</b>
            </div>
            <div className="basis">
              {vsNew !== null ? <div className="vs-new">新品比 {pct(vsNew, 0)}</div> : null}
              <div>
                成約{q.sampleCount}件の7日中央値
                {q.provisional ? <span className="prov">参考値</span> : null}
              </div>
            </div>
          </div>

          <div className="range-tabs">
            {RANGES.map((r) => (
              <button key={r.id} className={r.id === range ? "on" : ""} onClick={() => setRange(r.id)}>
                {r.id}
              </button>
            ))}
          </div>
          <PriceChart points={visible.map((v) => ({ date: v.date, value: v.valueJpy, sampleCount: v.sampleCount }))} />
        </section>

        <aside className="card side">
          <div className="side-head">
            GPU <span className="side-sub">{seg.label}の相場</span>
          </div>
          {SKUS.map((g) => {
            const sq = quote(g.id, seg.condition, seg.packaging);
            return (
              <button key={g.id} className={g.id === skuId ? "row on" : "row"} onClick={() => setSkuId(g.id)}>
                <span className="row-name">
                  {g.name}
                  <span className="row-mem">{g.memory}</span>
                  {sq.provisional ? <span className="prov">参考値</span> : null}
                </span>
                <Sparkline values={sq.series.slice(-30).map((v) => v.valueJpy)} />
                <span className="row-price">
                  {jpy(sq.value)}
                  <b className={trendClass(sq.changePct)}>{pct(sq.changePct, 2)}</b>
                </span>
              </button>
            );
          })}
        </aside>
      </div>

      <details className="card more" open={INITIAL_OPEN}>
        <summary>出品の比較・出品先ごとの比較</summary>
        <div className="more-grid">
          <div>
            <h3>出品中（{listings.length}件）</h3>
            <table className="book">
              <tbody>
                {listings.map((l) => {
                  const auction = l.sourceId === "yahoo_auctions";
                  const gap = q.value - l.priceJpy;
                  const cheap = !auction && gap > 0;
                  return (
                    <tr key={l.id} className={cheap ? "cheap" : ""}>
                      <td>
                        <SourceTag id={l.sourceId} />
                      </td>
                      <td className="item">
                        {l.title}
                        {auction ? <span className="note">入札中の現在価格</span> : null}
                        {cheap ? <span className="cheap-note">相場より {jpy(gap)} 安い</span> : null}
                      </td>
                      <td className="num">{jpy(l.priceJpy)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <h3>最近の成約</h3>
            <table className="book">
              <tbody>
                {sales.map((t) => {
                  const outlier = Math.abs(t.priceJpy / q.value - 1) >= OUTLIER_BAND;
                  return (
                    <tr key={t.id} className={outlier ? "outlier" : ""}>
                      <td>
                        <SourceTag id={t.sourceId} />
                      </td>
                      <td className="item">
                        {t.title}
                        <span className="note">
                          {t.sourceId === "mercari" ? "売り切れ" : "落札"} {t.closedAt.slice(5).replace("-", "/")}
                          {outlier ? "・外れ値のため除外" : ""}
                        </span>
                      </td>
                      <td className="num">{jpy(t.priceJpy)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div>
            <h3>出品先ごとの比較</h3>
            {bySource.map((s) => (
              <div key={s.source.id} className="source-row">
                <SourceTag id={s.source.id} />
                <span className="source-label">
                  {s.label}
                  <span className="note">
                    {s.source.id === "amazon" ? "参考（指数には含めない）" : `成約${s.sampleCount}件`}
                  </span>
                </span>
                <span className="num">
                  {s.priceJpy === null ? "—" : jpy(s.priceJpy)}
                  <span className={`note ${s.priceJpy === null ? "" : trendClass(s.priceJpy - q.value)}`}>
                    {s.priceJpy === null ? "" : `相場との差 ${signedYen(s.priceJpy - q.value)}`}
                  </span>
                </span>
              </div>
            ))}
            <p className="method">
              相場＝メルカリ売り切れ・ヤフオク落札の直近7日の中央値。中央値から±{OUTLIER_BAND * 100}%以上は外れ値として除外。成約
              {MIN_SAMPLES}件未満は参考値。Amazon の新品価格は「新品比」にだけ使い、相場には含めない。
            </p>
            <p className="schema">
              {tableCounts()
                .map((t) => `${t.table} ${t.rows.toLocaleString("en-US")}`)
                .join(" · ")}
            </p>
          </div>
        </div>
      </details>
    </main>
  );
}
