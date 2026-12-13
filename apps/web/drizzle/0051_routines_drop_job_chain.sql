DROP INDEX `routines_pending_job_id_unique`;--> statement-breakpoint
DROP INDEX `routines_conversation_id_unique`;--> statement-breakpoint
ALTER TABLE `routines` DROP COLUMN `pending_job_id`;--> statement-breakpoint
ALTER TABLE `routines` DROP COLUMN `conversation_id`;--> statement-breakpoint
ALTER TABLE `routine_runs` DROP COLUMN `submitted_at`;--> statement-breakpoint
ALTER TABLE `routine_runs` DROP COLUMN `messages`;--> statement-breakpoint
DELETE FROM `jobs` WHERE `name` = 'routine-fire' AND `state` IN ('created', 'active');--> statement-breakpoint
UPDATE `routine_runs` SET `status` = 'running' WHERE `status` = 'awaiting';--> statement-breakpoint
UPDATE `routine_runs` SET `status` = 'delivered' WHERE `status` = 'succeeded';--> statement-breakpoint
UPDATE `routine_runs` SET `status` = 'needs_you' WHERE `status` = 'blocked';--> statement-breakpoint
UPDATE `routine_runs` SET `status` = 'skipped' WHERE `status` = 'missed';--> statement-breakpoint
UPDATE `routines` SET `schedule` = '{"kind":"manual"}', `next_run_at` = NULL WHERE json_extract(`schedule`, '$.kind') = 'webhook';
