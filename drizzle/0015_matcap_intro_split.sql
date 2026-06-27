-- Reclassify MatCap intros that were mislabeled as meetings. Every MatCap touch
-- was logged into `meetings` regardless of what it actually was; only a completed
-- first meeting is a real meeting. Move every other touch (intro request,
-- introduction, self-outreach, follow-up, terminal outcome) into the
-- `communications` lane, where non-meeting activity belongs, then drop those
-- rows from `meetings`.
--
-- A real first meeting's `stage` may read 'First meeting' (the status LABEL the
-- current sync stores) OR 'Met' (the canonical CRM STATUS an older sync stored) —
-- exclude both so a genuine meeting is never moved. `INSERT OR IGNORE` keeps it
-- safe against the communications (source, external_id) unique index on a re-run.
INSERT OR IGNORE INTO `communications` (`investor_id`, `contact_id`, `direction`, `subject`, `snippet`, `date`, `source`, `external_id`, `file_path`, `created_at`, `updated_at`)
SELECT `investor_id`, NULL, NULL, `title`, `summary`, `date`, 'matcap', `external_id`, `file_path`, `created_at`, `updated_at`
FROM `meetings`
WHERE `source` = 'matcap' AND (`stage` IS NULL OR `stage` NOT IN ('First meeting', 'Met'));
--> statement-breakpoint
DELETE FROM `meetings`
WHERE `source` = 'matcap' AND (`stage` IS NULL OR `stage` NOT IN ('First meeting', 'Met'));
