-- Feedback emails after a visit.
-- feedback_consent_at: when the guest ticked the feedback checkbox while booking (consent record); NULL = not ticked.
-- locale: language of the booking page (de | en), used for the language of the feedback email.
ALTER TABLE `reservations` ADD `feedback_consent_at` text;
--> statement-breakpoint
ALTER TABLE `reservations` ADD `locale` text;
--> statement-breakpoint
-- One row per person who was asked for a review, so nobody is asked twice. Holds only a SHA-256 of the email
-- address and of the unsubscribe token. source: 'auto' (daily email) or the campaign id.
CREATE TABLE `review_requests` (
	`email_hash` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`token_hash` text NOT NULL UNIQUE,
	`requested_at` text NOT NULL,
	`unsubscribed_at` text
);
--> statement-breakpoint
-- Log of the automatic feedback emails. result: sending | sent | failed.
CREATE TABLE `feedback_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`reservation_id` text NOT NULL,
	`created_at` text NOT NULL,
	`result` text NOT NULL,
	`detail` text
);
--> statement-breakpoint
-- Admin switch "Feedback-E-Mails automatisch senden". No row = off.
CREATE TABLE `feedback_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`auto_send` integer NOT NULL DEFAULT 0,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
-- Recipient choice of a campaign: 'all' = confirmed subscribers, 'visited' = guests with a visit between the two dates.
ALTER TABLE `newsletter_campaigns` ADD `audience` text NOT NULL DEFAULT 'all';
--> statement-breakpoint
ALTER TABLE `newsletter_campaigns` ADD `visit_from` text;
--> statement-breakpoint
ALTER TABLE `newsletter_campaigns` ADD `visit_to` text;
