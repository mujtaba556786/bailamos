-- Admin login sessions. The browser only holds a random token in an HttpOnly cookie; the server keeps its SHA-256 hash.
CREATE TABLE IF NOT EXISTS `admin_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`role` text NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_admin_sessions_expires` ON `admin_sessions` (`expires_at`);
