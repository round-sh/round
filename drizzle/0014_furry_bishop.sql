CREATE TABLE `communications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`investor_id` integer,
	`contact_id` integer,
	`direction` text,
	`subject` text,
	`snippet` text,
	`date` text,
	`source` text DEFAULT 'gmail' NOT NULL,
	`external_id` text,
	`file_path` text,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `communications_source_external_id_idx` ON `communications` (`source`,`external_id`);--> statement-breakpoint
CREATE INDEX `communications_investor_idx` ON `communications` (`investor_id`);