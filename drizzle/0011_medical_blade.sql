ALTER TABLE `tasks` ADD `notes` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `canceled_at` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `pinned` integer DEFAULT false NOT NULL;