import { integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/**
 * Latest normalized listings per listingId (idempotent upsert).
 */
export const listingsTable = sqliteTable("listings", {
  listingId: text("listing_id").primaryKey(),
  siteId: text("site_id").notNull(),
  gpuModelId: text("gpu_model_id").notNull(),
  title: text("title").notNull(),
  totalPriceJpy: integer("total_price_jpy").notNull(),
  condition: text("condition").notNull(),
  sellerRatingRate: real("seller_rating_rate").notNull(),
  sellerReviewCount: integer("seller_review_count").notNull(),
  trustScore: integer("trust_score").notNull(),
  riskFlagsJson: text("risk_flags_json").notNull(),
  url: text("url").notNull(),
  observedAt: integer("observed_at").notNull(),
});

/**
 * Append-only market price history snapshots (idempotent via unique snapshot_key).
 */
export const priceSnapshotsTable = sqliteTable(
  "price_snapshots",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    snapshotKey: text("snapshot_key").notNull(),
    gpuModelId: text("gpu_model_id").notNull(),
    medianPriceJpy: integer("median_price_jpy").notNull(),
    sampleCount: integer("sample_count").notNull(),
    status: text("status").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [uniqueIndex("price_snapshots_key_idx").on(table.snapshotKey)],
);

/**
 * GPU Resale Price Index tables (Wave 1 Layer B schema for 7 GPUs x New/Used).
 */
export const resaleSellersTable = sqliteTable("resale_sellers", {
  sellerId: text("seller_id").primaryKey(),
  sourceId: text("source_id").notNull(),
  reviewCount: integer("review_count").notNull(),
  registeredAt: text("registered_at").notNull(),
  badRatingRate: real("bad_rating_rate").notNull(),
});

export const resaleListingsTable = sqliteTable("resale_listings", {
  listingId: text("listing_id").primaryKey(),
  sourceId: text("source_id").notNull(),
  sellerId: text("seller_id").notNull(),
  skuId: text("sku_id").notNull(),
  condition: text("condition").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  imageFingerprint: text("image_fingerprint").notNull(),
  status: text("status").notNull(),
  listedAt: text("listed_at").notNull(),
  priceJpy: integer("price_jpy").notNull(),
  priceKind: text("price_kind").notNull(),
});

export const resaleTransactionsTable = sqliteTable("resale_transactions", {
  transactionId: text("transaction_id").primaryKey(),
  listingId: text("listing_id").notNull(),
  sourceId: text("source_id").notNull(),
  skuId: text("sku_id").notNull(),
  condition: text("condition").notNull(),
  closedAt: text("closed_at").notNull(),
  priceJpy: integer("price_jpy").notNull(),
});

export const resaleListingRiskScoresTable = sqliteTable("resale_listing_risk_scores", {
  listingId: text("listing_id").primaryKey(),
  score: integer("score").notNull(),
  level: text("level").notNull(),
  reason: text("reason").notNull(),
  ruleVersion: text("rule_version").notNull(),
});

export const resaleIndexValuesTable = sqliteTable(
  "resale_index_values",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    segmentKey: text("segment_key").notNull(),
    skuId: text("sku_id").notNull(),
    condition: text("condition").notNull(),
    date: text("date").notNull(),
    valueJpy: integer("value_jpy"),
    sampleCount: integer("sample_count").notNull(),
    outlierCount: integer("outlier_count").notNull(),
    riskExcludedCount: integer("risk_excluded_count").notNull(),
    provisional: integer("provisional").notNull(),
    carriedForward: integer("carried_forward").notNull(),
    bandQ1Jpy: integer("band_q1_jpy"),
    bandQ3Jpy: integer("band_q3_jpy"),
  },
  (table) => [uniqueIndex("resale_index_segment_date_idx").on(table.segmentKey, table.date)],
);
