import type { BatchItem } from "drizzle-orm/batch";
import { and, asc, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  RESALE_CONDITIONS,
  RESALE_INDEX_METHOD,
  RESALE_SKU_IDS,
  RESALE_SOURCE_IDS,
  type ResaleCondition,
  type ResaleIndexValue,
  type ResaleListing,
  type ResaleRiskLevel,
  type ResaleSeller,
  type ResaleSkuId,
  type ResaleTransaction,
  type ResaleTransactionSourceId,
} from "@c0mpiled/domain";
import {
  resaleIndexValuesTable,
  resaleListingRiskScoresTable,
  resaleListingsTable,
  resaleSellersTable,
  resaleTransactionsTable,
} from "./schema.js";
import type { ResaleRepository, StoredResaleRiskScore } from "./types.js";

/** D1 caps bound parameters per statement at 100. */
const D1_MAX_PARAMS = 100;
const TRANSACTION_SOURCE_IDS: readonly ResaleTransactionSourceId[] = RESALE_SOURCE_IDS.filter(
  (id): id is ResaleTransactionSourceId => id !== "amazon",
);
const LISTING_STATUSES: readonly ResaleListing["status"][] = ["active", "sold", "ended"];
const PRICE_KINDS: readonly ResaleListing["priceKind"][] = ["ask", "current_bid", "list_price"];
const RISK_LEVELS: readonly ResaleRiskLevel[] = ["ok", "caution", "danger"];

function segmentKey(skuId: ResaleSkuId, condition: ResaleCondition): string {
  return `${skuId}:${condition}`;
}

function oneOf<T extends string>(allowed: readonly T[], field: string): (raw: string) => T {
  return (raw) => {
    const match = allowed.find((v) => v === raw);
    if (match === undefined) throw new Error(`Unknown resale ${field} in D1 row: ${raw}`);
    return match;
  };
}

const asSkuId = oneOf(RESALE_SKU_IDS, "sku");
const asSourceId = oneOf(RESALE_SOURCE_IDS, "source");
const asTransactionSourceId = oneOf(TRANSACTION_SOURCE_IDS, "transaction source");
const asCondition = oneOf(RESALE_CONDITIONS, "condition");
const asStatus = oneOf(LISTING_STATUSES, "listing status");
const asPriceKind = oneOf(PRICE_KINDS, "price kind");
const asRiskLevel = oneOf(RISK_LEVELS, "risk level");

function chunks<T>(items: readonly T[], columns: number): T[][] {
  const size = Math.max(1, Math.floor(D1_MAX_PARAMS / columns));
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );
}

function sellerRow(s: ResaleSeller): typeof resaleSellersTable.$inferInsert {
  return {
    sellerId: s.sellerId,
    sourceId: s.sourceId,
    reviewCount: s.reviewCount,
    registeredAt: s.registeredAt,
    badRatingRate: s.badRatingRate,
  };
}

function listingRow(l: ResaleListing): typeof resaleListingsTable.$inferInsert {
  return {
    listingId: l.listingId,
    sourceId: l.sourceId,
    sellerId: l.sellerId,
    skuId: l.skuId,
    condition: l.condition,
    title: l.title,
    description: l.description,
    imageFingerprint: l.imageFingerprint,
    status: l.status,
    listedAt: l.listedAt,
    priceJpy: l.priceJpy,
    priceKind: l.priceKind,
  };
}

function transactionRow(t: ResaleTransaction): typeof resaleTransactionsTable.$inferInsert {
  return {
    transactionId: t.transactionId,
    listingId: t.listingId,
    sourceId: t.sourceId,
    skuId: t.skuId,
    condition: t.condition,
    closedAt: t.closedAt,
    priceJpy: t.priceJpy,
  };
}

function riskScoreRow(r: StoredResaleRiskScore): typeof resaleListingRiskScoresTable.$inferInsert {
  return {
    listingId: r.listingId,
    score: r.score,
    level: r.level,
    reason: r.reason,
    ruleVersion: r.ruleVersion,
  };
}

