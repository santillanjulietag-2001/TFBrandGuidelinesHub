CREATE TABLE `access_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`version_id` text,
	`version_name` text NOT NULL,
	`expires_on` text NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`note` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
