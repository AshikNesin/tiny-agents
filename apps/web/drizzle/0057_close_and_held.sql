ALTER TABLE `tasks` ADD `dismiss_reason` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `close_proposed` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `tasks` ADD `held` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `tasks` ADD `rank` integer DEFAULT 0 NOT NULL;