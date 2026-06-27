CREATE TABLE `agent_actions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`summary` text NOT NULL,
	`payload` text NOT NULL,
	`files_read` text,
	`files_changed` text,
	`reversible` integer DEFAULT true NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`result` text,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`applied_at` text
);
--> statement-breakpoint
CREATE TABLE `data_room_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`section` text,
	`label` text,
	`file_name` text,
	`readiness` text DEFAULT 'missing' NOT NULL,
	`notes` text,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `meetings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`investor_id` integer,
	`date` text,
	`title` text,
	`attendees` text,
	`stage` text,
	`summary` text,
	`notes` text,
	`file_path` text,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `objections` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`investor_id` integer,
	`meeting_id` integer,
	`category` text,
	`detail` text,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `outreach_drafts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`investor_id` integer,
	`kind` text,
	`subject` text,
	`body` text,
	`file_path` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`investor_id` integer,
	`meeting_id` integer,
	`text` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`due_at` text,
	`done_at` text,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `investors` ADD `last_contact_at` text;--> statement-breakpoint
ALTER TABLE `investors` ADD `next_action_due_at` text;