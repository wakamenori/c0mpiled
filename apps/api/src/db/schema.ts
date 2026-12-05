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
