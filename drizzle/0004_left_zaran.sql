ALTER TABLE `submissions` ADD `program` text;--> statement-breakpoint
ALTER TABLE `submissions` ADD `members` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `submissions` ADD `draft_version` integer DEFAULT 1 NOT NULL;