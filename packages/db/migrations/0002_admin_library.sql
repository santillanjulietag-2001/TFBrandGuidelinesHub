CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL UNIQUE,
	`name` text NOT NULL,
	`password_hash` text NOT NULL,
	`created_at` integer NOT NULL
);

CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL UNIQUE,
	`user_id` text NOT NULL REFERENCES `users`(`id`),
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL
);

CREATE TABLE `brands` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL UNIQUE,
	`is_sample` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);

CREATE TABLE `sub_brands` (
	`id` text PRIMARY KEY NOT NULL,
	`brand_id` text NOT NULL REFERENCES `brands`(`id`),
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`created_at` integer NOT NULL
);

CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`brand_id` text NOT NULL REFERENCES `brands`(`id`),
	`parent_id` text REFERENCES `categories`(`id`),
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`description` text NOT NULL,
	`icon` text NOT NULL,
	`sort_order` integer NOT NULL,
	`visibility` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);

CREATE TABLE `assets` (
	`id` text PRIMARY KEY NOT NULL,
	`brand_id` text NOT NULL REFERENCES `brands`(`id`),
	`sub_brand_id` text REFERENCES `sub_brands`(`id`),
	`category_id` text REFERENCES `categories`(`id`),
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`description` text NOT NULL,
	`usage_instructions` text NOT NULL,
	`status` text NOT NULL,
	`include_in_simplified` integer NOT NULL,
	`featured` integer NOT NULL,
	`created_by` text NOT NULL REFERENCES `users`(`id`),
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);

CREATE TABLE `tags` (
	`id` text PRIMARY KEY NOT NULL,
	`brand_id` text NOT NULL REFERENCES `brands`(`id`),
	`name` text NOT NULL
);

CREATE TABLE `asset_tags` (
	`asset_id` text NOT NULL REFERENCES `assets`(`id`),
	`tag_id` text NOT NULL REFERENCES `tags`(`id`),
	PRIMARY KEY (`asset_id`, `tag_id`)
);
