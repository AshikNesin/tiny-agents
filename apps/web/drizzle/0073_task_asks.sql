CREATE TABLE `ask_snoozes` (
	`key` text PRIMARY KEY NOT NULL,
	`until` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `tasks` ADD `seen_at` integer;--> statement-breakpoint
ALTER TABLE `tasks` ADD `stopped_at` integer;--> statement-breakpoint
UPDATE `tasks` SET `seen_at` = `updated_at`;
