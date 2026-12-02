-- Where a reservation came from (first-party attribution). NULL = unknown (all bookings made before this change).
-- source: facebook | instagram | google_ads | google_organic | direct | a referrer domain. Click ids are not stored.
ALTER TABLE `reservations` ADD `source` text;
--> statement-breakpoint
ALTER TABLE `reservations` ADD `utm_campaign` text;
--> statement-breakpoint
ALTER TABLE `reservations` ADD `utm_medium` text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_reservations_source_created` ON `reservations` (`source`, `created_at`);
