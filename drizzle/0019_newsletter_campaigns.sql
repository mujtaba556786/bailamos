-- One row per newsletter send (campaign): what was sent, to how many, and how it went.
-- `active` is 1 while a campaign is sending or paused and NULL afterwards; the UNIQUE constraint
-- (NULLs are allowed many times) means only one campaign can be running at any moment.
CREATE TABLE IF NOT EXISTS `newsletter_campaigns` (
	`id` text PRIMARY KEY NOT NULL,
	`subject` text NOT NULL,
	`body` text NOT NULL,
	`fingerprint` text NOT NULL,
	`status` text NOT NULL DEFAULT 'sending',
	`active` integer UNIQUE,
	`intended` integer NOT NULL DEFAULT 0,
	`sent` integer NOT NULL DEFAULT 0,
	`failed` integer NOT NULL DEFAULT 0,
	`last_error` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`finished_at` text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_newsletter_campaigns_fingerprint` ON `newsletter_campaigns` (`fingerprint`, `created_at`);
--> statement-breakpoint
-- Per-recipient outcome. Existing rows were all successful sends, hence the default 'sent'.
-- status: queued | sending | sent | retry | failed | skipped. sent_at holds the time of the last attempt.
ALTER TABLE `newsletter_sends` ADD `status` text NOT NULL DEFAULT 'sent';
--> statement-breakpoint
ALTER TABLE `newsletter_sends` ADD `attempts` integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE `newsletter_sends` ADD `error` text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_newsletter_sends_campaign_status` ON `newsletter_sends` (`campaign_id`, `status`);
