-- Initial migration generated for c0mpiled-db (Cloudflare D1 / SQLite)
CREATE TABLE IF NOT EXISTS `listings` (
  `listing_id` text PRIMARY KEY NOT NULL,
  `site_id` text NOT NULL,
  `gpu_model_id` text NOT NULL,
  `title` text NOT NULL,
  `total_price_jpy` integer NOT NULL,
  `condition` text NOT NULL,
  `seller_rating_rate` real NOT NULL,
  `seller_review_count` integer NOT NULL,
  `trust_score` integer NOT NULL,
  `risk_flags_json` text NOT NULL,
  `url` text NOT NULL,
  `observed_at` integer NOT NULL
);

CREATE TABLE IF NOT EXISTS `price_snapshots` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `snapshot_key` text NOT NULL,
  `gpu_model_id` text NOT NULL,
  `median_price_jpy` integer NOT NULL,
  `sample_count` integer NOT NULL,
  `status` text NOT NULL,
  `created_at` integer NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS `price_snapshots_key_idx`
  ON `price_snapshots` (`snapshot_key`);
