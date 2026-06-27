CREATE TABLE `x_topics` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`summary` text,
	`angle` text,
	`post_ids` text,
	`rank` integer DEFAULT 0 NOT NULL,
	`computed_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
