CREATE TABLE `investor_signals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`investor_id` integer NOT NULL,
	`source` text DEFAULT 'exa' NOT NULL,
	`kind` text,
	`title` text NOT NULL,
	`url` text,
	`snippet` text,
	`published_at` text,
	`fetched_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `investors` ADD `signals_fetched_at` text;