CREATE TABLE `skill_revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`skill_id` text NOT NULL,
	`revision` integer NOT NULL,
	`source` text NOT NULL,
	`bot_id` text,
	`reason` text DEFAULT '' NOT NULL,
	`description` text NOT NULL,
	`body` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`skill_id`) REFERENCES `skills`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bot_id`) REFERENCES `bots`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `skill_revisions_skill_id_revision_idx` ON `skill_revisions` (`skill_id`,`revision`);--> statement-breakpoint
ALTER TABLE `skills` ADD `revision` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
INSERT INTO `skill_revisions` (`id`, `skill_id`, `revision`, `source`, `reason`, `description`, `body`, `created_at`)
SELECT lower(hex(randomblob(12))), `id`, 1, 'migration', 'Existing skill', `description`, `body`, `updated_at` FROM `skills`;
