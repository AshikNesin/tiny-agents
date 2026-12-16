-- A routine's own list of tools its runs may use without asking, approved by the owner on the
-- create_routine or update_routine card. NULL means none: a run still asks for, and so is refused, any
-- tool on Ask.
ALTER TABLE `routines` ADD `allowed_tools` text;
