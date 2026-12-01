CREATE TABLE `collaboration_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`brand_id` text NOT NULL REFERENCES `brands`(`id`),
	`author_id` text NOT NULL REFERENCES `users`(`id`),
	`body` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`category_id` text NOT NULL DEFAULT '',
	`assignee_id` text REFERENCES `users`(`id`),
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`resolved_at` integer,
	`resolved_by` text REFERENCES `users`(`id`)
);

CREATE TABLE `collaboration_mentions` (
	`id` text PRIMARY KEY NOT NULL,
	`note_id` text NOT NULL REFERENCES `collaboration_notes`(`id`),
	`user_id` text NOT NULL REFERENCES `users`(`id`)
);

CREATE UNIQUE INDEX `collaboration_mentions_note_user` ON `collaboration_mentions` (`note_id`, `user_id`);

CREATE TABLE `collaboration_reads` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL REFERENCES `users`(`id`),
	`note_id` text NOT NULL REFERENCES `collaboration_notes`(`id`),
	`read_at` integer NOT NULL
);

CREATE UNIQUE INDEX `collaboration_reads_user_note` ON `collaboration_reads` (`user_id`, `note_id`);
