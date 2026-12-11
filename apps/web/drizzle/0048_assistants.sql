CREATE TABLE `assistant_calls` (
	`id` text PRIMARY KEY NOT NULL,
	`assistant_id` text NOT NULL,
	`tool` text NOT NULL,
	`failed` integer DEFAULT false NOT NULL,
	`duration_ms` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`assistant_id`) REFERENCES `assistants`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `assistant_calls_assistant_created_idx` ON `assistant_calls` (`assistant_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `assistants` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` integer NOT NULL,
	`client_id` text NOT NULL,
	`bot_id` text,
	`conversation_id` text,
	`last_call_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bot_id`) REFERENCES `bots`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `assistants_conversation_id_idx` ON `assistants` (`conversation_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `assistants_user_client_unique` ON `assistants` (`user_id`,`client_id`);