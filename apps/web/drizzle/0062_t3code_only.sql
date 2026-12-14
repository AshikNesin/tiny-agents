-- bots.project_id is dropped in place (DROP INDEX, then DROP COLUMN), never by rebuilding `bots`:
-- Drizzle runs a migration in one transaction, where PRAGMA foreign_keys is ignored, so a
-- DROP TABLE `bots` would cascade-delete every row that belongs to a bot.
INSERT INTO `bot_connections` (`bot_id`, `connection_id`, `enabled`, `created_at`) SELECT b.`id`, c.`id`, false, CAST(strftime('%s', 'now') AS INTEGER) * 1000 FROM `bots` b JOIN `connections` c ON c.`all_bots` = true WHERE b.`project_id` IS NOT NULL AND NOT EXISTS (SELECT 1 FROM `bot_connections` l WHERE l.`bot_id` = b.`id` AND l.`connection_id` = c.`id`);--> statement-breakpoint
INSERT INTO `bot_skills` (`bot_id`, `skill_id`, `enabled`, `created_at`) SELECT b.`id`, s.`id`, false, CAST(strftime('%s', 'now') AS INTEGER) * 1000 FROM `bots` b JOIN `skills` s ON s.`all_bots` = true WHERE b.`project_id` IS NOT NULL AND NOT EXISTS (SELECT 1 FROM `bot_skills` l WHERE l.`bot_id` = b.`id` AND l.`skill_id` = s.`id`);--> statement-breakpoint
DROP INDEX `bots_project_id_unique`;--> statement-breakpoint
ALTER TABLE `bots` DROP COLUMN `project_id`;--> statement-breakpoint
ALTER TABLE `tasks` DROP COLUMN `code_engine`;--> statement-breakpoint
DROP TABLE `code_findings`;--> statement-breakpoint
DROP TABLE `code_reviews`;--> statement-breakpoint
DROP TABLE `code_pr_comments`;--> statement-breakpoint
DROP TABLE `code_autofix_passes`;--> statement-breakpoint
DROP TABLE `code_pull_requests`;--> statement-breakpoint
DROP TABLE `code_handoff_finishes`;--> statement-breakpoint
DROP TABLE `code_handoffs`;--> statement-breakpoint
DROP TABLE `code_runs`;--> statement-breakpoint
DROP TABLE `code_threads`;--> statement-breakpoint
DROP TABLE `code_checkpoints`;--> statement-breakpoint
DROP TABLE `code_pr_events`;--> statement-breakpoint
DROP TABLE `code_review_viewed`;--> statement-breakpoint
DROP TABLE `code_review_drafts`;--> statement-breakpoint
DROP TABLE `code_projects`;--> statement-breakpoint
DELETE FROM `model_roles` WHERE `role` = 'code_default';--> statement-breakpoint
DELETE FROM `kv` WHERE `key` LIKE 'CODE_GITHUB:%';--> statement-breakpoint
DELETE FROM `job_schedules` WHERE `name` IN ('code-review-prune', 'code-pr-reconcile');--> statement-breakpoint
DELETE FROM `jobs` WHERE `name` IN ('code-review-prune', 'code-pr-reconcile');--> statement-breakpoint
CREATE TABLE `handoff_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`handoff_id` text NOT NULL,
	`send_key` text NOT NULL,
	`thread_id` text NOT NULL,
	`run_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`settled_at` integer,
	`reply` text,
	`delivered_at` integer,
	FOREIGN KEY (`handoff_id`) REFERENCES `handoffs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `handoff_runs_send_key_unique` ON `handoff_runs` (`send_key`);--> statement-breakpoint
CREATE INDEX `handoff_runs_handoff_idx` ON `handoff_runs` (`handoff_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `handoff_runs_settled_idx` ON `handoff_runs` (`settled_at`);--> statement-breakpoint
CREATE TABLE `handoffs` (
	`id` text PRIMARY KEY NOT NULL,
	`bot_id` text NOT NULL,
	`conversation_id` text,
	`idempotency_key` text NOT NULL,
	`title` text NOT NULL,
	`brief` text NOT NULL,
	`repo` text,
	`status` text NOT NULL,
	`summary` text,
	`question` text,
	`threads` text DEFAULT '[]' NOT NULL,
	`pull_requests` text DEFAULT '[]' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`bot_id`) REFERENCES `bots`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `handoffs_idempotency_key_unique` ON `handoffs` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `handoffs_bot_idx` ON `handoffs` (`bot_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `handoffs_conversation_idx` ON `handoffs` (`conversation_id`);--> statement-breakpoint
CREATE INDEX `handoffs_status_idx` ON `handoffs` (`status`);
