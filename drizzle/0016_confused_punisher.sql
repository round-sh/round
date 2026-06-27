CREATE TABLE `x_interactions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`author_handle` text,
	`author_id` text,
	`author_name` text,
	`investor_id` integer,
	`type` text NOT NULL,
	`target_post_id` text,
	`post_id` text,
	`text` text,
	`url` text,
	`created_at` text,
	`external_key` text NOT NULL,
	`state` text DEFAULT 'new' NOT NULL,
	`fetched_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `x_interactions_external_key_idx` ON `x_interactions` (`external_key`);--> statement-breakpoint
CREATE INDEX `x_interactions_investor_idx` ON `x_interactions` (`investor_id`);--> statement-breakpoint
CREATE INDEX `x_interactions_state_idx` ON `x_interactions` (`state`);--> statement-breakpoint
CREATE TABLE `x_posts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`post_id` text NOT NULL,
	`author_id` text,
	`author_handle` text,
	`author_name` text,
	`text` text,
	`lang` text,
	`url` text,
	`created_at` text,
	`like_count` integer DEFAULT 0 NOT NULL,
	`reply_count` integer DEFAULT 0 NOT NULL,
	`repost_count` integer DEFAULT 0 NOT NULL,
	`quote_count` integer DEFAULT 0 NOT NULL,
	`impression_count` integer,
	`links` text,
	`conversation_id` text,
	`is_reply` integer DEFAULT false NOT NULL,
	`is_quote` integer DEFAULT false NOT NULL,
	`investor_id` integer,
	`author_ref` integer,
	`intent` text,
	`signal_score` real,
	`velocity` real,
	`scored_at` text,
	`state` text DEFAULT 'new' NOT NULL,
	`source` text DEFAULT 'xfeed' NOT NULL,
	`fetched_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `x_posts_post_id_idx` ON `x_posts` (`post_id`);--> statement-breakpoint
CREATE INDEX `x_posts_investor_idx` ON `x_posts` (`investor_id`);--> statement-breakpoint
CREATE INDEX `x_posts_created_idx` ON `x_posts` (`created_at`);--> statement-breakpoint
CREATE INDEX `x_posts_state_score_idx` ON `x_posts` (`state`,`signal_score`);--> statement-breakpoint
CREATE TABLE `x_read_usage` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`year_month` text NOT NULL,
	`reads_used` integer DEFAULT 0 NOT NULL,
	`last_sync_at` text,
	`updated_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `x_read_usage_month_idx` ON `x_read_usage` (`year_month`);--> statement-breakpoint
CREATE TABLE `x_tracked_authors` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`handle` text NOT NULL,
	`author_id` text,
	`name` text,
	`bio` text,
	`category` text DEFAULT 'voice' NOT NULL,
	`follower_count` integer,
	`avg_engagement` real,
	`baseline_updated_at` text,
	`source` text DEFAULT 'manual' NOT NULL,
	`muted` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `x_tracked_authors_handle_idx` ON `x_tracked_authors` (`handle`);--> statement-breakpoint
CREATE TABLE `x_tracked_topics` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`label` text NOT NULL,
	`query` text NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`last_run_at` text,
	`last_since_id` text,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `x_tracked_topics_query_idx` ON `x_tracked_topics` (`query`);