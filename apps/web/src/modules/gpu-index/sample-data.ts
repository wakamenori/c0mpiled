/**
 * GPU resale price index (Japan, JPY) — SAMPLE DATA ONLY.
 *
 * All listings, transactions and prices are fictional, generated
 * deterministically from a fixed seed. They are not real prices on
 * Mercari, Yahoo! Auctions or Amazon.
 *
 * Index = median of closed deals (Mercari sold + Yahoo! Auctions winning bids)
 * over the trailing 7 days. Amazon has no closed deals; its list price is shown
 * as the new-price reference.
 */
import type {
  Condition,
  IndexSegment,
  IndexValue,
  Listing,
  Packaging,
  PackagingFilter,
  PriceObservation,
  Sku,
  Source,
  SourceId,
  Transaction,
} from "./schema.js";

export type * from "./schema.js";

export const AS_OF = "2026-12-05";
export const HISTORY_DAYS = 180;
const WINDOW_DAYS = 7;
export const MIN_SAMPLES = 5;
export const OUTLIER_BAND = 0.5;

export const SOURCES: readonly Source[] = [
  { id: "mercari", name: "メルカリ", kind: "flea_market", transactionType: "sold" },
  { id: "yahoo_auctions", name: "ヤフオク", kind: "auction", transactionType: "winning_bid" },
  { id: "amazon", name: "Amazon", kind: "retail", transactionType: null },
];

interface SkuSpec extends Sku {
  /** Used, box + accessories, today (JPY). Fictional. */
  readonly usedPrice: number;
  /** Average daily drift of the fair price. */
  readonly drift: number;
  readonly variants: readonly string[];
}

const SKU_SPECS: readonly SkuSpec[] = [
  { id: "b300", name: "B300", memory: "288GB HBM3e", usedPrice: 6_480_000, drift: 0.0006, variants: ["NVIDIA B300 SXM", "HGX B300 取り外し品", "B300 288GB モジュール"] },
  { id: "b200", name: "B200", memory: "192GB HBM3e", usedPrice: 5_120_000, drift: -0.0003, variants: ["NVIDIA B200 SXM", "HGX B200 取り外し品", "B200 192GB モジュール"] },
  { id: "h200", name: "H200", memory: "141GB HBM3e", usedPrice: 4_260_000, drift: -0.0009, variants: ["NVIDIA H200 SXM", "H200 NVL PCIe", "HGX H200 取り外し品"] },
  { id: "h100", name: "H100", memory: "80GB HBM3", usedPrice: 3_140_000, drift: -0.0016, variants: ["NVIDIA H100 SXM5", "H100 PCIe 80GB", "HGX H100 取り外し品"] },
  { id: "a100", name: "A100", memory: "80GB HBM2e", usedPrice: 1_320_000, drift: -0.0021, variants: ["NVIDIA A100 SXM4", "A100 PCIe 80GB", "A100 40GB PCIe"] },
  { id: "rtxpro6000", name: "RTX PRO 6000", memory: "96GB GDDR7", usedPrice: 1_240_000, drift: 0.0004, variants: ["RTX PRO 6000 Blackwell", "RTX PRO 6000 Workstation", "RTX PRO 6000 Max-Q"] },
  { id: "rtx4090", name: "RTX 4090", memory: "24GB GDDR6X", usedPrice: 262_000, drift: 0.0011, variants: ["NVIDIA Founders Edition", "ASUS TUF Gaming OC", "MSI GAMING X TRIO", "MSI SUPRIM X", "GIGABYTE GAMING OC", "玄人志向 GG-RTX4090"] },
];

export const SKUS: readonly Sku[] = SKU_SPECS.map(({ id, name, memory }) => ({ id, name, memory }));

function spec(skuId: string): SkuSpec {
  const found = SKU_SPECS.find((s) => s.id === skuId) ?? SKU_SPECS[SKU_SPECS.length - 1];
  if (!found) throw new Error("no SKUs");
  return found;
}

export const CONDITIONS: readonly Condition[] = ["new", "used", "junk"];
export const PACKAGING_FILTERS: readonly PackagingFilter[] = ["any", "complete", "loose"];
const PACKAGINGS: readonly Packaging[] = ["complete", "loose"];

export const CONDITION_LABEL: Record<Condition, string> = { new: "新品", used: "中古", junk: "ジャンク" };
export const PACKAGING_LABEL: Record<PackagingFilter, string> = {
  any: "すべて",
  complete: "付属品あり",
  loose: "付属品なし",
};
export const PACKAGING_SHORT: Record<PackagingFilter, string> = {
  any: "すべて",
  complete: "付属品あり",
  loose: "付属品なし",
};

