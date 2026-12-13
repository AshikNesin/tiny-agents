CREATE TABLE `artifact_seen` (
	`artifact_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`seq` integer NOT NULL,
	PRIMARY KEY(`artifact_id`, `conversation_id`),
	FOREIGN KEY (`artifact_id`) REFERENCES `artifacts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `artifact_versions` ADD `conversation_id` text;--> statement-breakpoint
ALTER TABLE `artifacts` ADD `name` text;--> statement-breakpoint
CREATE INDEX `artifacts_bot_slug_idx` ON `artifacts` (`bot_id`,`slug`);--> statement-breakpoint
UPDATE `artifacts` SET `name` = `slug` || CASE `kind`
	WHEN 'markdown' THEN '.md'
	WHEN 'html' THEN '.html'
	WHEN 'svg' THEN '.svg'
	WHEN 'mermaid' THEN '.mmd'
	ELSE '.' || coalesce(`language`, 'txt')
END WHERE `name` IS NULL;--> statement-breakpoint
INSERT OR IGNORE INTO `artifact_seen` (`artifact_id`, `conversation_id`, `seq`)
	SELECT `id`, `conversation_id`, `head_seq` FROM `artifacts`;--> statement-breakpoint
UPDATE `bots` SET `tool_permissions` = json_set(`tool_permissions`, '$.artifact_write', CASE
		WHEN 'off' IN (json_extract(`tool_permissions`, '$.create_artifact'), json_extract(`tool_permissions`, '$.rewrite_artifact')) THEN 'off'
		WHEN 'ask' IN (json_extract(`tool_permissions`, '$.create_artifact'), json_extract(`tool_permissions`, '$.rewrite_artifact')) THEN 'ask'
		ELSE 'allow'
	END)
	WHERE json_valid(`tool_permissions`) AND (json_type(`tool_permissions`, '$.create_artifact') IS NOT NULL OR json_type(`tool_permissions`, '$.rewrite_artifact') IS NOT NULL);--> statement-breakpoint
UPDATE `bots` SET `tool_permissions` = json_insert(`tool_permissions`, '$.artifact_edit', json_extract(`tool_permissions`, '$.edit_artifact'))
	WHERE json_valid(`tool_permissions`) AND json_type(`tool_permissions`, '$.edit_artifact') IS NOT NULL;--> statement-breakpoint
UPDATE `bots` SET `tool_permissions` = json_set(`tool_permissions`, '$.artifact_read', CASE
		WHEN 'off' IN (json_extract(`tool_permissions`, '$.read_artifact'), json_extract(`tool_permissions`, '$.list_artifacts')) THEN 'off'
		WHEN 'ask' IN (json_extract(`tool_permissions`, '$.read_artifact'), json_extract(`tool_permissions`, '$.list_artifacts')) THEN 'ask'
		ELSE 'allow'
	END)
	WHERE json_valid(`tool_permissions`) AND (json_type(`tool_permissions`, '$.read_artifact') IS NOT NULL OR json_type(`tool_permissions`, '$.list_artifacts') IS NOT NULL);--> statement-breakpoint
UPDATE `bots` SET `tool_permissions` = json_remove(`tool_permissions`, '$.create_artifact', '$.rewrite_artifact', '$.edit_artifact', '$.read_artifact', '$.list_artifacts')
	WHERE json_valid(`tool_permissions`);
