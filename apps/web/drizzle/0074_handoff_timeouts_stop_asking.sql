UPDATE `handoffs` SET `status` = 'failed', `question` = NULL WHERE `status` = 'needs_user' AND `question` LIKE 'No answer from %';--> statement-breakpoint
UPDATE `handoffs` SET `status` = 'failed', `summary` = 'T3 Code could not be reached for 6h, so this was never started. Start it again if it is still wanted.' WHERE `status` = 'unsent' AND `created_at` <= (unixepoch() * 1000 - 21600000);
