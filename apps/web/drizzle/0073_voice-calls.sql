CREATE TABLE `voice_calls` (
	`id` text PRIMARY KEY NOT NULL,
	`bot_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`provider_session_id` text,
	`status` text DEFAULT 'connecting' NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`active_seconds` integer DEFAULT 0 NOT NULL,
	`standby_seconds` integer DEFAULT 0 NOT NULL,
	`cost_usd` real DEFAULT 0 NOT NULL,
	`end_reason` text,
	`transcript_json` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`bot_id`) REFERENCES `bots`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `voice_calls_status_idx` ON `voice_calls` (`status`);--> statement-breakpoint
CREATE INDEX `voice_calls_started_at_idx` ON `voice_calls` (`started_at`);--> statement-breakpoint
CREATE INDEX `voice_calls_bot_id_started_at_idx` ON `voice_calls` (`bot_id`,`started_at`);