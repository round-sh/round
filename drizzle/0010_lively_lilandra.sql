ALTER TABLE `meetings` ADD `source` text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE `meetings` ADD `external_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `meetings_source_external_id_idx` ON `meetings` (`source`,`external_id`);