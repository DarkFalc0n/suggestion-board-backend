import { cors } from 'hono/cors';

export const DEFAULT_CORS_ORIGINS = [
  'https://boards.pratyay.dev',
  'http://localhost:5173',
];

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
