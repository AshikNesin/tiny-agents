ALTER TABLE `routine_runs` ADD `check_state` text;--> statement-breakpoint
ALTER TABLE `routines` ADD `action` text DEFAULT 'ask' NOT NULL;--> statement-breakpoint
ALTER TABLE `routines` ADD `request` text;--> statement-breakpoint
ALTER TABLE `routines` ADD `tz` text;--> statement-breakpoint
ALTER TABLE `routines` ADD `ends` text;--> statement-breakpoint
ALTER TABLE `routines` ADD `run_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `routines` ADD `check` text;--> statement-breakpoint
ALTER TABLE `routines` ADD `check_state` text;--> statement-breakpoint
ALTER TABLE `routines` ADD `tools` text;--> statement-breakpoint
ALTER TABLE `routines` ADD `model` text;--> statement-breakpoint
UPDATE `routines` SET `tz` = 'Asia/Kolkata' WHERE `tz` IS NULL;
