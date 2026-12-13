ALTER TABLE `tasks` ADD `hook_token_hash` text;--> statement-breakpoint
CREATE UNIQUE INDEX `tasks_hook_token_hash_unique` ON `tasks` (`hook_token_hash`);