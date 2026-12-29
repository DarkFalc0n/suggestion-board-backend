import { cors } from 'hono/cors';
import { DEVELOPMENT_FRONTEND_URL, PRODUCTION_FRONTEND_URL } from './frontend';

export const DEFAULT_CORS_ORIGINS = [PRODUCTION_FRONTEND_URL, DEVELOPMENT_FRONTEND_URL];

export function parseCorsOrigins(raw: string | undefined): string[] {
  const value = raw?.trim();
  if (!value) return [...DEFAULT_CORS_ORIGINS];

  return value
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export const corsMiddleware = cors({
  origin: parseCorsOrigins(Bun.env.CORS_ORIGINS),
  credentials: true,
  allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type'],
  maxAge: 86400,
});
