CREATE TABLE `simplified_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`token` text NOT NULL UNIQUE,
	`expires_on` text NOT NULL,
	`asset_ids` text NOT NULL,
	`recipients` text NOT NULL,
	`created_by` text NOT NULL REFERENCES `users`(`id`),
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
