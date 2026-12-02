// Test helper: the admin API now uses a login session (HttpOnly cookie), not a key header.
// primeSessions(db) creates one admin and one staff session in the test database; sessionHeaders(url, key)
// returns the cookie for whichever key the test used (admin key → admin, staff key → staff, anything else →
// an unknown session) plus the Origin header that state-changing requests need (CSRF check).
import { env } from "cloudflare:workers";
import { createSession, SESSION_COOKIE } from "../../lib/admin-session.ts";

let tokens = { admin: "", staff: "" };

export async function primeSessions(db) {
  tokens = { admin: await createSession(db, "admin"), staff: await createSession(db, "staff") };
  return tokens;
}

export function sessionHeaders(url, key) {
  const role = key && key === env.ADMIN_API_KEY ? "admin" : key && key === env.STAFF_ADMIN_KEY ? "staff" : null;
  const token = role ? tokens[role] : key ? "0".repeat(64) : "";
  return { ...(token ? { cookie: `${SESSION_COOKIE}=${token}` } : {}), origin: new URL(url).origin };
}
