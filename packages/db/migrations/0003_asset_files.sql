CREATE TABLE `asset_files` (
	`id` text PRIMARY KEY NOT NULL,
	`asset_id` text NOT NULL UNIQUE REFERENCES `assets`(`id`),
	`storage_key` text NOT NULL UNIQUE,
	`original_name` text NOT NULL,
	`content_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`checksum_sha256` text NOT NULL,
	`created_at` integer NOT NULL
);
