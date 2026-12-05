import { and, asc, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  RESALE_INDEX_METHOD,
  type ResaleCondition,
  type ResaleIndexValue,
  type ResaleListing,
  type ResaleRiskLevel,
  type ResaleSkuId,
  type ResaleSourceId,
} from "@c0mpiled/domain";
import {
  resaleIndexValuesTable,
  resaleListingRiskScoresTable,
  resaleListingsTable,
  resaleSellersTable,
  resaleTransactionsTable,
} from "./schema.js";
import type { ResaleRepository } from "./types.js";

function segmentKey(skuId: ResaleSkuId, condition: ResaleCondition): string {
  return `${skuId}:${condition}`;
}

function asSourceId(raw: string): ResaleSourceId {
  if (raw === "mercari" || raw === "yahoo_auctions" || raw === "amazon") return raw;
  return "mercari";
}

function asCondition(raw: string): ResaleCondition {
  return raw === "new" ? "new" : "used";
}

function asStatus(raw: string): ResaleListing["status"] {
  if (raw === "active" || raw === "sold" || raw === "ended") return raw;
  return "active";
}

function asPriceKind(raw: string): ResaleListing["priceKind"] {
  if (raw === "ask" || raw === "current_bid" || raw === "list_price") return raw;
  return "ask";
}

function asRiskLevel(raw: string): ResaleRiskLevel {
  if (raw === "ok" || raw === "caution" || raw === "danger") return raw;
  return "ok";
}

function asSkuId(raw: string): ResaleSkuId {
  switch (raw) {
    case "rtx4090":
    case "b300":
    case "b200":
    case "h200":
    case "h100":
    case "a100":
    case "rtxpro6000":
      return raw;
    default:
      return "rtx4090";
  }
}

function toIndexValue(row: typeof resaleIndexValuesTable.$inferSelect): ResaleIndexValue {
  const skuId = asSkuId(row.skuId);
  const condition = asCondition(row.condition);
  return {
    segment: {
      skuId,
      condition,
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
    async upsertSellers(sellers) {
      await Promise.all(
        sellers.map((s) =>
          db
            .insert(resaleSellersTable)
            .values({
              sellerId: s.sellerId,
              sourceId: s.sourceId,
              reviewCount: s.reviewCount,
              registeredAt: s.registeredAt,
              badRatingRate: s.badRatingRate,
            })
            .onConflictDoUpdate({
              target: resaleSellersTable.sellerId,
              set: {
                reviewCount: s.reviewCount,
                registeredAt: s.registeredAt,
                badRatingRate: s.badRatingRate,
              },
            }),
        ),
      );
    },

    async upsertListings(listings) {
      await Promise.all(
        listings.map((l) =>
          db
            .insert(resaleListingsTable)
            .values({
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
            })
            .onConflictDoUpdate({
              target: resaleListingsTable.listingId,
              set: {
                title: l.title,
                description: l.description,
                imageFingerprint: l.imageFingerprint,
                status: l.status,
                priceJpy: l.priceJpy,
                priceKind: l.priceKind,
              },
            }),
        ),
      );
    },

    async upsertTransactions(transactions) {
      await Promise.all(
        transactions.map((t) =>
          db
            .insert(resaleTransactionsTable)
            .values({
              transactionId: t.transactionId,
              listingId: t.listingId,
              sourceId: t.sourceId,
              skuId: t.skuId,
              condition: t.condition,
              closedAt: t.closedAt,
              priceJpy: t.priceJpy,
            })
            .onConflictDoUpdate({
              target: resaleTransactionsTable.transactionId,
              set: {
                closedAt: t.closedAt,
                priceJpy: t.priceJpy,
              },
            }),
        ),
      );
    },

    async upsertRiskScores(scores) {
      await Promise.all(
        scores.map((r) =>
          db
            .insert(resaleListingRiskScoresTable)
            .values({
              listingId: r.listingId,
              score: r.score,
              level: r.level,
              reason: r.reason,
              ruleVersion: r.ruleVersion,
            })
            .onConflictDoUpdate({
              target: resaleListingRiskScoresTable.listingId,
              set: {
                score: r.score,
                level: r.level,
                reason: r.reason,
                ruleVersion: r.ruleVersion,
              },
            }),
        ),
      );
    },

    async upsertIndexValues(values) {
      await Promise.all(
        values.map((v) =>
          db
            .insert(resaleIndexValuesTable)
            .values({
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
            })
            .onConflictDoUpdate({
              target: [resaleIndexValuesTable.segmentKey, resaleIndexValuesTable.date],
              set: {
                valueJpy: v.valueJpy,
                sampleCount: v.sampleCount,
                outlierCount: v.outlierCount,
                riskExcludedCount: v.riskExcludedCount,
                provisional: v.provisional ? 1 : 0,
                carriedForward: v.carriedForward ? 1 : 0,
                bandQ1Jpy: v.band?.q1Jpy ?? null,
                bandQ3Jpy: v.band?.q3Jpy ?? null,
              },
            }),
        ),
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
      return rows.map((r) => ({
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
      }));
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
        sourceId: r.sourceId === "yahoo_auctions" ? "yahoo_auctions" : "mercari",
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
      const key = segmentKey(skuId, condition);
      const rows = await db
        .select()
        .from(resaleIndexValuesTable)
        .where(eq(resaleIndexValuesTable.segmentKey, key))
        .orderBy(asc(resaleIndexValuesTable.date));
      return rows.map(toIndexValue);
    },

    async listAllLatestIndexValues() {
      const rows = await db
        .select()
        .from(resaleIndexValuesTable)
        .orderBy(desc(resaleIndexValuesTable.date));
      const latestBySegment = new Map<string, ResaleIndexValue>();
      for (const r of rows) {
        if (!latestBySegment.has(r.segmentKey)) {
          latestBySegment.set(r.segmentKey, toIndexValue(r));
        }
      }
      return [...latestBySegment.values()];
    },

    async listAmazonListings(skuId) {
      const rows = await db
        .select()
        .from(resaleListingsTable)
        .where(
          and(eq(resaleListingsTable.skuId, skuId), eq(resaleListingsTable.sourceId, "amazon")),
        )
        .orderBy(asc(resaleListingsTable.listedAt));
      return rows.map((r) => ({
        listingId: r.listingId,
        sourceId: "amazon",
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
      }));
    },
  };
}
