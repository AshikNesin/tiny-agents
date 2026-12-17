CREATE TABLE `sandbox_checks` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`command` text NOT NULL,
	`passed` integer NOT NULL,
	`output` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `handoff_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sandbox_checks_run_idx` ON `sandbox_checks` (`run_id`);--> statement-breakpoint
CREATE TABLE `sandbox_runs` (
	`handoff_id` text PRIMARY KEY NOT NULL,
	`branch` text NOT NULL,
	`base` text,
	`dir` text,
	`conversation_id` text,
	`phase` text NOT NULL,
	`prompt` text,
	`work_started_at` integer,
	`removed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`handoff_id`) REFERENCES `handoffs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sandbox_runs_conversation_idx` ON `sandbox_runs` (`conversation_id`);--> statement-breakpoint
ALTER TABLE `handoff_runs` ADD `worker` text DEFAULT 't3' NOT NULL;--> statement-breakpoint
ALTER TABLE `handoffs` ADD `worker` text DEFAULT 't3' NOT NULL;--> statement-breakpoint
ALTER TABLE `handoffs` ADD `worker_note` text;