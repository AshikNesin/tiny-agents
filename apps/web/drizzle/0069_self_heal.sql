CREATE TABLE `self_heal_fixes` (
	`id` text PRIMARY KEY NOT NULL,
	`problem_id` text NOT NULL,
	`brief` text NOT NULL,
	`status` text NOT NULL,
	`told_status` text,
	`thread_id` text,
	`run_id` text,
	`run_started_at` integer,
	`sent_build` text,
	`report` text,
	`checked_at` integer,
	`summary` text,
	`question` text,
	`settled_at` integer,
	`watch_until` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`problem_id`) REFERENCES `self_heal_problems`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `self_heal_fixes_problem_idx` ON `self_heal_fixes` (`problem_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `self_heal_fixes_status_idx` ON `self_heal_fixes` (`status`);--> statement-breakpoint
CREATE TABLE `self_heal_problems` (
	`id` text PRIMARY KEY NOT NULL,
	`fingerprint` text NOT NULL,
	`title` text,
	`message` text NOT NULL,
	`place` text,
	`urgent` integer DEFAULT false NOT NULL,
	`count` integer NOT NULL,
	`first_seen_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	`first_build` text,
	`last_build` text,
	`samples` text NOT NULL,
	`state` text NOT NULL,
	`told_state` text,
	`reason` text,
	`setting` text,
	`by_owner` integer DEFAULT false NOT NULL,
	`judged_at` integer,
	`judged_count` integer DEFAULT 0 NOT NULL,
	`review_at` integer,
	`attempts` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `self_heal_problems_fingerprint_unique` ON `self_heal_problems` (`fingerprint`);--> statement-breakpoint
CREATE INDEX `self_heal_problems_state_idx` ON `self_heal_problems` (`state`,`last_seen_at`);