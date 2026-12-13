CREATE TABLE `bot_checkins` (
	`bot_id` text PRIMARY KEY NOT NULL,
	`digest` text NOT NULL,
	`outcome` text NOT NULL,
	`checked_at` integer NOT NULL,
	FOREIGN KEY (`bot_id`) REFERENCES `bots`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `bots` ADD `autonomy` text DEFAULT 'prepare' NOT NULL;--> statement-breakpoint
ALTER TABLE `tasks` ADD `dismissed_at` integer;--> statement-breakpoint
ALTER TABLE `tasks` ADD `followed_up_at` integer;