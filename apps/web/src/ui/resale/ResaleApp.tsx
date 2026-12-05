import { useState } from "react";
import {
  AS_OF,
  LEVEL_LABEL,
  MIN_SAMPLES,
  OUTLIER_BAND,
  SKUS,
  activeListings,
  amazonSeries,
  priceBand,
  quote,
  recentTransactions,
  sourceComparison,
  sourceName,
  tableCounts,
  type Condition,
  type PackagingFilter,
  type PriceBand,
  type SourceId,
} from "./market.js";
import { PriceChart } from "./PriceChart.js";
import { jpy, pct, trendClass } from "./format.js";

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

// Optional deep link for demos: ?gpu=h100&seg=junk&range=ALL&check=230000
const params = new URLSearchParams(window.location.search);
const INITIAL_SKU = SKUS.find((s) => s.id === params.get("gpu"))?.id ?? "rtx4090";
const INITIAL_SEG = SEGMENTS.find((s) => s.id === params.get("seg"))?.id ?? "used-complete";
const INITIAL_RANGE = RANGES.find((r) => r.id === params.get("range"))?.id ?? "3M";
const INITIAL_CHECK = params.get("check") ?? "";

type Verdict = "cheap" | "fair" | "high";
const VERDICT_LABEL: Record<Verdict, string> = { cheap: "安い", fair: "妥当", high: "高い" };

function verdictFor(price: number, band: PriceBand): Verdict {
  if (price < band.low) return "cheap";
  if (price > band.high) return "high";
  return "fair";
}

function signedYen(v: number): string {
  return v >= 0 ? `+${jpy(v)}` : `−${jpy(-v)}`;
}

function SourceTag({ id }: { id: SourceId }) {
  return <span className="src">{sourceName(id)}</span>;
}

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
        <span>安い</span>
        <span>妥当（成約の中央50%）</span>
        <span>高い</span>
      </div>
    </div>
  );
}