// ---------------------------------------------------------------- helpers

function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seedText: string): () => number {
  let a = hashString(seedText);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const hi = sorted[mid] ?? 0;
  if (sorted.length % 2 === 1) return hi;
  return ((sorted[mid - 1] ?? hi) + hi) / 2;
}

function yen(value: number, step = 100): number {
  return Math.round(value / step) * step;
}

function dateFor(day: number): string {
  const ms = Date.UTC(2026, 11, 5) - (HISTORY_DAYS - 1 - day) * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function segmentId(skuId: string, condition: Condition, packaging: PackagingFilter): string {
  return `${skuId}:${condition}:${packaging}`;
}

// ------------------------------------------------------- latent market price

const CONDITION_MULT: Record<Condition, number> = { new: 1.25, used: 1, junk: 0.34 };
const LOOSE_MULT: Record<Condition, number> = { new: 0.95, used: 0.93, junk: 0.86 };

/** Fair price per condition per day: random walk backwards from today. */
function buildFair(sku: SkuSpec): Record<Condition, number[]> {
  const shock = rng(`market:${sku.id}`);
  const out: Record<Condition, number[]> = { new: [], used: [], junk: [] };
  const steps = Array.from({ length: HISTORY_DAYS }, (_, i) => {
    // Gentle uptrend (discontinued card) with a dip in early November.
    const event = i > 145 && i < 153 ? -0.006 : i > 40 && i < 60 ? 0.002 : 0;
    return sku.drift + event + (shock() * 2 - 1) * 0.006;
  });
  for (const c of CONDITIONS) {
    const own = rng(`fair:${sku.id}:${c}`);
    const today = sku.usedPrice * CONDITION_MULT[c];
    const series = Array.from<number>({ length: HISTORY_DAYS }).fill(today);
    for (let i = HISTORY_DAYS - 2; i >= 0; i -= 1) {
      const step = (steps[i + 1] ?? 0) * (c === "junk" ? 1.4 : 1) + (own() * 2 - 1) * 0.003;
      series[i] = (series[i + 1] ?? today) / (1 + step);
    }
    out[c] = series;
  }
  return out;
}

function title(rand: () => number, sku: SkuSpec, condition: Condition, packaging: Packaging): string {
  const variant = sku.variants[Math.floor(rand() * sku.variants.length)] ?? sku.name;
  const cond = condition === "new" ? "新品未開封" : condition === "used" ? "中古 動作確認済" : "ジャンク 認識せず";
  const box = packaging === "complete" ? "箱・付属品完備" : "本体のみ";
  return `${sku.name} ${variant} ${cond} ${box}`;
}

// -------------------------------------------------------------- generation

/** Expected closed deals per day: [mercari, yahoo]. */
const DAILY_RATE: Record<Condition, Record<Packaging, readonly [number, number]>> = {
  new: { complete: [0.7, 0.4], loose: [0.3, 0.25] },
  used: { complete: [1.5, 0.9], loose: [0.8, 0.6] },
  junk: { complete: [0.25, 0.3], loose: [0.4, 0.55] },
};
const SOURCE_BIAS = { mercari: 0.985, yahoo_auctions: 0.995 } as const;
const NOISE: Record<Condition, number> = { new: 0.03, used: 0.045, junk: 0.16 };

function buildTables(sku: SkuSpec) {
  const FAIR = buildFair(sku);
  const fair = (condition: Condition, packaging: Packaging, day: number): number => {
    const base = FAIR[condition][day] ?? sku.usedPrice;
    return packaging === "complete" ? base : base * LOOSE_MULT[condition];
  };
  const step = (sourceId: SourceId) => (sku.usedPrice > 1_000_000 ? 1_000 : sourceId === "mercari" ? 500 : 100);
  const listings: Listing[] = [];
  const observations: PriceObservation[] = [];
  const transactions: Transaction[] = [];
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}_${sku.id}_${(seq += 1).toString().padStart(5, "0")}`;

  // Closed deals (Mercari sold, Yahoo! Auctions winning bids).
  for (let day = 0; day < HISTORY_DAYS; day += 1) {
    for (const condition of CONDITIONS) {
      for (const packaging of PACKAGINGS) {
        const sources = ["mercari", "yahoo_auctions"] as const;
        sources.forEach((sourceId, si) => {
          const rand = rng(`tx:${sku.id}:${day}:${condition}:${packaging}:${sourceId}`);
          const rate = DAILY_RATE[condition][packaging][si] ?? 0;
          const count = Math.floor(rate + rand());
          for (let k = 0; k < count; k += 1) {
            const spread = NOISE[condition] * (sourceId === "yahoo_auctions" ? 1.3 : 1);
            // ~3% of deals are outliers (box-only sales, bundles, typos) so the filter has work to do.
            const roll = rand();
            const outlier = roll < 0.015 ? 0.3 : roll < 0.03 ? 1.7 : 1;
            const price = yen(fair(condition, packaging, day) * SOURCE_BIAS[sourceId] * outlier * (1 + (rand() * 2 - 1) * spread), step(sourceId));
            const listedDay = Math.max(0, day - 1 - Math.floor(rand() * 6));
            const listingId = nextId("lst");
            listings.push({
              id: listingId,
              sourceId,
              skuId: sku.id,
              condition,
              packaging,
              title: title(rand, sku, condition, packaging),
              status: "sold",
              listedAt: dateFor(listedDay),
              priceJpy: price,
            });
            observations.push({
              id: nextId("obs"),
              listingId,
              sourceId,
              observedAt: dateFor(listedDay),
              priceJpy: yen(sourceId === "mercari" ? price * (1.02 + rand() * 0.05) : price * (0.7 + rand() * 0.15), 500),
              kind: sourceId === "mercari" ? "ask" : "current_bid",
            });
            transactions.push({
              id: nextId("txn"),
              listingId,
              sourceId,
              skuId: sku.id,
              condition,
              packaging,
              closedAt: dateFor(day),
              priceJpy: price,
            });
          }
        });
      }
    }
  }

  // Active listings today on Mercari (asks) and Yahoo! Auctions (current bids).
  const today = HISTORY_DAYS - 1;
  for (const condition of CONDITIONS) {
    for (const packaging of PACKAGINGS) {
      const rand = rng(`active:${sku.id}:${condition}:${packaging}`);
      const plan = [
        { sourceId: "mercari" as const, n: 3 + Math.floor(rand() * 4), mult: 1.03, kind: "ask" as const },
        { sourceId: "yahoo_auctions" as const, n: 2 + Math.floor(rand() * 3), mult: 0.93, kind: "current_bid" as const },
      ];
      for (const p of plan) {
        for (let k = 0; k < p.n; k += 1) {
          const price = yen(fair(condition, packaging, today) * p.mult * (1 + (rand() * 2 - 1) * NOISE[condition]), step(p.sourceId));
          const listingId = nextId("lst");
          listings.push({
            id: listingId,
            sourceId: p.sourceId,
            skuId: sku.id,
            condition,
            packaging,
            title: title(rand, sku, condition, packaging),
            status: "active",
            listedAt: dateFor(today - Math.floor(rand() * 5)),
            priceJpy: price,
          });
          observations.push({ id: nextId("obs"), listingId, sourceId: p.sourceId, observedAt: AS_OF, priceJpy: price, kind: p.kind });
        }
      }
    }
  }

  // Amazon: fixed product pages, list price observed daily (new + used offers).
  const amazonPages: { condition: Condition; packaging: Packaging; board: string; mult: number }[] = [
    { condition: "new", packaging: "complete", board: sku.variants[0] ?? sku.name, mult: 1.08 },
    { condition: "new", packaging: "complete", board: sku.variants[1] ?? sku.name, mult: 1.1 },
    { condition: "new", packaging: "complete", board: sku.variants[2] ?? sku.name, mult: 1.065 },
    { condition: "used", packaging: "complete", board: sku.variants[0] ?? sku.name, mult: 1.07 },
    { condition: "used", packaging: "loose", board: sku.variants[1] ?? sku.name, mult: 1.06 },
  ];
  for (const page of amazonPages) {
    const rand = rng(`amazon:${sku.id}:${page.board}:${page.condition}`);
    const listingId = nextId("lst");
    let last = 0;
    for (let day = 0; day < HISTORY_DAYS; day += 1) {
      // Retail prices move in steps, not every day.
      if (day === 0 || rand() < 0.12) {
        last = yen(fair(page.condition, page.packaging, day) * page.mult * (1 + (rand() * 2 - 1) * 0.02), 1000) - 20;
      }
      observations.push({ id: nextId("obs"), listingId, sourceId: "amazon", observedAt: dateFor(day), priceJpy: last, kind: "list_price" });
    }
    listings.push({
      id: listingId,
      sourceId: "amazon",
      skuId: sku.id,
      condition: page.condition,
      packaging: page.packaging,
      title: `${sku.name} ${page.board} ${page.condition === "new" ? "新品" : "中古品 (Amazonマーケットプレイス)"}`,
      status: "active",
      listedAt: dateFor(0),
      priceJpy: last,
    });
  }

  // Index segments and daily values.
  const segments: IndexSegment[] = CONDITIONS.flatMap((condition) =>
    PACKAGING_FILTERS.map((packaging) => ({
      id: segmentId(sku.id, condition, packaging),
      skuId: sku.id,
      condition,
      packaging,
      region: "JP" as const,
      currency: "JPY" as const,
      method: "median_transactions_7d_trim50" as const,
    })),
  );
  const byDate = new Map<string, Transaction[]>();
  for (const t of transactions) {
    const list = byDate.get(t.closedAt) ?? [];
    list.push(t);
    byDate.set(t.closedAt, list);
  }
  const values: IndexValue[] = [];
  for (const seg of segments) {
    let carry = 0;
    for (let day = 0; day < HISTORY_DAYS; day += 1) {
      const sample: number[] = [];
      for (let w = Math.max(0, day - WINDOW_DAYS + 1); w <= day; w += 1) {
        for (const t of byDate.get(dateFor(w)) ?? []) {
          if (t.condition === seg.condition && (seg.packaging === "any" || t.packaging === seg.packaging)) {
            sample.push(t.priceJpy);
          }
        }
      }
      const raw = median(sample);
      const kept = sample.filter((v) => Math.abs(v / raw - 1) < OUTLIER_BAND);
      if (kept.length > 0) carry = yen(median(kept));
      values.push({
        segmentId: seg.id,
        date: dateFor(day),
        valueJpy: carry,
        sampleCount: kept.length,
        outlierCount: sample.length - kept.length,
        provisional: kept.length < MIN_SAMPLES,
      });
    }
  }

  return { listings, observations, transactions, segments, values };
}

type Tables = ReturnType<typeof buildTables>;
const TABLES_BY_SKU = new Map<string, Tables>(SKU_SPECS.map((sku) => [sku.id, buildTables(sku)]));

function tables(skuId: string): Tables {
  const t = TABLES_BY_SKU.get(skuId) ?? TABLES_BY_SKU.get(spec(skuId).id);
  if (!t) throw new Error(`unknown sku ${skuId}`);
  return t;
}

// ----------------------------------------------------------------- queries

export function indexSeries(skuId: string, condition: Condition, packaging: PackagingFilter): readonly IndexValue[] {
  const id = segmentId(skuId, condition, packaging);
  return tables(skuId).values.filter((v) => v.segmentId === id && v.valueJpy > 0);
}

export interface Quote {
  readonly condition: Condition;
  readonly packaging: PackagingFilter;
  readonly value: number;
  readonly changePct: number;
  readonly sampleCount: number;
  readonly outlierCount: number;
  readonly provisional: boolean;
  readonly series: readonly IndexValue[];
}

export function quote(skuId: string, condition: Condition, packaging: PackagingFilter): Quote {
  const series = indexSeries(skuId, condition, packaging);
  const last = series[series.length - 1];
  const prev = series[series.length - 2];
  const value = last?.valueJpy ?? 0;
  return {
    condition,
    packaging,
    value,
    changePct: prev && prev.valueJpy > 0 ? (value / prev.valueJpy - 1) * 100 : 0,
    sampleCount: last?.sampleCount ?? 0,
    outlierCount: last?.outlierCount ?? 0,
    provisional: last?.provisional ?? true,
    series,
  };
}

function matches(row: { condition: Condition; packaging: Packaging }, condition: Condition, packaging: PackagingFilter) {
  return row.condition === condition && (packaging === "any" || row.packaging === packaging);
}

export function sourceName(id: SourceId): string {
  return SOURCES.find((s) => s.id === id)?.name ?? id;
}

export function activeListings(skuId: string, condition: Condition, packaging: PackagingFilter): readonly Listing[] {
  return tables(skuId).listings
    .filter((l) => l.status === "active" && matches(l, condition, packaging))
    .toSorted((a, b) => a.priceJpy - b.priceJpy);
}

export function recentTransactions(skuId: string, condition: Condition, packaging: PackagingFilter, limit: number): readonly (Transaction & { title: string })[] {
  const t = tables(skuId);
  const titles = new Map(t.listings.map((l) => [l.id, l.title]));
  return t.transactions
    .filter((t) => matches(t, condition, packaging))
    .toSorted((a, b) => b.closedAt.localeCompare(a.closedAt) || b.id.localeCompare(a.id))
    .slice(0, limit)
    .map((t) => ({ ...t, title: titles.get(t.listingId) ?? "" }));
}

/** Closed deals within the visible chart window, for the scatter overlay. */
export function transactionsSince(skuId: string, condition: Condition, packaging: PackagingFilter, fromDate: string): readonly Transaction[] {
  return tables(skuId).transactions.filter((t) => t.closedAt >= fromDate && matches(t, condition, packaging));
}

/** Amazon list price per day (lowest offer) for a condition. */
export function amazonSeries(skuId: string, condition: Condition, packaging: PackagingFilter): readonly { date: string; priceJpy: number }[] {
  const t = tables(skuId);
  const pageIds = new Set(
    t.listings.filter((l) => l.sourceId === "amazon" && matches(l, condition, packaging)).map((l) => l.id),
  );
  if (pageIds.size === 0) return [];
  const byDate = new Map<string, number>();
  for (const o of t.observations) {
    if (!pageIds.has(o.listingId)) continue;
    const cur = byDate.get(o.observedAt);
    byDate.set(o.observedAt, cur === undefined ? o.priceJpy : Math.min(cur, o.priceJpy));
  }
  return [...byDate.entries()].map(([date, priceJpy]) => ({ date, priceJpy })).toSorted((a, b) => a.date.localeCompare(b.date));
}

export interface SourceStat {
  readonly source: Source;
  readonly label: string;
  readonly priceJpy: number | null;
  readonly sampleCount: number;
  readonly changePct: number | null;
}

/** Same condition, per source: 7-day median closed price, or Amazon's lowest list price. */
export function sourceComparison(skuId: string, condition: Condition, packaging: PackagingFilter): readonly SourceStat[] {
  const T = tables(skuId);
  const from = dateFor(HISTORY_DAYS - WINDOW_DAYS);
  const prevFrom = dateFor(HISTORY_DAYS - 2 * WINDOW_DAYS);
  return SOURCES.map((source) => {
    if (source.id === "amazon") {
      const series = amazonSeries(skuId, condition, packaging);
      const last = series[series.length - 1];
      const weekAgo = series[series.length - 1 - WINDOW_DAYS];
      return {
        source,
        label: condition === "new" ? "新品の最安出品価格" : condition === "junk" ? "ジャンクの出品なし" : "中古の最安出品価格",
        priceJpy: last?.priceJpy ?? null,
        sampleCount: T.listings.filter((l) => l.sourceId === "amazon" && matches(l, condition, packaging)).length,
        changePct: last && weekAgo ? (last.priceJpy / weekAgo.priceJpy - 1) * 100 : null,
      };
    }
    const rows = T.transactions.filter((t) => t.sourceId === source.id && matches(t, condition, packaging));
    const cur = rows.filter((t) => t.closedAt >= from).map((t) => t.priceJpy);
    const prev = rows.filter((t) => t.closedAt >= prevFrom && t.closedAt < from).map((t) => t.priceJpy);
    const trim = (xs: number[]) => {
      const raw = median(xs);
      return xs.filter((v) => Math.abs(v / raw - 1) < OUTLIER_BAND);
    };
    const curKept = trim(cur);
    const prevKept = trim(prev);
    const curMed = curKept.length > 0 ? yen(median(curKept)) : null;
    const prevMed = prevKept.length > 0 ? median(prevKept) : null;
    return {
      source,
      label: source.id === "mercari" ? "売り切れ価格・直近7日の中央値" : "落札価格・直近7日の中央値",
      priceJpy: curMed,
      sampleCount: curKept.length,
      changePct: curMed !== null && prevMed !== null ? (curMed / prevMed - 1) * 100 : null,
    };
  });
}

export function tableCounts(): readonly { table: string; rows: number }[] {
  const all = [...TABLES_BY_SKU.values()];
  const sum = (f: (t: Tables) => number) => all.reduce((n, t) => n + f(t), 0);
  return [
    { table: "sources", rows: SOURCES.length },
    { table: "skus", rows: SKUS.length },
    { table: "listings", rows: sum((t) => t.listings.length) },
    { table: "price_observations", rows: sum((t) => t.observations.length) },
    { table: "transactions", rows: sum((t) => t.transactions.length) },
    { table: "index_segments", rows: sum((t) => t.segments.length) },
    { table: "index_values", rows: sum((t) => t.values.length) },
  ];
}