function indexValueRow(v: ResaleIndexValue) {
  return {
    segmentKey: segmentKey(v.segment.skuId, v.segment.condition),
    skuId: v.segment.skuId,
    condition: v.segment.condition,
    date: v.date,
    valueJpy: v.valueJpy,
    sampleCount: v.sampleCount,
    outlierCount: v.outlierCount,
    riskExcludedCount: v.riskExcludedCount,
    provisional: v.provisional ? 1 : 0,
    carriedForward: v.carriedForward ? 1 : 0,
    bandQ1Jpy: v.band?.q1Jpy ?? null,
    bandQ3Jpy: v.band?.q3Jpy ?? null,
  } satisfies typeof resaleIndexValuesTable.$inferInsert;
}

function toListing(r: typeof resaleListingsTable.$inferSelect): ResaleListing {
  return {
    listingId: r.listingId,
    sourceId: asSourceId(r.sourceId),
    sellerId: r.sellerId,
    skuId: asSkuId(r.skuId),
    condition: asCondition(r.condition),
    title: r.title,
    description: r.description,
    imageFingerprint: r.imageFingerprint,
    status: asStatus(r.status),
    listedAt: r.listedAt,
    priceJpy: r.priceJpy,
    priceKind: asPriceKind(r.priceKind),
  };
}

function toIndexValue(row: typeof resaleIndexValuesTable.$inferSelect): ResaleIndexValue {
  return {
    segment: {
      skuId: asSkuId(row.skuId),
      condition: asCondition(row.condition),
      region: "JP",
      currency: "JPY",
      method: RESALE_INDEX_METHOD,
    },
    date: row.date,
    valueJpy: row.valueJpy ?? null,
    sampleCount: row.sampleCount,
    outlierCount: row.outlierCount,
    riskExcludedCount: row.riskExcludedCount,
    provisional: row.provisional === 1,
    carriedForward: row.carriedForward === 1,
    band:
      row.bandQ1Jpy !== null && row.bandQ3Jpy !== null
        ? { q1Jpy: row.bandQ1Jpy, q3Jpy: row.bandQ3Jpy }
        : null,
  };
}

