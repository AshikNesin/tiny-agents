UPDATE `bots` SET `model_ref` = NULL WHERE `model_ref` IN (SELECT m.`id` FROM `models` m JOIN `providers` p ON p.`id` = m.`provider_id` WHERE p.`kind` = 'claude-plan');--> statement-breakpoint
DELETE FROM `model_roles` WHERE `model_id` IN (SELECT m.`id` FROM `models` m JOIN `providers` p ON p.`id` = m.`provider_id` WHERE p.`kind` = 'claude-plan');--> statement-breakpoint
DELETE FROM `providers` WHERE `kind` = 'claude-plan';--> statement-breakpoint
UPDATE `code_projects` SET `default_instance_id` = 'pi', `default_model` = NULL WHERE `default_instance_id` = 'claude-code';
--> statement-breakpoint
UPDATE `code_projects` SET `default_instance_id` = 'pi', `default_model` = NULL WHERE `default_instance_id` = 'amp';--> statement-breakpoint
UPDATE `code_projects` SET `settings` = json_remove(`settings`, '$.workers.amp') WHERE json_valid(`settings`) AND json_type(`settings`, '$.workers.amp') IS NOT NULL;--> statement-breakpoint
DELETE FROM `kv` WHERE `key` = 'OPTION:ampAccessToken';
