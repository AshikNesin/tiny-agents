CREATE TABLE `memory_pages` (
	`id` text PRIMARY KEY NOT NULL,
	`scope` text NOT NULL,
	`scope_key` text NOT NULL,
	`bot_id` text,
	`path` text NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`content` text DEFAULT '' NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`last_source` text DEFAULT 'user' NOT NULL,
	`last_conversation_id` text,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`bot_id`) REFERENCES `bots`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `memory_pages_scope_key_path_unique` ON `memory_pages` (`scope_key`,`path`);--> statement-breakpoint
CREATE INDEX `memory_pages_bot_id_deleted_idx` ON `memory_pages` (`bot_id`,`deleted_at`);--> statement-breakpoint
CREATE TABLE `memory_revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`page_id` text NOT NULL,
	`revision` integer NOT NULL,
	`source` text NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`previous_content` text DEFAULT '' NOT NULL,
	`content` text DEFAULT '' NOT NULL,
	`previous_summary` text DEFAULT '' NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`conversation_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`page_id`) REFERENCES `memory_pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `memory_revisions_page_id_revision_idx` ON `memory_revisions` (`page_id`,`revision`);
--> statement-breakpoint
CREATE VIRTUAL TABLE `memory_pages_fts` USING fts5(`path`, `summary`, `content`, content='memory_pages', content_rowid='rowid', tokenize='porter unicode61');
--> statement-breakpoint
CREATE TRIGGER `memory_pages_fts_insert` AFTER INSERT ON `memory_pages` BEGIN
	INSERT INTO `memory_pages_fts`(rowid, `path`, `summary`, `content`) VALUES (new.rowid, new.`path`, new.`summary`, new.`content`);
END;
--> statement-breakpoint
CREATE TRIGGER `memory_pages_fts_delete` AFTER DELETE ON `memory_pages` BEGIN
	INSERT INTO `memory_pages_fts`(`memory_pages_fts`, rowid, `path`, `summary`, `content`) VALUES ('delete', old.rowid, old.`path`, old.`summary`, old.`content`);
END;
--> statement-breakpoint
CREATE TRIGGER `memory_pages_fts_update` AFTER UPDATE ON `memory_pages` BEGIN
	INSERT INTO `memory_pages_fts`(`memory_pages_fts`, rowid, `path`, `summary`, `content`) VALUES ('delete', old.rowid, old.`path`, old.`summary`, old.`content`);
	INSERT INTO `memory_pages_fts`(rowid, `path`, `summary`, `content`) VALUES (new.rowid, new.`path`, new.`summary`, new.`content`);
END;