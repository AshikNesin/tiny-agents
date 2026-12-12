CREATE TABLE `artifact_blobs` (
	`sha256` text PRIMARY KEY NOT NULL,
	`bytes` blob NOT NULL,
	`size` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `artifact_versions` ADD `blob_sha256` text REFERENCES artifact_blobs(sha256);