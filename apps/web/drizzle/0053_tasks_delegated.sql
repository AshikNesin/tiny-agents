ALTER TABLE `tasks` ADD `bot_id` text REFERENCES bots(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `tasks` ADD `conversation_id` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `origin` text DEFAULT 'you' NOT NULL;--> statement-breakpoint
ALTER TABLE `tasks` ADD `result` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `trouble` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `waiting_for` text;--> statement-breakpoint
CREATE UNIQUE INDEX `tasks_conversation_id_unique` ON `tasks` (`conversation_id`);