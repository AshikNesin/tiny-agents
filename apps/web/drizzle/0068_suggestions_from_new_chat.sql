ALTER TABLE `bot_checkins` ADD `seen_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE `bot_checkins` SET `seen_at` = `checked_at`;--> statement-breakpoint
ALTER TABLE `bot_checkins` DROP COLUMN `digest`;--> statement-breakpoint
ALTER TABLE `bot_checkins` DROP COLUMN `quiet`;--> statement-breakpoint
UPDATE `tasks` SET `dismissed_at` = unixepoch() * 1000, `dismiss_reason` = 'Expired' WHERE `held` = 1 AND `dismissed_at` IS NULL;--> statement-breakpoint
ALTER TABLE `tasks` DROP COLUMN `held`;--> statement-breakpoint
ALTER TABLE `tasks` DROP COLUMN `rank`;
