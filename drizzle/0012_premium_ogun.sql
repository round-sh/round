CREATE INDEX `agent_actions_status_kind_idx` ON `agent_actions` (`status`,`kind`);--> statement-breakpoint
CREATE INDEX `agent_actions_kind_idx` ON `agent_actions` (`kind`);--> statement-breakpoint
CREATE INDEX `investor_signals_investor_url_idx` ON `investor_signals` (`investor_id`,`url`);--> statement-breakpoint
CREATE INDEX `investors_rank_name_idx` ON `investors` (`rank`,`name`);--> statement-breakpoint
CREATE INDEX `investors_status_idx` ON `investors` (`status`);--> statement-breakpoint
CREATE INDEX `meetings_investor_idx` ON `meetings` (`investor_id`);--> statement-breakpoint
CREATE INDEX `objections_investor_idx` ON `objections` (`investor_id`);--> statement-breakpoint
CREATE INDEX `objections_created_idx` ON `objections` (`created_at`);--> statement-breakpoint
CREATE INDEX `outreach_drafts_investor_idx` ON `outreach_drafts` (`investor_id`);--> statement-breakpoint
CREATE INDEX `outreach_drafts_created_idx` ON `outreach_drafts` (`created_at`);--> statement-breakpoint
CREATE INDEX `tasks_status_done_idx` ON `tasks` (`status`,`done_at`);--> statement-breakpoint
CREATE INDEX `tasks_investor_idx` ON `tasks` (`investor_id`);