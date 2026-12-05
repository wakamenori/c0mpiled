/**
 * RTX 4090 resale price index — SAMPLE DATA ONLY.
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
export const HISTORY_DAYS = 90;
const WINDOW_DAYS = 7;

export const SOURCES: readonly Source[] = [
  { id: "mercari", name: "Mercari", kind: "flea_market", transactionType: "sold" },
  { id: "yahoo_auctions", name: "Yahoo! Auctions", kind: "auction", transactionType: "winning_bid" },
  { id: "amazon", name: "Amazon", kind: "retail", transactionType: null },
];

export const SKUS: readonly Sku[] = [{ id: "rtx4090", name: "GeForce RTX 4090", memory: "24GB GDDR6X" }];
const SKU = "rtx4090" as const;

export const CONDITIONS: readonly Condition[] = ["new", "used", "junk"];
export const PACKAGING_FILTERS: readonly PackagingFilter[] = ["any", "complete", "loose"];
const PACKAGINGS: readonly Packaging[] = ["complete", "loose"];

export const CONDITION_LABEL: Record<Condition, string> = { new: "New", used: "Used", junk: "Junk" };
export const PACKAGING_LABEL: Record<PackagingFilter, string> = {
  any: "Any",
  complete: "Box + accessories",
  loose: "No box / missing parts",
};
export const PACKAGING_SHORT: Record<PackagingFilter, string> = {
  any: "All",
  complete: "Boxed",
  loose: "Loose",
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

export function segmentId(condition: Condition, packaging: PackagingFilter): string {
  return `${SKU}:${condition}:${packaging}`;
}

// ------------------------------------------------------- latent market price

const TODAY_PRICE: Record<Condition, number> = { new: 328_000, used: 262_000, junk: 88_000 };
const LOOSE_MULT: Record<Condition, number> = { new: 0.95, used: 0.93, junk: 0.86 };

/** Fair price per condition per day: random walk backwards from today. */
const FAIR: Record<Condition, number[]> = (() => {
  const shock = rng("market");
  const out: Record<Condition, number[]> = { new: [], used: [], junk: [] };
  const steps = Array.from({ length: HISTORY_DAYS }, (_, i) => {
    // Gentle uptrend (discontinued card) with a dip in early November.
    const event = i > 55 && i < 63 ? -0.006 : 0;
    return 0.0011 + event + (shock() * 2 - 1) * 0.006;
  });
  for (const c of CONDITIONS) {
    const own = rng(`fair:${c}`);
    const series = Array.from<number>({ length: HISTORY_DAYS }).fill(TODAY_PRICE[c]);
    for (let i = HISTORY_DAYS - 2; i >= 0; i -= 1) {
      const step = (steps[i + 1] ?? 0) * (c === "junk" ? 1.4 : 1) + (own() * 2 - 1) * 0.003;
      series[i] = (series[i + 1] ?? TODAY_PRICE[c]) / (1 + step);
    }
    out[c] = series;
  }
  return out;
})();

function fair(condition: Condition, packaging: Packaging, day: number): number {
  const base = FAIR[condition][day] ?? TODAY_PRICE[condition];
  return packaging === "complete" ? base : base * LOOSE_MULT[condition];
}

const BOARDS = [
  "NVIDIA Founders Edition",
  "ASUS TUF Gaming OC",
  "MSI GAMING X TRIO",
  "MSI SUPRIM X",
  "GIGABYTE GAMING OC",
  "Palit GameRock OC",
  "ZOTAC Trinity OC",
  "玄人志向 GG-RTX4090",
];

