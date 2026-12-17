ALTER TABLE `handoff_runs` ADD `kind` text DEFAULT 'work' NOT NULL;--> statement-breakpoint
ALTER TABLE `handoff_runs` ADD `report` text;--> statement-breakpoint
ALTER TABLE `handoffs` ADD `checks` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `handoffs` ADD `verification` text;