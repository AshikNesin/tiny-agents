CREATE TABLE `own_chromes` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`key_hash` text NOT NULL,
	`last_seen_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `own_chromes_key_hash_unique` ON `own_chromes` (`key_hash`);--> statement-breakpoint
ALTER TABLE `bots` ADD `browser_place` text;