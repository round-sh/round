CREATE TABLE `investors` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`rank` integer,
	`tier` text,
	`name` text NOT NULL,
	`type` text,
	`contact` text,
	`hq` text,
	`stage` text,
	`check_size` text,
	`leads_round` text,
	`lead_candidate` text,
	`fit` integer,
	`why_fit` text,
	`notable_bets` text,
	`warm_path` text,
	`status` text DEFAULT 'Not started' NOT NULL,
	`next_action` text,
	`link` text,
	`notes` text,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `round_sources` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`label` text NOT NULL,
	`target_amount` integer DEFAULT 0 NOT NULL,
	`committed_amount` integer DEFAULT 0 NOT NULL,
	`who` text,
	`sort_order` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `scenarios` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`data` text NOT NULL,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
