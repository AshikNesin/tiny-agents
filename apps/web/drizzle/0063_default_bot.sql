-- The fallback "Home" bot is gone (ADR 0088). Its flag becomes the owner's default bot: the one
-- a hand-over goes to when no bot's area covers it. Renamed in place, so no bot row is touched.
ALTER TABLE `bots` RENAME COLUMN `home` TO `is_default`;