export function ResaleApp() {
  const [skuId, setSkuId] = useState<string>(INITIAL_SKU);
  const [segId, setSegId] = useState<string>(INITIAL_SEG);
  const [range, setRange] = useState<RangeId>(INITIAL_RANGE);
  const [checkText, setCheckText] = useState<string>(INITIAL_CHECK);
  const sku = SKUS.find((s) => s.id === skuId);
  const seg = SEGMENTS.find((s) => s.id === segId) ?? SEGMENTS[1] ?? SEGMENTS[0];
  if (!seg) return null;

  const q = quote(skuId, seg.condition, seg.packaging);
  const band = priceBand(skuId, seg.condition, seg.packaging);
  const days = RANGES.find((r) => r.id === range)?.days ?? 90;
  const visible = Number.isFinite(days) ? q.series.slice(-days) : q.series;
  const threeMonthsAgo = q.series[q.series.length - 91]?.valueJpy;
  const change3m = threeMonthsAgo ? (q.value / threeMonthsAgo - 1) * 100 : 0;

  const amazonRef = amazonSeries(skuId, "new", "complete");
  const amazonNew = amazonRef[amazonRef.length - 1]?.priceJpy ?? null;
  const vsNew = amazonNew === null ? null : (q.value / amazonNew - 1) * 100;

  const checkDigits = checkText.replace(/[^0-9]/g, "");
  const check = checkDigits === "" ? null : Number(checkDigits);
  const verdict = check === null || band.count === 0 ? null : verdictFor(check, band);

  const listings = activeListings(skuId, seg.condition, seg.packaging);
  // Latest 8 deals, plus any deal in the index window that was excluded as "danger".
  const recent = recentTransactions(skuId, seg.condition, seg.packaging, 80);
  const windowStart = q.series[q.series.length - 7]?.date ?? AS_OF;
  const sales = recent.filter(
    (t, i) => i < 8 || (t.risk?.level === "danger" && t.closedAt >= windowStart),
  );
  const dangerActive = listings.filter((l) => l.risk?.level === "danger").length;
  const bySource = sourceComparison(skuId, seg.condition, seg.packaging);
  const name = sku?.name ?? skuId;

  return (
    <main className="resale-page">
      <header className="top">
        <span className="brand">GPU 中古相場</span>
        <span className="sample">
          SAMPLE DATA・出品・成約・価格はすべて架空のサンプルです・{AS_OF} 時点
        </span>
      </header>

      <nav className="chips" aria-label="GPU">
        {SKUS.map((g) => (
          <button
            key={g.id}
            className={g.id === skuId ? "chip on" : "chip"}
            onClick={() => setSkuId(g.id)}
          >
            {g.name}
          </button>
        ))}
      </nav>
      <nav className="chips sub" aria-label="状態・付属品">
        {SEGMENTS.map((s) => (
          <button
            key={s.id}
            className={s.id === seg.id ? "chip on" : "chip"}
            onClick={() => setSegId(s.id)}
          >
            {s.label}
          </button>
        ))}
      </nav>

      <section className="hero">
        <h1>
          {name} {seg.label}の相場
          {q.provisional ? <span className="prov">参考値</span> : null}
        </h1>
        <div className="price">
          {jpy(q.value)}
          <span className="unit">/枚</span>
        </div>
        <p className="facts">
          前日比 <b className={trendClass(q.changePct)}>{pct(q.changePct, 2)}</b>
          <span className="dot">・</span>3か月{" "}
          <b className={trendClass(change3m)}>{pct(change3m, 1)}</b>
          {vsNew !== null && amazonNew !== null ? (
            <>
              <span className="dot">・</span>新品比 <b>{pct(vsNew, 0)}</b>（Amazon 新品{" "}
              {jpy(amazonNew)}）
            </>
          ) : null}
          <span className="dot">・</span>直近7日の成約 {q.sampleCount}件の中央値
        </p>

        {band.count > 0 ? (
          <div className="checker">
            <BandBar band={band} check={check} />
            <label className="check-input">
              <span>この価格は？</span>
              <span className="yen">¥</span>
              <input
                inputMode="numeric"
                placeholder={String(band.median)}
                value={checkText}
                onChange={(e) => setCheckText(e.target.value)}
                aria-label="価格を入力"
              />
              {verdict !== null && check !== null ? (
                <span className={`verdict ${verdict}`}>
                  {VERDICT_LABEL[verdict]}
                  <small>相場との差 {signedYen(check - q.value)}</small>
                </span>
              ) : (
                <small className="hint">金額を入れると、安い・妥当・高いを判定します</small>
              )}
            </label>
          </div>
        ) : null}
      </section>

      <section className="chart-block">
        <div className="block-head">
          <h2>相場の推移</h2>
          <div className="tabs">
            {RANGES.map((r) => (
              <button
                key={r.id}
                className={r.id === range ? "on" : ""}
                onClick={() => setRange(r.id)}
              >
                {r.id}
              </button>
            ))}
          </div>
        </div>
        <PriceChart
          points={visible.map((v) => ({
            date: v.date,
            value: v.valueJpy,
            sampleCount: v.sampleCount,
          }))}
        />
      </section>

      <section className="lists">
        <div>
          <div className="block-head">
            <h2>最近の成約</h2>
            <span className="muted">
              危険と判定して相場から除外 {q.riskExcludedCount}件（直近7日）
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
                      <SourceTag id={t.sourceId} />・
                      {t.sourceId === "mercari" ? "売り切れ" : "落札"}{" "}
                      {t.closedAt.slice(5).replace("-", "/")}
                      {outlier ? "・外れ値のため除外" : ""}
                      {risky ? "・相場から除外" : ""}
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
            <h2>出品中</h2>
            <span className="muted">
              {listings.length}件・うち危険 {dangerActive}件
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
                        ? "・入札中の現在価格"
                        : l.sourceId === "amazon"
                          ? "・出品価格"
                          : "・即決価格"}
                    </span>
                    {cheap ? <span className="item-cheap">相場より {jpy(gap)} 安い</span> : null}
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

      <section className="sources">
        <h2>出品先ごとの比較</h2>
        <div className="source-grid">
          {bySource.map((s) => (
            <div key={s.source.id}>
              <SourceTag id={s.source.id} />
              <span className="source-price">{s.priceJpy === null ? "—" : jpy(s.priceJpy)}</span>
              <span className="muted">
                {s.label}
                {s.source.id === "amazon" ? "（参考・相場に含めない）" : `・${s.sampleCount}件`}
                {s.priceJpy !== null ? `・相場との差 ${signedYen(s.priceJpy - q.value)}` : ""}
              </span>
            </div>
          ))}
        </div>
      </section>

      <footer className="foot">
        <p>
          相場＝メルカリ売り切れ・ヤフオク落札の直近7日の中央値。中央値から±{OUTLIER_BAND * 100}
          %以上は外れ値として除外し、成約
          {MIN_SAMPLES}件未満は参考値。Amazon
          の新品価格は「新品比」にだけ使う。危険度は価格・出品者の実績・出品の仕方・画像・説明文の
          5つのサインから0〜100点で出し、61点以上（危険）は相場の計算から除外。相場の幅は除外後の成約の下位25%〜上位25%。
        </p>
        <p className="schema">
          {tableCounts()
            .map((t) => `${t.table} ${t.rows.toLocaleString("en-US")}`)
            .join(" · ")}
        </p>
      </footer>
    </main>
  );
}
