ALTER TABLE `bot_checkins` ADD `quiet` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `bots` ADD `home` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `bots` SET `home` = 1 WHERE `name` = 'Home';
