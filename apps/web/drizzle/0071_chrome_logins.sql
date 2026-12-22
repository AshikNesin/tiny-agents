CREATE TABLE `chrome_logins` (
	`id` text PRIMARY KEY NOT NULL,
	`site` text NOT NULL,
	`chrome_id` text,
	`sealed` text,
	`origins` text NOT NULL,
	`copied_at` integer NOT NULL,
	`applied_at` integer,
	FOREIGN KEY (`chrome_id`) REFERENCES `own_chromes`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chrome_logins_site_unique` ON `chrome_logins` (`site`);