function title(rand: () => number, condition: Condition, packaging: Packaging): string {
  const board = BOARDS[Math.floor(rand() * BOARDS.length)] ?? "RTX 4090";
  const cond = condition === "new" ? "新品未開封" : condition === "used" ? "中古 動作確認済" : "ジャンク 画面出ず";
  const box = packaging === "complete" ? "箱・付属品完備" : "本体のみ";
  return `RTX 4090 ${board} ${cond} ${box}`;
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

function buildTables() {
  const listings: Listing[] = [];
  const observations: PriceObservation[] = [];
  const transactions: Transaction[] = [];
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}_${(seq += 1).toString().padStart(5, "0")}`;

  // Closed deals (Mercari sold, Yahoo! Auctions winning bids).
  for (let day = 0; day < HISTORY_DAYS; day += 1) {
    for (const condition of CONDITIONS) {
      for (const packaging of PACKAGINGS) {
        const sources = ["mercari", "yahoo_auctions"] as const;
        sources.forEach((sourceId, si) => {
          const rand = rng(`tx:${day}:${condition}:${packaging}:${sourceId}`);
          const rate = DAILY_RATE[condition][packaging][si] ?? 0;
          const count = Math.floor(rate + rand());
          for (let k = 0; k < count; k += 1) {
            const spread = NOISE[condition] * (sourceId === "yahoo_auctions" ? 1.3 : 1);
            const price = yen(fair(condition, packaging, day) * SOURCE_BIAS[sourceId] * (1 + (rand() * 2 - 1) * spread), sourceId === "mercari" ? 500 : 100);
            const listedDay = Math.max(0, day - 1 - Math.floor(rand() * 6));
            const listingId = nextId("lst");
            listings.push({
              id: listingId,
              sourceId,
              skuId: SKU,
              condition,
              packaging,
              title: title(rand, condition, packaging),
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
              skuId: SKU,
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
      const rand = rng(`active:${condition}:${packaging}`);
      const plan = [
        { sourceId: "mercari" as const, n: 3 + Math.floor(rand() * 4), mult: 1.03, kind: "ask" as const },
        { sourceId: "yahoo_auctions" as const, n: 2 + Math.floor(rand() * 3), mult: 0.93, kind: "current_bid" as const },
      ];
      for (const p of plan) {
        for (let k = 0; k < p.n; k += 1) {
          const price = yen(fair(condition, packaging, today) * p.mult * (1 + (rand() * 2 - 1) * NOISE[condition]), p.sourceId === "mercari" ? 500 : 100);
          const listingId = nextId("lst");
          listings.push({
            id: listingId,
            sourceId: p.sourceId,
            skuId: SKU,
            condition,
            packaging,
            title: title(rand, condition, packaging),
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
    { condition: "new", packaging: "complete", board: "ASUS TUF Gaming OC", mult: 1.08 },
    { condition: "new", packaging: "complete", board: "MSI GAMING X TRIO", mult: 1.1 },
    { condition: "new", packaging: "complete", board: "GIGABYTE GAMING OC", mult: 1.065 },
    { condition: "used", packaging: "complete", board: "ASUS TUF Gaming OC", mult: 1.07 },
    { condition: "used", packaging: "loose", board: "MSI SUPRIM X", mult: 1.06 },
  ];
  for (const page of amazonPages) {
    const rand = rng(`amazon:${page.board}:${page.condition}`);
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
      skuId: SKU,
      condition: page.condition,
      packaging: page.packaging,
      title: `RTX 4090 ${page.board} ${page.condition === "new" ? "新品" : "中古品 (Amazonマーケットプレイス)"}`,
      status: "active",
      listedAt: dateFor(0),
      priceJpy: last,
    });
  }

  // Index segments and daily values.
  const segments: IndexSegment[] = CONDITIONS.flatMap((condition) =>
    PACKAGING_FILTERS.map((packaging) => ({
      id: segmentId(condition, packaging),
      skuId: SKU,
      condition,
      packaging,
      region: "JP" as const,
      currency: "JPY" as const,
      method: "median_transactions_7d" as const,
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
      if (sample.length > 0) carry = yen(median(sample));
      values.push({ segmentId: seg.id, date: dateFor(day), valueJpy: carry, sampleCount: sample.length });
    }
  }

  return { listings, observations, transactions, segments, values };
}

export const TABLES = buildTables();

// ----------------------------------------------------------------- queries

export function indexSeries(condition: Condition, packaging: PackagingFilter): readonly IndexValue[] {
  const id = segmentId(condition, packaging);
  return TABLES.values.filter((v) => v.segmentId === id && v.valueJpy > 0);
}

export interface Quote {
  readonly condition: Condition;
  readonly packaging: PackagingFilter;
  readonly value: number;
  readonly changePct: number;
  readonly sampleCount: number;
  readonly series: readonly IndexValue[];
}

export function quote(condition: Condition, packaging: PackagingFilter): Quote {
  const series = indexSeries(condition, packaging);
  const last = series[series.length - 1];
  const prev = series[series.length - 2];
  const value = last?.valueJpy ?? 0;
  return {
    condition,
    packaging,
    value,
    changePct: prev && prev.valueJpy > 0 ? (value / prev.valueJpy - 1) * 100 : 0,
    sampleCount: last?.sampleCount ?? 0,
    series,
  };
}

function matches(row: { condition: Condition; packaging: Packaging }, condition: Condition, packaging: PackagingFilter) {
  return row.condition === condition && (packaging === "any" || row.packaging === packaging);
}

export function sourceName(id: SourceId): string {
  return SOURCES.find((s) => s.id === id)?.name ?? id;
}

export function activeListings(condition: Condition, packaging: PackagingFilter): readonly Listing[] {
  return TABLES.listings
    .filter((l) => l.status === "active" && matches(l, condition, packaging))
    .toSorted((a, b) => a.priceJpy - b.priceJpy);
}

export function recentTransactions(condition: Condition, packaging: PackagingFilter, limit: number): readonly (Transaction & { title: string })[] {
  const titles = new Map(TABLES.listings.map((l) => [l.id, l.title]));
  return TABLES.transactions
    .filter((t) => matches(t, condition, packaging))
    .toSorted((a, b) => b.closedAt.localeCompare(a.closedAt) || b.id.localeCompare(a.id))
    .slice(0, limit)
    .map((t) => ({ ...t, title: titles.get(t.listingId) ?? "" }));
}

/** Closed deals within the visible chart window, for the scatter overlay. */
export function transactionsSince(condition: Condition, packaging: PackagingFilter, fromDate: string): readonly Transaction[] {
  return TABLES.transactions.filter((t) => t.closedAt >= fromDate && matches(t, condition, packaging));
}

/** Amazon list price per day (lowest offer) for a condition. */
export function amazonSeries(condition: Condition, packaging: PackagingFilter): readonly { date: string; priceJpy: number }[] {
  const pageIds = new Set(
    TABLES.listings.filter((l) => l.sourceId === "amazon" && matches(l, condition, packaging)).map((l) => l.id),
  );
  if (pageIds.size === 0) return [];
  const byDate = new Map<string, number>();
  for (const o of TABLES.observations) {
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
export function sourceComparison(condition: Condition, packaging: PackagingFilter): readonly SourceStat[] {
  const from = dateFor(HISTORY_DAYS - WINDOW_DAYS);
  const prevFrom = dateFor(HISTORY_DAYS - 2 * WINDOW_DAYS);
  return SOURCES.map((source) => {
    if (source.id === "amazon") {
      const series = amazonSeries(condition, packaging);
      const last = series[series.length - 1];
      const weekAgo = series[series.length - 1 - WINDOW_DAYS];
      return {
        source,
        label: condition === "new" ? "Lowest new list price" : condition === "junk" ? "Junk items are not sold on Amazon" : "Lowest used list price",
        priceJpy: last?.priceJpy ?? null,
        sampleCount: TABLES.listings.filter((l) => l.sourceId === "amazon" && matches(l, condition, packaging)).length,
        changePct: last && weekAgo ? (last.priceJpy / weekAgo.priceJpy - 1) * 100 : null,
      };
    }
    const rows = TABLES.transactions.filter((t) => t.sourceId === source.id && matches(t, condition, packaging));
    const cur = rows.filter((t) => t.closedAt >= from).map((t) => t.priceJpy);
    const prev = rows.filter((t) => t.closedAt >= prevFrom && t.closedAt < from).map((t) => t.priceJpy);
    const curMed = cur.length > 0 ? yen(median(cur)) : null;
    const prevMed = prev.length > 0 ? median(prev) : null;
    return {
      source,
      label: source.id === "mercari" ? "Sold price · 7-day median" : "Winning bid · 7-day median",
      priceJpy: curMed,
      sampleCount: cur.length,
      changePct: curMed !== null && prevMed !== null ? (curMed / prevMed - 1) * 100 : null,
    };
  });
}

export function tableCounts(): readonly { table: string; rows: number }[] {
  return [
    { table: "sources", rows: SOURCES.length },
    { table: "skus", rows: SKUS.length },
    { table: "listings", rows: TABLES.listings.length },
    { table: "price_observations", rows: TABLES.observations.length },
    { table: "transactions", rows: TABLES.transactions.length },
    { table: "index_segments", rows: TABLES.segments.length },
    { table: "index_values", rows: TABLES.values.length },
  ];
}
