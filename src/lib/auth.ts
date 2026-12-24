import { createHash, timingSafeEqual } from 'node:crypto';
import { setCookie } from 'hono/cookie';
import type { Context } from 'hono';

const IS_PROD = Bun.env.NODE_ENV === 'production';

export function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export function isValidAdminToken(rawToken: unknown, storedHash: string): rawToken is string {
  if (!rawToken || typeof rawToken !== 'string') return false;
  const incomingHash = Buffer.from(hashToken(rawToken), 'hex');
  const expectedHash = Buffer.from(storedHash, 'hex');
  if (incomingHash.length !== expectedHash.length) return false;
  return timingSafeEqual(incomingHash, expectedHash);
}

export function setAdminCookie(c: Context, slug: string, rawToken: string) {
  const cookieOptions = {
    httpOnly: true,
    secure: IS_PROD,
    sameSite: 'Lax' as const,
    path: '/',
    maxAge: 365 * 24 * 60 * 60, // Hono expects seconds
  };
  setCookie(c, `board_admin_${slug}`, rawToken, cookieOptions);
  setCookie(c, 'last_board', slug, cookieOptions);
}