export function createD1ResaleRepository(d1: D1Database): ResaleRepository {
  const db = drizzle(d1);

  return {
    async replaceResaleData(data) {
      const inserts: BatchItem<"sqlite">[] = [
        ...chunks(data.sellers.map(sellerRow), 5).map((rows) =>
          db.insert(resaleSellersTable).values(rows),
        ),
        ...chunks(data.listings.map(listingRow), 12).map((rows) =>
          db.insert(resaleListingsTable).values(rows),
        ),
        ...chunks(data.transactions.map(transactionRow), 7).map((rows) =>
          db.insert(resaleTransactionsTable).values(rows),
        ),
        ...chunks(data.riskScores.map(riskScoreRow), 5).map((rows) =>
          db.insert(resaleListingRiskScoresTable).values(rows),
        ),
        ...chunks(data.indexValues.map(indexValueRow), 12).map((rows) =>
          db.insert(resaleIndexValuesTable).values(rows),
        ),
      ];
      await db.batch([
        db.delete(resaleSellersTable),
        db.delete(resaleListingsTable),
        db.delete(resaleTransactionsTable),
        db.delete(resaleListingRiskScoresTable),
        db.delete(resaleIndexValuesTable),
        ...inserts,
      ]);
    },

    async upsertSellers(sellers) {
      await Promise.all(
        sellers.map((s) => {
          const row = sellerRow(s);
          return db
            .insert(resaleSellersTable)
            .values(row)
            .onConflictDoUpdate({
              target: resaleSellersTable.sellerId,
              set: {
                reviewCount: row.reviewCount,
                registeredAt: row.registeredAt,
                badRatingRate: row.badRatingRate,
              },
            });
        }),
      );
    },

    async upsertListings(listings) {
      await Promise.all(
        listings.map((l) => {
          const row = listingRow(l);
          return db
            .insert(resaleListingsTable)
            .values(row)
            .onConflictDoUpdate({
              target: resaleListingsTable.listingId,
              set: {
                title: row.title,
                description: row.description,
                imageFingerprint: row.imageFingerprint,
                status: row.status,
                priceJpy: row.priceJpy,
                priceKind: row.priceKind,
              },
            });
        }),
      );
    },

    async upsertTransactions(transactions) {
      await Promise.all(
        transactions.map((t) =>
          db
            .insert(resaleTransactionsTable)
            .values(transactionRow(t))
            .onConflictDoUpdate({
              target: resaleTransactionsTable.transactionId,
              set: { closedAt: t.closedAt, priceJpy: t.priceJpy },
            }),
        ),
      );
    },

    async upsertRiskScores(scores) {
      await Promise.all(
        scores.map((r) =>
          db
            .insert(resaleListingRiskScoresTable)
            .values(riskScoreRow(r))
            .onConflictDoUpdate({
              target: resaleListingRiskScoresTable.listingId,
              set: { score: r.score, level: r.level, reason: r.reason, ruleVersion: r.ruleVersion },
            }),
        ),
      );
    },

    async upsertIndexValues(values) {
      await Promise.all(
        values.map((v) => {
          const row = indexValueRow(v);
          return db
            .insert(resaleIndexValuesTable)
            .values(row)
            .onConflictDoUpdate({
              target: [resaleIndexValuesTable.segmentKey, resaleIndexValuesTable.date],
              set: {
                valueJpy: row.valueJpy,
                sampleCount: row.sampleCount,
                outlierCount: row.outlierCount,
                riskExcludedCount: row.riskExcludedCount,
                provisional: row.provisional,
                carriedForward: row.carriedForward,
                bandQ1Jpy: row.bandQ1Jpy,
                bandQ3Jpy: row.bandQ3Jpy,
              },
            });
        }),
      );
    },

    async listSellers() {
      const rows = await db.select().from(resaleSellersTable);
      return rows.map((r) => ({
        sellerId: r.sellerId,
        sourceId: asSourceId(r.sourceId),
        reviewCount: r.reviewCount,
        registeredAt: r.registeredAt,
        badRatingRate: r.badRatingRate,
      }));
    },

    async listListings(skuId, condition) {
      const rows = await db
        .select()
        .from(resaleListingsTable)
        .where(
          and(eq(resaleListingsTable.skuId, skuId), eq(resaleListingsTable.condition, condition)),
        )
        .orderBy(desc(resaleListingsTable.listedAt));
      return rows.map(toListing);
    },

    async listTransactions(skuId, condition) {
      const rows = await db
        .select()
        .from(resaleTransactionsTable)
        .where(
          and(
            eq(resaleTransactionsTable.skuId, skuId),
            eq(resaleTransactionsTable.condition, condition),
          ),
        )
        .orderBy(desc(resaleTransactionsTable.closedAt));
      return rows.map((r) => ({
        transactionId: r.transactionId,
        listingId: r.listingId,
        sourceId: asTransactionSourceId(r.sourceId),
        skuId: asSkuId(r.skuId),
        condition: asCondition(r.condition),
        closedAt: r.closedAt,
        priceJpy: r.priceJpy,
      }));
    },

    async listRiskScores() {
      const rows = await db.select().from(resaleListingRiskScoresTable);
      return rows.map((r) => ({
        listingId: r.listingId,
        score: r.score,
        level: asRiskLevel(r.level),
        reason: r.reason,
        ruleVersion: r.ruleVersion,
      }));
    },

    async listIndexValues(skuId, condition) {
      const rows = await db
        .select()
        .from(resaleIndexValuesTable)
        .where(eq(resaleIndexValuesTable.segmentKey, segmentKey(skuId, condition)))
        .orderBy(asc(resaleIndexValuesTable.date));
      return rows.map(toIndexValue);
    },

    async listLatestIndexValues(perSegment) {
      const rows = await db
        .select()
        .from(resaleIndexValuesTable)
        .orderBy(desc(resaleIndexValuesTable.date));
      const bySegment = new Map<string, ResaleIndexValue[]>();
      for (const r of rows) {
        const values = bySegment.get(r.segmentKey) ?? [];
        if (values.length < perSegment) values.push(toIndexValue(r));
        bySegment.set(r.segmentKey, values);
      }
      return [...bySegment.values()];
    },

    async listAmazonListings(skuId) {
      const rows = await db
        .select()
        .from(resaleListingsTable)
        .where(
          and(
            eq(resaleListingsTable.sourceId, "amazon"),
            skuId === undefined ? undefined : eq(resaleListingsTable.skuId, skuId),
          ),
        )
        .orderBy(asc(resaleListingsTable.listedAt));
      return rows.map(toListing);
    },
  };
}
