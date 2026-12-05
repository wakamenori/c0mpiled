CREATE TABLE IF NOT EXISTS `resale_sellers` (
	`seller_id` text PRIMARY KEY NOT NULL,
	`source_id` text NOT NULL,
	`review_count` integer NOT NULL,
	`registered_at` text NOT NULL,
	`bad_rating_rate` real NOT NULL
);

CREATE TABLE IF NOT EXISTS `resale_listings` (
	`listing_id` text PRIMARY KEY NOT NULL,
	`source_id` text NOT NULL,
	`seller_id` text NOT NULL,
	`sku_id` text NOT NULL,
	`condition` text NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`image_fingerprint` text NOT NULL,
	`status` text NOT NULL,
	`listed_at` text NOT NULL,
	`price_jpy` integer NOT NULL,
	`price_kind` text NOT NULL
);

CREATE TABLE IF NOT EXISTS `resale_transactions` (
	`transaction_id` text PRIMARY KEY NOT NULL,
	`listing_id` text NOT NULL,
	`source_id` text NOT NULL,
	`sku_id` text NOT NULL,
	`condition` text NOT NULL,
	`closed_at` text NOT NULL,
	`price_jpy` integer NOT NULL
);

CREATE TABLE IF NOT EXISTS `resale_listing_risk_scores` (
	`listing_id` text PRIMARY KEY NOT NULL,
	`score` integer NOT NULL,
	`level` text NOT NULL,
	`reason` text NOT NULL,
	`rule_version` text NOT NULL
);

CREATE TABLE IF NOT EXISTS `resale_index_values` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`segment_key` text NOT NULL,
	`sku_id` text NOT NULL,
	`condition` text NOT NULL,
	`date` text NOT NULL,
	`value_jpy` integer,
	`sample_count` integer NOT NULL,
	`outlier_count` integer NOT NULL,
	`risk_excluded_count` integer NOT NULL,
	`provisional` integer NOT NULL,
	`carried_forward` integer NOT NULL,
	`band_q1_jpy` integer,
	`band_q3_jpy` integer
);
CREATE UNIQUE INDEX IF NOT EXISTS `resale_index_segment_date_idx` ON `resale_index_values` (`segment_key`, `date`);
