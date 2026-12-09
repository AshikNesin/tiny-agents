CREATE TABLE `chat_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`bot_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`message_id` text NOT NULL,
	`role` text NOT NULL,
	`text` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`bot_id`) REFERENCES `bots`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `chat_log_conversation_created_idx` ON `chat_log` (`conversation_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `chat_log_bot_id_idx` ON `chat_log` (`bot_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `chat_log_conversation_message_unique` ON `chat_log` (`conversation_id`,`message_id`);--> statement-breakpoint
CREATE VIRTUAL TABLE `chat_log_fts` USING fts5(`text`, content='chat_log', content_rowid='id', tokenize='porter unicode61');
--> statement-breakpoint
CREATE TRIGGER `chat_log_fts_insert` AFTER INSERT ON `chat_log` BEGIN
	INSERT INTO `chat_log_fts`(rowid, `text`) VALUES (new.`id`, new.`text`);
END;
--> statement-breakpoint
CREATE TRIGGER `chat_log_fts_delete` AFTER DELETE ON `chat_log` BEGIN
	INSERT INTO `chat_log_fts`(`chat_log_fts`, rowid, `text`) VALUES ('delete', old.`id`, old.`text`);
END;
