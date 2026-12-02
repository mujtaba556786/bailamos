// Admin sessions: the admin key is typed once at login and never stored in the browser.
// The browser gets a random token in an HttpOnly + Secure + SameSite=Strict cookie (not readable by JavaScript);
// the database stores only the token's SHA-256 hash, the role and the expiry.
import { BookingError } from './booking-policy.ts';
import { digest } from './booking-service.ts';

// "__Host-" makes the browser refuse the cookie unless it is Secure, Path=/ and has no Domain (no subdomain can set it).
export const SESSION_COOKIE = '__Host-bailamos_admin';
export const SESSION_HOURS = 12;
export type AdminRole = 'admin' | 'staff';

function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function sessionCookie(token: string, maxAgeSeconds = SESSION_HOURS * 3600) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAgeSeconds}`;
}
export function clearedSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

export function tokenFromRequest(request: Request) {
  const cookies = request.headers.get('cookie') || '';
  for (const part of cookies.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE) {
      const value = rest.join('=');
      return /^[a-f0-9]{64}$/.test(value) ? value : '';
    }
  }
  return '';
}

export async function createSession(db: D1Database, role: AdminRole, now = new Date()) {
  const token = randomToken();
  const expires = new Date(now.getTime() + SESSION_HOURS * 3_600_000);
  await db.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').bind(now.toISOString()).run();
  await db.prepare('INSERT INTO admin_sessions (token_hash, role, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await digest(`session:${token}`), role, now.toISOString(), expires.toISOString()).run();
  return token;
}

export async function sessionRole(db: D1Database, request: Request, now = new Date()): Promise<AdminRole | null> {
  const token = tokenFromRequest(request);
  if (!token) return null;
  const row = await db.prepare('SELECT role, expires_at FROM admin_sessions WHERE token_hash = ?').bind(await digest(`session:${token}`)).first<{ role: string; expires_at: string }>();
  if (!row || row.expires_at <= now.toISOString()) return null;
  return row.role === 'admin' || row.role === 'staff' ? row.role : null;
}

export async function destroySession(db: D1Database, request: Request) {
  const token = tokenFromRequest(request);
  if (token) await db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').bind(await digest(`session:${token}`)).run();
}

// CSRF: every request that changes something must come from this site's own pages.
// Browsers always send Origin on POST/PUT/PATCH/DELETE fetches; Sec-Fetch-Site is the fallback.
// (The cookie is also SameSite=Strict, so other sites cannot send it at all — this is the second layer.)
export function requireSameOrigin(request: Request) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method.toUpperCase())) return;
  const origin = request.headers.get('origin');
  const own = new URL(request.url).origin;
  if (origin) { if (origin === own) return; }
  else if (request.headers.get('sec-fetch-site') === 'same-origin') return;
  throw new BookingError(403, 'CSRF', 'Anfrage abgelehnt. Bitte die Verwaltung neu laden.');
}
