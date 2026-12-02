import { env } from 'cloudflare:workers';
import { NextResponse } from 'next/server';
import { verifyAdminKey } from '../../../../lib/admin-auth.ts';
import { adminRateLimit } from '../../../../lib/admin-rate-limit.ts';
import { readBody, requireJson } from '../../../../lib/booking-http.ts';
import { BookingError } from '../../../../lib/booking-policy.ts';
import { clearedSessionCookie, createSession, destroySession, requireSameOrigin, sessionCookie } from '../../../../lib/admin-session.ts';

const noStore = { 'Cache-Control': 'no-store' };

function errorResponse(error: unknown) {
  if (error instanceof BookingError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status, headers: noStore });
  console.error('Admin login failed');
  return NextResponse.json({ error: 'Anmeldung momentan nicht möglich.', code: 'SERVICE_UNAVAILABLE' }, { status: 503, headers: noStore });
}

// Login: { key } → HttpOnly session cookie. The key itself is never stored in the browser.
export async function POST(request: Request) {
  try {
    if (!env.DB) throw new Error('Missing DB');
    requireSameOrigin(request);
    requireJson(request);
    await adminRateLimit(env.DB, request, 'login');
    const body = await readBody(request, 1000) as { key?: unknown } | null;
    const key = typeof body?.key === 'string' ? body.key : '';
    if (!key || key.length > 200) throw new BookingError(400, 'INVALID_REQUEST', 'Bitte den Administrationsschlüssel eingeben.');
    const role = await verifyAdminKey(request, key);
    const token = await createSession(env.DB, role);
    const response = NextResponse.json({ ok: true, role }, { headers: noStore });
    response.headers.set('Set-Cookie', sessionCookie(token));
    return response;
  } catch (error) { return errorResponse(error); }
}

// Logout: deletes the session on the server and clears the cookie.
export async function DELETE(request: Request) {
  try {
    if (!env.DB) throw new Error('Missing DB');
    requireSameOrigin(request);
    await destroySession(env.DB, request);
    const response = NextResponse.json({ ok: true }, { headers: noStore });
    response.headers.set('Set-Cookie', clearedSessionCookie());
    return response;
  } catch (error) { return errorResponse(error); }
}
